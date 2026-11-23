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

export interface LighthouseAuditResult {
  performanceScore: number | null;
  accessibilityScore: number | null;
  bestPracticesScore: number | null;
  seoScore: number | null;
  metrics: LighthouseMetrics;
}

export interface LighthouseRunArtifact {
  schemaVersion: 1;
  timestamp: string;
  pageId: string;
  mode: 'public' | 'auth';
  url: string;
  audit: LighthouseAuditResult;
}
