import { browserStorage } from './workspaceStorage';
import {
  loadSavedExams,
  loadSavedKopConfig,
  loadSavedSchoolProfiles,
  STORAGE_KEY_EXAMS,
  STORAGE_KEY_KOP,
  STORAGE_KEY_PROFILES,
  emptySchoolKop,
} from './storage';
import {
  type AiGatewayConfig,
  loadAiGatewayConfig,
  parseApiResponse,
} from './apiHelper';
import { initializeGatewayProfiles } from './gatewayProfiles';
import { clampScanWidth, GRADING_PANEL_WIDTH_KEY, loadScanWidth } from './gradingPanelLayout';
import type { ExamPackage, SchoolKopConfig, SchoolKopProfile } from '../types/exam';

export interface AppStateSnapshot {
  exams: ExamPackage[];
  kopConfig: SchoolKopConfig;
  schoolProfiles: SchoolKopProfile[];
  aiGatewayConfig: AiGatewayConfig | null;
  gradingScanWidth?: number;
}

function readLocalAppState(): AppStateSnapshot {
  return {
    exams: loadSavedExams(),
    kopConfig: loadSavedKopConfig(),
    schoolProfiles: loadSavedSchoolProfiles(),
    aiGatewayConfig: null,
    gradingScanWidth: loadScanWidth(),
  };
}

function hasCompleteLocalSnapshot(): boolean {
  return [STORAGE_KEY_EXAMS, STORAGE_KEY_KOP, STORAGE_KEY_PROFILES].every(
    (key) => browserStorage.getItem(key) !== null
  );
}

function applyAppState(state: AppStateSnapshot): void {
  browserStorage.setItem(STORAGE_KEY_EXAMS, JSON.stringify(state.exams));
  browserStorage.setItem(STORAGE_KEY_KOP, JSON.stringify(state.kopConfig));
  browserStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(state.schoolProfiles));
  browserStorage.setItem(GRADING_PANEL_WIDTH_KEY, String(clampScanWidth(state.gradingScanWidth)));
}

async function requestServerState(method: 'GET' | 'PUT', state?: AppStateSnapshot) {
  const response = await fetch('/api/app-state', {
    method,
    headers: method === 'PUT' ? { 'Content-Type': 'application/json' } : undefined,
    body: state ? JSON.stringify(state) : undefined,
  });
  return parseApiResponse<{ success: boolean; state: AppStateSnapshot | null }>(response);
}

export async function initializeAppState(): Promise<void> {
  if(import.meta.env?.MODE!==undefined&&import.meta.env.MODE!=='desktop'){
    // Server is canonical in the web app. Global/previous-account browser data is never imported.
    const result=await requestServerState('GET');
    const state=result.state||{exams:[],kopConfig:emptySchoolKop(),schoolProfiles:[],aiGatewayConfig:null};
    applyAppState(state);
    await initializeGatewayProfiles(null);
    return;
  }
  await initializeGatewayProfiles(loadAiGatewayConfig());
  const localState = readLocalAppState();
  if (import.meta.env.MODE === 'desktop' && hasCompleteLocalSnapshot()) {
    // localStorage changes synchronously, preserving writes that have not reached SQLite yet.
    await requestServerState('PUT', localState);
    applyAppState(localState);
    return;
  }

  const result = await requestServerState('GET');
  if (result.state) {
    applyAppState(result.state);
    return;
  }

  await requestServerState('PUT', localState);
  applyAppState(localState);
}

export async function syncAppState(): Promise<void> {
  await requestServerState('PUT', readLocalAppState());
}
