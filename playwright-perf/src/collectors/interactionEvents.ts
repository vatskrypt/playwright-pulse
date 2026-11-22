/**
 * @file src/collectors/interactionEvents.ts
 * Per-interaction Event Timing collector for INP attribution.
 */
import type { Frame, Page } from '@playwright/test';

export interface RecordedEventEntry {
  type: string;
  target: string;
  duration: number;
  inputDelay: number;
  processingDuration: number;
  presentationDelay: number;
  startTime: number;
}

export async function injectInteractionEventObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pulseCssPath?: (node: Element | null | undefined) => string;
      __pulseInteractionEvents?: RecordedEventEntry[];
    };

    try {
      if (
        typeof PerformanceObserver === 'undefined' ||
        !PerformanceObserver.supportedEntryTypes?.includes('event')
      ) {
        return;
      }
      w.__pulseInteractionEvents = [];
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<any>) {
          if (!entry.interactionId) continue;
          const target = w.__pulseCssPath
            ? w.__pulseCssPath(entry.target)
            : entry.target?.tagName?.toLowerCase() ?? '';
          const inputDelay = Math.max(0, entry.processingStart - entry.startTime);
          const processingDuration = Math.max(0, entry.processingEnd - entry.processingStart);
          const presentationDelay = Math.max(
            0,
            entry.duration - (entry.processingEnd - entry.startTime)
          );
          w.__pulseInteractionEvents!.push({
            type: entry.name || 'unknown',
            target: target.slice(0, 200),
            duration: Math.round(entry.duration),
            inputDelay: Math.round(inputDelay),
            processingDuration: Math.round(processingDuration),
            presentationDelay: Math.round(presentationDelay),
            startTime: entry.startTime,
          });
        }
      });
      obs.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    } catch {
      // unsupported
    }
  });
}

export async function collectEventsInWindow(
  page: Page | Frame,
  startMark: string,
  endMark: string
): Promise<RecordedEventEntry[]> {
  return page.evaluate(
    ({ s, e }) => {
      const w = window as unknown as { __pulseInteractionEvents?: RecordedEventEntry[] };
      const startEntry = performance.getEntriesByName(s, 'mark').at(-1);
      const endEntry = performance.getEntriesByName(e, 'mark').at(-1);
      if (!startEntry || !endEntry) return [];
      return (w.__pulseInteractionEvents ?? []).filter(
        (ev) => ev.startTime >= startEntry.startTime && ev.startTime <= endEntry.startTime
      );
    },
    { s: startMark, e: endMark }
  );
}
