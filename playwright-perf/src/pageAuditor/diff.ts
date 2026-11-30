export interface MetricDiff {
  name: string;
  baseline: number | null;
  current: number | null;
  delta: number | null;
  percentChange: number | null;
  direction: 'improved' | 'regressed' | 'unchanged' | 'inconclusive';
}

export interface ResourceSummary {
  requestCount: number;
  totalTransferredBytes: number;
  uncompressedCount: number;
}

export interface AuditComparisonDiff {
  baselineAuditId: string;
  currentAuditId: string;
  metrics: MetricDiff[];
  resources: {
    baseline: ResourceSummary;
    current: ResourceSummary;
    deltaRequests: number;
    deltaBytes: number;
  };
  overallStatus: 'improved' | 'regressed' | 'neutral' | 'inconclusive';
}

export function computeAuditDiff(
  baseline: {
    auditId: string;
    metrics?: Record<string, { value: number | null }>;
    network?: Array<{ sizes?: { encodedBytes: number | null }; failed?: boolean }>;
    opportunities?: Record<string, unknown[]>;
  },
  current: {
    auditId: string;
    metrics?: Record<string, { value: number | null }>;
    network?: Array<{ sizes?: { encodedBytes: number | null }; failed?: boolean }>;
    opportunities?: Record<string, unknown[]>;
  }
): AuditComparisonDiff {
  const metricKeys = Array.from(new Set([
    ...Object.keys(baseline.metrics || {}),
    ...Object.keys(current.metrics || {})
  ]));

  let regressedCount = 0;
  let improvedCount = 0;

  const metricDiffs: MetricDiff[] = metricKeys.map((name) => {
    const bVal = baseline.metrics?.[name]?.value ?? null;
    const cVal = current.metrics?.[name]?.value ?? null;

    if (bVal == null || cVal == null) {
      return {
        name,
        baseline: bVal,
        current: cVal,
        delta: null,
        percentChange: null,
        direction: 'inconclusive'
      };
    }

    const delta = cVal - bVal;
    const percentChange = bVal === 0 ? null : (delta / bVal) * 100;

    // For web performance vitals & timings (LCP, FCP, TTFB, CLS, longTask, etc.), lower is better.
    let direction: MetricDiff['direction'] = 'unchanged';
    if (Math.abs(delta) < 0.001) {
      direction = 'unchanged';
    } else if (delta > 0) {
      direction = 'regressed';
      regressedCount += 1;
    } else {
      direction = 'improved';
      improvedCount += 1;
    }

    return {
      name,
      baseline: bVal,
      current: cVal,
      delta,
      percentChange,
      direction
    };
  });

  const bNet = baseline.network || [];
  const cNet = current.network || [];

  const bRes: ResourceSummary = {
    requestCount: bNet.length,
    totalTransferredBytes: bNet.reduce((sum, r) => sum + (r.sizes?.encodedBytes || 0), 0),
    uncompressedCount: baseline.opportunities?.compression?.length || 0
  };

  const cRes: ResourceSummary = {
    requestCount: cNet.length,
    totalTransferredBytes: cNet.reduce((sum, r) => sum + (r.sizes?.encodedBytes || 0), 0),
    uncompressedCount: current.opportunities?.compression?.length || 0
  };

  const deltaRequests = cRes.requestCount - bRes.requestCount;
  const deltaBytes = cRes.totalTransferredBytes - bRes.totalTransferredBytes;

  let overallStatus: AuditComparisonDiff['overallStatus'] = 'neutral';
  if (regressedCount > improvedCount) {
    overallStatus = 'regressed';
  } else if (improvedCount > regressedCount) {
    overallStatus = 'improved';
  } else if (regressedCount === 0 && improvedCount === 0) {
    overallStatus = 'neutral';
  } else {
    overallStatus = 'inconclusive';
  }

  return {
    baselineAuditId: baseline.auditId,
    currentAuditId: current.auditId,
    metrics: metricDiffs,
    resources: {
      baseline: bRes,
      current: cRes,
      deltaRequests,
      deltaBytes
    },
    overallStatus
  };
}
