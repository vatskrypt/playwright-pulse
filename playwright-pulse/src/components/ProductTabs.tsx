import React from 'react';
import {
  Layers,
  Repeat,
  ShoppingBag,
  CreditCard,
  UserCheck,
  Home,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  HelpCircle,
  Globe,
} from 'lucide-react';
import { ProductItem } from '../types/playwright';
import { MonitorBrowser } from '../types/monitor';

interface ProductTabsProps {
  products: ProductItem[];
  selectedProductId: string;
  onSelectProduct: (id: string) => void;
  activeMode?: 'public' | 'auth';
  availableBrowsers?: MonitorBrowser[];
  selectedBrowser?: MonitorBrowser;
  onSelectBrowser?: (browser: MonitorBrowser) => void;
}

const DEFAULT_BROWSERS: MonitorBrowser[] = [
  'chromium',
  'firefox',
  'webkit',
  'chromium-unthrottled',
];

export const ProductTabs: React.FC<ProductTabsProps> = ({
  products,
  selectedProductId,
  onSelectProduct,
  activeMode = 'public',
  availableBrowsers = DEFAULT_BROWSERS,
  selectedBrowser = 'chromium',
  onSelectBrowser,
}) => {
  const getProductIcon = (iconName: string) => {
    switch (iconName) {
      case 'Home':
        return <Home className="w-4 h-4" />;
      case 'ShoppingBag':
        return <ShoppingBag className="w-4 h-4" />;
      case 'CreditCard':
        return <CreditCard className="w-4 h-4" />;
      case 'UserCheck':
        return <UserCheck className="w-4 h-4" />;
      case 'Repeat':
        return <Repeat className="w-4 h-4" />;
      case 'Layers':
      default:
        return <Layers className="w-4 h-4" />;
    }
  };

  const getStatusIcon = (status: 'healthy' | 'degraded' | 'critical' | string) => {
    switch (status) {
      case 'healthy':
      case 'passed':
        return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
      case 'degraded':
      case 'skipped':
        return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
      case 'critical':
      case 'failed':
        return <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />;
      default:
        return <HelpCircle className="w-3.5 h-3.5 text-slate-400" />;
    }
  };

  const formatLcpPreview = (product: ProductItem): string => {
    const metric = product.performance.lcp.metricContract;
    if (metric) {
      if (metric.status === 'measured' && metric.median !== null) {
        return `${(metric.median / 1000).toFixed(2)}s LCP`;
      }
      if (metric.status === 'unavailable') {
        if (metric.fallback) {
          return `${(metric.fallback.value / 1000).toFixed(2)}s †chromium`;
        }
        return 'N/A';
      }
      return 'Not measured';
    }
    // Fallback if metric contract isn't populated (e.g. demo mode)
    if (!Number.isNaN(product.performance.lcp.value)) {
      return `${product.performance.lcp.value}s LCP`;
    }
    return 'Not measured';
  };

  return (
    <div className="w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80">
          <div className="text-xs font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span>{products.length} Monitored Pages</span>
            <span>·</span>
            <span>Native Playwright Synthetic Probers</span>
          </div>

          {/* Browser Selector */}
          {onSelectBrowser && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                <span>Browser:</span>
              </span>
              <div
                role="radiogroup"
                aria-label="Browser selector"
                className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80"
              >
                {availableBrowsers.map((browser) => {
                  const isActive = browser === selectedBrowser;
                  return (
                    <button
                      key={browser}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => onSelectBrowser(browser)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-md transition-all ${
                        isActive
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {browser}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Product Tabs (Responsive for 6 tabs) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2.5 pb-3.5">
          {products.map((product, idx) => {
            const isSelected = product.id === selectedProductId;
            const elementReport = product.monitorReport?.elements;
            const isSkipped = elementReport?.status === 'skipped';
            const errorCount = product.errors.length;
            const isAvailable = product.isAvailableInActiveMode !== false;
            const isDualMode = product.supportedModes && product.supportedModes.length > 1;

            return (
              <button
                key={product.id}
                type="button"
                onClick={() => onSelectProduct(product.id)}
                className={`group relative flex flex-col text-left p-3 rounded-lg transition-all duration-200 border ${
                  !isAvailable
                    ? 'opacity-40 grayscale-[40%] bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                    : isSelected
                    ? 'border-transparent bg-slate-50/95 dark:bg-slate-800/90 text-slate-950 dark:text-white shadow-[0_0_0_1px_rgba(16,185,129,0.50),0_0_24px_-4px_rgba(16,185,129,0.45)]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800/80 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`p-1.5 rounded-md transition-colors ${
                        isSelected
                          ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 group-hover:bg-slate-200/70 dark:group-hover:bg-slate-700/60'
                      }`}
                    >
                      {getProductIcon(product.iconName)}
                    </span>
                    <span
                      className={`text-xs font-mono ${
                        isSelected
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      0{idx + 1}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {/* Dual Mode Status Badges */}
                    {isDualMode ? (
                      <div className="flex items-center gap-0.5" title="Supports both Public & Authenticated variants">
                        <span
                          className={`text-[9px] font-mono px-1 py-0.2 rounded font-bold ${
                            activeMode === 'public'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          P
                        </span>
                        <span
                          className={`text-[9px] font-mono px-1 py-0.2 rounded font-bold ${
                            activeMode === 'auth'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          A
                        </span>
                      </div>
                    ) : product.requiresAuth ? (
                      <span
                        title="Requires Auth Only"
                        className="text-[10px] font-mono px-1 py-0.2 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/80"
                      >
                        Auth
                      </span>
                    ) : (
                      <span
                        title="Public Page Only"
                        className="text-[10px] font-mono px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/80"
                      >
                        Public
                      </span>
                    )}
                    {getStatusIcon(isSkipped ? 'skipped' : product.status)}
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                      {isSkipped ? 'Skipped' : `${product.testSummary.passRate}%`}
                    </span>
                  </div>
                </div>

                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate whitespace-nowrap w-full">
                  {product.name}
                </div>

                {!isAvailable && (
                  <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 mt-1">
                    Not available in {activeMode === 'auth' ? 'Authenticated' : 'Public'}
                  </div>
                )}

                <div className="flex items-center gap-1.5 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {elementReport ? (
                    <>
                      <span className="font-mono tabular-nums">
                        {isSkipped
                          ? 'Skipped'
                          : `${elementReport.missing.length === 0 ? 'Passed' : `${elementReport.missing.length} missing`}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono tabular-nums ${
                          errorCount > 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {errorCount} {errorCount === 1 ? 'issue' : 'issues'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-mono tabular-nums">
                        {product.testSummary.total} tests
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono tabular-nums ${
                          errorCount > 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {errorCount} {errorCount === 1 ? 'error' : 'errors'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums truncate">
                    {formatLcpPreview(product)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
