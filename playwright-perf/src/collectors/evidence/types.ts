/**
 * @file src/collectors/evidence/types.ts
 * Schema for culprit attribution evidence collected per run.
 * Every section is independent and wrapped so a failure records `{ error: string }`.
 * Chromium-only sections record `{ unsupported: true }` on Firefox/WebKit.
 */

export type UnsupportedSection = { unsupported: true };
export type ErrorSection = { error: string };

export function truncateUrl(url: string | undefined | null, max = 300): string {
  if (!url) return '';
  return url.length > max ? url.slice(0, max) : url;
}

export function truncateSelector(sel: string | undefined | null, max = 200): string {
  if (!sel) return '';
  return sel.length > max ? sel.slice(0, max) : sel;
}

export interface LcpAttributionEvidence {
  element: string | null;
  url: string | null;
  size: number | null;
  timeToFirstByte: number | null;
  resourceLoadDelay: number | null;
  resourceLoadDuration: number | null;
  elementRenderDelay: number | null;
}

export interface InpAttributionEvidence {
  interactionTarget: string | null;
  interactionType: string | null;
  interactionName: string | null;
  inputDelay: number | null;
  processingDuration: number | null;
  presentationDelay: number | null;
  longAnimationFrameCount: number;
}

export interface ClsShiftSourceEvidence {
  selector: string;
  previousRect: { x: number; y: number; width: number; height: number } | null;
  currentRect: { x: number; y: number; width: number; height: number } | null;
  isImg: boolean;
  missingDimensions: boolean;
}

export interface ClsShiftEvidence {
  value: number;
  startTime: number;
  sources: ClsShiftSourceEvidence[];
}

export interface ClsAttributionEvidence {
  largestShiftTarget: string | null;
  shifts: ClsShiftEvidence[];
}

export interface WebVitalsAttributionEvidence {
  lcp: LcpAttributionEvidence | null;
  inp: InpAttributionEvidence | null;
  cls: ClsAttributionEvidence | null;
}

export interface LoafScriptEvidence {
  sourceURL: string;
  sourceFunctionName: string;
  sourceCharPosition: number | null;
  invoker: string;
  invokerType: string;
  duration: number;
  forcedStyleAndLayoutDuration: number;
}

export interface LoafFrameEvidence {
  duration: number;
  blockingDuration: number;
  renderStart: number;
  styleAndLayoutStart: number;
  interactionName?: string;
  scripts: LoafScriptEvidence[];
}

export interface LoafEvidence {
  frames: LoafFrameEvidence[];
}

export interface ServerTimingEntry {
  name: string;
  dur: number | null;
  desc: string | null;
}

export interface ResourceEvidenceEntry {
  name: string;
  initiatorType: string;
  renderBlockingStatus: string | null;
  transferSize: number | null;
  encodedBodySize: number | null;
  decodedBodySize: number | null;
  nextHopProtocol: string | null;
  startTime: number;
  duration: number;
  responseStart: number;
  responseEnd: number;
  dnsMs: number;
  tcpMs: number;
  tlsMs: number;
  status: number | null;
  contentEncoding: string | null;
  cacheControl: string | null;
  contentType: string | null;
  serverTiming: ServerTimingEntry[];
  cdnHeader: string | null;
}

export interface HostConnectionEvidence {
  origin: string;
  dnsMs: number;
  tcpMs: number;
  tlsMs: number;
  protocol: string | null;
  requestCount: number;
  hasPreconnect: boolean;
}

export interface DocumentEvidence {
  url: string;
  waitMs: number;
  downloadMs: number;
  transferSize: number | null;
  serverTiming: ServerTimingEntry[];
}

export interface ResourcesEvidence {
  renderBlocking: Array<{
    url: string;
    initiatorType: string;
    transferSize: number | null;
    durationMs: number;
    responseEnd: number;
  }>;
  blockedUntil: number | null;
  uncompressed: Array<{
    url: string;
    contentType: string | null;
    decodedBodySize: number | null;
  }>;
  weakCache: Array<{
    url: string;
    cacheControl: string | null;
  }>;
  hosts: HostConnectionEvidence[];
  document: DocumentEvidence | null;
  heaviest: Array<{
    url: string;
    initiatorType: string;
    transferSize: number;
  }>;
}

export interface CssCoverageEntry {
  url: string;
  totalBytes: number;
  usedBytes: number;
  isBlocking: boolean;
}

export interface CssCoverageEvidence {
  entries: CssCoverageEntry[];
}

export interface DomStatsEvidence {
  nodeCount: number;
  maxDepth: number;
  maxChildren: number;
  largestSubtrees: Array<{ selector: string; nodeCount: number }>;
}

export interface FontEvidenceEntry {
  url: string;
  transferSize: number | null;
  duration: number;
  fontDisplay: string;
  isBlocking: boolean;
}

export interface FontsEvidence {
  fonts: FontEvidenceEntry[];
}

export interface MainThreadTotalsEvidence {
  scriptDurationMs: number | null;
  layoutDurationMs: number | null;
  recalcStyleDurationMs: number | null;
  taskDurationMs: number | null;
}

export interface RunEvidence {
  meta: {
    throttling: {
      cpuRate: number | null;
      network: unknown;
    };
  };
  vitalsAttribution: WebVitalsAttributionEvidence | ErrorSection;
  loaf: LoafEvidence | UnsupportedSection | ErrorSection;
  resources: ResourcesEvidence | ErrorSection;
  cssCoverage: CssCoverageEvidence | UnsupportedSection | ErrorSection;
  domStats: DomStatsEvidence | ErrorSection;
  fonts: FontsEvidence | ErrorSection;
  mainThread: MainThreadTotalsEvidence | UnsupportedSection | ErrorSection;
}
