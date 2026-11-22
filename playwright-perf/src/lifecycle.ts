import type { LifecycleTiming } from './coverage.ts';

export function createLifecycleRecorder() {
  const stages: LifecycleTiming[] = [];
  return {
    start(stage: LifecycleTiming['stage']) {
      const started = new Date();
      const t = Date.now();
      return (outcome: LifecycleTiming['outcome'] = 'completed', reason?: string) => {
        const ended = new Date();
        const durationMs = Math.max(0, Date.now() - t);
        stages.push({ stage, startedAt: started.toISOString(), endedAt: ended.toISOString(), durationMs, outcome, ...(reason ? { reason } : {}) });
      };
    },
    results() { return stages.slice(); },
  };
}

export interface BoundedPhaseEvidence {
  strategy: string;
  deadlineMs: number;
  outcome: 'completed' | 'timed-out' | 'failed';
  reason: string;
  elapsedMs: number;
}

/** Run a bounded phase without unbounded network-idle waits or opaque sleeps. */
export async function runBoundedPhase<T>(strategy: string, deadlineMs: number, operation: () => Promise<T>): Promise<{ value?: T; evidence: BoundedPhaseEvidence }> {
  const started = Date.now();
  const bounded = Math.max(1, deadlineMs);
  try {
    const value = await Promise.race([
      operation(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('deadline-expired')), bounded)),
    ]);
    return { value, evidence: { strategy, deadlineMs: bounded, outcome: 'completed', reason: 'condition-satisfied', elapsedMs: Math.max(0, Date.now() - started) } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'phase-failed';
    return { evidence: { strategy, deadlineMs: bounded, outcome: reason === 'deadline-expired' ? 'timed-out' : 'failed', reason, elapsedMs: Math.max(0, Date.now() - started) } };
  }
}
