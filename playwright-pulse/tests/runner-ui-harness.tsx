import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LiveTestRunnerModal } from '../src/components/LiveTestRunnerModal';
import { abortTestRun, fetchTestRunnerStatus, triggerTestRun, type TestRunRequest, type TestRunStatus } from '../src/data/testRunnerClient';

function Harness() {
  const [status, setStatus] = useState<TestRunStatus | null>(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = window.setInterval(() => { void fetchTestRunnerStatus().then(setStatus).catch(() => undefined); }, 100);
    void fetchTestRunnerStatus().then(setStatus).catch(() => undefined);
    return () => window.clearInterval(timer);
  }, []);
  const run = async (request: TestRunRequest) => { await triggerTestRun(request); setStatus(await fetchTestRunnerStatus()); };
  return <LiveTestRunnerModal isOpen={open} onClose={() => setOpen(false)} status={status} onRunTest={(request) => void run(request)} onAbort={() => void abortTestRun().then((next) => next && setStatus(next))} currentPageId="fixture" currentPageName="Fixture" selectedBrowser="chromium" defaultMode="public" availablePages={[{ id: 'fixture', name: 'Fixture' }]} isStaticHost={false} />;
}

createRoot(document.getElementById('root')!).render(<Harness />);
