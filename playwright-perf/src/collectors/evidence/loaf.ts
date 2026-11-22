/**
 * @file src/collectors/evidence/loaf.ts
 * Long Animation Frames (LoAF) collector (Chromium only).
 * Note: CPU throttling in the reference 'chromium' project inflates these durations.
 */
import type { Page } from '@playwright/test';
import type { ErrorSection, LoafEvidence, UnsupportedSection } from './types.ts';
import { truncateUrl } from './types.ts';

export async function injectLoafObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pulseLoafFrames?: Array<{
        duration: number;
        blockingDuration: number;
        renderStart: number;
        styleAndLayoutStart: number;
        startTime: number;
        scripts: Array<{
          sourceURL: string;
          sourceFunctionName: string;
          sourceCharPosition: number | null;
          invoker: string;
          invokerType: string;
          duration: number;
          forcedStyleAndLayoutDuration: number;
        }>;
      }>;
      __pulseLoafSupported?: boolean;
    };

    try {
      const supported =
        typeof PerformanceObserver !== 'undefined' &&
        Array.isArray(PerformanceObserver.supportedEntryTypes) &&
        PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');

      w.__pulseLoafSupported = supported;
      if (!supported) return;

      w.__pulseLoafFrames = [];
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<any>) {
          const scripts = Array.isArray(entry.scripts)
            ? entry.scripts.slice(0, 5).map((s: any) => ({
                sourceURL: typeof s.sourceURL === 'string' ? s.sourceURL.slice(0, 300) : '',
                sourceFunctionName:
                  typeof s.sourceFunctionName === 'string' ? s.sourceFunctionName : '',
                sourceCharPosition:
                  typeof s.sourceCharPosition === 'number' ? s.sourceCharPosition : null,
                invoker: typeof s.invoker === 'string' ? s.invoker.slice(0, 120) : '',
                invokerType: typeof s.invokerType === 'string' ? s.invokerType : '',
                duration: typeof s.duration === 'number' ? s.duration : 0,
                forcedStyleAndLayoutDuration:
                  typeof s.forcedStyleAndLayoutDuration === 'number'
                    ? s.forcedStyleAndLayoutDuration
                    : 0,
              }))
            : [];

          w.__pulseLoafFrames!.push({
            duration: entry.duration ?? 0,
            blockingDuration: entry.blockingDuration ?? 0,
            renderStart: entry.renderStart ?? 0,
            styleAndLayoutStart: entry.styleAndLayoutStart ?? 0,
            startTime: entry.startTime ?? 0,
            scripts,
          });
        }
      });
      obs.observe({ type: 'long-animation-frame', buffered: true } as PerformanceObserverInit);
    } catch {
      w.__pulseLoafSupported = false;
    }
  });
}

export async function collectLoafEvidence(
  page: Page
): Promise<LoafEvidence | UnsupportedSection | ErrorSection> {
  try {
    const res = await page.evaluate(() => {
      const w = window as unknown as {
        __pulseLoafSupported?: boolean;
        __pulseLoafFrames?: Array<{
          duration: number;
          blockingDuration: number;
          renderStart: number;
          styleAndLayoutStart: number;
          scripts: Array<{
            sourceURL: string;
            sourceFunctionName: string;
            sourceCharPosition: number | null;
            invoker: string;
            invokerType: string;
            duration: number;
            forcedStyleAndLayoutDuration: number;
          }>;
        }>;
      };
      if (!w.__pulseLoafSupported) {
        return { unsupported: true as const };
      }
      const frames = (w.__pulseLoafFrames ?? [])
        .slice()
        .sort((a, b) => b.blockingDuration - a.blockingDuration)
        .slice(0, 8);
      return { frames };
    });

    if ('unsupported' in res) return { unsupported: true };
    return {
      frames: res.frames.map((f) => ({
        ...f,
        scripts: f.scripts.map((s) => ({
          ...s,
          sourceURL: truncateUrl(s.sourceURL),
        })),
      })),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
