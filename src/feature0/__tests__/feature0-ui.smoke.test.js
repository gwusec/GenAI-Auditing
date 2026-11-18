// Import-smoke test for the Feature 0 UI. Importing each component validates it
// transpiles and its import graph (shadcn/ui primitives, icons, context, seams)
// resolves — the same class of error a production build would surface.

import Feature0Context, { Feature0Provider, useFeature0 } from '../Feature0Context';
import { createDemoStudyConfig } from '../../tools/studyConfig';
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
  const def = createDemoStudyConfig().models[0].baseUrl;
  expect(createDemoStudyConfig({ ollamaServers: [def] }).models[0].baseUrl).toBe(def);
  expect(createDemoStudyConfig({ ollamaServers: ['http://ollama:11434'] }).models[0].baseUrl).toBe('http://ollama:11434');
  expect(createDemoStudyConfig({ ollamaServers: [] }).models[0].baseUrl).toBe(def);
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
