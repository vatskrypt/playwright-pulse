import { getAllPageDefinitions } from './config.ts';
import { MODES, isMode } from './modes.ts';
import { SUPPORTED_MONITORING_BROWSERS, type MonitoringBrowser } from './monitoringIndex.ts';
import type { Mode, PageDefinition } from './types.ts';
import type { BatchState } from './batchIntegrity.ts';

export type ScenarioType = 'measured-app' | 'authenticated-visit' | 'access-check' | 'unsupported';
export type Applicability = 'supported' | 'unknown' | 'unsupported';
export type MatrixExecutionState = BatchState | 'blocked' | 'unknown';
export type AcceptanceState = 'accepted' | 'not-accepted' | 'unknown';
export type AccessCheckState = 'redirected-to-login' | 'login-gate-visible' | 'access-denied' | 'unexpected-app-access' | 'navigation-failed' | 'indeterminate';

export interface AcceptedCoverageReference {
  pageId: string; mode: Mode; browserProject: MonitoringBrowser;
  profileFingerprint: string; batchId: string; measuredAt?: string; reportPath?: string;
}

export interface CoverageMatrixCell {
  id: string; pageId: string; pageName: string; url?: string; mode: Mode;
  browserProject: MonitoringBrowser; scenarioType: ScenarioType;
  applicability: Applicability; applicabilityReason?: string;
  executionState: MatrixExecutionState; acceptanceState: AcceptanceState;
  latestAccepted: AcceptedCoverageReference | null;
  profileFingerprint: string | null;
  accessCheckOutcome?: AccessCheckState;
}

export interface CoverageMatrix { cells: CoverageMatrixCell[]; generatedFrom: string; }

/** Converts already validated MonitoringIndex data into matrix references. */
export function acceptedReferencesFromRegistry(index: unknown): AcceptedCoverageReference[] {
  if (!index || typeof index !== 'object' || !('schemaVersion' in index)) throw new Error('Invalid monitoring registry');
  const value = index as { schemaVersion?: unknown; pages?: unknown };
  if (!Array.isArray(value.pages)) throw new Error('Invalid monitoring registry pages');
  if (value.schemaVersion === 2) {
    return value.pages.flatMap((page) => {
      if (!page || typeof page !== 'object' || !Array.isArray((page as { accepted?: unknown }).accepted)) throw new Error('Invalid monitoring registry v2 page');
      return (page as { accepted: Array<Record<string, unknown>> }).accepted.map((ref) => {
        if (typeof ref.pageId !== 'string' || !isMode(ref.mode) || typeof ref.browser !== 'string' || !SUPPORTED_MONITORING_BROWSERS.includes(ref.browser as MonitoringBrowser) || typeof ref.profileFingerprint !== 'string' || typeof ref.batchId !== 'string') throw new Error('Invalid accepted monitoring reference');
        return { pageId: ref.pageId, mode: ref.mode, browserProject: ref.browser as MonitoringBrowser, profileFingerprint: ref.profileFingerprint, batchId: ref.batchId, measuredAt: typeof ref.measuredAt === 'string' ? ref.measuredAt : undefined, reportPath: typeof ref.reportPath === 'string' ? ref.reportPath : undefined };
      });
    });
  }
  if (value.schemaVersion === 1) {
    return value.pages.flatMap((page) => {
      const p = page as Record<string, unknown>; const ref = p.latestAccepted as Record<string, unknown> | undefined;
      if (!ref) return [];
      if (typeof p.pageId !== 'string' || !isMode(ref.mode) || typeof ref.browser !== 'string' || !SUPPORTED_MONITORING_BROWSERS.includes(ref.browser as MonitoringBrowser) || typeof ref.profileFingerprint !== 'string' || typeof ref.batchId !== 'string') throw new Error('Invalid accepted monitoring reference');
      return [{ pageId: p.pageId, mode: ref.mode, browserProject: ref.browser as MonitoringBrowser, profileFingerprint: ref.profileFingerprint, batchId: ref.batchId, measuredAt: typeof ref.measuredAt === 'string' ? ref.measuredAt : undefined, reportPath: typeof ref.reportPath === 'string' ? ref.reportPath : undefined }];
    });
  }
  throw new Error('Unsupported monitoring registry version');
}

