import type { GatewayProfiles } from '../types/aiGateway';
import { type AiGatewayConfig, parseApiResponse, saveAiGatewayConfig } from './apiHelper';

export function applyGatewayProfiles(state: GatewayProfiles): AiGatewayConfig | null {
  const active = state.profiles.find((profile) => profile.id === state.activeId);
  const config = active ? { baseUrl: active.baseUrl, model: active.model, visionModel: active.visionModel, apiKey: '', profileId: active.id, name: active.name } : null;
  saveAiGatewayConfig(config);
  return config;
}
export async function requestGatewayProfiles(path = '', method = 'GET', data?: unknown): Promise<GatewayProfiles & { savedId?: string }> {
  const state = await parseApiResponse<GatewayProfiles & { savedId?: string }>(await fetch(`/api/ai-gateway/profiles${path}`, { method, headers: data ? { 'Content-Type': 'application/json' } : undefined, body: data ? JSON.stringify(data) : undefined }));
  applyGatewayProfiles(state);
  return state;
}
export async function initializeGatewayProfiles(legacy: AiGatewayConfig | null): Promise<void> {
  // Do not clear a legacy local key until the server confirms its encrypted import.
  if (legacy?.apiKey) await requestGatewayProfiles('/import', 'POST', { config: legacy });
  else await requestGatewayProfiles();
}
