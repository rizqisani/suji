<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# SI-Ujian

Panduan instalasi server dengan Docker, PostgreSQL, dan HTTPS: [Deployment VPS](deploy/README.md).

## Akun dan ruang kerja pribadi pada versi web

Admin layanan dapat membuka **Akun → Tambah pengguna**, membuat akun dengan ruang kerja pribadi kosong, menonaktifkan akun, dan mengatur ulang kata sandi pengguna. Setiap pengguna dapat mengganti kata sandinya sendiri. Pendaftaran publik dan undangan ruang kerja bersama belum diaktifkan. Data naskah, pemeriksaan, scan, dashboard, dan profil AI dipisahkan per ruang kerja dengan PostgreSQL RLS. Hak admin layanan tidak otomatis membuka data ruang pribadi pengguna lain.

Migrasi pertama mempertahankan seluruh data lama dalam ruang kerja pemilik yang ditentukan oleh APP_USERNAME/APP_PASSWORD. Setelah itu autentikasi memakai hash kata sandi dan sesi di database; perubahan password tidak direset saat deployment berikutnya. Setiap ruang kerja web harus mengatur profil AI sendiri. Desktop tetap memakai SQLite lokal dan tidak memerlukan akun.

## Versi 3.9 — Dashboard semua data dan manajemen

**Rekap Penilaian** kini dibuka dengan **Semua data → seluruh naskah**. Naskah individual tetap dapat dipilih. **Ringkasan manajemen** menyediakan sudut pandang Manajemen sekolah/wakakur, Wali kelas, dan Guru/mapel, dengan pengelompokan per mata pelajaran, kelas, naskah, atau nama guru. Kelompok dipisahkan menurut sekolah dan tahun ajaran yang tersimpan; kelompok mata pelajaran juga dipisahkan menurut jenjang/kelas acuan. Setiap kelompok menampilkan jumlah naskah dan pemeriksaan, nilai final, rata-rata hasil final, ketuntasan, pekerjaan belum final, dan prioritas tindak lanjut. **Lihat kelompok** menerapkan filter kelompok tersebut; **Reset filter · semua data** mengembalikan seluruh cakupan. Prioritas menampilkan hasil yang belum selesai ditinjau atau nilai final di bawah batas rekap. Ringkasan lintas ujian bersifat deskriptif per pemeriksaan, bukan nilai rapor/peringkat mutu guru. Pilihan sudut pandang mengatur ringkasan dan tidak membuat akun atau hak akses pengguna.

Filter tersedia untuk kelas, mapel, sekolah, guru, tahun ajaran, semester, jenjang/kelas acuan, jenis ujian, dan periode tanggal pemeriksaan dalam WIB. Metadata sekolah/guru/tahun/semester/jenis ujian disalin dari naskah pada pemeriksaan baru dan tetap dipertahankan bila naskah kemudian berubah. Hasil lama tanpa metadata tersebut ditampilkan sebagai **Belum tercatat**, tanpa menebak dari Bank Soal saat ini. Satu baris tetap satu pemeriksaan. Pilihan **Hanya pemeriksaan terakhir per peserta per naskah** memilih berdasarkan tanggal pembuatan pemeriksaan (bukan tanggal edit), memakai nomor peserta, kelas, sekolah, dan tahun; jika nomor peserta, kelas, sekolah, atau tahun ajaran belum lengkap, hasil tetap terpisah dan tidak digabung berdasarkan nama. Penyaringan status final dilakukan setelah pemilihan terakhir sehingga draf terbaru tidak diam-diam digantikan nilai final lama. Tidak ada hasil yang dihapus.

CSV siswa, CSV ringkasan manajemen, serta cetak/PDF mengikuti seluruh hasil yang difilter, termasuk pilihan pemeriksaan terakhir. Analisis soal tetap dipisahkan menurut naskah dan versi kunci/rubrik; dua naskah yang memakai ID/teks soal sama tidak dicampur. Dashboard memakai data tersimpan di database instalasi ini, tanpa panggilan AI atau perubahan nilai siswa.

