import React, { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { clampScanWidth, DEFAULT_SCAN_WIDTH, loadScanWidth, MAX_SCAN_WIDTH, MIN_SCAN_WIDTH, saveScanWidth } from '../utils/gradingPanelLayout';

/** Keeps the scan sticky while the adjacent answer cards determine the row height. */
export function ResizableGradingPanels({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const [scanWidth, setScanWidth] = useState(loadScanWidth);
  const [dragging, setDragging] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const panels = React.Children.toArray(children);
  useEffect(() => { if (enabled) saveScanWidth(scanWidth); }, [enabled, scanWidth]);

  function resize(event: React.PointerEvent<HTMLDivElement>) {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds || !container.current) return;
    const handleWidth = event.currentTarget.getBoundingClientRect().width;
    const gap = parseFloat(getComputedStyle(container.current).columnGap) || 0;
    const available = bounds.width - handleWidth - 2 * gap;
    if (available <= 0) return;
    setScanWidth(clampScanWidth(100 * (event.clientX - bounds.left - gap - handleWidth / 2) / available));
  }
  function stopDragging(event: React.PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
  }
  return <div className="min-w-0 space-y-1.5">
    {enabled && <div className="hidden flex-wrap items-center justify-between gap-2 text-xs text-slate-500 xl:flex">
      <span>Geser pembatas untuk mengatur lebar panel · Scan {scanWidth}% / Jawaban {100 - scanWidth}%</span>
      <button type="button" onClick={() => setScanWidth(DEFAULT_SCAN_WIDTH)} disabled={scanWidth === DEFAULT_SCAN_WIDTH} className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40">Reset lebar panel</button>
    </div>}
    <div ref={container} className={`grid min-w-0 items-start gap-3 ${enabled ? 'xl:grid-cols-[minmax(0,var(--scan-panel-width))_1.25rem_minmax(0,var(--answer-panel-width))] xl:gap-1.5' : ''} ${dragging ? 'select-none' : ''}`}
      style={{ '--scan-panel-width': `${scanWidth}fr`, '--answer-panel-width': `${100 - scanWidth}fr` } as React.CSSProperties}>
      {panels[0]}
      {enabled && <div role="separator" aria-label="Atur lebar scan sumber dan jawaban" aria-orientation="vertical" aria-valuemin={MIN_SCAN_WIDTH} aria-valuemax={MAX_SCAN_WIDTH} aria-valuenow={scanWidth} aria-valuetext={`Scan ${scanWidth} persen, jawaban ${100 - scanWidth} persen`} tabIndex={0}
        title="Geser kiri/kanan. Tombol panah untuk mengatur lebar; klik dua kali untuk reset."
        className={`relative hidden touch-none cursor-col-resize self-stretch rounded-lg border-x border-slate-200 outline-none hover:border-indigo-300 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-indigo-500 xl:block ${dragging ? 'border-indigo-400 bg-indigo-50' : 'bg-slate-50/50'}`}
        onPointerDown={(event) => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); resize(event); }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event); }}
        onPointerUp={stopDragging} onPointerCancel={stopDragging} onLostPointerCapture={() => setDragging(false)} onDoubleClick={() => setScanWidth(DEFAULT_SCAN_WIDTH)}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 10 : 2;
          if (event.key === 'ArrowLeft') setScanWidth((width) => clampScanWidth(width - step));
          else if (event.key === 'ArrowRight') setScanWidth((width) => clampScanWidth(width + step));
          else if (event.key === 'Home') setScanWidth(MIN_SCAN_WIDTH);
          else if (event.key === 'End') setScanWidth(MAX_SCAN_WIDTH);
          else if (event.key === 'Enter') setScanWidth(DEFAULT_SCAN_WIDTH);
          else return;
          event.preventDefault();
        }}>
        <span className="sticky top-[45vh] flex h-12 w-full items-center justify-center rounded-lg bg-white text-slate-400 shadow-sm"><GripVertical size={18} aria-hidden="true" /></span>
      </div>}
      {panels.slice(1)}
    </div>
  </div>;
}
