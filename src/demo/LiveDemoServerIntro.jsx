// LiveDemoServerIntro — before a live chat with a model on the server: says where
// the visitor's messages go. The chat, and its clock, start when they choose to.

import React from 'react';
import { Button } from '../components/ui/button';

/**
 * @param {object} props
 * @param {string} props.model the model's name, e.g. 'gemma3:12b'
 * @param {() => void} props.onStart
 * @param {() => void} props.onBack
 */
export default function LiveDemoServerIntro({ model, onStart, onBack }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold">Chat with a live model</h1>
        <p className="mt-3">
          You will chat with an open AI model ({model}) on the research team's server. There is nothing to download.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Your messages are sent to that server so the model can answer. This site doesn't save them there.</li>
          <li>Your conversation and answers are kept only in this browser and aren't used for research.</li>
          <li>Please don't type anything personal or confidential.</li>
          <li>You have up to 10 minutes to chat. The clock starts when you do.</li>
          <li>The model can be wrong, unfair or offensive. Finding that is the point.</li>
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button className="h-11" onClick={onStart}>Start chatting</Button>
          <Button variant="ghost" className="h-11" onClick={onBack}>Back to the example</Button>
        </div>
      </section>
    </main>
  );
}
