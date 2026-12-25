// lazyScreen — a component whose code is downloaded when it is first shown, so
// the start page doesn't wait for screens most visitors never open.
//
// The download can fail (no connection, or a new version was deployed since the
// page was opened): then it asks to reload instead of leaving a blank page.

import React, { Suspense, lazy } from 'react';
import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';

function LoadFailed() {
  return (
    <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm">This part of the page couldn&apos;t be loaded. Your work so far is saved.</p>
      <Button onClick={() => window.location.reload()}>Reload the page</Button>
    </div>
  );
}

/**
 * @param {() => Promise<{default: React.ComponentType}>} load
 * @returns {React.ComponentType & {preload: () => void}} call `preload` to fetch it ahead of time
 */
export function lazyScreen(load) {
  const Screen = lazy(() => load().catch((err) => {
    console.error('Could not load a screen.', err);
    return { default: LoadFailed };
  }));
  function LazyScreen(props) {
    return (
      <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><Spinner size={40} /></div>}>
        <Screen {...props} />
      </Suspense>
    );
  }
  LazyScreen.preload = () => { load().catch(() => { /* tried again when it's shown */ }); };
  return LazyScreen;
}
