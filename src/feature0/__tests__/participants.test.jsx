// Who a session belongs to: each person who joins is a separate participant, and
// an investigator trying their own study is marked as a preview.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { Feature0Provider, useFeature0 } from '../Feature0Context';
import { previewTest } from '../useStudyData';
import { LayAuditProvider } from '../../backend/LayAuditContext';
import { MockAuthProvider } from '../../tools/auth';
import { MockStudyService } from '../../tools/studies';
import { MockSessionService } from '../../tools/sessions';
import { createDefaultStudyConfig } from '../../tools/studyConfig';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let backend;
let study;
let code;
let root;
let ctx;

function Probe() {
  ctx = useFeature0();
  return null;
}

async function open() {
  root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(
      <LayAuditProvider config={{ backend: 'local' }} backend={backend}>
        <Feature0Provider><Probe /></Feature0Provider>
      </LayAuditProvider>,
    );
  });
}

beforeEach(async () => {
  localStorage.clear();
  backend = {
    kind: 'local',
    auth: new MockAuthProvider(),
    studies: new MockStudyService(),
    sessions: new MockSessionService(),
    conversations: null,
    relay: {},
  };
  study = await backend.studies.createStudy('owner', { title: 'Study', config: createDefaultStudyConfig() });
  await backend.studies.updateStudy(study.id, 'owner', { status: 'open' });
  code = (await backend.studies.createAccessCode(study.id, 'owner', { maxUses: 10 })).code;
});
afterEach(async () => { await act(async () => root?.unmount()); root = null; });

const join = (value = code) => act(async () => { await ctx.joinWithCode(value); });

describe('participants', () => {
  test('people taking turns on one computer are different participants', async () => {
    await open();
    const ids = [];
    await join(); ids.push(ctx.user.id);
    await act(async () => { ctx.exitStudy(); });
    await join(); ids.push(ctx.user.id);
    // Joining again without pressing Exit first.
    await join(); ids.push(ctx.user.id);
    expect(new Set(ids).size).toBe(3);
    const sessions = await backend.sessions.listSessionsForStudy(study.id);
    expect(new Set(sessions.map((s) => s.auditorId)).size).toBe(3);
  });

  test('a mistyped code does not use up an account', async () => {
    await open();
    let failed = null;
    await act(async () => { await ctx.joinWithCode('WRONG-1').catch((e) => { failed = e; }); });
    expect(failed).toBeTruthy();
    const first = backend.auth.getCurrentUser().id;
    await join();
    expect(ctx.user.id).toBe(first);
  });

  test('only the investigator\'s Preview button marks a session as a preview', async () => {
    await backend.auth.signUp({ email: 'a@example.org', password: 'correct horse' });
    await open();
    await join();
    expect(ctx.session.preview).toBe(false);
    await act(async () => { await ctx.previewStudy(study); });
    expect(ctx.session.preview).toBe(true);
    await act(async () => { ctx.exitStudy(); });
    expect(backend.auth.getCurrentUser()).toBeTruthy();
  });
});

test('sessions saved before previews were marked fall back to who ran them', () => {
  const isPreview = previewTest(
    [{ id: 's1', auditorId: 'owner', preview: null }, { id: 's2', auditorId: 'p1', preview: null }, { id: 's3', auditorId: 'owner', preview: false }],
    new Set(['owner']),
  );
  expect(isPreview({ sessionId: 's1', userId: 'owner' })).toBe(true);
  expect(isPreview({ sessionId: 's2', userId: 'p1' })).toBe(false);
  expect(isPreview({ sessionId: 's3', userId: 'owner' })).toBe(false);
});
