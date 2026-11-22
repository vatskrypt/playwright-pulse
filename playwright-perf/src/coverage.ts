export type InteractionOutcome = 'ok' | 'timeout' | 'selector-not-found' | 'action-failed' | 'assertion-failed' | 'skipped' | 'unsupported' | 'blocked' | 'no-event-recorded';
export interface InteractionExecutionResult {
  id: string; pageId: string; mode: 'public' | 'auth'; name: string; action: string; selector: string;
  frameId: string; browser: string; startedAt: string; completedAt: string; automationDurationMs: number;
  outcome: InteractionOutcome; failureReason?: string; expectedState?: string; expectedStateVerified?: boolean;
  observedInp?: number | null;
}
export interface FrameEvidence {
  frameId: string; parentFrameId: string | null; url: string; origin: string | null; isMainFrame: boolean;
  applicationLoaded: boolean; collectionStatus: 'collected' | 'unsupported' | 'blocked' | 'not-measured';
  navigationTimingAvailable: boolean; webVitalsAvailable: boolean; runtimeEvidenceAvailable: boolean;
  reason?: string;
  metrics?: { navigationTiming?: Record<string, number>; resourceCount?: number; lcp?: number | null; cls?: number | null; interactionCount?: number; unsupported?: string[] };
}
export type InteractionCoverageStatus = 'measured-successfully' | 'configured-but-failed' | 'no-interactions-configured' | 'awaiting-approval' | 'unsupported' | 'blocked-auth';
export interface InteractionCoverage { status: InteractionCoverageStatus; missingInpReason?: string; configuredCount: number; successfulCount: number; failedCount: number; }
export interface LifecycleTiming { stage: 'setup' | 'navigation' | 'readiness' | 'wait' | 'interactions' | 'settling' | 'metrics' | 'serialization' | 'teardown'; durationMs: number; startedAt: string; endedAt: string; outcome?: 'completed' | 'timed-out' | 'failed'; reason?: string; }
