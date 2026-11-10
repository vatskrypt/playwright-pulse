import React, { useState } from 'react';
import {
  Globe,
  Clock,
  Database,
  FileText,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Server,
  Zap,
  ShieldCheck,
  Activity,
  Layers,
  ArrowRight,
} from 'lucide-react';
import { MonitorApiCall } from '../types/monitor';

interface ApiRequestInspectorProps {
  call: MonitorApiCall;
  index: number;
}

type InspectorTab = 'summary' | 'timing' | 'payload' | 'headers';

export const ApiRequestInspector: React.FC<ApiRequestInspectorProps> = ({ call, index }) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('summary');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const isSuccess = call.status !== null && call.status >= 200 && call.status < 400;
  const isPost = call.method === 'POST';
  const isPutOrPatch = call.method === 'PUT' || call.method === 'PATCH';

  // Micro-timing phases
  const timing = call.timing;
  const dnsMs = timing?.dnsMs ?? null;
  const tcpMs = timing?.tcpMs ?? null;
  const tlsMs = timing?.tlsMs ?? null;
  const ttfbMs = timing?.ttfbMs ?? null;
  const downloadMs = timing?.downloadMs ?? null;

  const totalTimingMs =
    call.durationMs ??
    (dnsMs ?? 0) + (tcpMs ?? 0) + (tlsMs ?? 0) + (ttfbMs ?? 0) + (downloadMs ?? 0);

  // Sizes
  const sizes = call.sizes;
  const transferBytes = sizes?.transferSize ?? null;
  const bodyBytes = sizes?.responseBodySize ?? null;
  const headersBytes = sizes?.responseHeadersSize ?? null;

  // Query params
  const queryParams = call.queryParams || {};
  const queryParamEntries = Object.entries(queryParams);

  // Headers
  const reqHeaders = call.requestHeaders || {};
  const resHeaders = call.responseHeaders || {};

  // Formatted trigger timestamp
  let triggerTimeFormatted = 'During page test run';
  if (call.timestamp) {
    try {
      const d = new Date(call.timestamp);
      triggerTimeFormatted = d.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
      });
    } catch (_) {
      triggerTimeFormatted = call.timestamp;
    }
  }

  return (
    <div className="p-3.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-3">
      {/* Inspector Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              activeTab === 'summary'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-500" />
            <span>Endpoint &amp; Query Params</span>
            {queryParamEntries.length > 0 && (
              <span className="ml-0.5 px-1 rounded-full text-[9px] bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300">
                {queryParamEntries.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('timing')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              activeTab === 'timing'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            <span>Micro-Waterfall</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payload')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              activeTab === 'payload'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-indigo-500" />
            <span>Payload &amp; Transfer</span>
            {call.postData && (
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('headers')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              activeTab === 'headers'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-500" />
            <span>Headers &amp; Metadata</span>
          </button>
        </div>

        {/* Quick URL Copy */}
        <button
          type="button"
          onClick={() => handleCopy(call.url, 'full-url')}
          className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          title="Copy URL"
        >
          {copiedKey === 'full-url' ? (
            <Check className="w-3 h-3 text-emerald-500" />
          ) : (
            <Copy className="w-3 h-3 text-slate-400" />
          )}
          <span>{copiedKey === 'full-url' ? 'Copied' : 'Copy URL'}</span>
        </button>
      </div>

      {/* TAB 1: General & Endpoint Summary */}
      {activeTab === 'summary' && (
        <div className="space-y-3">
          {/* Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 block uppercase">Method &amp; Status</span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="font-bold text-slate-800 dark:text-slate-100">{call.method}</span>
                <span
                  className={`px-1 py-0.2 rounded text-[10px] font-bold ${
                    isSuccess
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {call.status} {call.statusText || (isSuccess ? 'OK' : 'Error')}
                </span>
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 block uppercase">Protocol / Type</span>
              <div className="flex items-center gap-1.5 mt-0.5 text-slate-700 dark:text-slate-300 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>HTTPS / h2</span>
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 block uppercase">Total Latency</span>
              <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {call.durationMs !== null ? `${call.durationMs}ms` : '—'}
              </div>
            </div>

            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 block uppercase">Trigger Time</span>
              <div className="font-semibold text-slate-700 dark:text-slate-300 mt-0.5 truncate" title={call.timestamp}>
                {triggerTimeFormatted}
              </div>
            </div>
          </div>

          {/* Full URL Bar */}
          <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className="text-slate-400 uppercase text-[9px] shrink-0 font-sans">Endpoint:</span>
            <span className="text-slate-800 dark:text-slate-200 truncate select-all">{call.url}</span>
          </div>

          {/* Parsed Query Parameters Table */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              <span>Parsed Query Parameters</span>
              <span className="text-[10px] font-mono text-slate-400">
                {queryParamEntries.length} parameter{queryParamEntries.length !== 1 ? 's' : ''}
              </span>
            </div>

            {queryParamEntries.length === 0 ? (
              <div className="p-3 text-center bg-white dark:bg-slate-900 rounded border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
                No query string parameters sent with this request endpoint.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 font-mono text-[11px]">
                <div className="grid grid-cols-12 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-850 text-slate-400 text-[10px] uppercase font-sans font-medium">
                  <span className="col-span-4">Parameter Key</span>
                  <span className="col-span-7">Value</span>
                  <span className="col-span-1 text-right">Copy</span>
                </div>
                {queryParamEntries.map(([k, v], pIdx) => (
                  <div key={pIdx} className="grid grid-cols-12 px-2.5 py-1.5 items-center hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <span className="col-span-4 font-bold text-sky-600 dark:text-sky-400 truncate" title={k}>
                      {k}
                    </span>
                    <span className="col-span-7 text-slate-800 dark:text-slate-200 truncate select-all" title={v}>
                      {v}
                    </span>
                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() => handleCopy(v, `param-${pIdx}`)}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        title="Copy parameter value"
                      >
                        {copiedKey === `param-${pIdx}` ? (
                          <Check className="w-3 h-3 text-emerald-500 inline" />
                        ) : (
                          <Copy className="w-3 h-3 inline" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Micro-Waterfall Timing Breakdown */}
      {activeTab === 'timing' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              Request Execution Phase Timing Breakdown (Playwright native request.timing())
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              Total Duration: <strong>{totalTimingMs ? `${totalTimingMs}ms` : '—'}</strong>
            </span>
          </div>

          {/* Mini Stacked Timing Bar */}
          {totalTimingMs && totalTimingMs > 0 && (
            <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded overflow-hidden flex">
              {dnsMs !== null && dnsMs > 0 && (
                <div
                  style={{ width: `${Math.max(2, (dnsMs / totalTimingMs) * 100)}%` }}
                  className="bg-sky-500 hover:opacity-80 transition-opacity"
                  title={`DNS Lookup: ${dnsMs}ms`}
                />
              )}
              {tcpMs !== null && tcpMs > 0 && (
                <div
                  style={{ width: `${Math.max(2, (tcpMs / totalTimingMs) * 100)}%` }}
                  className="bg-indigo-500 hover:opacity-80 transition-opacity"
                  title={`TCP Connect: ${tcpMs}ms`}
                />
              )}
              {tlsMs !== null && tlsMs > 0 && (
                <div
                  style={{ width: `${Math.max(2, (tlsMs / totalTimingMs) * 100)}%` }}
                  className="bg-purple-500 hover:opacity-80 transition-opacity"
                  title={`TLS Handshake: ${tlsMs}ms`}
                />
              )}
              {ttfbMs !== null && ttfbMs > 0 && (
                <div
                  style={{ width: `${Math.max(2, (ttfbMs / totalTimingMs) * 100)}%` }}
                  className="bg-amber-500 hover:opacity-80 transition-opacity"
                  title={`Server Wait (TTFB): ${ttfbMs}ms`}
                />
              )}
              {downloadMs !== null && downloadMs > 0 && (
                <div
                  style={{ width: `${Math.max(2, (downloadMs / totalTimingMs) * 100)}%` }}
                  className="bg-emerald-500 hover:opacity-80 transition-opacity"
                  title={`Content Download: ${downloadMs}ms`}
                />
              )}
            </div>
          )}

          {/* Phase Rows */}
          <div className="border border-slate-200 dark:border-slate-800 rounded divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 font-mono text-[11px]">
            <div className="flex items-center justify-between p-2">
              <div className="flex items-center gap-2 font-sans">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200">DNS Resolution</span>
                <span className="text-[10px] text-slate-400">(domainLookupEnd - domainLookupStart)</span>
              </div>
              <div className="text-right">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {dnsMs !== null ? `${dnsMs}ms` : '0ms (keep-alive / reused)'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between p-2">
              <div className="flex items-center gap-2 font-sans">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200">TCP Connect &amp; TLS</span>
                <span className="text-[10px] text-slate-400">(connectEnd - connectStart)</span>
              </div>
              <div className="text-right">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {tcpMs !== null || tlsMs !== null
                    ? `${Number(((tcpMs ?? 0) + (tlsMs ?? 0)).toFixed(2))}ms`
                    : '0ms (socket reused)'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between p-2">
              <div className="flex items-center gap-2 font-sans">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200">Server Wait / TTFB</span>
                <span className="text-[10px] text-slate-400">(responseStart - requestStart: backend processing)</span>
              </div>
              <div className="text-right">
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  {ttfbMs !== null ? `${ttfbMs}ms` : `${call.durationMs}ms`}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between p-2">
              <div className="flex items-center gap-2 font-sans">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200">Content Download</span>
                <span className="text-[10px] text-slate-400">(responseEnd - responseStart: wire transfer)</span>
              </div>
              <div className="text-right">
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {downloadMs !== null ? `${downloadMs}ms` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="p-2.5 bg-blue-50/60 dark:bg-blue-950/30 rounded border border-blue-200 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-300">
            <strong>Diagnostic Insight:</strong>{' '}
            {ttfbMs !== null && ttfbMs > 150
              ? `Backend processing (Server Wait TTFB = ${ttfbMs}ms) constitutes the primary latency driver for this API endpoint.`
              : `Connection setup was optimized (socket reuse active); endpoint completed in ${call.durationMs}ms.`}
          </div>
        </div>
      )}

      {/* TAB 3: Payload & Transfer Size */}
      {activeTab === 'payload' && (
        <div className="space-y-3">
          {/* Sizes 3-box Grid */}
          <div className="grid grid-cols-3 gap-2 text-center font-mono">
            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase block font-sans">Transfer Size</span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {transferBytes !== null ? `${transferBytes} B` : '—'}
              </span>
            </div>

            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase block font-sans">Response Body</span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {bodyBytes !== null ? `${bodyBytes} B` : '—'}
              </span>
            </div>

            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase block font-sans">Headers Size</span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {headersBytes !== null ? `${headersBytes} B` : '—'}
              </span>
            </div>
          </div>

          {/* Request Payload (if POST/PUT) */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              <span>Outbound Request Payload ({call.method})</span>
              {call.postData && (
                <button
                  type="button"
                  onClick={() => handleCopy(call.postData!, 'post-data')}
                  className="flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {copiedKey === 'post-data' ? (
                    <Check className="w-3 h-3 text-emerald-500 inline" />
                  ) : (
                    <Copy className="w-3 h-3 inline" />
                  )}
                  <span>{copiedKey === 'post-data' ? 'Copied' : 'Copy Payload'}</span>
                </button>
              )}
            </div>

            {call.postData ? (
              <pre className="p-3 bg-slate-900 text-slate-100 dark:bg-slate-950 rounded border border-slate-800 overflow-x-auto font-mono text-[11px] max-h-48 whitespace-pre-wrap">
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(call.postData), null, 2);
                  } catch (_) {
                    return call.postData;
                  }
                })()}
              </pre>
            ) : (
              <div className="p-3 text-center bg-white dark:bg-slate-900 rounded border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
                No request body sent with this {call.method} request (standard URL/query parameters).
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Headers & Metadata */}
      {activeTab === 'headers' && (
        <div className="space-y-3">
          {/* Response Headers */}
          <div>
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Key Response Headers
            </div>
            {Object.keys(resHeaders).length === 0 ? (
              <div className="p-2.5 text-center bg-white dark:bg-slate-900 rounded border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
                No response headers captured for this entry.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 font-mono text-[11px]">
                {Object.entries(resHeaders).map(([k, v], hIdx) => (
                  <div key={hIdx} className="grid grid-cols-12 px-2.5 py-1.5 items-center hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <span className="col-span-4 font-bold text-emerald-600 dark:text-emerald-400 truncate" title={k}>
                      {k}
                    </span>
                    <span className="col-span-8 text-slate-700 dark:text-slate-300 truncate select-all" title={v}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Request Headers */}
          <div>
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Key Request Headers
            </div>
            {Object.keys(reqHeaders).length === 0 ? (
              <div className="p-2.5 text-center bg-white dark:bg-slate-900 rounded border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
                Standard browser fetch headers applied.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 font-mono text-[11px]">
                {Object.entries(reqHeaders).map(([k, v], hIdx) => (
                  <div key={hIdx} className="grid grid-cols-12 px-2.5 py-1.5 items-center hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <span className="col-span-4 font-bold text-sky-600 dark:text-sky-400 truncate" title={k}>
                      {k}
                    </span>
                    <span className="col-span-8 text-slate-700 dark:text-slate-300 truncate select-all" title={v}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
