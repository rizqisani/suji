# SI-Ujian di VPS

Opsi ini untuk VPS Linux dengan Docker Engine dan Compose plugin. Memakai PostgreSQL dan Caddy untuk HTTPS. Jika VPS sudah memakai nginx, Apache, aaPanel, atau proxy lain di port 80/443, sesuaikan proxy sebelum menjalankan stack ini.

## Instalasi baru

Versi web menggunakan akun per pengguna dan ruang kerja pribadi. APP_USERNAME/APP_PASSWORD digunakan service migrasi untuk membuat pemilik awal dan menempatkan seluruh data lama ke ruang pribadinya. Kata sandi disimpan sebagai hash scrypt dan sesi sebagai hash token di PostgreSQL. Runtime aplikasi tidak memerlukan password bootstrap dalam environment. Setelah login, admin menggunakan menu **Akun** untuk membuat/menonaktifkan pengguna atau mereset kata sandi; pengguna lain mendapat ruang kerja kosong. Pendaftaran publik, Google login, dan undangan workspace bersama belum disediakan pada tahap ini.

Upgrade dari skema satu pemilik harus dilakukan dengan backup PostgreSQL dan image lama yang dapat dipulihkan. Hentikan aplikasi lama selama migrasi agar tidak ada penulisan dengan skema lama. Jalankan service migrasi dari image baru, lalu mulai runtime baru. Sesi lama perlu login ulang sekali. Migrasi ini transaksional dan idempotent; ketiga tabel data dipasangi workspace_id, primary key gabungan, dan RLS FORCE dengan pemeriksaan keanggotaan. Akun runtime harus tetap non-superuser, tidak memiliki BYPASSRLS, dan bukan pemilik tabel.

Client web mengambil identitas ruang kerja dari `/api/auth/session` dan mengirim `x-workspace-id` pada API yang dilindungi. Header harus cocok dengan sesi server, bukan sumber otorisasi yang dipercaya sendiri. Backend menetapkan user/workspace pada setiap transaksi database dan meresetnya saat transaksi selesai. Cache web menggunakan sessionStorage terpisah per tab/ruang kerja; data global browser dari akun lama tidak diimpor otomatis. Desktop tetap mempertahankan penyimpanan lokal lamanya.

1. Upload source proyek ke VPS (tanpa `.env`, `node_modules`, database desktop, dan `encryption.key`).
2. Arahkan DNS domain/subdomain ke IP VPS. Port TCP 80 dan 443 harus tersedia dan dapat diakses.
3. Dari root proyek, jalankan:

```sh
cp deploy/vps.env.example .env.vps
chmod 600 .env.vps
```

Isi `.env.vps` dengan domain dan kredensial. Gunakan `openssl rand -hex 32` secara terpisah untuk POSTGRES_PASSWORD, APP_DB_PASSWORD, APP_PASSWORD, SESSION_SECRET, dan APP_ENCRYPTION_KEY. Simpan kunci enkripsi bersama cadangan database. Jangan mengganti kunci pada database yang sudah berisi profil API.

Akun `suji` hanya dipakai service migrasi; aplikasi berjalan sebagai `suji_app` dengan izin baca/tulis data tanpa superuser atau izin membuat tabel. Service migrasi harus berhasil sebelum aplikasi dimulai. Ini tetap aplikasi satu pemilik, bukan sistem banyak pengguna dengan isolasi sekolah/guru. Tidak mengaktifkan Supabase atau policy RLS multi-user secara otomatis.

Untuk volume PostgreSQL yang sudah ada dari konfigurasi sebelumnya, jangan hapus volumenya. Cadangkan dahulu, isi APP_DB_PASSWORD, jalankan service db dengan konfigurasi baru, lalu jalankan `docker compose --env-file .env.vps -f compose.vps.yml exec -T db sh /docker-entrypoint-initdb.d/10-runtime-role.sh` sebelum memulai seluruh stack.

Sesi login dicabut saat logout, perubahan/reset password, dan penonaktifan akun. Sesi disimpan sebagai hash token di PostgreSQL dan tetap berlaku setelah restart sampai kedaluwarsa. Limiter masih berada dalam satu proses; beberapa replica membutuhkan limiter bersama. Gateway AI pada VPS wajib HTTPS, tidak boleh mengarah ke jaringan lokal, dan harus disiapkan per ruang kerja. Gateway internal tetap tersedia pada desktop.

```sh
docker compose --env-file .env.vps -f compose.vps.yml config --quiet
docker compose --env-file .env.vps -f compose.vps.yml up -d --build
docker compose --env-file .env.vps -f compose.vps.yml ps
docker compose --env-file .env.vps -f compose.vps.yml logs --tail=100 app caddy
```

Buka `https://DOMAIN` dan login dengan APP_USERNAME/APP_PASSWORD. Database dan port aplikasi hanya tersedia di jaringan internal Docker. LibreOffice disertakan untuk konversi Word ke PDF. Data disimpan dalam volume PostgreSQL, sehingga tetap ada saat container dibuat ulang.

## Data desktop

### VPS dengan Nginx Proxy Manager yang sudah ada

Gunakan kedua file Compose: `docker compose --env-file .env.vps -f compose.vps.yml -f compose.vps-proxy.yml up -d --build`. Override ini tidak menjalankan Caddy dan tidak membuka port aplikasi/database ke host. Set PROXY_NETWORK pada `.env.vps` sesuai jaringan Docker Nginx Proxy Manager (default `core_default`). Pada Proxy Host, arahkan HTTP ke `suji-app` port `3000`, teruskan Host asli, lalu aktifkan sertifikat HTTPS dan Force SSL untuk domain. Jangan mengaktifkan cache respons API.

