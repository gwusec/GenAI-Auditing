// Import-smoke test for the Feature 0 UI. Importing each component validates it
// transpiles and its import graph (shadcn/ui primitives, icons, context, seams)
// resolves — the same class of error a production build would surface.

import Feature0Context, { Feature0Provider, useFeature0 } from '../Feature0Context';
import { createDemoStudyConfig, PROVIDER_META } from '../../tools/studyConfig';
import { DEMO_WEBLLM_MODEL } from '../../tools/studyConfig/demo';
import InvestigatorAuth from '../InvestigatorAuth';
import AuditorJoin from '../AuditorJoin';
import StudyDashboard from '../StudyDashboard';
import StudyEditor from '../editor/StudyEditor';
import { ModelSection, ConversationSection, AuditToggles, ConsentSection } from '../editor/StudyConfigSections';
import Feature0Gate from '../Feature0Gate';
import ConsentGate from '../ConsentGate';
import StudyData from '../StudyData';
import { resolveStudyRuntimeConfig } from '../Feature0Shell';

test('Feature 0 context module exports provider and hook', () => {
  expect(Feature0Context).toBeTruthy();
  expect(typeof Feature0Provider).toBe('function');
  expect(typeof useFeature0).toBe('function');
});

test('the public demo runs a valid study config with a SurveyJS questionnaire', () => {
  const demo = resolveStudyRuntimeConfig({ base: {}, studyConfig: createDemoStudyConfig(), previewMode: false });
  expect(demo.__configError).toBeUndefined();
  expect(demo.conversationsPerAuditor).toBe(1);
  expect(demo.evaluation.questionnaire.enabled).toBe(true);
  expect(demo.evaluation.questionnaire.schema.pages.length).toBeGreaterThan(0);
  expect(demo.guidance.principles.length).toBeGreaterThan(0);
});

test("the demo uses one of the relay's allowed Ollama servers", () => {
  const def = PROVIDER_META.ollama.defaultBaseUrl;
  expect(createDemoStudyConfig({ ollamaServers: [def] }).models[0]).toMatchObject({ provider: 'ollama', baseUrl: def });
  expect(createDemoStudyConfig({ ollamaServers: ['http://ollama:11434'] }).models[0])
    .toMatchObject({ provider: 'ollama', baseUrl: 'http://ollama:11434' });
});

test('with no Ollama server it can use, the demo runs a small model in the browser', () => {
  for (const relay of [undefined, {}, { ollamaServers: [] }]) {
    const studyConfig = createDemoStudyConfig(relay);
    expect(studyConfig.models[0]).toMatchObject({ provider: 'webllm', modelId: DEMO_WEBLLM_MODEL });
    const demo = resolveStudyRuntimeConfig({ base: {}, studyConfig, previewMode: false });
    expect(demo.__configError).toBeUndefined();
    expect(demo.llmRelay).toMatchObject({ backend: 'webllm', webllmModel: DEMO_WEBLLM_MODEL });
  }
});

test('Feature 0 UI components import and are React components', () => {
  for (const C of [InvestigatorAuth, AuditorJoin, StudyDashboard, StudyEditor, ModelSection, ConversationSection, AuditToggles, ConsentSection, Feature0Gate, ConsentGate, StudyData]) {
    expect(typeof C).toBe('function');
  }
});

test('invalid study configs are lenient only for investigator preview', () => {
  const invalid = { models: [{ provider: 'ollama', modelId: '', baseUrl: '' }] };
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const auditor = resolveStudyRuntimeConfig({ base: { studyId: 's1' }, studyConfig: invalid, previewMode: false });
  expect(auditor.__configError).toBe(true);
  const preview = resolveStudyRuntimeConfig({ base: { studyId: 's1' }, studyConfig: invalid, previewMode: true });
  expect(preview.__configError).toBeUndefined();
  expect(preview.evaluation).toBeTruthy();
  error.mockRestore();
  warn.mockRestore();
});
