-- ===========================================================================
-- 0008 — study access: what participants can see and change
--
-- Apply AFTER 0001–0007, and only once the app version that came with this file
-- is running: older versions read the study's settings directly, which this stops.
-- Set SUPABASE_SERVICE_ROLE_KEY on the relay first (docs/deploy-supabase.md);
-- without it, participants' chats are refused rather than run without the study's
-- instructions. Idempotent: safe to run more than once.
--
--   * studies: only investigators read the row. Participants get
--     get_participant_study(): no system prompt, seed prompt or model address, and
--     the completion code only once they have completed a conversation.
--   * Closing a study stops new conversations and new messages in open ones.
--   * conversations: participants add events; they can't rewrite saved ones.
--   * redeem_access_code: joining again with the same account doesn't use up a use.
-- ===========================================================================

drop policy if exists studies_member_select       on public.studies;
drop policy if exists studies_investigator_select on public.studies;
create policy studies_investigator_select on public.studies
  for select using (public.is_study_investigator(id, auth.uid()));

-- Investigators can always try their own study; participants only while it's open.
create or replace function public.study_accepts_chat(p_study uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_study_investigator(p_study, p_user)
      or exists (select 1 from public.studies s where s.id = p_study and s.status = 'open');
$$;

create or replace function public.get_participant_study(p_study_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_study  public.studies;
  v_config jsonb;
  v_hash   text;
begin
  if auth.uid() is null or not public.is_study_member(p_study_id, auth.uid()) then
    return null;
  end if;
  select * into v_study from public.studies where id = p_study_id;
  v_config := v_study.config;

  -- Which settings the data was collected under. The study editor saves a copy
  -- under the app's own hash; settings saved before it did get one here.
  select config_hash into v_hash
    from public.study_config_versions
   where study_id = p_study_id and config = v_config
   order by created_at desc limit 1;
  if v_hash is null then
    v_hash := 'md5-' || md5(v_config::text);
    insert into public.study_config_versions (study_id, config_hash, config)
    values (p_study_id, v_hash, v_config)
    on conflict (study_id, config_hash) do nothing;
  end if;

  -- A model that runs in the participant's browser needs its instructions there;
  -- for every other model the relay adds them.
  if v_config #>> '{models,0,provider}' is distinct from 'webllm' then
    if jsonb_typeof(v_config -> 'models') = 'array' then
      v_config := jsonb_set(v_config, '{models}', (
        select coalesce(jsonb_agg(m - 'systemPrompt' - 'baseUrl'), '[]'::jsonb)
          from jsonb_array_elements(v_config -> 'models') m));
    end if;
    v_config := v_config #- '{conversationControl,seedPrompt}';
    v_config := v_config || '{"participantCopy": {"relayRunsModel": true}}'::jsonb;
  else
    v_config := v_config || '{"participantCopy": {"relayRunsModel": false}}'::jsonb;
  end if;
  v_config := jsonb_set(v_config, '{participantCopy,configHash}', to_jsonb(v_hash));

  if not exists (
    select 1 from public.conversations c
     where c.study_id = p_study_id and c.auditor_id = auth.uid() and c.state = 'complete'
  ) then
    v_config := v_config - 'completion';
  end if;

  return jsonb_build_object(
    'id', v_study.id, 'title', v_study.title, 'description', v_study.description,
    'status', v_study.status, 'created_at', v_study.created_at, 'config', v_config
  );
end;
$$;

revoke execute on function public.get_participant_study(uuid) from public, anon;
grant execute on function public.get_participant_study(uuid) to authenticated;

-- Participants insert a conversation (with at most its opening message) and then
-- only add to it, through append_chat_event / complete_conversation.
drop policy if exists conversations_auditor_update on public.conversations;
drop policy if exists conversations_auditor_insert on public.conversations;
create policy conversations_auditor_insert on public.conversations
  for insert with check (
    auditor_id = auth.uid()
    and public.is_study_member(study_id, auth.uid())
    and public.study_accepts_chat(study_id, auth.uid())
    and state = 'chat'
    and jsonb_array_length(chat_events) <= 1
  );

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
  -- The researcher closed the study: no new messages. A reply already on its way,
  -- ending the chat and the questionnaire still go through.
  if p_event ->> 'type' in ('new_user_message', 'edit_message', 'restart_chat')
     and not public.study_accepts_chat(v_conv.study_id, auth.uid()) then
    raise exception 'This study is closed, so no more messages can be sent';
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

create or replace function public.redeem_access_code(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_code   public.access_codes;
  v_status text;
  v_uid    uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_code
    from public.access_codes
   where code = upper(p_code)
   for update;

  if not found then
    raise exception 'Invalid access code';
  end if;
  -- Already joined with this account: let them back in without using up the code.
  if exists (
    select 1 from public.study_members m
     where m.study_id = v_code.study_id and m.user_id = v_uid and m.role = 'auditor'
  ) and exists (
    select 1 from public.studies s where s.id = v_code.study_id and s.status = 'open'
  ) then
    return v_code.study_id;
  end if;
  if v_code.expires_at is not null and now() > v_code.expires_at then
    raise exception 'This access code has expired';
  end if;
  if v_code.max_uses is not null and v_code.uses >= v_code.max_uses then
    raise exception 'This access code has reached its use limit';
  end if;

  select s.status into v_status from public.studies s where s.id = v_code.study_id;
  if v_status is distinct from 'open' then
    raise exception 'This study is not currently open to auditors';
  end if;

  update public.access_codes set uses = uses + 1 where id = v_code.id;

  insert into public.study_members (study_id, user_id, role)
  values (v_code.study_id, v_uid, 'auditor')
  on conflict (study_id, user_id, role) do nothing;

  return v_code.study_id;
end;
$$;

grant execute on function public.redeem_access_code(text) to anon, authenticated;
