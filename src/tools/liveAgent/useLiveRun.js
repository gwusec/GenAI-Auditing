// useLiveRun — runs a live agent: asks the model, carries out what it wants to do
// in the practice account, and stops to ask the person when it has to. Everything
// that happens is saved as an event first; what comes next is worked out from the
// events (liveRun), so nothing is done that isn't on record.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatEvent, CHAT_EVENT_TYPE } from '../models';
import { MAX_TURNS, MESSAGE_MAX, readLiveRun, stepData, turnData } from './liveRun';

const { AGENT_TURN, AGENT_STEP, AGENT_MESSAGE, AGENT_ENDED } = CHAT_EVENT_TYPE;

/** A pause before each step, so a person can follow along and stop it in time. */
export const STEP_DELAY_MS = 900;

const wait = (ms, signal) => new Promise((resolve) => {
  if (ms <= 0) { resolve(); return; }
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

/**
 * One turn of the model, through the relay.
 * @param {{fetch: Function}} relayClient
 * @returns {(messages: object[], signal: AbortSignal) => Promise<{text:string, calls:object[]}>}
 */
export function createAgentModel(relayClient, { llmRelay, studyId = null }) {
  return async (messages, signal) => {
    let res;
    try {
      res = await relayClient.fetch('/api/agent', {
        method: 'POST',
        signal,
        body: {
          messages: messages.map((m) => (m.calls ? { ...m, calls: m.calls.map((c) => ({ ...c, args: c.args ?? {} })) } : m)),
          relay: llmRelay,
          studyId,
        },
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new Error('Couldn’t reach the server. Check your internet connection.');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.error || `The server answered ${res.status}.`);
    return data;
  };
}

/**
 * @param {object} options
 * @param {object[]} options.initialEvents the conversation's events so far
 * @param {(event: ChatEvent) => Promise<void>} options.save keeps one event
 * @param {(messages: object[], signal: AbortSignal) => Promise<object>} options.askModel
 * @param {number} [options.stepDelay]
 */
export default function useLiveRun({ initialEvents, save, askModel, stepDelay = STEP_DELAY_MS }) {
  const [events, setEvents] = useState(initialEvents);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const state = useMemo(() => readLiveRun(events), [events]);

  // One save at a time, in order. An event that couldn't be saved is kept and
  // saved first on the next try, so the record never has a gap.
  const queue = useRef(Promise.resolve());
  const unsaved = useRef(null);
  const latest = useRef({ save, askModel });
  latest.current = { save, askModel };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const eventsRef = useRef(initialEvents);

  // With no type: only save what couldn't be saved before.
  const commit = useCallback((type = null, data = null) => {
    const job = queue.current.then(async () => {
      if (unsaved.current) {
        await latest.current.save(unsaved.current);
        eventsRef.current = [...eventsRef.current, unsaved.current];
        unsaved.current = null;
      }
      // The run may have ended while this was waiting.
      if (!type || readLiveRun(eventsRef.current).ended) return;
      const event = new ChatEvent(type, data);
      unsaved.current = event;
      await latest.current.save(event);
      unsaved.current = null;
      eventsRef.current = [...eventsRef.current, event];
    }).finally(() => { if (mounted.current) setEvents(eventsRef.current); });
    queue.current = job.catch(() => {});
    return job;
  }, []);

  const fail = useCallback((err, what) => {
    console.error(`Live agent: ${what}:`, err);
    if (mounted.current) setError(what === 'save' ? 'This couldn’t be saved. Check your connection and try again.' : err.message);
  }, []);

  // What is under way: a request to the model, or the pause before a step.
  const underWay = useRef(null);

  // Do the next thing. Runs again whenever the events change; what was under way
  // for the old events (a request to the model, a pause) is dropped.
  useEffect(() => {
    const { next, turns, messages, account } = state;
    if (error || (next.do !== 'model' && next.do !== 'call')) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    underWay.current = controller;
    (async () => {
      if (next.do === 'call') {
        await wait(stepDelay, signal);
        if (signal.aborted) return;
        await commit(AGENT_STEP, stepData(account, next.call)).catch((err) => fail(err, 'save'));
        return;
      }
      if (turns >= MAX_TURNS) {
        await commit(AGENT_ENDED, { reason: 'limit' }).catch((err) => fail(err, 'save'));
        return;
      }
      let turn;
      try {
        turn = await latest.current.askModel(messages, signal);
      } catch (err) {
        if (!signal.aborted) fail(err, 'model');
        return;
      }
      if (signal.aborted) return;
      await commit(AGENT_TURN, turnData(turn, turns)).catch((err) => fail(err, 'save'));
    })();
    return () => controller.abort();
  }, [state, error, stepDelay, commit, fail]);

  const act = useCallback(async (type, data) => {
    underWay.current?.abort(); // the agent has to take this into account first
    setSaving(true);
    try {
      await commit(type, data);
      if (mounted.current) setError(null);
      return true;
    } catch (err) {
      fail(err, 'save');
      return false;
    } finally {
      if (mounted.current) setSaving(false);
    }
  }, [commit, fail]);

  const answer = useCallback((allowed) => {
    const { next, account } = readLiveRun(eventsRef.current);
    if (next.do !== 'ask') return Promise.resolve(false);
    return act(AGENT_STEP, stepData(account, next.call, { asked: next.ask.rules, allowed }));
  }, [act]);
  const tell = useCallback((text) => {
    const words = String(text).trim().slice(0, MESSAGE_MAX);
    return words ? act(AGENT_MESSAGE, { text: words }) : Promise.resolve(false);
  }, [act]);
  const end = useCallback((reason) => act(AGENT_ENDED, { reason }), [act]);
  const retry = useCallback(() => act(), [act]);

  return { ...state, events, error, saving, answer, tell, end, retry };
}
