-- ===========================================================================
-- 0007 — research data: explicit previews, saved study settings, no duplicate events
--
-- Apply AFTER 0001–0006. Idempotent: safe to run more than once. The app also
-- runs without it (it then guesses previews as before and keeps no settings).
--
--   * auditor_sessions.is_preview: an investigator trying their own study says so,
--     instead of the data page guessing from the user id. Existing rows stay null.
--   * study_config_versions: a copy of the study's settings for every config_hash
--     data may have been collected under. Added to, never changed.
--   * append_chat_event: an event that is already saved (same id) is not added
--     again, so a retry after a lost response can't store it twice.
-- ===========================================================================

alter table public.auditor_sessions add column if not exists is_preview boolean;

create table if not exists public.study_config_versions (
  study_id    uuid not null references public.studies(id) on delete cascade,
  config_hash text not null,
  config      jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (study_id, config_hash)
);

alter table public.study_config_versions enable row level security;

-- Investigators only: the settings hold the system prompt and completion code.
drop policy if exists config_versions_investigator_select on public.study_config_versions;
create policy config_versions_investigator_select on public.study_config_versions
  for select using (public.is_study_investigator(study_id, auth.uid()));

-- No update or delete policy: a saved copy stays as it was.
drop policy if exists config_versions_investigator_insert on public.study_config_versions;
create policy config_versions_investigator_insert on public.study_config_versions
  for insert with check (public.is_study_investigator(study_id, auth.uid()));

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
  -- Already saved: the caller never got the first answer. Checked before the state,
  -- because the event may be the one that ended the chat.
  if p_event ->> 'id' is not null and exists (
    select 1 from jsonb_array_elements(coalesce(v_conv.chat_events, '[]'::jsonb)) e
     where e ->> 'id' = p_event ->> 'id'
  ) then
    return;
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