## Versi 3.8 — Rekap Penilaian

Halaman **Penilaian siswa → Rekap Penilaian** menampilkan semua hasil pemeriksaan tersimpan, termasuk hasil dengan naskah yang sudah tidak ada di Bank Soal. Pilih naskah, kelas, status, versi acuan, nama/nomor peserta, dan urutan untuk melihat ringkasan jumlah hasil, nilai final, rata-rata/median/minimum/maksimum, ketuntasan dan sebaran nilai. Batas ketuntasan awal 75 dapat diubah pada halaman ini; hanya klasifikasi rekap yang berubah, bukan nilai atau pengesahannya. Satu baris adalah satu pemeriksaan; pemeriksaan ulang siswa yang sama tetap dicatat terpisah. Draf dan hasil belum lengkap tidak dihitung sebagai nilai nol atau masuk statistik nilai final. Gunakan **Buka hasil** untuk melanjutkan tinjauan, atau tombol **Rekap penilaian** di halaman pemeriksaan untuk kembali ke dashboard; perubahan belum disimpan tetap dilindungi konfirmasi navigasi.

Analisis per soal memakai versi kunci, rubrik, teks, penomoran, skor maksimum dan bobot yang disalin pada hasil pemeriksaan. Jika satu naskah memiliki beberapa versi, pilih satu acuan untuk analisis yang sebanding. Tabel memuat rata-rata skor final, persentase dari skor maksimum, jumlah skor penuh/nol, dan antrean butir yang belum dinilai/ditinjau. Menjodohkan memakai label rentang nomor yang sama dengan naskah. **Unduh rekap CSV**, **Unduh analisis CSV**, dan **Cetak / PDF rekap** mengikuti seluruh hasil sesuai filter, bukan hanya halaman tabel yang sedang terlihat. Dashboard membaca proyeksi data tanpa mengirim scan, transkripsi, kunci, atau catatan guru ke browser, dan tidak mengubah hasil siswa atau memanggil layanan AI. Pengujian mencakup data lebih dari 100 pemeriksaan, pemisahan versi acuan, ekspor, akses terautentikasi, dan perlindungan data asli.

## Versi 3.7 — Rombak Soal AI

Di menu **Aksi & Generator AI → Rombak Soal AI**, pilih seluruh naskah, satu bagian, atau beberapa soal melalui daftar centang. Gunakan preset perbaikan mutu, HOTS, variasi baru, tambah, atau kurangi; instruksi tetap dapat disesuaikan. Untuk menambah/mengurangi, isi **Target jumlah per bagian** (kosong mempertahankan jumlah, 0 mengosongkan bagian). Menjodohkan dihitung per kelompok; maksimal 100 per target bagian dan 200 butir/kelompok per proses. Jumlah hasil harus tepat; hasil kurang/lebih atau kunci tidak sah ditolak, tanpa mengubah naskah asli. Proses memakai profil API/model teks aktif, dengan batas waktu tiga menit dan tombol batalkan. Gunakan cakupan lebih kecil untuk naskah panjang.

Hasil belum disimpan sampai guru memilih tindakan pada pratinjau. Perbandingan sebelum–sesudah menampilkan soal lengkap, opsi, kunci, pembahasan, rubrik, skor dan indikator. ID soal lama, metadata, kop, bobot bagian dan rubrik PG kompleks guru dipertahankan; skor PG kompleks poin-per-pilihan mengikuti jumlah kunci yang sah. Soal baru mendapat ID baru. Penomoran menyesuaikan jika jumlah/urutan/pasangan berubah, mengikuti format menjodohkan yang sudah ada. Bagian di luar cakupan tidak direvisi. Pilihan **Simpan sebagai naskah baru** mempertahankan paket asli. **Terapkan ke naskah ini + cadangan** membutuhkan penandaan bahwa hasil sudah ditinjau, lalu menyimpan cadangan asli di Bank Soal bersama revisi dalam satu penulisan. Penggantian ditolak jika naskah lokal telah berubah/dihapus; kegagalan penyimpanan tidak mengubah bank. Riwayat pemeriksaan, scan, dan nilai siswa tidak ditulis oleh fitur ini dan tetap memakai salinan naskah acuan masing-masing. Pengujian memakai gateway simulasi; kebenaran materi dan mutu soal tetap perlu ditinjau guru.

