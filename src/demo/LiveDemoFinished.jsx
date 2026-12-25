// LiveDemoFinished — the end of the demo's live chat: the visitor's results and
// where to go next, in place of a study's "you can close this page".

import React from 'react';
import { Button } from '../components/ui/button';
import DemoResults from './DemoResults';
import { PROJECT_PAGE_URL } from './example';

export default function LiveDemoFinished({ conversations, onGuided }) {
  return (
    <div className="mx-auto mb-8 mt-14 w-full max-w-2xl">
      <h1 className="text-2xl font-bold">Here is what a researcher would get</h1>
      <p className="mb-5 mt-2 text-muted-foreground">
        Your highlights, reactions and answers, tied to the exact words you marked. They are only in this browser.
      </p>
      <DemoResults conversations={conversations} />
      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild className="h-11"><a href={PROJECT_PAGE_URL}>About the project</a></Button>
        <Button variant="ghost" className="h-11" onClick={onGuided}>Back to the guided example</Button>
      </div>
    </div>
  );
}
