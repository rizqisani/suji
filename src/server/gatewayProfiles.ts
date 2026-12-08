import { randomUUID } from 'node:crypto';
import { validateGatewayUrl } from './gatewayTransport.ts';
import type { Express } from 'express';
import type { GatewayConfig, GatewayProfiles, GatewayVault } from '../types/aiGateway.ts';
import { loadGatewayVault, saveGatewayVault, loadAppState, saveAppState } from './database.ts';

export function validateAiGatewayConfig(value: unknown): GatewayConfig {
  const config = value as Partial<GatewayConfig> | null;
  if (!config || typeof config !== 'object' || Array.isArray(config) || typeof config.baseUrl !== 'string' || typeof config.model !== 'string' || typeof config.apiKey !== 'string' || !config.model.trim() || !config.apiKey.trim() || config.apiKey.length > 10000 || config.model.length > 300 || config.baseUrl.length > 2000 || typeof config.visionModel === 'string' && config.visionModel.length > 300) throw new Error('Base URL, model, dan API key AI Gateway wajib diisi dengan benar.');
  let url: URL;
  try { url = new URL(config.baseUrl.trim()); } catch { throw new Error('Base URL AI Gateway tidak valid. Sertakan https:// atau http://.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Gunakan URL HTTP/HTTPS tanpa kredensial di URL.');
  validateGatewayUrl(url);
  return { baseUrl: url.toString().replace(/\/+$/, ''), model: config.model.trim(), apiKey: config.apiKey.trim(), ...(typeof config.visionModel === 'string' && config.visionModel.trim() ? { visionModel: config.visionModel.trim() } : {}) };
}

function publicProfiles(vault: GatewayVault): GatewayProfiles {
  return { version: vault.version, activeId: vault.activeId, profiles: vault.profiles.map(({ apiKey, ...profile }) => ({ ...profile, keySuffix: apiKey.length > 3 ? apiKey.slice(-3) : '' })) };
}
async function commit(vault: GatewayVault, version: unknown): Promise<GatewayProfiles> {
  if (version !== vault.version) throw new Error('Daftar API berubah di jendela lain. Muat ulang daftar sebelum menyimpan.');
  const next = { ...vault, version: vault.version + 1 };
  if (!await saveGatewayVault(next, vault.version)) throw new Error('Daftar API berubah di jendela lain. Muat ulang daftar sebelum menyimpan.');
  return publicProfiles(next);
}
export async function importLegacyGateway(value: unknown, activate = false): Promise<GatewayProfiles> {
  const config = validateAiGatewayConfig(value);
  for (let attempt = 0; attempt < 3; attempt++) {
    const vault = await loadGatewayVault();
    let profile = vault.profiles.find((p) => p.baseUrl === config.baseUrl && p.model === config.model && p.apiKey === config.apiKey && (p.visionModel || '') === (config.visionModel || ''));
    if (profile && (!activate || vault.activeId === profile.id)) return publicProfiles(vault);
    if (!profile) {
      if (vault.profiles.length >= 50) throw new Error('Maksimal 50 profil API. Hapus profil yang tidak dipakai terlebih dahulu.');
      profile = { ...config, id: randomUUID(), name: `Konfigurasi sebelumnya${vault.profiles.length ? ` ${vault.profiles.length + 1}` : ''}`, updatedAt: new Date().toISOString() };
      vault.profiles.push(profile);
    }
    if (activate || !vault.activeId) vault.activeId = profile.id;
    if (await saveGatewayVault({ ...vault, version: vault.version + 1 }, vault.version)) return publicProfiles({ ...vault, version: vault.version + 1 });
  }
  throw new Error('Daftar API sedang berubah. Coba lagi; konfigurasi lama belum dihapus.');
}
export async function migrateStoredGateway(): Promise<void> {
  const state = await loadAppState();
  if (!state?.aiGatewayConfig?.apiKey) return;
  await importLegacyGateway(state.aiGatewayConfig);
  await saveAppState({ ...state, aiGatewayConfig: null });
}

export async function resolveGatewayConfig(value: any): Promise<GatewayConfig> {
  if (!value?.profileId || value.apiKey?.trim()) return validateAiGatewayConfig(value);
  const profile = (await loadGatewayVault()).profiles.find((p) => p.id === value.profileId);
  if (!profile) throw new Error('Profil API tidak ditemukan. Pilih ulang profil pada pengaturan.');
  const requested = validateAiGatewayConfig({ ...value, apiKey: profile.apiKey });
  if (requested.baseUrl !== profile.baseUrl) throw new Error('Base URL berubah. Masukkan API key untuk endpoint baru; key tersimpan tidak dikirim ke URL lain.');
  return requested;
}

export function registerGatewayProfiles(app: Express): void {
  // Block foreign browser origins, including on the loopback desktop service.
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (process.env.APP_LOCAL_MODE === 'true' && !['127.0.0.1', 'localhost', '[::1]'].includes(req.hostname)) return res.status(403).json({ success: false, error: 'Aplikasi desktop hanya menerima akses melalui localhost.' });
    const origin = req.get('origin');
    let sameOrigin = !origin;
    try { if (origin) { const url = new URL(origin); sameOrigin = ['http:', 'https:'].includes(url.protocol) && url.host === req.get('host'); } } catch { sameOrigin = false; }
    if (req.get('sec-fetch-site') === 'cross-site' || !sameOrigin) return res.status(403).json({ success: false, error: 'Permintaan harus berasal dari aplikasi ini.' });
    next();
  });
  app.use('/api', async (req, res, next) => {
    try {
      const id = req.get('x-ai-gateway-profile');
      if (id) {
        const profile = (await loadGatewayVault()).profiles.find((p) => p.id === id);
        if (!profile) throw new Error('Profil API tidak ditemukan. Pilih ulang profil pada pengaturan.');
        req.headers['x-ai-gateway-config'] = JSON.stringify(profile);
      }
      next();
    } catch (error) { res.status(400).json({ success: false, error: (error as Error).message }); }
  });
  app.get('/api/ai-gateway/profiles', async (_req, res) => {
    try { if(process.env.APP_LOCAL_MODE!=='true')await migrateStoredGateway(); res.json({ success: true, ...publicProfiles(await loadGatewayVault()) }); }
    catch { res.status(500).json({ success: false, error: 'Profil API tidak dapat dibaca. Periksa kunci enkripsi aplikasi.' }); }
  });
  app.post('/api/ai-gateway/profiles/import', async (req, res) => {
    try { res.json({ success: true, ...await importLegacyGateway(req.body?.config, true) }); }
    catch (error) { res.status(400).json({ success: false, error: (error as Error).message }); }
  });
  app.post('/api/ai-gateway/profiles', async (req, res) => {
    try {
      const input = req.body || {}, vault = await loadGatewayVault();
      const previous = input.id ? vault.profiles.find((p) => p.id === input.id) : undefined;
      if (input.id && !previous) throw new Error('Profil API tidak ditemukan.');
      if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100) throw new Error('Nama profil wajib diisi, maksimal 100 karakter.');
      if (!previous && vault.profiles.length >= 50) throw new Error('Maksimal 50 profil API.');
      const config = await resolveGatewayConfig({ ...input, profileId: previous?.id });
      const profile = { ...config, id: previous?.id || randomUUID(), name: input.name.trim(), updatedAt: new Date().toISOString() };
      vault.profiles = previous ? vault.profiles.map((p) => p.id === previous.id ? profile : p) : [...vault.profiles, profile];
      if (input.activate === true || !vault.activeId) vault.activeId = profile.id;
      res.json({ success: true, ...await commit(vault, input.version), savedId: profile.id });
    } catch (error) { const message = (error as Error).message; res.status(message.includes('jendela lain') ? 409 : 400).json({ success: false, error: message }); }
  });
  app.post('/api/ai-gateway/profiles/active', async (req, res) => {
    try {
      const vault = await loadGatewayVault(), id = req.body?.id;
      if (id !== null && !vault.profiles.some((p) => p.id === id)) throw new Error('Pilih profil API yang tersedia.');
      vault.activeId = id;
      res.json({ success: true, ...await commit(vault, req.body?.version) });
    } catch (error) { const message = (error as Error).message; res.status(message.includes('jendela lain') ? 409 : 400).json({ success: false, error: message }); }
  });
  app.delete('/api/ai-gateway/profiles/:id', async (req, res) => {
    try {
      const vault = await loadGatewayVault(), id = req.params.id;
      if (!vault.profiles.some((p) => p.id === id)) throw new Error('Profil API tidak ditemukan.');
      vault.profiles = vault.profiles.filter((p) => p.id !== id);
      if (vault.activeId === id) vault.activeId = null;
      res.json({ success: true, ...await commit(vault, req.body?.version) });
    } catch (error) { const message = (error as Error).message; res.status(message.includes('jendela lain') ? 409 : 400).json({ success: false, error: message }); }
  });
}
