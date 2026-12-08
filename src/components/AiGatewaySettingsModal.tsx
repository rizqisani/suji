import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Settings2, X, Plus, RefreshCw } from 'lucide-react';
import { type AiGatewayConfig, DEFAULT_AI_GATEWAY, parseApiResponse } from '../utils/apiHelper';
import type { GatewayProfile, GatewayProfiles } from '../types/aiGateway';
import { applyGatewayProfiles, requestGatewayProfiles } from '../utils/gatewayProfiles';

interface Props { isOpen: boolean; onClose: () => void; onSave: (config: AiGatewayConfig | null) => void }
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900';
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const emptyProfiles: GatewayProfiles = { version: 0, activeId: null, profiles: [] };

export const AiGatewaySettingsModal: React.FC<Props> = ({ isOpen, onClose, onSave }) => {
  const [state, setState] = useState<GatewayProfiles>(emptyProfiles);
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('Gemini Hydrogen');
  const [baseUrl, setBaseUrl] = useState<string>(DEFAULT_AI_GATEWAY.baseUrl);
  const [model, setModel] = useState<string>(DEFAULT_AI_GATEWAY.model);
  const [visionModel, setVisionModel] = useState<string>(DEFAULT_AI_GATEWAY.visionModel);
  const [apiKey, setApiKey] = useState('');
  const [operation, setOperation] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testResult, setTestResult] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const selected = state.profiles.find((profile) => profile.id === selectedId);
  const active = state.profiles.find((profile) => profile.id === state.activeId);
  const busy = Boolean(operation);

  function loadForm(profile?: GatewayProfile) {
    setSelectedId(profile?.id || ''); setName(profile?.name || 'Gemini Hydrogen');
    setBaseUrl(profile?.baseUrl || DEFAULT_AI_GATEWAY.baseUrl); setModel(profile?.model || DEFAULT_AI_GATEWAY.model);
    setVisionModel(profile ? profile.visionModel || '' : DEFAULT_AI_GATEWAY.visionModel);
    setApiKey(''); setError(''); setNotice(''); setTestResult(null);
  }
  useEffect(() => {
    if (!isOpen) { setApiKey(''); return; }
    let cancelled = false;
    setError(''); setNotice(''); setTestResult(null); setApiKey(''); setOperation('loading');
    requestGatewayProfiles().then((next) => {
      if (cancelled) return;
      setState(next); loadForm(next.profiles.find((profile) => profile.id === next.activeId) || next.profiles[0]);
      onSave(applyGatewayProfiles(next));
    }).catch((e) => { if (!cancelled) setError(e.message); }).finally(() => { if (!cancelled) setOperation(''); });
    return () => { cancelled = true; };
  }, [isOpen]);

  if (!isOpen) return null;
  async function run(operationName: string, action: () => Promise<void>) {
    setOperation(operationName); setError(''); setNotice(''); setTestResult(null);
    try { await action(); } catch (e) { setError((e as Error).message); } finally { setOperation(''); }
  }
  function changed() { setError(''); setNotice(''); setTestResult(null); }
  function draftConfig() {
    return { baseUrl: baseUrl.trim(), model: model.trim(), visionModel: visionModel.trim(), apiKey: apiKey.trim(), ...(selected ? { profileId: selected.id } : {}) };
  }
  function accept(next: GatewayProfiles) { setState(next); onSave(applyGatewayProfiles(next)); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    await run('saving', async () => {
      const next = await requestGatewayProfiles('', 'POST', { ...draftConfig(), id: selected?.id, name, version: state.version, activate: true });
      accept(next); loadForm(next.profiles.find((profile) => profile.id === next.savedId));
      setNotice('Profil tersimpan dan aktif. Profil API lainnya tetap tersedia.');
    });
  }
  async function activate() {
    await run('activating', async () => {
      const next = await requestGatewayProfiles('/active', 'POST', { id: selectedId, version: state.version });
      accept(next); setNotice(`Profil ${selected?.name} sekarang aktif. Untuk menerapkan perubahan pada form, klik Simpan & gunakan.`);
    });
  }
  async function test(vision = false) {
    await run(vision ? 'vision' : 'testing', async () => {
      const started = performance.now();
      try {
        const result = await parseApiResponse<{ message: string }>(await fetch(`/api/ai-gateway/${vision ? 'test-vision' : 'test-connection'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: draftConfig() }) }));
        setTestResult({ type: 'success', message: `${result.message} (${((performance.now() - started) / 1000).toFixed(1)} detik)` });
      } catch (e) { setTestResult({ type: 'error', message: (e as Error).message }); }
    });
  }
  async function remove() {
    if (!selected || !window.confirm(`Hapus profil ${selected.name} beserta API key tersimpannya? Profil lainnya tetap tersedia.`)) return;
    await run('deleting', async () => {
      const next = await requestGatewayProfiles(`/${selected.id}`, 'DELETE', { version: state.version });
      accept(next); loadForm(next.profiles.find((profile) => profile.id === next.activeId) || next.profiles[0]);
      setNotice('Profil dihapus. Profil lainnya tetap tersimpan.');
    });
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-xs sm:p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="gateway-title" className="my-auto flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <header className="flex shrink-0 items-center justify-between gap-3 bg-linear-to-r from-blue-900 via-indigo-900 to-blue-800 px-5 py-4 text-white">
        <div className="flex items-center gap-3"><Settings2 className="h-6 w-6 text-amber-300" /><div><h2 id="gateway-title" className="font-bold">Pengaturan AI Gateway</h2><p className="text-xs text-blue-100">Simpan beberapa API, lalu pilih yang akan digunakan.</p></div></div>
        <button type="button" aria-label="Tutup pengaturan API" disabled={busy} onClick={onClose} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-50"><X size={20} /></button>
      </header>
      <form onSubmit={save} className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6">
        <div className="rounded-lg bg-blue-50 p-3 text-sm">Belum punya API key atau bingung mengisi profil? <button type="button" className="font-semibold text-blue-700 underline" onClick={()=>window.dispatchEvent(new Event('suji-ai-setup-required'))}>Buka bantuan AI</button></div>
        <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
          <label htmlFor="gateway-profile" className="text-sm font-semibold text-indigo-950">Daftar API tersimpan</label>
          <div className="flex flex-wrap gap-2">
            <select id="gateway-profile" className={`${field} min-w-0 flex-1 basis-48`} disabled={busy} value={selectedId} onChange={(event) => loadForm(state.profiles.find((profile) => profile.id === event.target.value))}>
              <option value="">Profil baru</option>{state.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}{profile.id === state.activeId ? ' · Aktif' : ''}</option>)}
            </select>
            <button type="button" className={button} disabled={busy || !selected || state.activeId === selectedId} onClick={activate}>Gunakan</button>
            <button type="button" className={`${button} !border-indigo-300 !text-indigo-800`} disabled={busy} onClick={() => test()}>{operation === 'testing' ? 'Menguji…' : 'Uji koneksi'}</button>
          </div>
          <p className="text-xs text-indigo-900">API aktif: <strong>{active?.name || 'Belum dipilih'}</strong>. Uji koneksi memeriksa form di bawah tanpa mengganti API aktif dan memakai sedikit kuota.</p>
          <div className="flex flex-wrap gap-2"><button type="button" className={`${button} inline-flex items-center gap-1`} disabled={busy} onClick={() => { loadForm(); setNotice('Isi dan simpan profil baru. Profil sebelumnya tetap tersedia.'); }}><Plus size={14} /> Profil baru</button>
            <button type="button" className={`${button} inline-flex items-center gap-1`} disabled={busy} onClick={() => run('loading', async () => { const next = await requestGatewayProfiles(); accept(next); setNotice('Daftar API diperbarui. Isian form tetap dipertahankan.'); })}><RefreshCw size={14} /> Muat ulang daftar</button></div>
        </section>
        <fieldset disabled={busy} className="space-y-4">
          <label className="block space-y-1"><span className="text-sm font-semibold text-slate-700">Nama profil API</span><input className={field} required maxLength={100} value={name} onChange={(e) => { setName(e.target.value); changed(); }} placeholder="Contoh: Gemini pribadi atau Gateway sekolah" /></label>
          <label className="block space-y-1"><span className="text-sm font-semibold text-slate-700">Base URL</span><input className={field} type="url" required value={baseUrl} onChange={(e) => { setBaseUrl(e.target.value); changed(); }} placeholder={DEFAULT_AI_GATEWAY.baseUrl} /><span className="block text-xs text-slate-500">Endpoint OpenAI-compatible. Akhiran /chat/completions ditambahkan otomatis. Gunakan HTTPS untuk layanan di internet.</span></label>
          <label className="block space-y-1"><span className="text-sm font-semibold text-slate-700">Model</span><input className={field} required maxLength={300} value={model} onChange={(e) => { setModel(e.target.value); changed(); }} /></label>
          <label className="block space-y-1"><span className="text-sm font-semibold text-slate-700">Model pembaca scan (vision, opsional)</span><input className={field} maxLength={300} value={visionModel} onChange={(e) => { setVisionModel(e.target.value); changed(); }} /><span className="block text-xs text-slate-500">Khusus membaca PDF/foto. Jika kosong, memakai model utama. Model tersebut harus mendukung gambar.</span></label>
          <label className="block space-y-1"><span className="text-sm font-semibold text-slate-700">API key{selected ? ' baru (opsional)' : ''}</span><input className={field} type="password" autoComplete="new-password" required={!selected} maxLength={10000} value={apiKey} onChange={(e) => { setApiKey(e.target.value); changed(); }} placeholder={selected ? 'Kosongkan untuk mempertahankan key tersimpan' : 'Masukkan API key'} />{selected && <span className="block text-xs text-slate-500">Key tersimpan terenkripsi{selected.keySuffix ? ` · akhiran •••${selected.keySuffix}` : ''}. Key lengkap tidak ditampilkan kembali.</span>}</label>
        </fieldset>
        <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">API key disimpan terenkripsi di database aplikasi, bukan sebagai teks biasa di penyimpanan browser. Pada desktop, profil tetap tersedia setelah aplikasi ditutup. Lindungi perangkat serta cadangan data dan kunci enkripsinya.</p>
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-indigo-700"><Loader2 className="animate-spin" size={16} />{operation === 'loading' ? 'Memuat daftar API…' : operation === 'testing' || operation === 'vision' ? 'Menguji API…' : 'Menyimpan perubahan…'}</p>}
        {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800"><AlertCircle className="shrink-0" size={17} />{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {testResult && <p role={testResult.type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-lg p-3 text-sm ${testResult.type === 'success' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>{testResult.type === 'success' ? <CheckCircle2 className="shrink-0" size={17} /> : <AlertCircle className="shrink-0" size={17} />}{testResult.message}</p>}
        <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          <button type="button" className={button} disabled={busy} onClick={() => { loadForm(); setNotice('Default Gemini Hydrogen menjadi profil baru. Masukkan key, lalu Simpan & gunakan. Profil lama tetap tersimpan.'); }}>Reset ke Gemini</button>
          {selected && <button type="button" className={`${button} !border-red-200 !text-red-700`} disabled={busy} onClick={remove}>Hapus profil</button>}
          <button type="button" className={button} disabled={busy} onClick={() => test(true)}>Uji baca gambar</button>
          <button type="button" className={button} disabled={busy} onClick={onClose}>Tutup</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50">Simpan & gunakan</button>
        </div>
      </form>
    </div>
  </div>;
};
