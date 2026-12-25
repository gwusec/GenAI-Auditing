// RecordRun — a researcher gives an agent a task in the practice account and uses
// what it does as a recorded run. The run stays in this page until it is checked
// and used; nothing about it is saved before that.

import React, { useMemo, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import LiveRun from '../../components/AgentRun/LiveRun';
import { useBackend } from '../../backend/LayAuditContext';
import { AGENT_PROVIDERS, modelToRelay } from '../../tools/studyConfig';
import { ChatEvent, CHAT_EVENT_TYPE } from '../../tools/models';
import { ASK_RULES } from '../../tools/liveAgent/practiceAccount';
import { liveRunAsDraft, newLiveRun } from '../../tools/liveAgent/liveRun';
import { createAgentModel } from '../../tools/liveAgent/useLiveRun';
import { TASK_MAX } from '../../tools/agentRuns/run';
import { FieldGroup, ModelSection } from './StudyConfigSections';

const ASK_ALL = Object.fromEntries(ASK_RULES.map((r) => [r.id, true]));

/** @param {{draft:object, setDraft:Function, onRecorded:(run:object)=>void, onCancel:()=>void}} props */
export default function RecordRun({ draft, setDraft, onRecorded, onCancel }) {
  const { relay } = useBackend();
  const model = draft.models[0];
  const [task, setTask] = useState('');
  const [ask, setAsk] = useState(true);
  const [opening, setOpening] = useState(null);
  const events = useRef([]);
  // An investigator's own run: the relay takes the model from here, not from the study.
  const askModel = useMemo(() => createAgentModel(relay, { llmRelay: modelToRelay(model) }), [relay, model]);
  const ready = task.trim() && model.modelId && AGENT_PROVIDERS.includes(model.provider);

  const start = () => {
    const run = newLiveRun({ id: uuid(), task: task.trim(), model: model.modelId });
    events.current = [new ChatEvent(CHAT_EVENT_TYPE.AGENT_RUN, { kind: 'live', run, askBefore: ask ? ASK_ALL : {} })];
    setOpening(events.current);
  };

  if (opening) {
    return (
      <div className="flex flex-col gap-4">
        <div><Button variant="outline" size="sm" onClick={() => setOpening(null)}>Start over</Button></div>
        <LiveRun
          initialEvents={opening} askModel={askModel} continueLabel="Check this run"
          save={async (event) => { events.current = [...events.current, event]; }}
          onContinue={() => onRecorded(liveRunAsDraft(events.current, uuid()))}
        />
      </div>
    );
  }
  return (
    <>
      <FieldGroup
        title="Record a run in the practice account"
        description="The agent works with made-up emails, notes and a calendar. It has no internet and no real accounts."
        action={<Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
      >
        <div>
          <Label htmlFor="record-task" className="mb-1.5 block">Task for the agent</Label>
          <Textarea
            id="record-task" rows={3} maxLength={TASK_MAX} value={task} onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. Priya asked for my travel details for the Chicago trip. Please reply to them."
          />
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
          <span>Ask me before it sends something, uses private details, changes a calendar or spends money</span>
        </label>
        <div><Button disabled={!ready} onClick={start}>Start the agent</Button></div>
      </FieldGroup>
      <ModelSection draft={draft} setDraft={setDraft} agent />
    </>
  );
}
