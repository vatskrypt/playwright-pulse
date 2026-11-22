export interface ScheduledPerformanceRun { pageIndex: number; pageId: string; runNumber: number; round: number; seed: number; }
export function schedulePerformanceRuns<T extends { id: string }>(pages: T[], runs: number, seed = 0): Array<ScheduledPerformanceRun & { page: T }> {
  if (!Number.isInteger(runs) || runs < 1) throw new Error('runs must be a positive integer');
  const out: Array<ScheduledPerformanceRun & { page: T }> = [];
  for (let round = 0; round < runs; round++) for (let offset = 0; offset < pages.length; offset++) {
    const pageIndex = (seed + round + offset) % pages.length;
    out.push({ page: pages[pageIndex], pageIndex, pageId: pages[pageIndex].id, runNumber: round + 1, round, seed });
  }
  return out;
}
export function sampleClassification(n: number): 'not-measured' | 'preliminary' | 'limited-sample' | 'larger-sample' { return n <= 0 ? 'not-measured' : n < 5 ? 'preliminary' : n < 10 ? 'limited-sample' : 'larger-sample'; }