Override membatasi RAM aplikasi ke 512 MB, PostgreSQL ke 128 MB, dan satu proses mutasi/konversi sekaligus. Untuk beban lebih tinggi, tambah RAM dan sesuaikan batas sumber daya.

SQLite desktop tidak dapat langsung menggantikan database PostgreSQL. Ekspor/impor JSON naskah hanya membawa bank soal. Untuk seluruh data, gunakan `src/server/migrateDesktop.ts` pada salinan SQLite yang konsisten (helper `snapshotDesktop` memakai SQLite backup API, termasuk data WAL yang sudah committed).

Sebelum impor, siapkan tabel dengan service `migrate`, hentikan aplikasi tujuan, dan isi APP_ENCRYPTION_KEY dengan isi `encryption.key` sumber yang sama. Unggah snapshot melalui SSH ke folder privat, lalu jalankan service `migrate` dengan command `node --import tsx src/server/migrateDesktop.ts /migration/source.sqlite`, menggunakan bind mount read-only ke file snapshot tersebut. Alat ini tidak membaca `.env` developer secara otomatis, menolak target yang sudah berisi data, memverifikasi JSON yang dikembalikan PostgreSQL, dan rollback seluruh transaksi jika gagal. Data naskah, profil terenkripsi, scan, kunci/rubrik acuan, serta riwayat penilaian disalin bersama-sama. Simpan manifest hasil dan backup PostgreSQL setelah impor sebelum membuka akses publik.

Pertahankan cadangan `suji.sqlite` dan `encryption.key` asal; jangan menyalinnya langsung ke volume PostgreSQL.

## Cadangan dan pembaruan

Jalankan dari shell Linux di VPS:

```sh
docker compose --env-file .env.vps -f compose.vps.yml exec -T db pg_dump -U suji -d suji -Fc > suji-backup.dump
```

Simpan dump dan `.env.vps` secara aman. Cadangkan sebelum memperbarui source, kemudian jalankan ulang `up -d --build`. Jangan gunakan `down -v` karena menghapus volume data. Mengubah POSTGRES_PASSWORD dalam env saja tidak mengubah password database yang sudah dibuat.

Referensi: https://docs.docker.com/compose/how-tos/startup-order/ dan https://caddyserver.com/docs/automatic-https.

## Masuk / daftar dengan Google (opsional, khusus web)

Integrasi memakai authorization-code OpenID Connect di server dengan PKCE,
state satu kali yang terikat cookie browser, nonce, dan verifikasi ID token
menggunakan `google-auth-library`. Tidak meminta akses Drive/Gmail atau menyimpan
access token / refresh token Google. Referensi:
[Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

Di Google Cloud, siapkan consent screen untuk audience yang sesuai dan OAuth
client bertipe **Web application**. Untuk deployment ini:

- Origin: `https://ujian.sani.my.id`
- Redirect URI: `https://ujian.sani.my.id/api/auth/google/callback`
- Scope: `openid email profile`

Isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` di `.env.vps` melalui editor
server atau sarana pengelolaan secret, bukan chat/log/git. Tetap gunakan mode
file 600. Jalankan migrasi dengan role migrator, lalu recreate service app agar
environment baru dibaca. `APP_URL` harus origin HTTPS tetap tanpa path/query.
Tanpa kedua kredensial, tombol Google tersembunyi dan login lama tetap bekerja.

Pendaftaran pertama membuat akun nonaktif, non-admin, dan workspace pribadi
kosong. Admin membuka **Akun dan ruang kerja → Pendaftaran Google** dan memilih
**Setujui / Aktifkan**. Pengguna masuk lagi dengan Google setelah disetujui.
Email hanya ditampilkan untuk identifikasi; pengaitan akun memakai Google
subject dan tidak pernah menggabungkan akun lokal berdasarkan kesamaan email.
Penonaktifan admin mencabut sesi dan memblokir login Google berikutnya. Pengguna
tetap mengisi profil/API key AI sendiri. Desktop tidak menggunakan alur ini.

Uji login Google sungguhan, pembatalan consent, callback, serta approval di
domain publik setelah kredensial terpasang. Jika consent screen masih mode
testing, tambahkan akun penguji; pendaftaran umum memerlukan konfigurasi
audience/publishing Google yang sesuai.

## Batas verifikasi keamanan

Hardening mencakup escaping judul cetak, CSP dan header keamanan, pembatasan login/API dan konkurensi, sesi yang dapat dicabut, serta transport gateway yang memeriksa dan mengunci alamat DNS pada koneksi. Aplikasi runtime berjalan non-root, filesystem read-only, dan tidak membawa dependency dev di image akhir.

Audit npm pada 7 Desember 2026 melaporkan 0 advisory dependency produksi. Pada alat build desktop masih ada 12 temuan (10 moderate, 2 high termasuk propagasi dependency). `node-gyp` tetap memakai tar 7 yang kompatibel karena tar 8 menghapus API stream yang dipakai pengunduh header native; override tar 8 dibatasi dengan pengecualian ini. Kedua jalur ekstraksi sudah diuji. Dependency dev dipangkas dari image runtime VPS. Perbaikan sisa advisory memerlukan pembaruan upstream alat build dan pengujian installer. Jangan memakai `npm audit fix --force` tanpa menguji installer hasilnya.

Konfigurasi Compose sudah divalidasi secara statis. Startup container, izin database PostgreSQL, konversi LibreOffice dalam container, TLS/domain, dan perilaku cetak di browser tetap harus diuji di VPS/staging sebelum produksi. Status audit dependency dapat berubah; jalankan ulang saat merilis.
