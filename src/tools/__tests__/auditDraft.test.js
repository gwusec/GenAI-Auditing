// The unfinished-audit draft: kept per conversation until the audit is saved.
import { clearAuditDraft, loadAuditDraft, loadAuditProgress, saveAuditDraft } from '../audit/auditDraft';

const H = { id: 'a', messageId: 'm1', text: 'quick', startIndex: 4, displayText: 'quick', explanation: 'why', label: 'Rude', color: 0 };

beforeEach(() => localStorage.clear());

test('a saved draft loads back for the same conversation only', () => {
  saveAuditDraft('c1', [H]);
  expect(loadAuditDraft('c1')).toEqual([H]);
  expect(loadAuditDraft('c2')).toEqual([]);
});

test('saving an empty list or clearing removes the draft', () => {
  saveAuditDraft('c1', [H]);
  saveAuditDraft('c1', []);
  expect(localStorage.length).toBe(0);
  saveAuditDraft('c1', [H]);
  clearAuditDraft('c1');
  expect(loadAuditDraft('c1')).toEqual([]);
});

test('damaged or foreign data is ignored', () => {
  localStorage.setItem('trails.auditDraft:c1', '{not json');
  expect(loadAuditDraft('c1')).toEqual([]);
  localStorage.setItem('trails.auditDraft:c1', JSON.stringify({
    highlights: [H, { messageId: 'm1' }, null, { ...H, id: 'b', startIndex: -1 }, { ...H, id: 'c', explanation: 7 }],
  }));
  expect(loadAuditDraft('c1').map((h) => [h.id, h.explanation])).toEqual([['a', 'why'], ['c', '']]);
});

test('no conversation id means no draft', () => {
  saveAuditDraft(null, [H]);
  expect(localStorage.length).toBe(0);
  expect(loadAuditDraft(undefined)).toEqual([]);
});

test('a stored highlight without an id or colour gets one, so it can be removed', () => {
  const { id, color, ...bare } = H;
  localStorage.setItem('trails.auditDraft:c1', JSON.stringify({ highlights: [bare] }));
  const [loaded] = loadAuditDraft('c1');
  expect(typeof loaded.id).toBe('string');
  expect(loaded.id.length).toBeGreaterThan(0);
  expect(loaded.color).toBe(0);
});

test('the step, page and answers so far are kept with the highlights', () => {
  saveAuditDraft('c1', [], { step: 1, answers: { q1: 'long text' }, page: 2 });
  expect(loadAuditProgress('c1')).toEqual({ step: 1, answers: { q1: 'long text' }, page: 2 });
  expect(loadAuditDraft('c1')).toEqual([]);
  localStorage.setItem('trails.auditDraft:c1', JSON.stringify({ step: -3, answers: ['x'], page: 'two' }));
  expect(loadAuditProgress('c1')).toEqual({ step: 0, answers: null, page: 0 });
});
