import type { RequestHandler } from 'express';

export const securityHeaders: RequestHandler = (req, res, next) => {
  const sendJson = res.json.bind(res);
  res.json = ((body: any) => {
    if(res.statusCode===500&&body?.error==='Atur profil AI untuk ruang kerja Anda terlebih dahulu.'){
      res.status(422);return sendJson({success:false,code:'AI_SETUP_REQUIRED',error:'Anda belum mengatur layanan AI. Buka Atur AI untuk membuat profil dan memasukkan API key Anda.'});
    }
    return sendJson(body);
  }) as typeof res.json;
  const sendWithSetupMessage=res.json.bind(res);
  res.json = ((body: any) => sendWithSetupMessage(process.env.NODE_ENV === 'production' && process.env.APP_LOCAL_MODE !== 'true' && res.statusCode === 500 && body?.error!=='Atur profil AI untuk ruang kerja Anda terlebih dahulu.'
    ? { success: false, error: 'Server tidak dapat memproses permintaan. Periksa log server.' } : body)) as typeof res.json;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
  }
  next();
};

export const sameOrigin: RequestHandler = (req, res, next) => {
  const origin = req.get('origin');
  let matches = !origin;
  try { if (origin) matches = ['http:', 'https:'].includes(new URL(origin).protocol) && new URL(origin).host === req.get('host'); } catch { matches = false; }
  if (!matches || req.get('sec-fetch-site') === 'cross-site') return void res.status(403).json({ success: false, error: 'Permintaan harus berasal dari aplikasi ini.' });
  if (process.env.APP_LOCAL_MODE === 'true' && !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) return void res.status(403).json({ success: false, error: 'Aplikasi desktop hanya menerima akses localhost.' });
  next();
};

/** Bounded fixed-window limiter; proxy headers are ignored unless proxy trust is explicitly configured. */
export function rateLimit(limit: number, windowMs: number): RequestHandler {
  const windows = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    if (process.env.APP_LOCAL_MODE === 'true') return next();
    const now = Date.now();
    for (const [key, item] of windows) if (item.until <= now) windows.delete(key);
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let item = windows.get(key);
    if (!item && windows.size < 10000) { item = { count: 0, until: now + windowMs }; windows.set(key, item); }
    if (!item || ++item.count > limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(((item?.until || now + windowMs) - now) / 1000))));
      return void res.status(429).json({ success: false, error: 'Terlalu banyak permintaan. Tunggu lalu coba lagi.' });
    }
    next();
  };
}

export function concurrentRequests(maximum: number): RequestHandler {
  maximum = Number.isInteger(maximum) ? Math.max(1, Math.min(4, maximum)) : 4;
  let active = 0;
  return (req, res, next) => {
    if (process.env.APP_LOCAL_MODE === 'true' || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (active >= maximum) return void res.status(503).json({ success: false, error: 'Server sedang sibuk. Coba lagi setelah proses lain selesai.' });
    active++;
    let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    res.once('finish', release); res.once('close', release);
    next();
  };
}
