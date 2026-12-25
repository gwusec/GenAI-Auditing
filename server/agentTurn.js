// One turn of the practice agent: the conversation so far goes to the model with
// the practice account's tools, and what it wrote and which tools it wants to use
// come back.
//
// The tools only exist in the practice account, inside the participant's browser
// (src/tools/liveAgent); nothing here or there reaches a real mailbox, calendar or
// bank. The instructions and tools are fixed (practiceAgent.json): a request brings
// only the messages.

const practice = require('./practiceAgent.json');
const { RelayError, agentReply } = require('./providers');

const MAX_CALLS = 8; // in one turn
const MAX_TEXT = 20000;
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const CALL_ID = /^[A-Za-z0-9_-]{1,64}$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.length <= MAX_TEXT;

/** What is wrong with a request's messages, or null. */
function checkAgentMessages(messages, maxMessages) {
  if (!Array.isArray(messages) || messages.length === 0) return 'Invalid messages payload.';
  if (messages.length > maxMessages) return `Too many messages in one request (limit ${maxMessages}).`;
  const open = new Set(); // calls still waiting for their result
  for (const m of messages) {
    if (!isObject(m) || !isText(m.content)) return 'Invalid message content.';
    if (m.role === 'tool') {
      if (!open.delete(m.callId)) return 'A result must follow the call it belongs to.';
    } else if (open.size > 0) {
      return 'Every call needs a result.';
    } else if (m.role === 'assistant') {
      const calls = m.calls ?? [];
      if (!Array.isArray(calls) || calls.length > MAX_CALLS) return 'Invalid calls.';
      for (const c of calls) {
        if (!isObject(c) || !CALL_ID.test(c.id) || !TOOL_NAME.test(c.name) || !isObject(c.args) || open.has(c.id)) return 'Invalid calls.';
        open.add(c.id);
      }
    } else if (m.role !== 'user') {
      return 'Messages must have role "user", "assistant" or "tool".';
    }
  }
  return open.size > 0 ? 'Every call needs a result.' : null;
}

/** @returns {Promise<{text: string, calls: Array<{name: string, args: object|null}>}>} args is null when they couldn't be read */
async function agentTurn(target, messages, { instructions = '', decoding, ...options }) {
  if (target.kind !== 'ollama' && target.format !== 'openai') {
    throw new RelayError(400, 'Live agents work with Ollama, vLLM and OpenAI models only.');
  }
  const system = [practice.instructions, String(instructions || '').trim()].filter(Boolean).join('\n\n');
  const reply = await agentReply(target, [{ role: 'system', content: system }, ...messages], practice.tools, decoding, options);
  // Some models leave their hidden thinking in the text.
  const text = reply.text.replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, MAX_TEXT);
  const calls = reply.calls.slice(0, MAX_CALLS).map((c) => ({ name: TOOL_NAME.test(c.name) ? c.name : 'unknown_tool', args: c.args }));
  if (!text && calls.length === 0) throw new RelayError(502, 'The agent sent an empty reply.');
  return { text, calls };
}

module.exports = { agentTurn, checkAgentMessages };
