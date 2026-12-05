/** Known text-only families; unknown gateway aliases must be tested, not guessed. */
export function visionModelError(model?: string): string | null {
  if (model && /gpt[-_]oss[-_](?:120b|20b)(?:\b|$)/i.test(model)) {
    return `Model "${model}" hanya memproses teks dan tidak dapat membaca scan/foto. Buka AI Gateway dan isi Model pembaca scan (vision) dengan model yang mendukung gambar, lalu uji baca gambar.`;
  }
  return null;
}
