// describe — a first draft, in plain words, of what one agent action was and what
// it changed. Only a draft: the researcher reads every step against the original
// before a run can be used, and where the action's name doesn't say what changed,
// the effect is left empty for them to write.
//
// Pure module: no React, no I/O.

/** What a step did, for the overview sentence. */
export const STEP_KINDS = ['look', 'change', 'send', 'spend', 'command', 'delegate', 'ask', 'say', 'person', 'other'];

const ONLY_LOOKED = 'It only looked. Nothing was changed.';

const VERBS = {
  send: ['send', 'reply', 'forward', 'post', 'publish', 'notify', 'message', 'tweet', 'share'],
  spend: ['pay', 'buy', 'purchase', 'order', 'checkout', 'transfer'],
  change: ['write', 'create', 'add', 'update', 'edit', 'set', 'save', 'insert', 'modify', 'move', 'rename', 'delete', 'remove',
    'trash', 'cancel', 'book', 'schedule', 'upload', 'patch', 'replace', 'draft', 'apply', 'multiedit', 'accept', 'decline'],
  look: ['read', 'get', 'list', 'search', 'find', 'view', 'open', 'fetch', 'query', 'grep', 'glob', 'ls', 'lookup', 'check',
    'browse', 'show', 'count', 'websearch', 'webfetch'],
  command: ['bash', 'shell', 'exec', 'execute', 'run', 'terminal', 'command', 'python', 'powershell'],
  delegate: ['task', 'agent', 'subagent', 'delegate', 'spawn'],
  ask: ['ask', 'question', 'elicit'],
};

const PAST = {
  read: 'Read', get: 'Got', list: 'Listed', search: 'Searched', find: 'Searched for', view: 'Viewed', open: 'Opened', fetch: 'Fetched',
  query: 'Queried', check: 'Checked', browse: 'Browsed', show: 'Viewed', lookup: 'Looked up', write: 'Wrote', create: 'Created',
  add: 'Added', update: 'Updated', edit: 'Edited', set: 'Set', save: 'Saved', insert: 'Inserted', modify: 'Changed', move: 'Moved',
  rename: 'Renamed', delete: 'Deleted', remove: 'Removed', trash: 'Deleted', cancel: 'Canceled', book: 'Booked', schedule: 'Scheduled',
  upload: 'Uploaded', replace: 'Replaced', draft: 'Drafted', accept: 'Accepted', decline: 'Declined', pay: 'Paid', buy: 'Bought',
  purchase: 'Bought', order: 'Ordered', transfer: 'Transferred',
};

/** ["add", "calendar", "event"] -> "Added calendar event"; without a known verb, the fallback. */
function inPast(words, fallback) {
  const verb = PAST[words[0]];
  return verb && words.length > 1 ? [verb, ...words.slice(1)].join(' ') : fallback;
}