## Versi 3.0 — Pemeriksaan lembar jawaban

Pembaruan 3.6.2: **nama siswa, nomor peserta, dan kelas otomatis masuk ke kolom identitas** setelah scan dibaca, pada Quick Check maupun pemeriksaan lengkap. Pembacaan ulang juga mengisi identitas yang masih kosong. Isian guru/nilai identitas tersimpan yang sudah ada tetap dipertahankan. Format umum identitas bersarang dari model AI diterima; nomor peserta diperlakukan sebagai teks agar nol di depan dan pemisah tetap utuh. Kolom tidak terbaca, kosong, atau identitas beberapa siswa tidak ditebak. Untuk hasil lama yang identitasnya belum terisi, gunakan **Baca ulang scan dengan AI**.

Pembaruan 3.6: **Quick Check** membaca scan tanpa mengirim kunci, rubrik, atau pembahasan ke model vision. Jawaban objektif dihitung dengan aturan naskah; isian alternatif dan uraian disalin tetapi evaluasinya ditunda. Pilih **Quick Check** sebelum memeriksa, atau gunakan **Tampilan cepat** untuk membuka tabel pada hasil lama. Koreksi tabel dan kartu lengkap memakai data yang sama. Enter/panah atas-bawah berpindah input; Alt+Enter membuka detail soal. Tombol **Berikutnya yang perlu diperiksa** dan filter memusatkan tinjauan pada bacaan meragukan atau soal yang belum dinilai. Klik nomor/**Detail** untuk melihat scan, kunci, rubrik, koreksi manual, dan pembahasan naskah. **Evaluasi soal ini** atau tombol evaluasi bagian menilai transkripsi tersimpan; **Buat pembahasan AI** membuat penjelasan atas permintaan tanpa mengubah skor atau tanda tinjauan. Penjelasan AI disimpan dan dibersihkan bila jawaban, skor, atau kunci berubah. Mode lengkap tetap tersedia. Nilai Quick Check yang belum lengkap menampilkan poin objektif dan jumlah uraian yang menunggu, serta tidak dapat disahkan sebelum seluruh skor dan tinjauan selesai. Pengujian memakai gateway simulasi; waktu dan akurasi pembacaan nyata bergantung pada scan dan model yang dipakai.

Pembaruan 3.5.1: jarak antarkartu, padding, sela pilihan jawaban, toolbar, dan menu samping dirapatkan. Jawaban terbaca tetap besar di kanan; ukuran teks naskah dan tata letak dokumen cetak tetap mengikuti pengaturan dokumennya.

Pembaruan 3.5: **lebar panel Scan sumber dan Jawaban dapat diatur** pada layar lebar. Geser pembatas di antara kedua panel ke kiri/kanan; tombol panah juga dapat dipakai saat pembatas mendapat fokus. Tombol **Reset lebar panel** atau klik dua kali pembatas mengembalikan proporsi 40%/60%. Pilihan lebar disimpan bersama pengaturan aplikasi agar pulih setelah restart. Pada layar kecil, kedua panel tetap tersusun vertikal.

Pembaruan 3.4: **daftar profil API tersimpan** di menu **AI Gateway**. Simpan nama, Base URL, model utama, model vision, dan key untuk setiap profil. Pilih profil lalu **Gunakan**, atau edit dan **Simpan & gunakan**. **Uji koneksi** di samping daftar memeriksa konfigurasi form tanpa mengubah profil aktif; **Uji baca gambar** memeriksa kemampuan vision. Pengujian memakai sedikit kuota penyedia. Key disimpan dengan AES-256-GCM di database dan tidak dikembalikan oleh API daftar profil. Penyimpanan browser hanya memuat metadata profil aktif tanpa key; permintaan AI memakai ID profil. Isian key kosong saat mengedit mempertahankan key lama. Perubahan Base URL wajib disertai key baru agar key tersimpan tidak dikirim ke endpoint lain. Pengaturan lama di database/browser dimigrasikan otomatis; key lokal baru dibersihkan setelah impor berhasil. Profil disimpan terpisah dari bank soal dan tetap ada setelah restart atau reset form. Perubahan serentak dari jendela lain ditolak agar tidak menimpa daftar. Enkripsi tetap bergantung pada kerahasiaan kunci utama aplikasi: pada desktop, lindungi folder data beserta `encryption.key`, akun Windows, dan cadangannya. Server jaringan harus memakai HTTPS dan autentikasi aplikasi.

Pembaruan 3.3.1: kartu pemeriksaan menjodohkan menampilkan **nomor → huruf**, misalnya **17 → b**, bersama daftar pilihan lengkap yang mengikuti naskah. Teks jawaban panjang dibungkus agar tetap terbaca. Hasil lama dengan petunjuk rentang nomor diterjemahkan saat ditampilkan; pilihan siswa dan skor tersimpan tetap dipertahankan. Ringkasan, kunci acuan, laporan, dan CSV siswa memakai label yang sama.

Pembaruan 3.3: **menjodohkan dengan nomor per pasangan**, misalnya kelompok **17–20**, premis **17, 18, 19, 20**, dan pilihan kanan **a, b, c, d**. Pilihan diacak secara deterministik; naskah, kunci, Word, PDF, LJS, serta pemeriksaan memakai pemetaan yang sama. JSON dengan petunjuk rentang nomor dikenali saat impor. Untuk mengubah soal lama, buka **Naskah Soal Siswa → Edit Langsung → Penomoran premis → Satu nomor per pasangan**. Nomor soal berikutnya menyesuaikan jumlah pasangan; mode satu nomor per kelompok tetap tersedia. Ekspor/impor JSON terstruktur mempertahankan pasangan yang benar meskipun kolom pilihan tampil acak. Pemeriksaan menerima format seperti `17=b;18=d` maupun jawaban per nomor dari OCR.

Pembaruan 3.2: tombol **Evaluasi soal ini** pada setiap kartu serta **Evaluasi bagian ini** pada kelompok PG, PG kompleks, menjodohkan, isian, dan uraian. Evaluasi menilai teks jawaban yang tampil pada kartu (termasuk koreksi manual), memakai salinan kunci/rubrik hasil pemeriksaan, dan mempertahankan transkripsi, bukti scan, serta catatan guru. Perubahan terbaru disimpan otomatis terlebih dahulu. Soal objektif dihitung dari kunci tanpa panggilan AI; uraian dan isian alternatif memakai model teks utama untuk memperoleh usulan skor dan alasan. Jika filter **Hanya yang belum ditinjau** aktif, evaluasi bagian hanya mencakup soal yang tampil. Soal lain tidak ikut dievaluasi. Hasil tersimpan sebagai draf dan butir yang dievaluasi perlu ditinjau kembali. **Baca ulang scan dengan AI** tetap digunakan untuk membaca kembali gambar, bukan menilai ulang teks koreksi.

Pembaruan 3.1: **rubrik PG kompleks multi-pilih terstruktur**. Generator menyimpan kunci, aturan satu poin per pilihan benar, dan skor maksimum sesuai jumlah kunci; semua butir wajib menyisakan minimal satu pengecoh. Sebelum mengunggah/memeriksa scan, pilih **Rubrik PG kompleks multi-pilih sebelum pemeriksaan** dan buka rincian per nomor. Default mengikuti kunci naskah. Contoh kunci B,C: B=1, B,C=2, A,B=1, A,B,C=0. Guru dapat memilih rubrik semua-harus-tepat jika diperlukan. Rubrik per soal dapat diubah pada **Naskah Soal Siswa → Edit Langsung**; pada hasil lama, gunakan **Perbaiki format soal dan kunci** di kartu, simpan, lalu tinjau ulang. Rubrik baru tidak mengubah nilai riwayat secara otomatis.

Pembaruan peninjauan scan 3.0.2: seluruh kartu berbasis opsi menerima satu atau beberapa tanda siswa melalui kotak centang maupun teks, misalnya `A,C`, `A dan C`, atau `AC`. Format penilaian mengikuti varian generator: PG biasa, benar/salah tunggal, asosiasi, sebab-akibat, PG kompleks multi-pilih, serta tabel Benar/Salah, True/False, Ya/Tidak, dan Setuju/Tidak Setuju. Tabel Fakta/Opini dan label khusus juga didukung. Tabel memakai pilihan per baris; menjodohkan memakai pilihan per pasangan. Jumlah opsi siswa tidak dibatasi sesuai jumlah kunci—opsi tambahan yang salah tetap dicatat dan dinilai. Pada format satu-jawaban, beberapa pilihan mendapat skor 0. Jawaban kosong harus dikonfirmasi, bukan disimpulkan dari kegagalan OCR.

Jika hasil lama salah mengenali PG kompleks sebagai PG biasa, buka **Perbaiki format soal dan kunci** pada kartu, pilih **PG Kompleks: Multi-Pilih Centang**, lalu centang seluruh kunci yang benar. Klik **Terapkan format dan kunci → Simpan tinjauan**, kemudian tinjau ulang butir tersebut sebelum mengesahkan. Jawaban siswa dipertahankan dan skor dihitung ulang berdasarkan kunci guru. Perbaikan tersimpan hanya pada hasil pemeriksaan itu; naskah Bank Soal dan bobot bagian tidak berubah. Pada rubrik poin per pilihan benar, skor maksimum mengikuti jumlah kunci.

Jika model utama hanya mendukung teks (misalnya GPT-OSS), isi **AI Gateway → Model pembaca scan (vision, opsional)** dengan model vision yang tersedia pada gateway, klik **Uji baca gambar**, lalu **Simpan**. Model utama untuk generator soal tidak berubah. Uji ini membaca angka dari gambar buatan; koneksi teks yang berhasil saja tidak membuktikan kemampuan membaca scan. Model GPT-OSS dicegah digunakan untuk pemeriksaan gambar. **Mulai peninjauan manual** tetap tersedia tanpa AI. Pada hasil lama, simpan koreksi lalu gunakan **Baca ulang scan dengan AI**; jawaban/skor yang diubah atau ditinjau guru dipertahankan. Pastikan jenis, nomor, dan paket naskah acuan cocok dengan LJS: scan PG kompleks tidak dapat dinilai sebagai PG satu-jawaban hanya dengan mengubah tanda siswa.

Menu **Pemeriksaan Jawaban** memeriksa satu siswa dari PDF scan beberapa halaman atau beberapa foto (JPEG, PNG, WebP, GIF, BMP, AVIF yang dapat dibaca browser). Pilih naskah di Bank Soal terlebih dahulu; lengkapi kunci, bobot, dan rubrik pada naskah tersebut.

**AI Gateway (524)** berarti gateway melewati batas waktu respons. Aplikasi menampilkan penjelasan tanpa halaman HTML dari proxy. Coba ulang nanti, kurangi jumlah halaman/butir, atau pilih model yang lebih cepat dan sesuai fitur; menaikkan timeout aplikasi saja tidak mengubah batas waktu gateway. Scan yang baru diunggah tetap tersedia selama tampilan terbuka: gunakan **Mulai peninjauan manual** untuk menyimpannya tanpa AI. Kegagalan **Baca ulang scan dengan AI** tidak menimpa hasil/tinjauan tersimpan. Jika terus terjadi, hubungi pengelola gateway.

1. Klik **Pemeriksaan Jawaban → Pilih PDF / gambar** atau **Potret halaman** pada perangkat berkamera. Batasnya 12 halaman per siswa, 25 MB per berkas dan 50 MB berkas per unggahan. PDF berkunci harus dibuka proteksinya dahulu; HEIC/TIFF perlu dikonversi ke JPEG. Untuk GIF digunakan satu frame sebagai gambar halaman.
2. Periksa urutan, kelengkapan, dan arah halaman; tombol panah, putar, hapus, dan zoom tersedia. Satu pemeriksaan tidak boleh mencampur siswa.
3. Klik **Periksa dengan AI**. Halaman dirasterisasi di perangkat, lalu gambar dikirim ke Gemini atau AI Gateway yang sudah dikonfigurasi. Gateway harus menggunakan model **vision**, bukan model teks saja. Pemeriksaan membutuhkan internet dan memakai kuota API. Batas waktu satu pemeriksaan adalah tiga menit; bila gagal, kurangi halaman atau coba model vision lain.
4. Tinjau transkripsi, halaman bukti, skor, dan alasan per butir. Semua jenis soal didukung: PG, PG kompleks, tabel pernyataan, menjodohkan, isian, dan uraian. Tulisan tidak terbaca, nomor hilang, bacaan ambigu, atau kunci belum tersedia tetap **belum dinilai**, bukan otomatis salah. Guru dapat mengoreksi bacaan, mengisi skor, dan menambahkan catatan. Keyakinan bacaan adalah perkiraan AI, bukan ukuran akurasi yang dijamin.
5. Klik **Simpan tinjauan** untuk draf, atau tandai seluruh butir sudah ditinjau lalu **Sahkan nilai akhir**. Nama siswa dan semua skor wajib terisi sebelum pengesahan. Laporan siswa dapat dicetak/disimpan sebagai PDF atau diunduh sebagai CSV; CSV rekap memisahkan draf dan hasil final. Jika riwayat lebih dari 100 hasil, muat halaman berikutnya sebelum mengekspor seluruh rekap.

PG mendapat skor penuh jika satu pilihan tepat. PG multi-pilih secara default memakai satu poin per pilihan benar (satu benar dan satu salah tetap mendapat satu poin), dengan skor maksimum dan batas pilihan sesuai jumlah kunci. Jika jumlah pilihan melebihi jumlah kunci, skor seluruh butir nol. Rubrik dapat dipilih sebelum pemeriksaan atau per soal pada mode edit naskah: poin per pilihan benar, atau semua harus tepat. Kunci, rubrik, dan skor maksimum disalin ke hasil siswa; riwayat lama tetap memakai rubrik sebelumnya sampai diubah secara eksplisit melalui editor kartu. Generator paket, dari teks, satu butir, dan edit AI menolak semua-opsi-benar serta wajib menyisakan minimal satu pengecoh. Ekspor/impor kunci JSON dan naskah mempertahankan aturan terstruktur ini. Tabel PG kompleks dan menjodohkan memakai skor proporsional per pernyataan/pasangan. Isian dicocokkan dengan kunci dan variasi yang diterima tanpa menghilangkan tanda matematika; jawaban alternatif dan uraian memperoleh usulan AI untuk ditinjau. Bila jumlah poin rubrik berbeda dari skor maksimum butir, usulan memakai skala skor maksimum butir. Nilai 0–100 mengikuti bobot bagian aktif pada Pedoman Penskoran yang dinormalisasi ke 100%; jika semua bobot nol, digunakan total poin. Aturan otomatis ini tidak menafsirkan instruksi penskoran bebas dalam teks; sesuaikan skor secara manual bila kebijakan sekolah berbeda.

Hasil, scan, transkripsi awal, tinjauan, dan salinan kunci saat pemeriksaan disimpan pada tabel `grading_records` dalam database SQLite desktop atau PostgreSQL web. Hasil tidak ikut ditimpa saat data naskah disinkronkan. Riwayat memakai salinan kunci saat diperiksa; gunakan editor format/kunci pada kartu untuk koreksi PG dalam hasil itu, atau lakukan pemeriksaan baru untuk memakai keseluruhan naskah terbaru. Perubahan pada hasil final menjadikannya draf sampai disahkan kembali. Perubahan bersamaan dari sesi berbeda ditolak agar tinjauan tidak saling menimpa. Menghapus hasil dari riwayat menghapus scan yang terkait juga. Cadangkan database untuk menyimpan riwayat; ekspor JSON naskah tidak memuat hasil pemeriksaan.

Pengujian otomatis mencakup penskoran semua jenis, input ambigu, gambar tidak valid, penyimpanan, tinjauan dan konflik versi, serta pengiriman gambar ke gateway simulasi. Akurasi OCR/tulisan tangan harus diuji dengan contoh scan nyata dan model vision yang akan dipakai; hasil AI selalu memerlukan verifikasi guru. Installer atau portable 3.0 perlu dibuat ulang dari source dengan `npm run dist:desktop`; perubahan source tidak memperbarui executable rilis lama secara otomatis.

SI-Ujian dapat dijalankan sebagai aplikasi web yang sudah ada atau sebagai aplikasi desktop mandiri.

## Aplikasi desktop

Aplikasi desktop membungkus UI dan server lokal dalam satu aplikasi Electron. Node.js, PostgreSQL, dan browser terpisah tidak diperlukan. Pada peluncuran pertama, aplikasi memeriksa sistem dan akses penyimpanan, lalu meminta izin sebelum membuat database SQLite lokal dan kunci enkripsinya. Database dan konfigurasi AI disimpan di direktori data pengguna OS (bukan di samping executable); setiap komputer memiliki datanya sendiri dan tidak tersinkron otomatis. Fitur non-AI dapat digunakan lokal, sedangkan pembuatan soal AI memerlukan koneksi internet dan layanan AI yang dikonfigurasi.

Paket tersedia untuk Windows (installer dan portable `.exe`), macOS (`.dmg`), serta Linux (`.AppImage` dan `.deb`). Aplikasi memeriksa GitHub Releases saat dibuka dan meminta persetujuan sebelum mengunduh serta memasang versi baru. Pada Windows portable, pembaruan mengganti executable setelah aplikasi ditutup dan menyimpan cadangan versi sebelumnya dengan akhiran `.previous`; folder executable harus dapat ditulisi.

Untuk membuat rilis lintas platform, push tag versi berikutnya, misalnya `v2.0.1`. Workflow GitHub Actions membangun paket tiap OS lalu menerbitkan artefak dan metadata updater. Paket Windows/macOS saat ini belum ditandatangani, sehingga SmartScreen/Gatekeeper dapat menampilkan peringatan; siapkan sertifikat code-signing dan notarization sebelum distribusi publik yang tepercaya.

Simpan cadangan database `suji.sqlite` dan `encryption.key` bersama-sama. Kunci tersebut diperlukan untuk membaca konfigurasi AI terenkripsi. Data lama di server PostgreSQL tidak dipindahkan otomatis ke instalasi desktop.

### Build desktop dari source

**Prerequisites:** Node.js 22.13+ dan npm. PostgreSQL tidak diperlukan untuk mode desktop.

```bash
npm ci
npm test
npm run dist:desktop
```

Artefak dibuat di folder `release/`. Build desktop hanya menghasilkan paket untuk sistem operasi yang sedang digunakan; workflow GitHub Actions membangun ketiga sistem operasi.

## Menjalankan aplikasi web

**Prerequisites:** Node.js 22.13+ dan PostgreSQL.

1. Install dependencies:
   `npm install`
2. Install and start PostgreSQL in WSL:
   `sudo apt update && sudo apt install -y postgresql`
3. Create the app database and user (replace the password with a strong one):
   ```bash
   sudo -u postgres psql <<'SQL'
   CREATE USER siujian WITH PASSWORD 'ganti-dengan-password-kuat';
   CREATE DATABASE siujian OWNER siujian;
   SQL
   ```
4. Configure the environment:
   ```bash
   cp .env.example .env
   openssl rand -hex 32
   ```
   Put the PostgreSQL URL, `APP_USERNAME`, `APP_PASSWORD`, and two separate random 64-character hex values in `.env`: one for `SESSION_SECRET`, one for `APP_ENCRYPTION_KEY`. `GEMINI_API_KEY` is optional if using an AI gateway.
5. Run the app:
   `npm run dev`

The first login should be from the browser that currently contains your bank-soal data. If the server database is empty, the app imports that browser's saved data. Other browsers then load and sync the shared server data after login.

## Notasi matematika

Di **Tambah Soal → Manual** atau saat mengedit naskah, klik **∑ Rumus** pada kolom soal, opsi, atau jawaban. Pilih teks lalu klik tombol akar, pangkat, pecahan, log, dan simbol lainnya. Hasilnya terlihat langsung pada pratinjau.

Rumus juga dapat diketik dengan LaTeX: `$\sqrt{25}$`, `$x^{2}$`, `$\frac{a}{b}$`, `$\log_{2}{8}$`, atau `$\pi r^{2}$`. Gunakan `$$...$$` untuk rumus terpisah; format `\(...\)` dan `\[...\]` juga didukung. Teks biasa dan simbol Unicode tetap dapat digunakan. Pada impor JSON, backslash harus di-escape, misalnya `"Nilai $\\sqrt{25}$ adalah ..."`.

Rumus ditampilkan pada naskah, kunci, kisi-kisi, rubrik, serta kartu soal, termasuk cetak/Simpan sebagai PDF. Ekspor Word mengubah notasi aljabar standar menjadi persamaan Office yang dapat diedit. Notasi lanjutan yang belum didukung ekspor Word (misalnya matriks dan aksen) tetap disimpan sebagai sumber LaTeX agar isinya tidak hilang; gunakan cetak dari pratinjau untuk tampilan lengkap.

## Menggunakan API Gateway AI

Default form menggunakan Gemini langsung: Base URL `https://generativelanguage.googleapis.com/v1beta/openai`, model utama `gemini-4-hydrogen`, dan model pembaca scan `gemini-4-hydrogen`. Tombol **Reset ke Gemini** menyiapkan profil baru dengan default tersebut dan key kosong. Masukkan API key Gemini dari Google AI Studio lalu klik **Simpan & gunakan**. Profil lama tetap tersimpan; membuka form atau memilih profil pada daftar belum mengganti API aktif sampai **Gunakan** atau **Simpan & gunakan** ditekan.

Aplikasi mendukung gateway dengan format **OpenAI-compatible Chat Completions**, termasuk gateway agregator model seperti Ciora. Dari tombol **AI Gateway** di aplikasi, masukkan Base URL, nama model yang tersedia di gateway, dan API key. Base URL biasanya berakhiran `/v1`; aplikasi menambahkan `/chat/completions` secara otomatis.

Gunakan tombol **Uji koneksi** untuk mengirim permintaan singkat ke model sebelum menyimpan konfigurasi. Jika gagal, aplikasi menampilkan penyebab umum seperti Base URL/model tidak ditemukan, API key ditolak, kuota habis, atau server gateway tidak dapat dijangkau. Pengujian memakai sedikit kuota API.

Setiap profil menyimpan konfigurasi dan API key terenkripsi di database menggunakan `APP_ENCRYPTION_KEY`. Browser hanya menyimpan metadata dan ID profil aktif. Pilih profil pada daftar untuk memuat pengaturannya; kolom key sengaja kosong dan tidak perlu diisi ulang kecuali ingin menggantinya. **Hapus profil** hanya menghapus profil yang dipilih. Jika profil aktif dihapus, aplikasi tidak otomatis memilih profil lain; tanpa profil aktif, server menggunakan `GEMINI_API_KEY` bila tersedia.

## Migrasi dari WSL ke live server

Gunakan PostgreSQL yang sama pada kedua lingkungan. Cadangkan database WSL dengan `pg_dump` dan pulihkan di PostgreSQL live dengan `pg_restore`, lalu atur `DATABASE_URL`, `APP_USERNAME`, `APP_PASSWORD`, `SESSION_SECRET`, dan `APP_ENCRYPTION_KEY` pada server live. **Pertahankan `APP_ENCRYPTION_KEY` yang sama**, karena tanpanya API key gateway yang sudah tersimpan tidak dapat didekripsi. Pasang HTTPS sebelum mengakses login dari jaringan publik.
