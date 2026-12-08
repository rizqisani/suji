import { browserStorage,isWebWorkspace } from './workspaceStorage';
import { notifyAppStateChanged } from './appStateEvents';
import { readableApiError } from './apiErrors.ts';

/**
 * Safe API response parser to prevent "Unexpected token '<', <!doctype... is not valid JSON"
 */
export async function parseApiResponse<T = any>(response: Response): Promise<T> {
  const text = await response.text();
  let json: any = null;

  try {
    json = JSON.parse(text);
  } catch (_e) {
    // If not JSON, handle HTTP status codes gracefully
    if (!response.ok) {
      throw new Error(readableApiError('', response.status));
    }
    throw new Error('Respon dari server tidak valid (bukan JSON). Silakan coba lagi.');
  }

  if (!response.ok || (json && json.success === false)) {
    throw new Error(readableApiError(json?.error, response.status));
  }

  return json;
}
export interface AiGatewayConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  visionModel?: string;
  profileId?: string;
  name?: string;
}

export const DEFAULT_AI_GATEWAY = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-4-hydrogen',
  visionModel: 'gemini-4-hydrogen',
} as const;

export const STORAGE_KEY_AI_GATEWAY = 'si_ujian_ai_gateway_v1';

export function loadAiGatewayConfig(): AiGatewayConfig | null {
  try {
    const raw = browserStorage.getItem(STORAGE_KEY_AI_GATEWAY);
    if (!raw) return null;
    const config = JSON.parse(raw) as Partial<AiGatewayConfig>;
    if (
      typeof config.baseUrl !== 'string' ||
      typeof config.model !== 'string' ||
      typeof config.apiKey !== 'string'
    ) {
      throw new Error('Konfigurasi gateway AI tersimpan tidak valid.');
    }
    return { baseUrl: config.baseUrl, model: config.model, apiKey: config.profileId ? '' : config.apiKey, ...(typeof config.profileId === 'string' ? { profileId: config.profileId, name: config.name } : {}), ...(typeof config.visionModel === 'string' && config.visionModel.trim() ? { visionModel: config.visionModel.trim() } : {}) };
  } catch (error) {
    console.error('Gagal memuat konfigurasi gateway AI');
    return null;
  }
}

export function saveAiGatewayConfig(config: AiGatewayConfig | null): void {
  try {
    if (config) {
      if (config.apiKey) throw new Error('API key harus disimpan melalui profil terenkripsi.');
      browserStorage.setItem(STORAGE_KEY_AI_GATEWAY, JSON.stringify({ ...config, apiKey: '' }));
    } else {
      browserStorage.removeItem(STORAGE_KEY_AI_GATEWAY);
    }
    notifyAppStateChanged();
  } catch (error) {
    console.error('Gagal menyimpan konfigurasi gateway AI', error);
    throw new Error('Konfigurasi tidak dapat disimpan di browser ini.');
  }
}

export function fetchWithAiGateway(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const config = loadAiGatewayConfig();
  let manualGrading=false;
  if(input==='/api/grade-answer-sheet'&&typeof init.body==='string'){try{manualGrading=JSON.parse(init.body).manual===true;}catch{/* Invalid input is handled by the server. */}}
  if(isWebWorkspace&&!config&&!manualGrading){window.dispatchEvent(new Event('suji-ai-setup-required'));return Promise.reject(new Error('Anda belum mengatur layanan AI. Buka Atur AI untuk membuat profil dan memasukkan API key Anda.'));}
  if (config?.profileId) {
    headers.set('x-ai-gateway-profile', config.profileId);
    headers.delete('x-ai-gateway-config');
  } else if (config) {
    headers.delete('x-ai-gateway-profile');
    headers.set('x-ai-gateway-config', JSON.stringify(config));
  } else {
    headers.delete('x-ai-gateway-config');
    headers.delete('x-ai-gateway-profile');
  }
  return fetch(input, { ...init, headers });
}

