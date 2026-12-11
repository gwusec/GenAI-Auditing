// C4: the study editor's issue list (which section needs attention, and what
// blocks opening the study) and the completion settings it edits.
import { studyIssues, plainIssue, EDITOR_SECTIONS } from '../StudyEditor';
import { createDefaultStudyConfig, validateStudyConfig, deriveRuntimeConfig } from '../../../tools/studyConfig';
import { getTemplate } from '../../../tools/templates';

const draftWith = (patch = {}, title = 'My study') => {
  const config = createDefaultStudyConfig();
  config.evaluation.questionnaire.schema = getTemplate('fairness');
  return { title, description: '', config: { ...config, ...patch } };
};

test('a complete study has no issues', () => {
  const issues = studyIssues(draftWith());
  expect(Object.keys(issues)).toEqual(EDITOR_SECTIONS.map((s) => s.id));
  expect(Object.values(issues).flat()).toEqual([]);
});

test('issues are filed under the section that can fix them', () => {
  const d = draftWith({}, '   ');
  d.config.models = [{ ...d.config.models[0], modelId: '' }];
  d.config.limits = { ...d.config.limits, conversationsPerAuditor: 0 };
  d.config.completion = { code: null, redirectUrl: 'not a link' };
  const issues = studyIssues(d);
  expect(issues.details.join(' ')).toMatch(/title/);
  expect(issues.model.length).toBeGreaterThan(0);
  expect(issues.conversation.length).toBeGreaterThan(0);
  expect(issues.consent.join(' ')).toMatch(/return link/);
  expect(issues.share).toEqual([]);
});

test('an enabled questionnaire with no questions is an issue; turning it off clears it', () => {
  const d = draftWith();
  d.config.evaluation = { ...d.config.evaluation, questionnaire: { enabled: true, schema: null } };
  expect(studyIssues(d).audit.join(' ')).toMatch(/no questions/);
  d.config.evaluation.questionnaire.enabled = false;
  expect(studyIssues(d).audit).toEqual([]);
});

test('completion settings validate and reach the runtime config', () => {
  const cfg = { ...createDefaultStudyConfig(), completion: { code: ' C1A2 ', redirectUrl: 'https://app.prolific.com/submissions/complete?cc=C1A2' } };
  expect(validateStudyConfig(cfg).valid).toBe(true);
  expect(deriveRuntimeConfig(cfg).completion).toEqual({ code: 'C1A2', redirectUrl: 'https://app.prolific.com/submissions/complete?cc=C1A2' });
  expect(validateStudyConfig({ ...cfg, completion: { redirectUrl: 'javascript:alert(1)' } }).valid).toBe(false);
  expect(deriveRuntimeConfig(createDefaultStudyConfig()).completion).toEqual({ code: null, redirectUrl: null });
});

test('issues use the words of the form, not config paths', () => {
  expect(plainIssue('models[0].modelId is required')).toBe('Choose the model auditors will talk to.');
  expect(plainIssue('models[0].baseUrl (endpoint) is required for vLLM')).toBe('Choose the vLLM server.');
  expect(plainIssue('limits.overallSeconds must be >= limits.perConversationSeconds')).toMatch(/can't be less/);
  expect(plainIssue('limits.overallSeconds must be a positive number')).toBe('Total minutes must be more than 0.');
  expect(plainIssue('something new')).toBe('something new');
  const all = Object.values(studyIssues(draftWith({ limits: { ...createDefaultStudyConfig().limits, perConversationSeconds: 0 } }))).flat();
  expect(all.join(' ')).not.toMatch(/limits\./);
});

test("with the relay's settings, a server it doesn't allow or a missing API key blocks opening", () => {
  const relayConfig = { ollamaServers: ['http://127.0.0.1:11500'], vllmServers: [], providers: { openai: { keyConfigured: false } } };
  const d = draftWith();
  d.config.models = [{ ...d.config.models[0], provider: 'ollama', baseUrl: 'http://host.docker.internal:11434' }];
  expect(studyIssues(d, relayConfig).model.join(' ')).toMatch(/doesn't allow the Ollama server http:\/\/host\.docker\.internal:11434/);
  expect(studyIssues(d).model).toEqual([]); // relay settings not loaded: no guess

  d.config.models = [{ ...d.config.models[0], baseUrl: 'http://127.0.0.1:11500/' }];
  expect(studyIssues(d, relayConfig).model).toEqual([]);

  d.config.models = [{ ...d.config.models[0], provider: 'openai', baseUrl: 'https://api.openai.com/v1', modelId: 'gpt-4o-mini' }];
  expect(studyIssues(d, relayConfig).model.join(' ')).toMatch(/no OpenAI API key/);
});
