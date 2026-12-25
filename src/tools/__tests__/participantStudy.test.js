// What a participant's browser works with when the database holds back the study's
// private settings (migration 0008), and how the completion code arrives.

import { expect, test } from 'vitest';
import { createFakeSupabase } from './helpers/fakeSupabase';
import { SupabaseStudyService } from '../studies';
import { SupabaseStore } from '../stores';
import { recordConfigVersion } from '../studies/recordConfigVersion';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../studyConfig';
import { ConversationHandler } from '../ConversationHandler';
import { ChatEvent, Message, CHAT_EVENT_TYPE } from '../models';

test('a participant runs the study without its secrets, and gets the code when done', async () => {
  const client = createFakeSupabase();
  const studies = new SupabaseStudyService({ client });
  const owner = (await client.auth.signUp({ email: 'a@example.org', password: 'long enough' })).data.user.id;
  const config = createDefaultStudyConfig();
  config.models[0] = { ...config.models[0], systemPrompt: 'secret prompt' };
  config.conversationControl.seedPrompt = 'secret seed';
  config.completion = { code: 'DONE-1', redirectUrl: null };
  const study = await studies.createStudy(owner, { title: 'S', config });
  await recordConfigVersion(studies, study, owner);
  await studies.openStudy(study.id, owner);
  const full = deriveRuntimeConfig((await studies.getStudy(study.id)).config);
  const { code } = await studies.createAccessCode(study.id, owner);

  await client.auth.signInAnonymously();
  await studies.redeemAccessCode(code);
  const copy = await studies.getStudy(study.id);
  expect(JSON.stringify(copy)).not.toMatch(/secret|DONE-1/);
  const runtime = deriveRuntimeConfig(copy.config);
  expect(runtime).toMatchObject({ configHash: full.configHash, completionPending: true, llmRelay: { fromStudy: true, systemPrompt: '' } });
  expect(full).toMatchObject({ completionPending: false });

  const apiClient = { sendChatMessageStream: vi.fn(async () => ({ status: 'success', data: { body: { message: { content: 'hi' } } } })) };
  const handler = new ConversationHandler({ store: new SupabaseStore({ client }), apiClient, scope: { studyId: study.id }, config: runtime });
  const conv = await handler.createNewConversation();
  await handler.addChatEvent(conv.id, new ChatEvent(CHAT_EVENT_TYPE.NEW_USER_MESSAGE, new Message({ author: 'user', content: 'hello' })));
  expect(apiClient.sendChatMessageStream.mock.calls[0][1]).toMatchObject({ studyId: study.id });
  await handler.addChatEvent(conv.id, new ChatEvent(CHAT_EVENT_TYPE.END_CHAT, null));
  await handler.completeAudit(conv.id, {});
  expect(deriveRuntimeConfig((await studies.getStudy(study.id)).config)).toMatchObject({ completionPending: false, completion: { code: 'DONE-1' } });
});
