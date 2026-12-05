/** Never show a proxy's HTML error page in place of an actionable error. */
const containsHtml = (value: string) => /<!doctype\b|<!--|<\/?(?:html|head|body|title|script|style|div|h1|p|br)\b[^>]*>/i.test(value);

export function gatewayErrorMessage(status: number, detail: unknown = '', secret = ''): string {
  const raw = typeof detail === 'string' ? detail : '';
  const redacted = secret ? raw.split(secret).join('[disamarkan]') : raw;
  const safeDetail = containsHtml(redacted) ? '' : redacted.trim().slice(0, 600);
  const prefix = `AI Gateway (${status}): `;
  if ([408, 504, 524].includes(status)) {
    return prefix + 'Batas waktu respons di gateway terlampaui. Coba lagi beberapa saat lagi, kurangi jumlah halaman scan atau butir soal, atau pilih model yang lebih cepat dan mendukung fitur ini di AI Gateway. Jika berulang, hubungi pengelola gateway.';
  }
  if ([522, 523].includes(status)) return prefix + 'Gateway tidak dapat menjangkau server penyedia model tepat waktu. Coba lagi nanti atau hubungi pengelola gateway.';
  if ([503, 529].includes(status)) return prefix + 'Layanan gateway atau model sedang sibuk. Coba lagi beberapa saat lagi atau pilih model lain yang mendukung fitur ini.';
  if (status >= 500) return prefix + `Layanan gateway atau penyedia model mengalami gangguan. Coba lagi nanti.${safeDetail ? ` Detail: ${safeDetail}` : ''}`;
  return prefix + (safeDetail || 'Permintaan ditolak gateway. Periksa pengaturan URL, model, dan API key.');
}

export function readableApiError(value: unknown, status?: number): string {
  const message = typeof value === 'string' ? value : '';
  const gateway = /AI Gateway \((\d{3})\):\s*([\s\S]*)/i.exec(message);
  if (gateway) return gatewayErrorMessage(Number(gateway[1]), gateway[2]);
  if (message.trim() && !containsHtml(message)) return message.slice(0, 1200);
  if (status && [408, 504, 522, 523, 524].includes(status)) return gatewayErrorMessage(status);
  if (status === 503 || status === 529) return gatewayErrorMessage(status);
  return status ? `Server mengembalikan error (${status}). Silakan coba beberapa saat lagi.` : 'Layanan mengembalikan halaman error. Silakan coba beberapa saat lagi.';
}
