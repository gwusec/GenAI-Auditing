// The study-config hash: a short, deterministic fingerprint that changes with
// every config edit and ignores key order.

import { stableStringify, studyConfigHash } from '../studyConfig/configHash';
import { createDefaultStudyConfig, deriveRuntimeConfig, buildConversationProvenance } from '../studyConfig';

test('stableStringify sorts keys at every level and keeps array order', () => {
  expect(stableStringify({ b: 1, a: { d: [3, 1], c: null } })).toBe('{"a":{"c":null,"d":[3,1]},"b":1}');
  expect(stableStringify({ a: undefined, b: 2 })).toBe('{"b":2}');
});

test('the hash ignores key order and changes when the content does', () => {
  const a = studyConfigHash({ x: 1, y: { z: 'q' } });
  expect(a).toMatch(/^[0-9a-f]{14}$/);
  expect(studyConfigHash({ y: { z: 'q' }, x: 1 })).toBe(a);
  expect(studyConfigHash({ x: 2, y: { z: 'q' } })).not.toBe(a);
});

test('the runtime config and conversation provenance carry the hash of the completed config', () => {
  const config = createDefaultStudyConfig();
  const runtime = deriveRuntimeConfig(config);
  expect(runtime.configHash).toMatch(/^[0-9a-f]{14}$/);
  expect(deriveRuntimeConfig(JSON.parse(JSON.stringify(config))).configHash).toBe(runtime.configHash);

  const edited = { ...config, limits: { ...config.limits, overallSeconds: config.limits.overallSeconds + 60 } };
  expect(deriveRuntimeConfig(edited).configHash).not.toBe(runtime.configHash);
  expect(buildConversationProvenance(runtime).configHash).toBe(runtime.configHash);
});
