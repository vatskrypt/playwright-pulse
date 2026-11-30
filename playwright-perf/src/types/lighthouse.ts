/**
 * @file src/types/lighthouse.ts
 *
 * Types for Lighthouse audits and dashboard integration.
 */

export interface LighthouseMetrics {
  lcp: number | null;
  fcp: number | null;
  cls: number | null;
  tbt: number | null;
  speedIndex: number | null;
}

export interface LighthouseNetworkItem {
  url: string;
  startTime: number;
  endTime: number;
  responseReceivedTime?: number;
  transferSize?: number;
  resourceSize?: number;
  statusCode?: number;
  mimeType?: string;
  resourceType?: string;
}

export interface LighthouseAuditResult {
  performanceScore: number | null;
  accessibilityScore: number | null;
  bestPracticesScore: number | null;
  seoScore: number | null;
  metrics: LighthouseMetrics;
  networkRequests?: LighthouseNetworkItem[];
}

export interface LighthouseRunArtifact {
  schemaVersion: 1;
  timestamp: string;
  pageId: string;
  mode: 'public' | 'auth';
  url: string;
  audit: LighthouseAuditResult;
}
