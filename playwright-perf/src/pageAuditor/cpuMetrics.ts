import type { Page } from '@playwright/test';

type CpuMetric = { value: number | null; unit: string; status: 'measured' | 'unavailable'; source: string; reason?: string };

export async function collectCpuMetrics(page: Page): Promise<Record<string, CpuMetric>> {
  const unavailable = (reason: string) => ({ value: null, unit: 'ms', status: 'unavailable' as const, source: 'Chrome DevTools Protocol:Performance.getMetrics', reason });
  let session: any;
  try { session = await page.context().newCDPSession(page); await session.send('Performance.enable'); const result = await session.send('Performance.getMetrics'); const values = new Map<string, number>((result.metrics || []).map((item: { name: string; value: number }) => [item.name, item.value])); const metric = (name: string, unit = 'ms'): CpuMetric => values.has(name) ? { value: (values.get(name) as number) * (unit === 'ms' ? (name.endsWith('Duration') ? 1000 : 1) : 1), unit, status: 'measured', source: 'Chrome DevTools Protocol:Performance.getMetrics' } : unavailable(`${name} was not exposed`); return { scriptExecution: metric('ScriptDuration'), styleRecalculation: metric('RecalcStyleDuration'), layout: metric('LayoutDuration'), task: metric('TaskDuration'), heapUsed: metric('JSHeapUsedSize', 'bytes'), domNodes: metric('Nodes', 'count') }; } catch (error) { const reason = error instanceof Error ? error.message : String(error); return { scriptExecution: unavailable(reason), styleRecalculation: unavailable(reason), layout: unavailable(reason), task: unavailable(reason), heapUsed: { ...unavailable(reason), unit: 'bytes' }, domNodes: { ...unavailable(reason), unit: 'count' } }; } finally { await session?.detach?.().catch(() => undefined); }
}