function scenario(def: PageDefinition, mode: Mode): Pick<CoverageMatrixCell, 'scenarioType' | 'applicability' | 'applicabilityReason'> {
  const variant = def.variants[mode];
  if (!variant && mode === 'public' && def.variants.auth) {
    return { scenarioType: 'access-check', applicability: 'unknown', applicabilityReason: 'Protected page has no configured public variant; access behavior requires runtime verification.' };
  }
  if (!variant) return { scenarioType: 'unsupported', applicability: 'unsupported', applicabilityReason: `No ${mode} variant is configured.` };
  if (variant.enabled === false || variant.elements.length === 0) {
    return { scenarioType: 'unsupported', applicability: 'unknown', applicabilityReason: `${mode} variant is configured but has no approved executable baseline.` };
  }
  if (mode === 'auth') {
    if (def.variants.auth && def.variants.public) return { scenarioType: 'authenticated-visit', applicability: 'unknown', applicabilityReason: 'Authenticated visit requires a separately verified session.' };
    if (variant.storageState) return { scenarioType: 'measured-app', applicability: 'supported' };
    return { scenarioType: 'measured-app', applicability: 'unknown', applicabilityReason: 'Authenticated storage state is not verified.' };
  }
  if (def.variants.auth && !def.variants.public) return { scenarioType: 'access-check', applicability: 'unknown', applicabilityReason: 'Protected page has no verified public application scenario.' };
  return { scenarioType: 'measured-app', applicability: 'supported' };
}

export function enumerateCoverageMatrix(definitions: PageDefinition[] = getAllPageDefinitions()): CoverageMatrix {
  const seen = new Set<string>();
  const cells: CoverageMatrixCell[] = [];
  for (const def of definitions) {
    for (const mode of MODES) for (const browserProject of SUPPORTED_MONITORING_BROWSERS) {
      const id = `${def.id}:${mode}:${browserProject}`;
      if (seen.has(id)) throw new Error(`Duplicate coverage combination: ${id}`);
      seen.add(id);
      const v = def.variants[mode];
      const classification = scenario(def, mode);
      cells.push({ id, pageId: def.id, pageName: def.name, ...(v?.url ? { url: v.url } : {}), mode, browserProject, ...classification, executionState: 'not-run', acceptanceState: 'not-accepted', latestAccepted: null, profileFingerprint: null });
    }
  }
  return { cells, generatedFrom: 'config/pages.json + playwright.config.ts monitoring browsers' };
}

export function applyAcceptedCoverage(matrix: CoverageMatrix, references: AcceptedCoverageReference[]): CoverageMatrix {
  const cells = matrix.cells.map((cell) => {
    const matches = references.filter((r) => r.pageId === cell.pageId && r.mode === cell.mode && r.browserProject === cell.browserProject && r.profileFingerprint);
    if (!matches.length) return cell;
    const sorted = [...matches].sort((a, b) => (b.measuredAt ?? '').localeCompare(a.measuredAt ?? '') || b.batchId.localeCompare(a.batchId));
    const latestAccepted = sorted[0];
    return { ...cell, acceptanceState: 'accepted' as const, executionState: 'passed' as const, latestAccepted, profileFingerprint: latestAccepted.profileFingerprint };
  });
  return { ...matrix, cells };
}

export function validateCoverageSelection(matrix: CoverageMatrix, pageIds: string[], mode: Mode, browserProjects: string[]): CoverageMatrixCell[] {
  const selected = matrix.cells.filter(c => pageIds.includes(c.pageId) && c.mode === mode && browserProjects.includes(c.browserProject));
  if (selected.length !== pageIds.length * browserProjects.length) throw new Error('Coverage selection does not resolve to a complete matrix selection.');
  for (const cell of selected) {
    if (!cell.url && cell.scenarioType !== 'unsupported') throw new Error(`Coverage cell ${cell.id} has no configured URL`);
  }
  return selected;
}

export function applyAccessCheckOutcome(matrix: CoverageMatrix, input: { pageId: string; browserProject: MonitoringBrowser; outcome: AccessCheckState }): CoverageMatrix {
  return { ...matrix, cells: matrix.cells.map(cell => cell.pageId === input.pageId && cell.mode === 'public' && cell.browserProject === input.browserProject
    ? { ...cell, accessCheckOutcome: input.outcome, executionState: input.outcome === 'navigation-failed' ? 'failed' : 'passed' }
    : cell) };
}
