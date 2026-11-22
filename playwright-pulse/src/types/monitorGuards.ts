import type {
  Mode,
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorPageReport,
} from './monitor';

/** True when a value is the page-level envelope rather than a browser report. */
export function isMonitorPageReport(
  value: MonitorPageReport | MonitorBrowserPageReport | undefined,
): value is MonitorPageReport {
  return Boolean(value && 'pageId' in value && 'browsers' in value);
}

/** Resolve the exact variant/browser report without falling back to another identity. */
export function getBrowserReport(
  page: MonitorPageReport | undefined,
  mode: Mode,
  browser: MonitorBrowser,
): MonitorBrowserPageReport | undefined {
  if (page?.variants) {
    return page.variants[mode]?.browsers?.[browser];
  }
  return page?.browsers?.[browser];
}
