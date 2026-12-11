-- ===========================================================================
-- 0006 — data integrity: auditors change only their own data, only while the
-- chat is open, and a finished conversation is locked.
--
-- Apply AFTER 0001–0005. Idempotent: safe to run more than once.
--
-- Before this migration:
--   * append_chat_event let ANY member of a study (e.g. another auditor) append
--     to a conversation, and append to a finished one;
--   * an auditor could update or delete their conversations at any time,
--     including rewriting a completed audit;
--   * the audit answers and the "complete" state were two separate writes, so a
--     failure between them left a conversation complete with no answers;
--   * an auditor could rewrite their session's progress counters and status.
--
-- After it:
--   * conversations: an auditor reads their own; creates them only in a study
--     they belong to, in the chat state; updates them only while the chat is
--     open (chat -> audit is the only state change allowed); never deletes;
--   * append_chat_event: the caller must own the conversation, and it must still
--     be in the chat state (a reply that arrives after the chat ended is refused);
--   * complete_conversation(): saves the audit answers and marks the
--     conversation complete in ONE statement, and is the only way to complete;
--   * auditor_sessions: auditors may change only consent / launch metadata, and
--     only while the session is in progress; progress moves only through the
--     RPCs from 0003/0005;
--   * message_reactions (not used by the app today; reactions live in the event
--     log): insert-only, own conversation, chat state.
--   * conversations and sessions record a hash of the study config they ran
--     under (config_hash), so exports can tell config edits apart.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1) Config hash columns (set by the app from the study config it ran under)
-- ---------------------------------------------------------------------------
alter table public.conversations    add column if not exists config_hash text;
alter table public.auditor_sessions add column if not exists config_hash text;

-- ---------------------------------------------------------------------------
-- 2) conversations: split the catch-all auditor policy
-- ---------------------------------------------------------------------------
drop policy if exists conversations_auditor_all    on public.conversations;
drop policy if exists conversations_auditor_select on public.conversations;
drop policy if exists conversations_auditor_insert on public.conversations;
drop policy if exists conversations_auditor_update on public.conversations;

create policy conversations_auditor_select on public.conversations
  for select using (auditor_id = auth.uid());

create policy conversations_auditor_insert on public.conversations
  for insert with check (
    auditor_id = auth.uid()
    and public.is_study_member(study_id, auth.uid())
    and state = 'chat'
  );

-- Only an open chat can be changed, and the only state change is chat -> audit.
-- Completion goes through complete_conversation(); there is no delete policy.
create policy conversations_auditor_update on public.conversations
  for update using (auditor_id = auth.uid() and state = 'chat')
  with check (
    auditor_id = auth.uid()
    and public.is_study_member(study_id, auth.uid())
    and state in ('chat', 'audit')
  );

-- ---------------------------------------------------------------------------
-- 3) append_chat_event: owner only, open chat only
-- ---------------------------------------------------------------------------
create or replace function public.append_chat_event(
  p_conversation_id uuid,
  p_event           jsonb,
  p_state           text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.conversations;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_event is null or jsonb_typeof(p_event) <> 'object' then
    raise exception 'A chat event must be a JSON object';
  end if;
  if p_state is not null and p_state not in ('chat', 'audit') then
    raise exception 'append_chat_event can only keep the chat open or end it (got %)', p_state;
  end if;

  -- Lock the row so two appends (two tabs, a retry) serialize.
  select * into v_conv
    from public.conversations
   where id = p_conversation_id
   for update;

  if not found or v_conv.auditor_id is distinct from auth.uid() then
    raise exception 'Conversation not found or not yours';
  end if;
  if v_conv.state <> 'chat' then
    raise exception 'This conversation has ended; it can no longer be changed';
  end if;

  update public.conversations
     set chat_events = coalesce(chat_events, '[]'::jsonb) || jsonb_build_array(p_event),
         state       = coalesce(p_state, state),
         updated_at  = now()
   where id = p_conversation_id;
end;
$$;

revoke execute on function public.append_chat_event(uuid, jsonb, text) from public, anon;
grant execute on function public.append_chat_event(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) complete_conversation: audit answers + complete state in one write
-- ---------------------------------------------------------------------------
create or replace function public.complete_conversation(
  p_conversation_id uuid,
  p_audit           jsonb,
  p_end_timestamp   bigint default null
) returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.conversations;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_conv
    from public.conversations
   where id = p_conversation_id
   for update;

  if not found or v_conv.auditor_id is distinct from auth.uid() then
    raise exception 'Conversation not found or not yours';
  end if;

  -- A retry after a lost response: already complete, so return it unchanged
  -- (never overwrite answers that were saved).
  if v_conv.state = 'complete' then
    return v_conv;
  end if;

  -- 'audit' plus the retired audit_* sub-states (older data).
  if v_conv.state not in ('audit', 'audit_likertresponse', 'audit_highlight', 'audit_textresponse') then
    raise exception 'End the conversation before submitting the audit';
  end if;

  update public.conversations
     set audit         = coalesce(audit, '{}'::jsonb) || coalesce(p_audit, '{}'::jsonb),
         end_timestamp = coalesce(p_end_timestamp, (extract(epoch from now()) * 1000)::bigint),
         state         = 'complete',
         updated_at    = now()
   where id = p_conversation_id
  returning * into v_conv;

  return v_conv;
end;
$$;

revoke execute on function public.complete_conversation(uuid, jsonb, bigint) from public, anon;
grant execute on function public.complete_conversation(uuid, jsonb, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) auditor_sessions: auditors change only consent / launch metadata, and only
--    while the session is in progress. Progress and status move through
--    attach_conversation_to_session / complete_session_conversation.
-- ---------------------------------------------------------------------------
drop policy if exists sessions_auditor_all    on public.auditor_sessions;
drop policy if exists sessions_auditor_select on public.auditor_sessions;
drop policy if exists sessions_auditor_insert on public.auditor_sessions;
drop policy if exists sessions_auditor_update on public.auditor_sessions;

create policy sessions_auditor_select on public.auditor_sessions
  for select using (auditor_id = auth.uid());

create policy sessions_auditor_insert on public.auditor_sessions
  for insert with check (
    auditor_id = auth.uid()
    and public.is_study_member(study_id, auth.uid())
    and status = 'in_progress'
    and completed_conversations = 0
    and conversation_ids = '{}'
  );

create policy sessions_auditor_update on public.auditor_sessions
  for update using (auditor_id = auth.uid() and status = 'in_progress')
  with check (auditor_id = auth.uid() and status = 'in_progress');

-- Column-level: of the session row, an auditor may only edit these two.
revoke update on public.auditor_sessions from anon, authenticated;
grant update (consent, launch_metadata) on public.auditor_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- 6) message_reactions: insert-only, into the caller's own open conversation
-- ---------------------------------------------------------------------------
-- Like conversations and sessions, a reaction belongs to the caller by default.
alter table public.message_reactions alter column auditor_id set default auth.uid();

drop policy if exists reactions_auditor_all    on public.message_reactions;
drop policy if exists reactions_auditor_select on public.message_reactions;
drop policy if exists reactions_auditor_insert on public.message_reactions;

create policy reactions_auditor_select on public.message_reactions
  for select using (auditor_id = auth.uid());

create policy reactions_auditor_insert on public.message_reactions
  for insert with check (
    auditor_id = auth.uid()
    and exists (
      select 1 from public.conversations c
       where c.id = conversation_id
         and c.auditor_id = auth.uid()
         and c.state = 'chat'
    )
  );
