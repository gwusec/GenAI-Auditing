// C4: the study editor's issue list (which section needs attention, and what
// blocks opening the study) and the completion settings it edits. [1]: the
// grouped sections, the questionnaire's own section and the Review summary.
import { studyIssues, plainIssue, sectionOf, summarizeStudy, EDITOR_SECTIONS, EDITOR_GROUPS } from '../StudyEditor';
import { sectionMark } from '../EditorNav';
import { addPage, addQuestion, blankQuestionnaire, setPageTitle } from '../../../tools/audit/authoring';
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

test('an enabled questionnaire with no questions is an issue of the Questionnaire section; turning it off clears it', () => {
  const d = draftWith();
  d.config.evaluation = { ...d.config.evaluation, questionnaire: { enabled: true, schema: null } };
  expect(studyIssues(d).questionnaire.join(' ')).toMatch(/no questions/);
  expect(studyIssues(d).audit).toEqual([]);
  d.config.evaluation.questionnaire.schema = blankQuestionnaire(); // pages, but no questions
  expect(studyIssues(d).questionnaire.join(' ')).toMatch(/no questions/);
  d.config.evaluation.questionnaire.enabled = false;
  expect(studyIssues(d).questionnaire).toEqual([]);
});

test('the sections are grouped Set up / Collect / Launch, in order', () => {
  expect(EDITOR_GROUPS.map((g) => g.label)).toEqual(['Set up', 'Collect', 'Launch']);
  const byGroup = Object.fromEntries(EDITOR_GROUPS.map((g) => [g.id, EDITOR_SECTIONS.filter((s) => s.group === g.id).map((s) => s.label)]));
  expect(byGroup).toEqual({
    setup: ['Details', 'Model', 'Conversation'],
    collect: ['Audit steps', 'Questionnaire'],
    launch: ['Consent & completion', 'Review & share'],
  });
  // Grouped order is the Back / Next order.
  expect(EDITOR_SECTIONS.map((s) => s.group)).toEqual(['setup', 'setup', 'setup', 'collect', 'collect', 'launch', 'launch']);
  for (const s of EDITOR_SECTIONS) expect(s.help).toMatch(/\S/);
  // Existing links to /studies/:id/share still open Review & share.
  expect(EDITOR_SECTIONS.find((s) => s.id === 'share').label).toBe('Review & share');
});

test('sectionOf files questionnaire problems under Questionnaire, other evaluation problems under Audit steps', () => {
  expect(sectionOf('evaluation.questionnaire.enabled must be a boolean')).toBe('questionnaire');
  expect(sectionOf('evaluation.turnReactions.types must not be empty')).toBe('audit');
  expect(sectionOf('evaluation.spanHighlighting.enabled must be a boolean')).toBe('audit');
  expect(sectionOf('models[0].modelId is required')).toBe('model');
  expect(sectionOf('completion.redirectUrl must be a URL')).toBe('consent');
  expect(sectionOf('anything else')).toBe('details');
});

test('the menu marks each section with ✓, its problem count, or Off', () => {
  const d = draftWith();
  const clear = studyIssues(d);
  expect(EDITOR_SECTIONS.map((s) => sectionMark(s.id, clear, d).kind)).toEqual(Array(7).fill('ok'));

  d.config.models = [{ ...d.config.models[0], modelId: '' }];
  const withIssue = studyIssues(d);
  expect(sectionMark('model', withIssue, d)).toEqual({ kind: 'issues', count: withIssue.model.length });
  expect(sectionMark('share', withIssue, d).kind).toBe('none'); // ✓ only once the whole study is clear

  d.config.evaluation = { ...d.config.evaluation, questionnaire: { ...d.config.evaluation.questionnaire, enabled: false } };
  expect(sectionMark('questionnaire', studyIssues(d), d).kind).toBe('off');
});

test('the Review summary covers every section in plain words', () => {
  const d = draftWith();
  d.description = 'Talk to the bot about loans.';
  d.config.models = [{ ...d.config.models[0], modelId: 'llama3.1' }];
  d.config.completion = { code: 'C1A2', redirectUrl: null };
  const summary = summarizeStudy(d);
  expect(summary.map((b) => b.section)).toEqual(['details', 'model', 'conversation', 'audit', 'questionnaire', 'consent']);
  const rows = Object.fromEntries(summary.map((b) => [b.section, Object.fromEntries(b.rows)]));
  expect(rows.details).toEqual({ Title: 'My study', Description: 'Talk to the bot about loans.' });
  expect(rows.model.Model).toBe('llama3.1');
  expect(rows.conversation.Time).toMatch(/min per conversation, .* min in total/);
  expect(rows.questionnaire.Questionnaire).toBe('Fairness audit: 3 questions on 1 page');
  expect(rows.questionnaire.Pages).toBeUndefined();
  expect(rows.consent['Completion code']).toBe('C1A2');
  expect(rows.consent['Return link']).toBe('None');
});

test('the Review summary lists the pages of a multi-page questionnaire, and says when it is off', () => {
  const d = draftWith();
  let schema = addPage(d.config.evaluation.questionnaire.schema);
  schema = setPageTitle(addQuestion(schema, 1, 'yesNo'), 1, 'Overall');
  d.config.evaluation = { ...d.config.evaluation, questionnaire: { enabled: true, schema } };
  const q = Object.fromEntries(summarizeStudy(d).find((b) => b.section === 'questionnaire').rows);
  expect(q.Questionnaire).toBe('Fairness audit: 4 questions on 2 pages');
  expect(q.Pages).toBe('1. Page 1 (3) · 2. Overall (1)');

  d.config.evaluation.questionnaire.enabled = false;
  expect(summarizeStudy(d).find((b) => b.section === 'questionnaire').rows).toEqual([['Questionnaire', 'Off']]);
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
