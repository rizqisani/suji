import { browserStorage } from './workspaceStorage';
import { notifyAppStateChanged } from './appStateEvents';

export const GRADING_PANEL_WIDTH_KEY = 'si_ujian_grading_scan_width_v1';
export const DEFAULT_SCAN_WIDTH = 40;
export const MIN_SCAN_WIDTH = 25;
export const MAX_SCAN_WIDTH = 65;

export function clampScanWidth(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(MAX_SCAN_WIDTH, Math.max(MIN_SCAN_WIDTH, value))) : DEFAULT_SCAN_WIDTH;
}
export function loadScanWidth(): number {
  try {
    const raw = browserStorage.getItem(GRADING_PANEL_WIDTH_KEY);
    return raw?.trim() ? clampScanWidth(Number(raw)) : DEFAULT_SCAN_WIDTH;
  } catch { return DEFAULT_SCAN_WIDTH; }
}
export function saveScanWidth(width: number): void {
  try {
    browserStorage.setItem(GRADING_PANEL_WIDTH_KEY, String(clampScanWidth(width)));
    notifyAppStateChanged();
  } catch { /* Resizing still works when browser storage is unavailable. */ }
}