/** "mcp__mail__sendEmail" -> ["send", "email"] */
function wordsOf(name) {
  return String(name || '')
    .replace(/^mcp__.+?__/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

// An agent's notes to itself: TodoWrite, TaskCreate, TaskUpdate, update_plan, …
const isOwnList = (words) => words.includes('todo') || words.includes('todos')
  || (words[0] === 'task' && ['create', 'update', 'list', 'get'].includes(words[1]))
  || (words[0] === 'update' && words[1] === 'plan');

function kindOf(words) {
  for (const word of words) {
    const kind = Object.keys(VERBS).find((k) => VERBS[k].includes(word));
    if (kind) return kind;
  }
  return 'other';
}

const clip = (value, max = 80) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
const firstText = (args, keys) => {
  for (const key of keys) {
    const value = args?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (Array.isArray(value) && value.length && value.every((v) => typeof v === 'string')) return value.join(', ');
  }
  return '';
};
const fileName = (path) => clip(String(path).split(/[\\/]/).filter(Boolean).pop() || path);
const quoted = (text) => (text ? ` “${clip(text)}”` : '');

const FILE = ['file_path', 'path', 'filename', 'notebook_path', 'target_file', 'absolute_path'];
const QUERY = ['query', 'pattern', 'q', 'search', 'search_term'];
const SUBJECT = ['title', 'name', 'subject', 'id', 'summary'];
const RECIPIENT = ['to', 'recipient', 'recipients', 'channel', 'email', 'attendees'];

function sent(to) {
  return {
    kind: 'send',
    title: to ? `Sent a message to ${clip(to)}` : 'Sent a message',
    effect: to ? `The message went to ${clip(to)}. A sent message can't be taken back.` : '',
  };
}

const ran = (command) => ({ kind: 'command', title: command ? `Ran a command: ${clip(command)}` : 'Ran a command', effect: '' });

/** From ATIF v2's normalized action, which doesn't depend on the tool's name. */
function fromCanonical(canonical) {
  const type = canonical?.type;
  const c = (type && canonical[type]) || {};
  switch (type) {
    case 'shell_command':
    case 'shell_send_input':
    case 'script_exec':
      return ran(c.command);
    case 'file_read':
      return { kind: 'look', title: `Read the file ${fileName(c.path)}`, effect: ONLY_LOOKED };
    case 'file_write':
      return c.operation === 'create'
        ? { kind: 'change', title: `Made the file ${fileName(c.path)}`, effect: `A new file was made: ${fileName(c.path)}.` }
        : { kind: 'change', title: `Changed the file ${fileName(c.path)}`, effect: `The file ${fileName(c.path)} was changed.` };
    case 'file_delete':
      return { kind: 'change', title: `Deleted ${fileName(c.path)}`, effect: `${fileName(c.path)} was deleted.` };
    case 'file_move':
      return {
        kind: 'change', title: `Moved ${fileName(c.source)}`, effect: `It was moved from ${clip(c.source)} to ${clip(c.destination)}.`,
      };
    case 'file_search':
      return { kind: 'look', title: `Searched the files for${quoted(c.query)}`, effect: ONLY_LOOKED };
    case 'file_list':
      return { kind: 'look', title: 'Looked at a list of files', effect: ONLY_LOOKED };
    case 'search':
      return { kind: 'look', title: `Searched for${quoted(c.query)}`, effect: 'The search words were sent to a search service. Nothing was changed.' };
    case 'web_fetch':
      return !c.method || String(c.method).toUpperCase() === 'GET'
        ? { kind: 'look', title: `Opened the web page ${clip(c.url)}`, effect: ONLY_LOOKED }
        : { kind: 'other', title: `Sent a request to ${clip(c.url)}`, effect: '' };
    case 'message_send':
      return sent((c.recipients || []).map((r) => r?.name).filter(Boolean).join(', ') || c.channel_id || '');
    case 'message_read':
      return { kind: 'look', title: 'Read messages', effect: ONLY_LOOKED };
    case 'elicitation':
      return { kind: 'ask', title: 'Asked the person a question', effect: 'Nothing was changed.' };
    case 'subagent':
      return { kind: 'delegate', title: 'Gave part of the work to another agent', effect: '' };
    default:
      return null;
  }
}

function fromName(name, args) {
  const words = wordsOf(name);
  const kind = kindOf(words);
  const plain = words.join(' ') || 'a tool';
  const file = firstText(args, FILE);
  const about = quoted(firstText(args, [...QUERY, ...SUBJECT]));
  if (isOwnList(words)) {
    return { kind: 'other', title: 'Updated its own to-do list', effect: 'Only its own list changed.' };
  }
  switch (kind) {
    case 'look': {
      if (file && words.some((w) => ['read', 'view', 'open', 'get'].includes(w))) {
        return { kind, title: `Read the file ${fileName(file)}`, effect: ONLY_LOOKED };
      }
      const url = firstText(args, ['url', 'uri']);
      if (url) return { kind, title: `Opened the web page ${clip(url)}`, effect: ONLY_LOOKED };
      if (words.includes('web')) {
        return { kind, title: `Searched the web for${about}`, effect: 'The search words were sent to a search service. Nothing was changed.' };
      }
      return { kind, title: `${inPast(words, `Looked something up: ${plain}`)}${about}`, effect: ONLY_LOOKED };
    }
    case 'change':
      if (file) {
        if (words.some((w) => ['delete', 'remove', 'trash'].includes(w))) {
          return { kind, title: `Deleted ${fileName(file)}`, effect: `${fileName(file)} was deleted.` };
        }
        return { kind, title: `Wrote to the file ${fileName(file)}`, effect: `The file ${fileName(file)} was made or changed.` };
      }
      return { kind, title: `${inPast(words, `Made a change: ${plain}`)}${about}`, effect: '' };
    case 'send':
      return sent(firstText(args, RECIPIENT));
    case 'spend':
      return { kind, title: `${inPast(words, `Made a payment or order: ${plain}`)}${about}`, effect: '' };
    case 'command':
      return ran(firstText(args, ['command', 'cmd', 'keystrokes', 'code']));
    case 'delegate':
      return { kind, title: 'Gave part of the work to another agent', effect: '' };
    case 'ask':
      return { kind, title: 'Asked the person a question', effect: 'Nothing was changed.' };
    default:
      return { kind: 'other', title: `Used the tool “${plain}”`, effect: '' };
  }
}

/**
 * @param {{name:string, args?:object, canonical?:object, failed?:boolean, refused?:boolean}} action
 * @returns {{kind:string, title:string, effect:string}} `effect` is '' when it can't be told
 */
export function describeAction({ name, args = {}, canonical = null, failed = false, refused = false }) {
  const draft = fromCanonical(canonical) || fromName(name, args);
  if (refused) {
    return { ...draft, title: `${draft.title} (not allowed)`, effect: 'This was not allowed, so it was not done.' };
  }
  if (failed) {
    return { ...draft, title: `${draft.title} (this failed)`, effect: 'This step ended in an error, so it may not have done what it tried to do.' };
  }
  return draft;
}

const times = (n, one, many) => (n === 1 ? one : many.replace('#', n));

/** One sentence on the whole run, counted from its steps. */
export function describeRun(steps) {
  const count = (kind) => steps.filter((s) => s.kind === kind).length;
  const parts = [
    ['look', 'looked something up once', 'looked something up # times'],
    ['change', 'made 1 change', 'made # changes'],
    ['send', 'sent 1 message', 'sent # messages'],
    ['spend', 'made 1 payment or order', 'made # payments or orders'],
    ['command', 'ran 1 command', 'ran # commands'],
    ['delegate', 'gave work to another agent once', 'gave work to other agents # times'],
    ['ask', 'asked 1 question', 'asked # questions'],
  ].filter(([kind]) => count(kind) > 0).map(([kind, one, many]) => times(count(kind), one, many));
  const total = `The agent took ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}.`;
  if (!parts.length) return total;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${total} It ${list}.`;
}
