/**
 * @file src/components/DiscoveryViewer.tsx
 * Interactive UI for inspecting discovered DOM elements, selecting candidate selectors,
 * approving them into config/pages.json, and running baseline checks.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  CheckCircle2,
  AlertCircle,
  Play,
  Compass,
  Layers,
  ShieldCheck,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  CheckSquare,
  Pin,
  Clock,
  Copy,
  MapPin,
  FolderTree,
  Zap,
  Eye,
} from 'lucide-react';
import { stopDiscoverWatch } from '../data/testRunnerClient';
import { InteractionDetails } from './InteractionDetails';
import type { ElementInteractionMetadata } from '../../../playwright-perf/src/interactionSchema';

interface CandidateSelector {
  strategy: string;
  selector: string;
  playwrightExpression?: string;
  isUnique: boolean;
  verified: boolean;
  approved: boolean;
}

interface ElementPosition {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportZone: 'top' | 'middle' | 'bottom';
  pageZone: 'top' | 'middle' | 'bottom';
}

interface DiscoveredElement {
  interaction?: Partial<ElementInteractionMetadata>;
  id: string;
  text: string;
  title?: string | null;
  description?: string | null;
  tagName: string;
  role?: string;
  region?: string;
  regionConfidence?: 'landmark' | 'heuristic';
  unknownReason?: string;
  componentType?: string;
  containerPath?: string;
  containerSelector?: string;
  position?: ElementPosition;
  isFixedOrSticky?: boolean;
  isOverlay?: boolean;
  overlayType?: string;
  frameContext?: string;
  frameSelector?: string;
  framePath?: string;
  appearsAfter?: string;
  transient?: boolean;
  triggeredBy?: string;
  isDuplicateAcrossRegions?: boolean;
  isDynamic: boolean;
  dynamicClassification?: string;
  isForegroundOverlay?: boolean;
  existsInOtherMode?: boolean;
  variantAvailability?: 'both' | 'public' | 'auth';
  candidateSelectors: CandidateSelector[];
  bestSelector: string;
  isAlreadyMonitored: boolean;
}

const REGION_META: Record<
  string,
  { label: string; shortLabel: string; badgeClass: string; order: number }
> = {
  'top-bar': {
    label: 'Top bar',
    shortLabel: 'Top bar',
    badgeClass:
      'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
    order: 1,
  },
  'primary-nav': {
    label: 'Primary nav',
    shortLabel: 'Primary nav',
    badgeClass:
      'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    order: 2,
  },
  'sidebar-nav': {
    label: 'Sidebar nav',
    shortLabel: 'Sidebar nav',
    badgeClass:
      'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800',
    order: 3,
  },
  hero: {
    label: 'Hero',
    shortLabel: 'Hero',
    badgeClass:
      'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800',
    order: 4,
  },
  'main-content': {
    label: 'Main content',
    shortLabel: 'Main',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    order: 5,
  },
  sidebar: {
    label: 'Sidebar',
    shortLabel: 'Sidebar',
    badgeClass:
      'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800',
    order: 6,
  },
  footer: {
    label: 'Footer',
    shortLabel: 'Footer',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    order: 7,
  },
  modal: {
    label: 'Modal',
    shortLabel: 'Modal',
    badgeClass:
      'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800',
    order: 8,
  },
  'popup/popover': {
    label: 'Popup / Popover',
    shortLabel: 'Popover',
    badgeClass:
      'bg-fuchsia-50 dark:bg-fuchsia-950/60 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-800',
    order: 9,
  },
  'dropdown/menu': {
    label: 'Dropdown / Menu',
    shortLabel: 'Dropdown',
    badgeClass:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    order: 10,
  },
  'cookie-banner': {
    label: 'Cookie banner',
    shortLabel: 'Cookie',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    order: 11,
  },
  toast: {
    label: 'Toast',
    shortLabel: 'Toast',
    badgeClass:
      'bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800',
    order: 12,
  },
  'sticky-floating': {
    label: 'Sticky / Floating',
    shortLabel: 'Floating',
    badgeClass:
      'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    order: 13,
  },
  unknown: {
    label: 'Unknown',
    shortLabel: 'Unknown',
    badgeClass:
      'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700',
    order: 99,
  },
};

const COMPONENT_LABELS: Record<string, string> = {
  button: 'Button',
  link: 'Link',
  'nav-link': 'Nav link',
  input: 'Input',
  combobox: 'Combobox',
  tab: 'Tab',
  checkbox: 'Checkbox',
  'menu-item': 'Menu item',
  'icon-button': 'Icon button',
  'card-link': 'Card link',
  heading: 'Heading',
  'text-block': 'Text block',
  other: 'Element',
};

interface PageSummary {
  id: string;
  name: string;
  url: string;
  requiresAuth: boolean;
  supportedModes?: ('public' | 'auth')[];
  elementCount: number;
  hasInteractions: boolean;
  hasDiscoveryReport: boolean;
}

interface DiscoveryViewerProps {
  initialPageId?: string;
  activeMode?: 'public' | 'auth';
  onSelectProduct?: (pageId: string) => void;
  onRunScan?: (pageId: string, mode?: 'public' | 'auth') => void;
  onRunInteractiveWatch?: (
    pageId: string,
    mode?: 'public' | 'auth',
    watchMinutes?: number
  ) => void;
  onRunElements?: (pageId: string, mode?: 'public' | 'auth') => void;
  isTestRunning?: boolean;
  isWatchRunning?: boolean;
  isStaticHost?: boolean;
}

export const DiscoveryViewer: React.FC<DiscoveryViewerProps> = ({
  initialPageId = 'vest-call',
  activeMode = 'public',
  onSelectProduct,
  onRunScan,
  onRunInteractiveWatch,
  onRunElements,
  isTestRunning = false,
  isWatchRunning = false,
  isStaticHost = false,
}) => {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>(initialPageId);
  const [viewerMode, setViewerMode] = useState<'public' | 'auth'>(activeMode);
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [watchMinutes, setWatchMinutes] = useState<number>(2);
  const [scanType, setScanType] = useState<'watch' | 'quick'>('watch');
  const [scanTypeDropdownOpen, setScanTypeDropdownOpen] = useState<boolean>(false);
  const scanDropdownRef = useRef<HTMLDivElement | null>(null);
  const [stoppingWatch, setStoppingWatch] = useState<boolean>(false);
  const prevRunningRef = useRef<boolean>(isTestRunning);
  const [loading, setLoading] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<any>(null);
  const [selectedSelectors, setSelectedSelectors] = useState<Set<string>>(new Set());
  const [customSelectors, setCustomSelectors] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRegions, setSelectedRegions] = useState<Set<string>>(new Set());
  const [regionDropdownOpen, setRegionDropdownOpen] = useState<boolean>(false);
  const [filterComponentType, setFilterComponentType] = useState<string>('all');
  const [filterFrame, setFilterFrame] = useState<string>('all');
  const [filterTransientOnly, setFilterTransientOnly] = useState<boolean>(false);
  const [filterUnapprovedOnly, setFilterUnapprovedOnly] = useState<boolean>(false);
  const [filterUniqueOnly, setFilterUniqueOnly] = useState<boolean>(false);
  const [filterVariantOnly, setFilterVariantOnly] = useState<'all' | 'current_only' | 'both'>('all');
  const [groupByRegion, setGroupByRegion] = useState<boolean>(false);
  const [collapsedRegions, setCollapsedRegions] = useState<Set<string>>(new Set());
  const [executionOutput, setExecutionOutput] = useState<{
    action: string;
    stdout: string;
    stderr: string;
    success: boolean;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);

  useEffect(() => {
    setViewerMode(activeMode);
  }, [activeMode]);

  useEffect(() => {
    if (initialPageId) {
      setSelectedPageId(initialPageId);
    }
  }, [initialPageId]);

  const showToast = (
    text: string,
    type: 'success' | 'error' | 'info' = 'success'
  ) => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const fetchPages = useCallback(async () => {
    if (isStaticHost) {
      setPages([
        { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: true, supportedModes: ['auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-monitor', name: 'VestMonitor', url: 'https://vestmind.in/portfolio-monitor', requiresAuth: true, supportedModes: ['auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: true, hasDiscoveryReport: false },
        { id: 'vest-folio', name: 'VestFolio', url: 'https://vestmind.in/portfolio-analysis', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-fire', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-home', name: 'VestMind Home', url: 'https://vestmind.in/', requiresAuth: false, supportedModes: ['public'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
      ]);
      return;
    }

    try {
      const res = await fetch('/api/pages');
      const data = await res.json();
      if (data.success && Array.isArray(data.pages)) {
        setPages(data.pages);
        if (!selectedPageId && data.pages.length > 0) {
          setSelectedPageId(data.pages[0].id);
        }
      }
    } catch {
      // Fallback default pages
      setPages([
        { id: 'vest-call', name: 'VestCall', url: 'https://vestmind.in/stock-intel', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: true, hasDiscoveryReport: false },
        { id: 'vest-folio', name: 'VestFolio', url: 'https://vestmind.in/portfolio-analysis', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-studio', name: 'VestStudio', url: 'https://vestmind.in/portfolio-studio', requiresAuth: true, supportedModes: ['auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-monitor', name: 'VestMonitor', url: 'https://vestmind.in/portfolio-monitor', requiresAuth: true, supportedModes: ['auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-fire', name: 'VestFire', url: 'https://vestmind.in/fire-number', requiresAuth: false, supportedModes: ['public', 'auth'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
        { id: 'vest-home', name: 'VestMind Home', url: 'https://vestmind.in/', requiresAuth: false, supportedModes: ['public'], elementCount: 0, hasInteractions: false, hasDiscoveryReport: false },
      ]);
    }
  }, [selectedPageId, isStaticHost]);

  const selectedPageSummary = pages.find((p) => p.id === selectedPageId);
  const supportedModes: ('public' | 'auth')[] =
    selectedPageSummary?.supportedModes && selectedPageSummary.supportedModes.length > 0
      ? selectedPageSummary.supportedModes
      : statusData?.supportedModes && statusData.supportedModes.length > 0
      ? statusData.supportedModes
      : selectedPageSummary?.requiresAuth
      ? ['auth']
      : ['public', 'auth'];
  const supportsPublic = supportedModes.includes('public');
  const supportsAuth = supportedModes.includes('auth');
  const effectiveMode: 'public' | 'auth' =
    viewerMode === 'auth' && supportsAuth
      ? 'auth'
      : viewerMode === 'public' && supportsPublic
      ? 'public'
      : supportedModes[0];

  // Keep viewerMode clamped to supportedModes whenever page switches
  useEffect(() => {
    if (!supportedModes.includes(viewerMode)) {
      setViewerMode(supportedModes[0]);
    }
    if (supportedModes.length < 2 && compareMode) {
      setCompareMode(false);
    }
  }, [selectedPageId, supportedModes, viewerMode, compareMode]);

  useEffect(() => {
    if (!compareMode) {
      setFilterVariantOnly('all');
    }
  }, [compareMode, selectedPageId, effectiveMode]);

  // Close scan dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        scanDropdownRef.current &&
        !scanDropdownRef.current.contains(e.target as Node)
      ) {
        setScanTypeDropdownOpen(false);
      }
    };
    if (scanTypeDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [scanTypeDropdownOpen]);

  const fetchDiscoveryData = useCallback(async (pageId: string, mode?: 'public' | 'auth') => {
    if (isStaticHost) {
      setStatusData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const modeParam = mode ? `?mode=${mode}` : '';
      const res = await fetch(`/api/discovery/${pageId}${modeParam}`);
      if (!res.ok) {
        throw new Error(`Status ${res.status}`);
      }
      const data = await res.json();
      if (data.success) {
        setStatusData(data);
      } else {
        setStatusData(null);
      }
    } catch {
      setStatusData(null);
    } finally {
      setLoading(false);
    }
  }, [isStaticHost]);

  useEffect(() => {
    void fetchPages();
  }, [fetchPages]);

  useEffect(() => {
    if (selectedPageId) {
      void fetchDiscoveryData(selectedPageId, effectiveMode);
      setSelectedSelectors(new Set());
      setCustomSelectors({});
    }
  }, [selectedPageId, effectiveMode, fetchDiscoveryData]);

  useEffect(() => {
    if (!isTestRunning) {
      setStoppingWatch(false);
    }
    if (prevRunningRef.current && !isTestRunning && selectedPageId) {
      void fetchDiscoveryData(selectedPageId, effectiveMode);
      void fetchPages();
    }
    prevRunningRef.current = isTestRunning;
  }, [isTestRunning, selectedPageId, effectiveMode, fetchDiscoveryData, fetchPages]);

  const handleToggleSelect = (selector: string) => {
    const next = new Set(selectedSelectors);
    if (next.has(selector)) {
      next.delete(selector);
    } else {
      next.add(selector);
    }
    setSelectedSelectors(next);
  };

  const handleSelectAllFiltered = (elements: DiscoveredElement[]) => {
    const next = new Set(selectedSelectors);
    const unapproved = elements.filter((e) => !e.isAlreadyMonitored);

    const allCurrentlySelected = unapproved.every((e) => {
      const sel = customSelectors[e.id] || e.bestSelector;
      return next.has(sel);
    });

    if (allCurrentlySelected) {
      unapproved.forEach((e) => {
        const sel = customSelectors[e.id] || e.bestSelector;
        next.delete(sel);
      });
    } else {
      unapproved.forEach((e) => {
        const sel = customSelectors[e.id] || e.bestSelector;
        next.add(sel);
      });
    }
    setSelectedSelectors(next);
  };

  const handleApproveBatch = async () => {
    if (selectedSelectors.size === 0) return;
    setActionLoading('approve');

    try {
      const elementsToApprove = Array.from(selectedSelectors).map((sel) => {
        const el = statusData?.elements?.find((e: DiscoveredElement) => {
          const active = customSelectors[e.id] || e.bestSelector;
          return active === sel;
        });
        const labelBase = el?.title || el?.text || `Discovered ${sel}`;
        const regLabel = el?.region ? REGION_META[el.region]?.shortLabel || el.region : '';
        const nameWithRegion =
          el?.isDuplicateAcrossRegions && regLabel
            ? `${labelBase.slice(0, 26)} (${regLabel})`
            : labelBase.slice(0, 36);
        return {
          ...el?.interaction,
          name: nameWithRegion,
          selector: sel,
          check: el?.interaction?.expectedState || 'visible' as const,
          optional: Boolean(el?.transient),
          region: el?.region,
          componentType: el?.componentType,
          containerSelector: el?.containerSelector,
          frameContext: el?.frameContext || 'main',
          frame: el?.frameSelector,
          transient: Boolean(el?.transient),
          triggeredBy: el?.interaction?.interactionPath ? undefined : el?.triggeredBy,
        };
      });

      const res = await fetch(`/api/discovery/${selectedPageId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ elements: elementsToApprove, mode: effectiveMode }),
      });
      const data = await res.json();

      if (data.success) {
        showToast(
          `Successfully approved ${data.addedCount} elements to config/pages.json (${effectiveMode} variant)!`,
          'success'
        );
        setSelectedSelectors(new Set());
        void fetchDiscoveryData(selectedPageId, effectiveMode);
        void fetchPages();
      } else {
        showToast(data.error || 'Failed to approve elements', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error executing approval request', 'error');
    } finally {
      setActionLoading(null);
    }
  };

  // Filter elements
  const allElements: DiscoveredElement[] = statusData?.elements || [];

  // Available regions & component types in current page
  const regionCounts = allElements.reduce<Record<string, number>>((acc, el) => {
    const r = el.region || 'main-content';
    acc[r] = (acc[r] || 0) + 1;
    return acc;
  }, {});

  const availableRegions = Object.keys(regionCounts).sort(
    (a, b) => (REGION_META[a]?.order ?? 50) - (REGION_META[b]?.order ?? 50)
  );

  const availableComponentTypes = Array.from(
    new Set(allElements.map((el) => el.componentType || 'other'))
  ).sort();

  const toggleRegionFilter = (regionKey: string) => {
    const next = new Set(selectedRegions);
    if (next.has(regionKey)) {
      next.delete(regionKey);
    } else {
      next.add(regionKey);
    }
    setSelectedRegions(next);
  };

  const toggleCollapseRegion = (regionKey: string) => {
    const next = new Set(collapsedRegions);
    if (next.has(regionKey)) {
      next.delete(regionKey);
    } else {
      next.add(regionKey);
    }
    setCollapsedRegions(next);
  };

  const filteredElements = allElements.filter((el) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchText = el.text.toLowerCase().includes(q);
      const matchTitle = el.title?.toLowerCase().includes(q) || false;
      const matchDesc = el.description?.toLowerCase().includes(q) || false;
      const matchTag = el.tagName.toLowerCase().includes(q);
      const matchRole = el.role?.toLowerCase().includes(q) || false;
      const matchRegion =
        (el.region?.toLowerCase().includes(q) || false) ||
        (REGION_META[el.region || '']?.label.toLowerCase().includes(q) || false);
      const matchComp =
        (el.componentType?.toLowerCase().includes(q) || false) ||
        (COMPONENT_LABELS[el.componentType || '']?.toLowerCase().includes(q) || false);
      const matchContainerPath = el.containerPath?.toLowerCase().includes(q) || false;
      const matchSel = el.candidateSelectors.some(
        (c) =>
          c.selector.toLowerCase().includes(q) ||
          (c.playwrightExpression?.toLowerCase().includes(q) ?? false)
      );
      if (
        !matchText &&
        !matchTitle &&
        !matchDesc &&
        !matchTag &&
        !matchRole &&
        !matchRegion &&
        !matchComp &&
        !matchContainerPath &&
        !matchSel
      ) {
        return false;
      }
    }

    if (selectedRegions.size > 0) {
      const reg = el.region || 'main-content';
      if (!selectedRegions.has(reg)) return false;
    }

    if (filterComponentType !== 'all') {
      if ((el.componentType || 'other') !== filterComponentType) return false;
    }

    if (filterFrame !== 'all') {
      const isMainFrame =
        !el.frameContext || el.frameContext === 'main' || el.framePath === 'Main Document';
      if (filterFrame === 'main' && !isMainFrame) return false;
      if (filterFrame === 'iframe' && isMainFrame) return false;
    }

    if (filterTransientOnly && !el.transient) {
      return false;
    }

    if (filterUnapprovedOnly && el.isAlreadyMonitored) {
      return false;
    }

    if (filterUniqueOnly) {
      const activeSel = customSelectors[el.id] || el.bestSelector;
      const cand = el.candidateSelectors.find((c) => c.selector === activeSel);
      if (!cand?.isUnique) return false;
    }

    if (compareMode && statusData?.hasOtherModeReport && filterVariantOnly !== 'all') {
      if (filterVariantOnly === 'current_only' && el.existsInOtherMode) return false;
      if (filterVariantOnly === 'both' && !el.existsInOtherMode) return false;
    }

    return true;
  });

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (selectedRegions.size > 0 ? 1 : 0) +
    (filterComponentType !== 'all' ? 1 : 0) +
    (filterFrame !== 'all' ? 1 : 0) +
    (filterTransientOnly ? 1 : 0) +
    (filterUnapprovedOnly ? 1 : 0) +
    (filterUniqueOnly ? 1 : 0) +
    (compareMode && filterVariantOnly !== 'all' ? 1 : 0);

  const hasActiveFiltersOrSelection =
    activeFilterCount > 0 || selectedSelectors.size > 0;

  const filteredIndexMap = new Map<string, number>();
  filteredElements.forEach((el, idx) => {
    filteredIndexMap.set(el.id, idx + 1);
  });

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedRegions(new Set());
    setFilterComponentType('all');
    setFilterFrame('all');
    setFilterTransientOnly(false);
    setFilterUnapprovedOnly(false);
    setFilterUniqueOnly(false);
    setFilterVariantOnly('all');
  };

  const groupedElements = availableRegions
    .map((regKey) => ({
      region: regKey,
      meta: REGION_META[regKey] || REGION_META.unknown,
      items: filteredElements.filter((e) => (e.region || 'main-content') === regKey),
    }))
    .filter((g) => g.items.length > 0);

  const currentPage = pages.find((p) => p.id === selectedPageId);

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border text-sm font-medium ${
            toastMessage.type === 'success'
              ? 'bg-emerald-950 text-emerald-200 border-emerald-800'
              : toastMessage.type === 'error'
              ? 'bg-rose-950 text-rose-200 border-rose-800'
              : 'bg-sky-950 text-sky-200 border-sky-800'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Static Hosted Notice */}
      {isStaticHost && (
        <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              DOM Discovery Requires Local Development Server
            </div>
            <p className="text-[11px] opacity-90">
              Live DOM scans and approving new selectors into <code className="font-mono">config/pages.json</code> require filesystem and local browser access via <code className="font-mono">npm run dev</code>. Run <code className="font-mono">npm run discover</code> locally, commit changes, and push to sync updates.
            </p>
          </div>
        </div>
      )}

      {/* Header & Page Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-6 h-6 text-teal-600 dark:text-teal-400" />
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Discovered Dynamic DOM Elements
              </h1>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-semibold border border-teal-200 dark:border-teal-800">
                Temporal Observer
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Inspect dynamically classified DOM elements, modals, iframes, and alternative candidate selectors captured by Playwright&apos;s 15s MutationObserver
            </p>
          </div>

          {/* Quick Actions (Run Scan Split-Button / Check Elements) */}
          <div className="flex items-center gap-2 flex-wrap">
            {isWatchRunning ? (
              <button
                type="button"
                disabled={stoppingWatch}
                onClick={async () => {
                  setStoppingWatch(true);
                  try {
                    await stopDiscoverWatch();
                  } catch {
                    setStoppingWatch(false);
                  }
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white transition-colors shadow-xs animate-pulse"
                title="Gracefully end watch session and save all captured elements"
              >
                {stoppingWatch ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{stoppingWatch ? 'Saving Scan...' : 'Stop & Save Scan'}</span>
              </button>
            ) : (
              (onRunInteractiveWatch || onRunScan) && (
                <div
                  ref={scanDropdownRef}
                  className="relative inline-flex items-center rounded-lg shadow-xs"
                >
                  {/* Left: Main Action Button */}
                  <button
                    type="button"
                    data-testid="main-scan-btn"
                    disabled={isTestRunning}
                    onClick={() => {
                      if (scanType === 'watch' && onRunInteractiveWatch) {
                        onRunInteractiveWatch(selectedPageId, effectiveMode, watchMinutes);
                      } else if (onRunScan) {
                        onRunScan(selectedPageId, effectiveMode);
                      }
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-l-lg text-white disabled:opacity-50 transition-colors ${
                      scanType === 'watch'
                        ? 'bg-teal-600 hover:bg-teal-700'
                        : 'bg-slate-700 hover:bg-slate-800'
                    }`}
                    title={
                      scanType === 'watch'
                        ? `Open visible browser & poll every 0.5s up to ${watchMinutes}m (headed)`
                        : `Automated 15s mutation observer scan (headless)`
                    }
                  >
                    {scanType === 'watch' ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {scanType === 'watch'
                        ? `Interactive Watch (${watchMinutes}m)`
                        : `Quick Scan (${effectiveMode === 'auth' ? 'Auth' : 'Public'})`}
                    </span>
                  </button>

                  {/* Duration Selector when Interactive Watch is selected */}
                  {scanType === 'watch' && onRunInteractiveWatch && (
                    <select
                      aria-label="Interactive watch max minutes"
                      disabled={isTestRunning}
                      value={watchMinutes}
                      onChange={(e) => setWatchMinutes(Number(e.target.value))}
                      className="px-1.5 py-1.5 text-xs font-mono font-semibold bg-teal-700 hover:bg-teal-800 text-teal-50 border-l border-teal-500/50 focus:outline-none disabled:opacity-50 cursor-pointer"
                      title="Max watch duration (1–10 minutes)"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((m) => (
                        <option key={m} value={m}>
                          {m}m
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Right: Dropdown Toggle to switch between Quick Scan & Interactive Watch */}
                  <button
                    type="button"
                    disabled={isTestRunning}
                    onClick={() => setScanTypeDropdownOpen((prev) => !prev)}
                    className={`px-2 py-1.5 text-xs font-semibold rounded-r-lg border-l text-white disabled:opacity-50 transition-colors ${
                      scanType === 'watch'
                        ? 'bg-teal-700 hover:bg-teal-800 border-teal-500/50'
                        : 'bg-slate-800 hover:bg-slate-900 border-slate-600'
                    }`}
                    title="Choose scan mode: Interactive Watch or Quick Scan"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>

                  {/* Mode Dropdown Menu */}
                  {scanTypeDropdownOpen && (
                    <div
                      data-testid="scan-mode-menu"
                      className="absolute right-0 top-full mt-1.5 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden text-xs"
                    >
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                        Scan Mode
                      </div>
                      <button
                        type="button"
                        data-testid="opt-watch-scan"
                        onClick={() => {
                          setScanType('watch');
                          setScanTypeDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors ${
                          scanType === 'watch'
                            ? 'bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-semibold'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <Eye className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium">Interactive Watch</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                            Headed browser, polls DOM every 0.5s for up to 10m. Stop anytime to save.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        data-testid="opt-quick-scan"
                        onClick={() => {
                          setScanType('quick');
                          setScanTypeDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors ${
                          scanType === 'quick'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-medium">Quick Scan</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                            Automated 15s mutation observer scan (headless background).
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              )
            )}

            {onRunElements && (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={() => onRunElements(selectedPageId, effectiveMode)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 transition-colors shadow-xs"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Baseline Check</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void fetchDiscoveryData(selectedPageId, effectiveMode)}
              disabled={loading}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh discovery status"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Page Tabs & Mode Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex items-center gap-2 overflow-x-auto">
            {pages.map((p) => {
              const isSelected = p.id === selectedPageId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPageId(p.id);
                    onSelectProduct?.(p.id);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{p.name}</span>
                  {p.hasDiscoveryReport ? (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isSelected ? 'bg-emerald-400' : 'bg-emerald-500'
                      }`}
                      title="Discovery report available"
                    />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-full bg-slate-400/50"
                      title="No discovery report yet"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Discovery Viewer Mode Switcher & Compare */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="radiogroup"
              aria-label="Discovery Mode Selector"
              className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                role="radio"
                disabled={!supportsPublic}
                aria-disabled={!supportsPublic}
                aria-checked={effectiveMode === 'public'}
                onClick={() => supportsPublic && setViewerMode('public')}
                title={
                  !supportsPublic
                    ? `${selectedPageSummary?.name || selectedPageId} is authenticated-only (no public mode)`
                    : 'View Public DOM discovery scan'
                }
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-all ${
                  !supportsPublic
                    ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-600 line-through decoration-slate-500/50'
                    : effectiveMode === 'public'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Public scan
              </button>
              <button
                type="button"
                role="radio"
                disabled={!supportsAuth}
                aria-disabled={!supportsAuth}
                aria-checked={effectiveMode === 'auth'}
                onClick={() => supportsAuth && setViewerMode('auth')}
                title={
                  !supportsAuth
                    ? `${selectedPageSummary?.name || selectedPageId} is public-only (no auth mode)`
                    : 'View Authenticated DOM discovery scan'
                }
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-all ${
                  !supportsAuth
                    ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-600 line-through decoration-slate-500/50'
                    : effectiveMode === 'auth'
                    ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Auth scan
              </button>
            </div>

            {supportsPublic && supportsAuth && statusData?.hasOtherModeReport && (
              <button
                type="button"
                onClick={() => setCompareMode((prev) => !prev)}
                className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-all ${
                  compareMode
                    ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-700 font-semibold'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:text-slate-900'
                }`}
              >
                {compareMode ? 'Comparing variants' : 'Compare Public vs Auth'}
              </button>
            )}
          </div>
        </div>

        {/* Selected Page Stats Row */}
        {statusData && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-slate-500 uppercase">
                Monitored in Baseline
              </div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
                {statusData.monitoredElementCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                In config/pages.json
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-slate-500 uppercase">
                Discovered Total
              </div>
              <div className="text-xl font-bold font-mono text-teal-600 dark:text-teal-400 mt-0.5">
                {statusData.discoveredElementCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Observed in dynamic scan
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 uppercase">
                Approved Baseline
              </div>
              <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {statusData.approvedCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Already in active specs
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                Unapproved Candidates
              </div>
              <div className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                {statusData.unapprovedCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Ready to promote
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Elements Table Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* Filter Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-3 bg-slate-50/50 dark:bg-slate-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              {/* Search Box */}
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search text, region, component, container path, or selector..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              {/* Region Multi-Select Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setRegionDropdownOpen((prev) => !prev)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border font-mono transition-colors ${
                    selectedRegions.size > 0
                      ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-200 font-semibold'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>
                    {selectedRegions.size === 0
                      ? 'All Regions'
                      : `${selectedRegions.size} Region${selectedRegions.size > 1 ? 's' : ''}`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                </button>

                {regionDropdownOpen && (
                  <div className="absolute left-0 mt-1.5 w-60 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-30 p-2 space-y-1">
                    <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-slate-800 text-[10px] font-mono text-slate-500">
                      <span>Filter by Page Region</span>
                      {selectedRegions.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedRegions(new Set())}
                          className="text-teal-600 dark:text-teal-400 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="max-h-60 overflow-y-auto space-y-0.5 py-1">
                      {availableRegions.map((regKey) => {
                        const meta = REGION_META[regKey] || REGION_META.unknown;
                        const checked = selectedRegions.has(regKey);
                        return (
                          <label
                            key={regKey}
                            className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer text-xs font-mono"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRegionFilter(regKey)}
                                className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
                              />
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400">
                              {regionCounts[regKey] || 0}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Component Type Filter */}
              <select
                value={filterComponentType}
                onChange={(e) => setFilterComponentType(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 font-mono focus:outline-none"
                title="Filter by Component Type"
              >
                <option value="all">All Components</option>
                {availableComponentTypes.map((comp) => (
                  <option key={comp} value={comp}>
                    {COMPONENT_LABELS[comp] || comp}
                  </option>
                ))}
              </select>

              {/* Frame Filter */}
              <select
                value={filterFrame}
                onChange={(e) => setFilterFrame(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 font-mono focus:outline-none"
                title="Filter by Frame Context"
              >
                <option value="all">All Frames</option>
                <option value="main">Main Document Only</option>
                <option value="iframe">Iframes Only</option>
              </select>
            </div>

            {/* Checkboxes & Group by Region Toggle */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer select-none font-mono">
                <input
                  type="checkbox"
                  checked={filterTransientOnly}
                  onChange={(e) => setFilterTransientOnly(e.target.checked)}
                  className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
                />
                <span>Transient Only</span>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer select-none font-mono">
                <input
                  type="checkbox"
                  checked={filterUnapprovedOnly}
                  onChange={(e) => setFilterUnapprovedOnly(e.target.checked)}
                  className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
                />
                <span>Unapproved Only</span>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer select-none font-mono">
                <input
                  type="checkbox"
                  checked={filterUniqueOnly}
                  onChange={(e) => setFilterUniqueOnly(e.target.checked)}
                  className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600"
                />
                <span>Unique Only</span>
              </label>

              <button
                type="button"
                onClick={() => setGroupByRegion((prev) => !prev)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs transition-colors ${
                  groupByRegion
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
                title="Group discovered elements by page region"
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>Group by region</span>
              </button>
            </div>
          </div>

          {/* Quick Region Filter Pills */}
          {availableRegions.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">
                Regions:
              </span>
              {availableRegions.map((regKey) => {
                const meta = REGION_META[regKey] || REGION_META.unknown;
                const active = selectedRegions.has(regKey);
                return (
                  <button
                    key={regKey}
                    type="button"
                    onClick={() => toggleRegionFilter(regKey)}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition-all flex items-center gap-1 ${
                      active
                        ? `${meta.badgeClass} ring-1 ring-current font-bold`
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span>{meta.label}</span>
                    <span className="opacity-60">({regionCounts[regKey]})</span>
                  </button>
                );
              })}
              {selectedRegions.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedRegions(new Set())}
                  className="text-[10px] font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-1.5"
                >
                  Reset
                </button>
              )}
            </div>
          )}
        </div>

        {/* Public vs Auth Variant Comparison Bar */}
        {compareMode && statusData?.hasOtherModeReport && (
          <div
            data-testid="variant-comparison-bar"
            className="px-4 py-2.5 bg-purple-50/90 dark:bg-purple-950/50 border-b border-purple-200 dark:border-purple-800/70 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
          >
            <div className="flex flex-wrap items-center gap-2 text-purple-900 dark:text-purple-200">
              <span className="font-bold uppercase text-[10px] tracking-wider px-1.5 py-0.5 rounded bg-purple-200/70 dark:bg-purple-900/80 text-purple-800 dark:text-purple-200">
                Public vs Auth Diff
              </span>
              <span className="text-[11px]">
                Both modes:{' '}
                <strong>{statusData.otherModeSummary?.sharedCount ?? 0}</strong>
              </span>
              <span className="text-purple-400">·</span>
              <span className="text-[11px]">
                Only in {effectiveMode === 'auth' ? 'Auth' : 'Public'}:{' '}
                <strong>{statusData.otherModeSummary?.onlyInActiveCount ?? 0}</strong>
              </span>
              <span className="text-purple-400">·</span>
              <span className="text-[11px]">
                Only in {effectiveMode === 'auth' ? 'Public' : 'Auth'}:{' '}
                <strong>{statusData.otherModeSummary?.onlyInOtherCount ?? 0}</strong>
                {typeof statusData.otherModeSummary?.totalElements === 'number' && (
                  <span className="opacity-70 ml-1">
                    ({statusData.otherModeSummary.totalElements} total)
                  </span>
                )}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${allElements.length})` },
                  {
                    id: 'current_only',
                    label: `Only in ${effectiveMode === 'auth' ? 'Auth' : 'Public'} (${
                      statusData.otherModeSummary?.onlyInActiveCount ?? 0
                    })`,
                  },
                  {
                    id: 'both',
                    label: `In both (${statusData.otherModeSummary?.sharedCount ?? 0})`,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterVariantOnly(opt.id)}
                  className={`px-2 py-0.5 rounded border text-[10px] transition-colors ${
                    filterVariantOnly === opt.id
                      ? 'bg-purple-600 text-white border-purple-600 font-semibold'
                      : 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:bg-purple-100/70 dark:hover:bg-purple-900/40'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active List Number Summary Bar */}
        {allElements.length > 0 && (
          <div
            data-testid="active-list-bar"
            className={`px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-mono transition-colors ${
              hasActiveFiltersOrSelection
                ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800/60'
                : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                Active List:{' '}
                <span
                  data-testid="active-list-count"
                  className="text-teal-700 dark:text-teal-300 font-bold"
                >
                  {filteredElements.length}
                </span>{' '}
                / {allElements.length}{' '}
                {filteredElements.length === 1 ? 'element' : 'elements'}
              </span>
              {activeFilterCount > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800">
                  {activeFilterCount} {activeFilterCount === 1 ? 'filter' : 'filters'} active
                </span>
              )}
              {selectedSelectors.size > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800">
                  {selectedSelectors.size} checked
                </span>
              )}
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-[10px] text-teal-700 dark:text-teal-300 hover:underline font-semibold"
              >
                Reset all filters
              </button>
            )}
          </div>
        )}

        {/* Batch Approval Action Bar */}
        {selectedSelectors.size > 0 && (
          <div className="p-3 bg-teal-50 dark:bg-teal-950/60 border-b border-teal-200 dark:border-teal-800/60 flex items-center justify-between text-xs font-mono">
            <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
              <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span className="font-bold">
                {selectedSelectors.size} {selectedSelectors.size === 1 ? 'element' : 'elements'} selected
              </span>
              <span>for promotion to <code>config/pages.json</code></span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedSelectors(new Set())}
                className="px-2.5 py-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Clear Selection
              </button>
              <button
                type="button"
                disabled={actionLoading === 'approve'}
                onClick={handleApproveBatch}
                className="flex items-center gap-1.5 px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-md shadow-xs transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {actionLoading === 'approve'
                    ? 'Promoting…'
                    : 'Approve & Add to Baseline'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Elements Table */}
        {loading ? (
          <div className="p-12 text-center text-slate-500 font-mono text-xs flex flex-col items-center justify-center">
            <RefreshCw className="w-6 h-6 animate-spin text-teal-600 mb-2" />
            <span>Loading dynamic DOM discovery report…</span>
          </div>
        ) : !statusData?.hasDiscoveryReport ? (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <Compass className="w-10 h-10 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No Dynamic DOM Discovery Scan Found for {currentPage?.name || selectedPageId}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Run a dynamic DOM discovery scan to recursively observe interactive components, modals, iframes, and file dropzones.
            </p>
            {onRunScan && (
              <button
                type="button"
                onClick={() => onRunScan(selectedPageId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white transition-colors"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Run Discovery on {currentPage?.name || selectedPageId}</span>
              </button>
            )}
          </div>
        ) : filteredElements.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs font-mono">
            No discovered elements match active search or filters.
          </div>
        ) : (
          <div className="w-full min-w-0">
            <table className="dom-elements-table w-full min-w-0 table-fixed text-left text-xs">
              <colgroup>
                <col className="w-[3%]" />
                <col className="w-[3%]" />
                <col className="w-[17%]" />
                <col className="w-[10%]" />
                <col className="w-[15%]" />
                <col className="w-[7%]" />
                <col className="w-[37%]" />
                <col className="w-[8%]" />
              </colgroup>
              <thead className="bg-slate-50 dark:bg-slate-950/80 text-slate-500 font-mono uppercase text-[10px] border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-1.5 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleSelectAllFiltered(filteredElements)}
                      title="Select all unapproved in view"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <CheckSquare className="w-3.5 h-3.5 mx-auto" />
                    </button>
                  </th>
                  <th className="px-1.5 py-3 text-right" title="Active list index">
                    #
                  </th>
                  <th className="p-3">Accessible Text / Content</th>
                  <th className="p-3">Tag &amp; Role</th>
                  <th className="p-3">Location</th>
                  <th className="p-3">Frame Context</th>
                  <th className="p-3">Candidate Selector Strategy</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                {(groupByRegion
                  ? groupedElements.map((group) => ({
                      region: group.region,
                      meta: group.meta,
                      items: group.items,
                    }))
                  : [{ region: '__all__', meta: null, items: filteredElements }]
                ).map((section) => {
                  const isCollapsed =
                    groupByRegion && collapsedRegions.has(section.region);
                  return (
                    <React.Fragment key={section.region}>
                      {groupByRegion && section.meta && (
                        <tr className="dom-elements-region-row bg-slate-100/80 dark:bg-slate-900/90 border-y border-slate-200 dark:border-slate-800">
                          <td colSpan={8} className="px-3 py-2">
                            <div className="flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => toggleCollapseRegion(section.region)}
                                className="flex items-center gap-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-200"
                              >
                                {isCollapsed ? (
                                  <ChevronRight className="w-4 h-4 text-slate-500" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-500" />
                                )}
                                <span
                                  className={`text-[11px] px-2 py-0.5 rounded border ${section.meta.badgeClass}`}
                                >
                                  {section.meta.label}
                                </span>
                                <span className="text-[11px] text-slate-500 font-normal">
                                  ({section.items.length}{' '}
                                  {section.items.length === 1 ? 'element' : 'elements'})
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleSelectAllFiltered(section.items)}
                                className="text-[10px] font-mono text-teal-600 dark:text-teal-400 hover:underline"
                              >
                                Select region unapproved
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}

                      {!isCollapsed &&
                        section.items.map((el) => {
                          const activeSelector =
                            customSelectors[el.id] || el.bestSelector;
                          const isSelected = selectedSelectors.has(activeSelector);
                          const selectedCand = el.candidateSelectors.find(
                            (c) => c.selector === activeSelector
                          );
                          const regionKey = el.region || 'main-content';
                          const regionMeta =
                            REGION_META[regionKey] || REGION_META.unknown;
                          const compLabel =
                            COMPONENT_LABELS[el.componentType || 'other'] || 'Element';
                          const isMainFrame =
                            !el.frameContext ||
                            el.frameContext === 'main' ||
                            el.framePath === 'Main Document';
                          const displayTitle = el.title || el.text;
                          const displayDesc =
                            el.description && el.description !== displayTitle
                              ? el.description
                              : null;

                          return (
                            <tr
                              key={el.id}
                              className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                                el.isAlreadyMonitored ? 'opacity-80' : ''
                              }`}
                            >
                              {/* Checkbox */}
                              <td data-label="Select" className="min-w-0 px-1.5 py-3 text-center">
                                {el.isAlreadyMonitored ? (
                                  <span
                                    title="Already monitored in config/pages.json"
                                    className="inline-block"
                                  >
                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 mx-auto" />
                                  </span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => handleToggleSelect(activeSelector)}
                                    className="rounded bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-teal-600 focus:ring-0 cursor-pointer"
                                  />
                                )}
                              </td>

                              {/* Active List Index */}
                              <td data-label="#" className="min-w-0 px-1.5 py-3 text-right text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                                {filteredIndexMap.get(el.id) ?? '-'}
                              </td>

                              {/* Accessible Text / Content */}
                              <td data-label="Accessible text" className="min-w-0 p-3 font-sans">
                                <div
                                  className="font-medium text-slate-900 dark:text-slate-100 truncate"
                                  title={
                                    el.text
                                      ? `Full accessible name: "${el.text}"`
                                      : undefined
                                  }
                                >
                                  {displayTitle || (
                                    <span className="text-slate-400 italic font-mono text-[11px]">
                                      (no text content)
                                    </span>
                                  )}
                                </div>
                                {displayDesc && (
                                  <div
                                    className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5"
                                    title={el.text}
                                  >
                                    {displayDesc}
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-1 mt-1">
                                  {el.transient && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[10px] font-mono text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800"
                                      title={`Transient element (${el.appearsAfter || 'after mutation'})`}
                                    >
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>
                                        {el.appearsAfter &&
                                        el.appearsAfter !== 'on load'
                                          ? el.appearsAfter
                                          : 'Transient'}
                                      </span>
                                    </span>
                                  )}
                                  {el.isOverlay && (
                                    <span className="text-[10px] font-mono text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-1.5 py-0.2 rounded border border-purple-200 dark:border-purple-800">
                                      Overlay
                                    </span>
                                  )}
                                  {el.isDuplicateAcrossRegions && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[10px] font-mono text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.2 rounded border border-rose-200 dark:border-rose-800"
                                      title="Same accessible name appears in multiple page regions — use region-scoped selector"
                                    >
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>Duplicate across regions</span>
                                    </span>
                                  )}
                                  {compareMode && statusData?.hasOtherModeReport && (
                                    <span
                                      data-testid="variant-badge"
                                      className={`inline-flex items-center text-[10px] font-mono px-1.5 py-0.2 rounded border ${
                                        el.existsInOtherMode
                                          ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
                                          : effectiveMode === 'auth'
                                          ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
                                          : 'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800'
                                      }`}
                                      title={
                                        el.existsInOtherMode
                                          ? 'Detected in both Public and Auth scans'
                                          : effectiveMode === 'auth'
                                          ? 'Detected only in Auth scan'
                                          : 'Detected only in Public scan'
                                      }
                                    >
                                      {el.existsInOtherMode
                                        ? 'Both modes'
                                        : effectiveMode === 'auth'
                                        ? 'Auth only'
                                        : 'Public only'}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Tag & Role + Component Type Label */}
                              <td data-label="Tag & role" className="min-w-0 p-3 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                                <div className="font-sans font-semibold text-xs text-slate-800 dark:text-slate-200">
                                  {compLabel} · {regionMeta.shortLabel}
                                </div>
                                <div className="mt-0.5 text-[10px]">
                                  <span className="text-teal-600 dark:text-teal-400 font-bold">
                                    &lt;{el.tagName}&gt;
                                  </span>
                                  {el.role && (
                                    <span className="text-slate-500 ml-1">
                                      role=&quot;{el.role}&quot;
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Location (Region Badge + Container Path + Sticky/Confidence) */}
                              <td data-label="Location" className="min-w-0 p-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`inline-block text-[10px] px-2 py-0.5 rounded font-mono font-semibold border ${regionMeta.badgeClass}`}
                                    title={
                                      el.unknownReason ||
                                      `Detected via ${el.regionConfidence || 'landmark'}`
                                    }
                                  >
                                    {regionMeta.label}
                                  </span>
                                  {el.isFixedOrSticky && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                                      title="Fixed or sticky positioned ancestor"
                                    >
                                      <Pin className="w-2.5 h-2.5 text-rose-500" />
                                      <span>Sticky</span>
                                    </span>
                                  )}
                                  {el.regionConfidence === 'heuristic' && (
                                    <span
                                      className="text-[9px] px-1 py-0.2 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                                      title="Region inferred by geometry fallback (no semantic landmark ancestor)"
                                    >
                                      heuristic
                                    </span>
                                  )}
                                </div>
                                {el.containerPath && (
                                  <div
                                    className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate mt-1"
                                    title={`Ancestor path: ${el.containerPath}${
                                      el.position
                                        ? ` | Pos: (${el.position.x}, ${el.position.y}) ${el.position.width}×${el.position.height}px [${el.position.pageZone}]`
                                        : ''
                                    }`}
                                  >
                                    {el.containerPath}
                                  </div>
                                )}
                              </td>

                              {/* Frame Context */}
                              <td
                                data-label="Frame context"
                                className="min-w-0 px-2 py-3 text-[11px] text-slate-500"
                                title={
                                  isMainFrame
                                    ? 'Main top-level document'
                                    : `Iframe: ${el.frameContext || el.framePath}`
                                }
                              >
                                {isMainFrame ? (
                                  <span className="text-slate-400">Main</span>
                                ) : (
                                  <div className="flex flex-col">
                                    <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1 font-semibold">
                                      <Layers className="w-3 h-3 shrink-0" />
                                      <span>iframe</span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 break-words">
                                      {el.frameContext || el.framePath}
                                    </span>
                                  </div>
                                )}
                              </td>

                              {/* Candidate Selectors */}
                              <td data-label="Candidate selector" className="min-w-0 p-3 align-top">
                                <div className="flex min-w-0 flex-col gap-1.5">
                                  {el.candidateSelectors.length > 1 ? (
                                    <select
                                      value={activeSelector}
                                      onChange={(e) => {
                                        const newSel = e.target.value;
                                        setCustomSelectors((prev) => ({
                                          ...prev,
                                          [el.id]: newSel,
                                        }));
                                        if (isSelected) {
                                          const next = new Set(selectedSelectors);
                                          next.delete(activeSelector);
                                          next.add(newSel);
                                          setSelectedSelectors(next);
                                        }
                                      }}
                                      className="w-full min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-teal-500"
                                    >
                                      {el.candidateSelectors.map((c, idx) => (
                                        <option key={idx} value={c.selector}>
                                          [{c.strategy}]{' '}
                                          {c.playwrightExpression || c.selector}{' '}
                                          {c.isUnique ? '(unique)' : ''}
                                        </option>
                                      ))}
                                    </select>
                                  ) : null}

                                  <code
                                    className="block w-full min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[11px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-950 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 select-text"
                                    title="Full active selector"
                                  >
                                    {selectedCand?.playwrightExpression || activeSelector}
                                  </code>
                                  <button type="button" className="text-left text-[10px] text-cyan-600 dark:text-cyan-400" onClick={() => navigator.clipboard.writeText(activeSelector).catch(() => showToast('Could not copy selector', 'error'))}>Copy Selector</button>
                                  <InteractionDetails key={`${el.id}:${activeSelector}`} metadata={el.interaction} preview={{ pageId: selectedPageId, mode: effectiveMode, id: el.id, selector: activeSelector }} />

                                  <div className="flex items-center gap-2 text-[10px]">
                                    <span className="text-slate-400">
                                      Strategy: {selectedCand?.strategy || 'default'}
                                    </span>
                                    {selectedCand?.isUnique ? (
                                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                        ✓ Unique
                                      </span>
                                    ) : (
                                      <span className="text-amber-600 dark:text-amber-400">
                                        ⚠ Multi-match
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Status */}
                              <td data-label="Status" className="min-w-0 p-3">
                                {el.isAlreadyMonitored ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Monitored</span>
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                                    Candidate
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
