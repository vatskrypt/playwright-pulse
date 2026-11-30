import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Layers,
  Eye,
  Check,
  X,
  ChevronDown,
  Info
} from 'lucide-react';
import type { CheckSuggestion } from '../../../../playwright-perf/src/flowSuggestions.ts';
import type { FunctionalElementGeometry } from '../../../../playwright-perf/src/discover/discovery.ts';

export type VisualViewingMode = 'before' | 'after' | 'side-by-side' | 'changes-only';

export interface VisualCanvasProps {
  suggestions: CheckSuggestion[];
  selectedIds: Set<string>;
  activeSuggestionId: string | null;
  onSelectSuggestion: (id: string, toggleMulti?: boolean) => void;
  onHoverSuggestion?: (id: string | null) => void;
}

export function VisualCanvasWorkspace({
  suggestions,
  selectedIds,
  activeSuggestionId,
  onSelectSuggestion,
  onHoverSuggestion
}: VisualCanvasProps) {
  // Viewing mode: Before, After, Side-by-side, Changes-only
  const [viewMode, setViewMode] = useState<VisualViewingMode>('side-by-side');
  
  // Overlapping elements picker modal/popover state
  const [overlappingGroup, setOverlappingGroup] = useState<CheckSuggestion[] | null>(null);

  // Zoom and pan transform states
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  // Determine viewport width/height from available suggestions evidence
  const viewport = useMemo(() => {
    for (const s of suggestions) {
      if (s.evidence.viewport?.after) return s.evidence.viewport.after;
      if (s.evidence.viewport?.before) return s.evidence.viewport.before;
    }
    return { width: 1280, height: 720, scrollX: 0, scrollY: 0 };
  }, [suggestions]);

  // Check if screenshots or geometries are available
  const hasVisualEvidence = useMemo(() => {
    return suggestions.some(s => s.evidence.geometry?.before || s.evidence.geometry?.after || s.evidence.pageScreenshot?.before || s.evidence.pageScreenshot?.after);
  }, [suggestions]);

  // Fit to view calculation
  const handleFitToView = () => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const targetWidth = viewMode === 'side-by-side' ? viewport.width * 2 + 40 : viewport.width;
    const targetHeight = viewport.height;
    const scaleX = (clientWidth - 48) / targetWidth;
    const scaleY = (clientHeight - 48) / targetHeight;
    const optimalZoom = Math.min(Math.max(Math.min(scaleX, scaleY), 0.25), 2);
    setZoom(optimalZoom);
    setPan({ x: 0, y: 0 });
  };

  // Zoom controls
  const handleZoomIn = () => setZoom(z => Math.min(z + 0.15, 3));
  const handleZoomOut = () => setZoom(z => Math.max(z - 0.15, 0.25));
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      setZoom(z => Math.min(Math.max(z + delta, 0.25), 3));
    }
  };

  // Pan drag listeners
  const handleMouseDown = (e: React.MouseEvent) => {
    // Only pan on middle button or left click on background canvas
    if (e.button === 1 || (e.button === 0 && (e.target as HTMLElement).classList.contains('canvas-background'))) {
      e.preventDefault();
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPan({
      x: panStartRef.current.panX + dx,
      y: panStartRef.current.panY + dy
    });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  // Helper for overlay colors based on change type
  const getChangeTypeColors = (sugg: CheckSuggestion) => {
    const type = sugg.changeType || (sugg.assertion.attribute === 'value' ? 'value' : sugg.assertion.kind);
    switch (type) {
      case 'value':
        return {
          stroke: '#38bdf8', // sky-400
          fill: 'rgba(56, 189, 248, 0.18)',
          badgeBg: 'bg-sky-500',
          textColor: 'text-sky-300',
          label: 'value'
        };
      case 'visible':
        return {
          stroke: '#14b8a6', // teal-500
          fill: 'rgba(20, 184, 166, 0.18)',
          badgeBg: 'bg-teal-500',
          textColor: 'text-teal-300',
          label: 'appeared'
        };
      case 'hidden':
      case 'presence':
        return {
          stroke: '#f43f5e', // rose-500
          fill: 'rgba(244, 63, 94, 0.18)',
          badgeBg: 'bg-rose-500',
          textColor: 'text-rose-300',
          label: 'disappeared'
        };
      case 'enabled':
        return {
          stroke: '#10b981', // emerald-500
          fill: 'rgba(16, 185, 129, 0.18)',
          badgeBg: 'bg-emerald-500',
          textColor: 'text-emerald-300',
          label: 'enabled'
        };
      case 'checked':
        return {
          stroke: '#6366f1', // indigo-500
          fill: 'rgba(99, 102, 241, 0.18)',
          badgeBg: 'bg-indigo-500',
          textColor: 'text-indigo-300',
          label: 'checked'
        };
      case 'text':
      default:
        return {
          stroke: '#f59e0b', // amber-500
          fill: 'rgba(245, 158, 11, 0.18)',
          badgeBg: 'bg-amber-500',
          textColor: 'text-amber-300',
          label: 'content'
        };
    }
  };

  // Render bounding box overlays on a viewport canvas
  const renderOverlayBoxes = (stage: 'before' | 'after' | 'changes-only') => {
    return suggestions.map(s => {
      const geom: FunctionalElementGeometry | undefined = stage === 'before'
        ? (s.evidence.geometry?.before || s.evidence.geometry?.after)
        : (s.evidence.geometry?.after || s.evidence.geometry?.before);

      if (!geom || (geom.width === 0 && geom.height === 0)) return null;

      const isSelected = selectedIds.has(s.id);
      const isActive = activeSuggestionId === s.id;
      const colors = getChangeTypeColors(s);

      // In changes-only mode, only show if element actually changed
      const type = s.changeType || (s.assertion.attribute === 'value' ? 'value' : s.assertion.kind);

      // Frame context indicator if element is in an iframe
      const inFrame = Boolean(s.evidence.frameId && s.evidence.frameId !== 'main');

      return (
        <div
          key={s.id}
          onClick={(e) => {
            e.stopPropagation();
            // Detect overlapping siblings at this position
            const overlaps = suggestions.filter(other => {
              const otherGeom = other.evidence.geometry?.after || other.evidence.geometry?.before;
              if (!otherGeom) return false;
              const overlapX = Math.abs(otherGeom.x - geom.x) < 20;
              const overlapY = Math.abs(otherGeom.y - geom.y) < 20;
              return overlapX && overlapY;
            });

            if (overlaps.length > 1) {
              setOverlappingGroup(overlaps);
            } else {
              onSelectSuggestion(s.id, e.shiftKey || e.ctrlKey || e.metaKey);
            }
          }}
          onMouseEnter={() => onHoverSuggestion?.(s.id)}
          onMouseLeave={() => onHoverSuggestion?.(null)}
          style={{
            position: 'absolute',
            left: `${geom.x}px`,
            top: `${geom.y}px`,
            width: `${Math.max(geom.width, 24)}px`,
            height: `${Math.max(geom.height, 20)}px`,
            border: `2px ${isActive ? 'solid #2dd4bf' : isSelected ? 'solid #fbbf24' : 'solid ' + colors.stroke}`,
            backgroundColor: isActive ? 'rgba(45, 212, 191, 0.28)' : isSelected ? 'rgba(251, 191, 36, 0.24)' : colors.fill,
            boxShadow: isActive ? '0 0 16px rgba(45, 212, 191, 0.8)' : isSelected ? '0 0 12px rgba(251, 191, 36, 0.6)' : 'none',
            zIndex: isActive ? 40 : isSelected ? 30 : 10,
            cursor: 'pointer',
            transition: 'border 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease'
          }}
          className="group rounded-sm"
          title={`${s.elementName || s.assertion.target} (${colors.label})`}
        >
          {/* Label Tag on Hover or when Active/Selected */}
          <div
            className={`absolute -top-6 left-0 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-white shadow-md pointer-events-none transition-opacity ${
              isActive ? 'bg-teal-500 opacity-100 z-50' : isSelected ? 'bg-amber-500 opacity-100 z-40' : 'bg-slate-900/90 text-slate-200 border border-slate-700 opacity-0 group-hover:opacity-100'
            }`}
          >
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${colors.badgeBg}`} />
            <span className="truncate max-w-[150px]">{s.elementName || s.assertion.target}</span>
            {inFrame && <span className="text-[9px] text-teal-300 font-mono">(iframe)</span>}
          </div>
        </div>
      );
    });
  };

  // Fallback if no screenshots or geometries exist
  if (!hasVisualEvidence) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center bg-slate-950/60">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-slate-400 mb-3 border border-slate-700">
          <Eye className="h-6 w-6" />
        </div>
        <h3 className="text-sm font-bold text-slate-200 mb-1">Visual Evidence Unavailable for this Step</h3>
        <p className="text-xs text-slate-400 max-w-md mb-4">
          Older recordings without screenshot or coordinate metadata automatically run in Table Mode. Re-recording this step with the updated recorder will generate visual overlays.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-slate-950 select-none overflow-hidden relative">
      {/* Visual Workspace Sub-Toolbar */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/80 px-4 py-2 text-xs">
        {/* Viewing Mode Tabs */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-0.5 border border-slate-800">
          <button
            type="button"
            onClick={() => setViewMode('before')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'before' ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
          >
            Before Action
          </button>
          <button
            type="button"
            onClick={() => setViewMode('after')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'after' ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
          >
            After Action
          </button>
          <button
            type="button"
            onClick={() => setViewMode('side-by-side')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'side-by-side' ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
          >
            Side-by-Side
          </button>
          <button
            type="button"
            onClick={() => setViewMode('changes-only')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'changes-only' ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
          >
            Changes Only
          </button>
        </div>

        {/* Legend */}
        <div className="hidden lg:flex items-center gap-3 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
            <span>Appeared</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            <span>Disappeared</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
            <span>Value Changed</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span>Content Changed</span>
          </div>
        </div>

        {/* Zoom and Pan Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleZoomOut}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="text-[11px] font-mono text-slate-300 w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Reset Zoom (100%)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitToView}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            title="Fit to Screen"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport Area */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        className={`canvas-background flex-1 overflow-hidden relative cursor-${isPanning ? 'grabbing' : 'grab'} bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px]`}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            transition: isPanning ? 'none' : 'transform 0.08s ease-out',
            display: 'inline-flex',
            gap: '32px',
            padding: '40px'
          }}
          className="pointer-events-auto"
        >
          {/* BEFORE STAGE */}
          {(viewMode === 'before' || viewMode === 'side-by-side') && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase tracking-wider">
                <span>Before Action</span>
                <span className="text-[10px] font-mono text-slate-500">
                  {viewport.width} × {viewport.height}
                </span>
              </div>
              <div
                style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
                className="relative rounded-lg border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden"
              >
                {/* Visual Canvas Elements */}
                {renderOverlayBoxes('before')}
              </div>
            </div>
          )}

          {/* AFTER STAGE */}
          {(viewMode === 'after' || viewMode === 'side-by-side') && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-bold text-teal-400 uppercase tracking-wider">
                <span>After Action</span>
                <span className="text-[10px] font-mono text-teal-600">
                  {viewport.width} × {viewport.height}
                </span>
              </div>
              <div
                style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
                className="relative rounded-lg border border-teal-500/40 bg-slate-900 shadow-2xl overflow-hidden"
              >
                {/* Visual Canvas Elements */}
                {renderOverlayBoxes('after')}
              </div>
            </div>
          )}

          {/* CHANGES-ONLY STAGE */}
          {viewMode === 'changes-only' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-bold text-amber-400 uppercase tracking-wider">
                <span>State Transition Diffs (Changes Only)</span>
                <span className="text-[10px] font-mono text-amber-600">
                  {viewport.width} × {viewport.height}
                </span>
              </div>
              <div
                style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
                className="relative rounded-lg border border-amber-500/40 bg-slate-900/90 shadow-2xl overflow-hidden"
              >
                {renderOverlayBoxes('changes-only')}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Overlapping Elements Disambiguation Popover Modal */}
      {overlappingGroup && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-teal-400" />
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  Select Target Element ({overlappingGroup.length} overlapping)
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setOverlappingGroup(null)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Multiple changed elements occupy this visual region. Choose which target assertion to inspect:
            </p>
            <div className="max-h-60 overflow-y-auto space-y-1.5 divide-y divide-slate-800/60">
              {overlappingGroup.map(item => {
                const colors = getChangeTypeColors(item);
                const isSelected = selectedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      onSelectSuggestion(item.id);
                      setOverlappingGroup(null);
                    }}
                    className="flex items-center justify-between p-2 rounded hover:bg-slate-800/60 cursor-pointer pt-2"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${colors.badgeBg}`} />
                        <span className="text-xs font-semibold text-white truncate">
                          {item.elementName || item.assertion.target}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                        {item.assertion.target}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold uppercase rounded px-1.5 py-0.5 bg-slate-800 text-slate-300">
                      {item.changeType || item.assertion.kind}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}