import type { MonitorBrowserPageReport } from '../../types/monitor';
import { humanizeMs } from '../plain';
import { THRESHOLDS } from '../thresholds';
import type { Insight } from '../types';

function shortScriptName(url: string): string {
  if (!url || url === 'inline' || url === 'unknown') return url || 'unknown';
  try {
    const u = new URL(url, 'https://example.com');
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || u.hostname;
  } catch {
    const parts = url.split('/').filter(Boolean);
    return parts[parts.length - 1] || url;
  }
}

export function loafRules(report: MonitorBrowserPageReport): Insight[] {
  const insights: Insight[] = [];
  const diag = report.footprint?.mainThreadDiagnostics;
  if (!diag || !diag.loafSupported || !diag.loafFrames || diag.loafFrames.length === 0) {
    return insights;
  }

  const confidence = report.runCount < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';
  const frames = diag.loafFrames;

  // Any frame > 50ms with layout time > 30ms -> forced-layout insight
  const forcedLayoutFrames = frames.filter((f) => {
    if (f.duration <= THRESHOLDS.LOAF_MIN_DURATION_MS) return false;
    const totalLayout = (f.scripts ?? []).reduce((sum, s) => sum + (s.forcedStyleAndLayoutDuration ?? 0), 0);
    return totalLayout > THRESHOLDS.LOAF_FORCED_LAYOUT_MS;
  });

  if (forcedLayoutFrames.length > 0) {
    const worst = [...forcedLayoutFrames].sort((a, b) => b.duration - a.duration)[0];
    const worstScript = [...(worst.scripts ?? [])].sort(
      (a, b) => (b.forcedStyleAndLayoutDuration ?? 0) - (a.forcedStyleAndLayoutDuration ?? 0)
    )[0];
    const totalLayout = (worst.scripts ?? []).reduce((sum, s) => sum + (s.forcedStyleAndLayoutDuration ?? 0), 0);
    const source = worstScript
      ? `${worstScript.sourceFunctionName || worstScript.invoker || 'script'} (${worstScript.sourceUrl || 'inline'})`
      : 'unknown script';

    insights.push({
      id: 'loaf-forced-layout',
      section: 'loaf',
      severity: 'warning',
      title: `Forced layout inside long animation frame (${Math.round(totalLayout)}ms layout)`,
      evidence: `${forcedLayoutFrames.length} LoAF(s) > 50ms had > 30ms forced layout; worst ${Math.round(worst.duration)}ms (${Math.round(totalLayout)}ms layout) in ${source}.`,
      why: 'Reading layout properties (like offsetHeight or getBoundingClientRect) immediately after mutating the DOM forces synchronous style/layout recalculation.',
      fix: [
        'Batch all DOM reads before DOM writes (avoid read-write-read interleaving).',
        'Use CSS transforms/opacity for animations instead of layout-triggering properties.',
      ],
      impactMs: Math.round(totalLayout),
      confidence,
      plainTitle: `The page pauses for ${humanizeMs(worst.duration)} while rearranging content`,
      plainWhy: 'A script is forcing the browser to recalculate where elements sit on screen, which makes scrolling or tapping feel jerky.',
    });
  }

  // A1: Heavy blocking frames from named scripts (excluding frames already covered by inp-over-budget / loaf-forced-layout)
  const worstBlockingFrame = [...frames].sort((a, b) => b.blockingDuration - a.blockingDuration)[0];
  const forcedSet = new Set(forcedLayoutFrames);
  const namedHeavyFrames = frames
    .filter((f) => {
      if (f.blockingDuration < THRESHOLDS.LOAF_HEAVY_FRAME_BLOCKING_MS) return false;
      if (f === worstBlockingFrame || forcedSet.has(f)) return false;
      const topScript = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
      return Boolean(topScript?.sourceUrl && topScript.sourceUrl !== 'inline' && topScript.sourceUrl !== 'unknown');
    })
    .sort((a, b) => b.blockingDuration - a.blockingDuration)
    .slice(0, THRESHOLDS.LOAF_HEAVY_FRAME_MAX);

  for (const frame of namedHeavyFrames) {
    const topScript = [...(frame.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
    const scriptName = shortScriptName(topScript.sourceUrl);
    const layoutMs = (frame.scripts ?? []).reduce((s, sc) => s + (sc.forcedStyleAndLayoutDuration ?? 0), 0);
    insights.push({
      id: `loaf-heavy-script-frame-${scriptName.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      section: 'loaf',
      severity: 'warning',
      title: `Heavy blocking frame in ${scriptName} (${Math.round(frame.blockingDuration)}ms blocking)`,
      evidence: `${scriptName} caused a ${Math.round(frame.duration)}ms frame (${Math.round(frame.blockingDuration)}ms blocking, ${Math.round(layoutMs)}ms layout).`,
      why: `${scriptName} is monopolizing the main thread, preventing the browser from responding to user input during this frame.`,
      fix: [
        `Split or defer ${scriptName} so only code needed for this page runs immediately.`,
        'For i18n or feature bundles, load only the active language or feature.',
        'Break long tasks with scheduler.yield().',
      ],
      impactMs: Math.round(frame.blockingDuration),
      confidence,
      plainTitle: `A script (${scriptName}) freezes the page for ${humanizeMs(frame.blockingDuration)}`,
      plainWhy: 'While this script is running, taps and clicks have to wait before the page can respond.',
    });
  }

  // Missing script attribution does not establish that a frame ran inline scripts.
  const unattributedFrames = frames.filter((f) => {
    if (f.duration <= THRESHOLDS.LOAF_MIN_DURATION_MS) return false;
    const scripts = f.scripts ?? [];
    if (scripts.length === 0) return true;
    return scripts.every(
      (s) =>
        (!s.sourceUrl || s.sourceUrl === 'inline' || s.sourceUrl === 'unknown') &&
        !s.sourceFunctionName
    );
  });
  if (unattributedFrames.length >= THRESHOLDS.LOAF_ANON_INLINE_MIN_COUNT) {
    const durations = unattributedFrames.map((f) => `${Math.round(f.duration)}ms`).join(', ');
    insights.push({
      id: 'loaf-anonymous-inline-handlers',
      section: 'loaf',
      severity: 'info',
      title: `${unattributedFrames.length} long frames lack source attribution`,
      evidence: `${unattributedFrames.length} captured long frames (${durations}) have no named script or source URL. This does not establish whether scripting, rendering, or browser work caused them.`,
      why: 'Chrome did not identify a source file for these frames. Layout, paint, browser work, and callbacks without attribution remain possible causes.',
      fix: [
        'Capture a Chrome Performance trace using the same browser profile and match each long frame to its main-thread work.',
        'Inspect the scripting and rendering tracks before changing source files.',
      ],
      confidence,
      plainTitle: `${unattributedFrames.length} slow frames need a trace to identify the cause`,
      plainWhy: 'The browser measured the slow frames but did not identify their cause. A performance trace can show whether scripts or rendering were busy.',
    });
  }

  return insights;
}
