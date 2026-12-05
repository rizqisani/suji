export interface StudentIdentity { studentName: string; studentNumber: string; className: string }
const fields = {
  studentName: ['studentname', 'namasiswa', 'namapeserta', 'nama', 'name'],
  studentNumber: ['participantnumber', 'examnumber', 'nomorpeserta', 'nopeserta', 'nomorujian', 'noujian', 'studentnumber', 'nomorsiswa', 'nomorabsen', 'noabsen', 'absen', 'nisn', 'nis'],
  className: ['classname', 'kelasrombel', 'kelasruang', 'kelas', 'rombel', 'class'],
} as const;
const keyOf = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');
const object = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const unknownValue = /^(?:[-—–?]+|n\/?a|none|null|undefined|unknown|unreadable|not\s*(?:found|readable|available)|(?:tidak|belum)\s*(?:terbaca|diketahui|ditemukan|tersedia)|kosong|blank)$/i;

function scanValue(value: unknown, key: keyof StudentIdentity): string {
  const wrapped = object(value);
  if (wrapped) {
    if (typeof wrapped.status === 'string' && /^(?:blank|unreadable|unknown|uncertain|ambiguous|tidak terbaca|kosong)$/i.test(wrapped.status.trim())) return '';
    value = wrapped.value ?? wrapped.text ?? wrapped.answer;
  }
  if (typeof value === 'number' && key !== 'studentName' && Number.isSafeInteger(value) && value >= 0) value = String(value);
  if (typeof value !== 'string') return '';
  const result = value.replace(/\s+/g, ' ').trim();
  return !result || unknownValue.test(result) ? '' : result.slice(0, key === 'studentName' ? 200 : 100);
}

/** Accept common OCR identity shapes, but never combine identities from multiple students. */
export function extractScannedIdentity(raw: unknown): StudentIdentity {
  const result: StudentIdentity = { studentName: '', studentNumber: '', className: '' };
  const root = object(raw);
  if (!root || root.multipleStudents === true) return result;
  const containers = [root, ...Object.entries(root).filter(([key]) => ['identity', 'identitas', 'student', 'siswa', 'studentidentity', 'identitassiswa'].includes(keyOf(key))).map(([, value]) => object(value)).filter((value): value is Record<string, unknown> => Boolean(value))];
  for (const key of Object.keys(fields) as (keyof StudentIdentity)[]) {
    // Prioritize participant/exam numbers over NIS or attendance numbers, including nested OCR output.
    for (const alias of fields[key]) {
      for (const container of containers) {
        const entry = Object.entries(container).find(([name]) => keyOf(name) === alias);
        const value = entry ? scanValue(entry[1], key) : '';
        if (value) { result[key] = value; break; }
      }
      if (result[key]) break;
    }
  }
  return result;
}

/** Scan results fill empty fields only; existing teacher-entered or saved values have priority. */
export function fillScannedIdentity(existing: Partial<StudentIdentity> | null | undefined, scanned: StudentIdentity): StudentIdentity {
  const result = { ...scanned };
  for (const key of Object.keys(fields) as (keyof StudentIdentity)[]) {
    const manual = typeof existing?.[key] === 'string' ? existing[key]!.trim().slice(0, key === 'studentName' ? 200 : 100) : '';
    if (manual) result[key] = manual;
  }
  return result;
}

export const SCANNED_IDENTITY_INSTRUCTION = `Baca juga IDENTITAS SISWA dari kolom identitas pada scan, terutama bagian atas halaman: Nama/Nama Siswa/Nama Peserta -> studentName; Kelas/Rombel -> className; Nomor Peserta/No. Ujian -> studentNumber. Prioritaskan nomor peserta/ujian bila ada; jika tidak ada, gunakan nomor siswa/absen/NIS yang benar-benar tertulis. Kembalikan ketiganya sebagai STRING tanpa label kolom. Pertahankan nol di depan nomor, huruf, tanda hubung dan garis miring persis seperti pada scan. Jangan memakai nomor soal/halaman sebagai nomor peserta, nama tokoh bacaan/guru sebagai nama siswa, atau kelas naskah acuan sebagai kelas siswa. Gabungkan identitas antarahalaman hanya bila jelas milik siswa yang sama. Kolom kosong, tidak ditemukan, buram atau meragukan harus string kosong; jangan menebak. Jika identitas menunjukkan lebih dari satu siswa, set multipleStudents=true dan kosongkan ketiga identitas.`;
