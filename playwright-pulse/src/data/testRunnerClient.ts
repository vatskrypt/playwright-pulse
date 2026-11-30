export type TestRunnerActionType =
  | 'all'
  | 'full-monitor'
  | 'custom'
  | 'page'
  | 'vitals'
  | 'accessibility'
  | 'elements'
  | 'probe'
  | 'discover'
  | 'discover-fast'
  | 'discover-watch'
  | 'report'
  | 'emit-dashboard'
  | 'emit-sample'
  | 'clean-results'
  | 'clean'
  | 'auth-build'
  | 'auth-save';

export interface CustomRunStages {
  // Stage 1 collection sub-steps
  probe?: boolean;
  elements?: boolean;
  performance?: boolean;
  accessibility?: boolean;
  // Stage 2 analysis & aggregation
  analyze?: boolean;
  // Stage 3 verification & dashboard synchronization (mandatory)
  pipeline?: boolean;
}

export interface TestRunRequest {
  type: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  mode?: 'public' | 'auth' | 'both';
  runs?: number;
  watchMinutes?: number;
  warmCache?: boolean;
  headed?: boolean;
  customStages?: CustomRunStages;
}

export interface TestRunStatus {
  isRunning: boolean;
  aborted?: boolean;
  type?: TestRunnerActionType;
  pageId?: string;
  browser?: string;
  runs?: number;
  watchMinutes?: number;
  warmCache?: boolean;
  headed?: boolean;
  commandSummary?: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  logs: string[];
  currentStep?: number;
  totalSteps?: number;
  currentLabel?: string;
  progressPercent?: number;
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

export async function stopDiscoverWatch(): Promise<TestRunStatus | undefined> {
  const res = await fetch('/api/test-runner/stop-discover', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Failed to stop discovery watch (${res.status})`);
  }

  const data = await res.json().catch(() => ({}));
  return data.currentRun;
}

export async function openReportFolder(folder: 'results' | 'reports' = 'reports'): Promise<void> {
  await fetch('/api/test-runner/open-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder }),
  }).catch(() => {});
}

export async function fetchResultsCount(): Promise<number> {
  try {
    const res = await fetch('/api/test-runner/results-count');
    if (res.ok) {
      const data = await res.json();
      return typeof data.count === 'number' ? data.count : 0;
    }
  } catch {}
  return 0;
}

export function getReportFileUrl(filePath: string): string {
  return `/api/test-runner/report-file?path=${encodeURIComponent(filePath)}`;
}
