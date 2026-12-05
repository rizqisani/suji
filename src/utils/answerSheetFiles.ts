import type { AnswerSheetPage } from '../types/grading';
import { SHEET_LIMITS } from '../types/grading';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import rendererUrl from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';

const newId = () => crypto.randomUUID();
const ensureActive = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Unggahan dibatalkan.', 'AbortError'); };

function encodeCanvas(canvas: HTMLCanvasElement, name: string): AnswerSheetPage {
  let dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  if (dataUrl.length > SHEET_LIMITS.maxPageDataLength) dataUrl = canvas.toDataURL('image/jpeg', 0.72);
  if (dataUrl.length > SHEET_LIMITS.maxPageDataLength) throw new Error('Gambar terlalu kompleks. Potong area di luar lembar jawaban atau gunakan scan yang lebih kecil.');
  return { id: newId(), name, dataUrl, width: canvas.width, height: canvas.height };
}

async function imageToPage(file: File, signal?: AbortSignal): Promise<AnswerSheetPage> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error(`Gambar "${file.name}" tidak dapat dibaca. Gunakan JPEG, PNG, WebP, GIF, BMP, atau AVIF; konversikan HEIC/TIFF ke JPEG terlebih dahulu.`); });
    ensureActive(signal);
    const scale = Math.min(1, SHEET_LIMITS.maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const page = encodeCanvas(canvas, file.name);
    canvas.width = canvas.height = 0;
    return page;
  } finally { URL.revokeObjectURL(url); }
}

async function pdfToPages(file: File, remaining: number, progress: (message: string) => void, signal?: AbortSignal): Promise<AnswerSheetPage[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  pdfjs.GlobalWorkerOptions.rendererSrc = rendererUrl;
  const assetBase = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `${import.meta.env.BASE_URL}pdfjs/`;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: `${assetBase}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assetBase}standard_fonts/`, wasmUrl: `${assetBase}wasm/`, useWorkerFetch: true });
  const cancel = () => { void task.destroy(); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > remaining) throw new Error(`PDF berisi ${pdf.numPages} halaman. Maksimal ${SHEET_LIMITS.maxPages} halaman per siswa; tidak ada halaman yang dipotong otomatis.`);
    const pages: AnswerSheetPage[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      ensureActive(signal);
      progress(`Menyiapkan ${file.name}, halaman ${i}/${pdf.numPages}…`);
      const page = await pdf.getPage(i);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SHEET_LIMITS.maxDimension / Math.max(original.width, original.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(SHEET_LIMITS.maxDimension, Math.ceil(viewport.width));
      canvas.height = Math.min(SHEET_LIMITS.maxDimension, Math.ceil(viewport.height));
      await page.render({ canvas, viewport, background: '#fff' }).promise;
      pages.push(encodeCanvas(canvas, `${file.name} — halaman ${i}`));
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
    return pages;
  } catch (error) {
    ensureActive(signal);
    if ((error as Error).name === 'PasswordException') throw new Error('PDF dilindungi kata sandi. Buka proteksinya sebelum diunggah.');
    throw error;
  } finally { signal?.removeEventListener('abort', cancel); await task.destroy(); }
}

export async function prepareAnswerSheetFiles(files: File[], existingPages: AnswerSheetPage[], progress: (message: string) => void, signal?: AbortSignal): Promise<AnswerSheetPage[]> {
  if (!files.length) return existingPages;
  if (files.some((file) => file.size > SHEET_LIMITS.maxFileBytes)) throw new Error('Maksimal 25 MB untuk setiap berkas.');
  if (files.reduce((sum, file) => sum + file.size, 0) > SHEET_LIMITS.maxTotalBytes) throw new Error('Maksimal 50 MB berkas dalam satu unggahan.');
  const pages = [...existingPages];
  for (const file of files) {
    ensureActive(signal);
    if (pages.length >= SHEET_LIMITS.maxPages) throw new Error(`Maksimal ${SHEET_LIMITS.maxPages} halaman per siswa.`);
    progress(`Membaca ${file.name}…`);
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) pages.push(...await pdfToPages(file, SHEET_LIMITS.maxPages - pages.length, progress, signal));
    else if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name)) pages.push(await imageToPage(file, signal));
    else throw new Error(`Format "${file.name}" belum didukung. Pilih PDF atau gambar.`);
  }
  if (pages.reduce((sum, page) => sum + page.dataUrl.length, 0) > SHEET_LIMITS.maxDataLength) throw new Error('Jumlah ukuran gambar terlalu besar. Kurangi halaman atau potong area di luar jawaban.');
  ensureActive(signal);
  return pages;
}

export async function rotateAnswerSheetPage(page: AnswerSheetPage): Promise<AnswerSheetPage> {
  const image = new Image(); image.src = page.dataUrl; await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = page.height; canvas.height = page.width;
  const context = canvas.getContext('2d')!;
  context.translate(canvas.width, 0); context.rotate(Math.PI / 2); context.drawImage(image, 0, 0);
  return { ...encodeCanvas(canvas, page.name), id: page.id };
}
