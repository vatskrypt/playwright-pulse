export type TestRunnerActionType =
  | 'all'
  | 'page'
  | 'vitals'
  | 'accessibility'
  | 'elements'
  | 'probe'
  | 'discover'
  | 'discover-fast'
  | 'report'
  | 'emit-dashboard'
  | 'emit-sample'
  | 'clean-results'
  | 'clean'
  | 'auth-build'
  | 'auth-save';

export interface TestRunRequest {
  type: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  runs?: number;
  warmCache?: boolean;
  headed?: boolean;
}

export interface TestRunStatus {
  isRunning: boolean;
  aborted?: boolean;
  type?: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  runs?: number;
  warmCache?: boolean;
  headed?: boolean;
  commandSummary?: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  logs: string[];
}

export async function fetchTestRunnerStatus(): Promise<TestRunStatus> {
  const res = await fetch('/api/test-runner/status', {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch test runner status (${res.status})`);
  }
  return res.json();
}

export async function triggerTestRun(req: TestRunRequest): Promise<void> {
  const res = await fetch('/api/test-runner/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(req),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Failed to trigger test run (${res.status})`);
  }
}

export async function abortTestRun(): Promise<TestRunStatus | undefined> {
  const res = await fetch('/api/test-runner/abort', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Failed to abort test run (${res.status})`);
  }

  const data = await res.json().catch(() => ({}));
  return data.currentRun;
}
