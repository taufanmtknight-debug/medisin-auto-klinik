# AUTO KLINIK (Medisin) — catatan untuk Claude

Pengguna adalah dokter; balas dalam Bahasa Indonesia sederhana. Website: `https://app.medisin.id` (Vue 2 + Quasar v1 + Vuex, "App Sintasi"). Baca `docs/medisin/00-RINGKASAN.md` sebelum mengubah apa pun.

## Aturan tetap (dibawa dari versi Klinik Pintar)
- Script hanya **mengisi**; dokter selalu mereview. Pengecualian (disetujui dokter 2026-11-17): tombol **SIMPAN SEMUA** yang ditekan dokter boleh menjalankan SIMPAN Medisin untuk Diagnosa/Resep/BHP/Tindakan, hanya di blok `AK-WRITE-BLOCK` dengan penjaga alamat. Juga (disetujui dokter 2026-11-17): jasa konsultasi yang diisi RESUME langsung disimpan (SIMPAN Tindakan) bila tidak ada tindakan lain yang belum disimpan. Juga (disetujui dokter 2026-11-17, v0.5.1): racikan yang diisi script langsung disimpan lewat SIMPAN dialog Tambah Racikan (`onSubmitAdd`, hanya alamat simpan racikan) bila semua bahan masuk & stok cukup. Juga (permintaan dokter 2026-11-18, v0.7.1): diagnosa TERSIMPAN yang ditandai ✕ di panel Paket Resep dihapus saat dokter menekan SIMPAN SEMUA, hanya lewat `DELETE master/kunjungan/diagnosa/<id_icdx_kunjungan>` (alamat ikon hapus Medisin sendiri) di blok `AK-WRITE-BLOCK`. Tidak pernah: SUBMIT (`saveData` → PUT kunjungan + PCare), SUBMIT BPJS, SUBMIT SATUSEHAT, PROSES KASIR.
- Menguji SIMPAN SEMUA di pasien asli: pakai `window.__AK_DRY_RUN__ = true` + blok XHR non-GET; simpan sungguhan hanya pada pasien yang ditunjuk dokter.
- Isian dokter tidak ditimpa (isi hanya kolom kosong).
- Dosis/obat baru yang Claude tentukan sendiri harus disebutkan ke dokter untuk dievaluasi.
- Obat dicocokkan nama UTUH (`produk_nm`), bukan sebagian.

## Menguji di Medisin asli
- Boleh membaca lewat browser. Halaman proses bisa dibuka langsung `/admin/pelayanan/proses/dokter/<btoa(id_kunjungan)>` tanpa mengubah status; tombol PELAYANAN di antrean mengubah status ke 203.
- Uji hanya pada pasien uji "TES AUTO KLINIK (JANGAN DIPAKAI)" (No RM 012386) dengan integrasi SatuSehat/BPJS mati. Catat data uji di `docs/medisin/99-data-uji-yang-dibuat.md`.
- Jangan salin data pribadi pasien ke repo/dokumen.
- Keluaran `javascript_tool` dibatasi: string >~1000 karakter terpotong dan URL ber-query diblokir; kembalikan array potongan ±900 karakter, ganti `?&=` sebelum mengembalikan.

## Akun klinik asli
- Sudah dipakai untuk pasien asli; akun dokter tidak bisa membuat pasien uji. Uji = buka halaman proses lewat URL, isi di memori saja, JANGAN simpan, muat ulang, cek tidak ada yang tersimpan. Lihat `docs/medisin/08-akun-klinik-asli.md`.
- Obat/tarif berawalan penjamin (`BPJS -- X`, `X`, `BPJS TK -- X`, …) dengan stok terpisah; jangan pernah memakai stok penjamin lain secara otomatis.
- Untuk mencoba build baru saat v lama terpasang: set `window.__AUTO_KLINIK_TEST__ = {}` lalu eval build → fungsi pengisi tersedia tanpa launcher kedua.

## Userscript `Medisin_AUTO_KLINIK.user.js`
- Satu file, 9 bagian (bagian 9 = alur cepat v0.4.0, sumber `engine-alur.js` di generator) (lihat komentar di atas file). Bagian 2–4 = jembatan Medisin (state Vue); bagian 1, 5–8 dibawa dari versi Klinik Pintar.
- Komponen Medisin dicari dengan `name` ATAU `_componentTag` (`Resep`, `Racikan`, `Diagnosa`, `dokter`). Data pasien hanya dipakai lewat `pasienAktif()` (id kunjungan store = URL).
- `@name`/`@namespace` jangan diubah. `@inject-into page` wajib; sejak v0.12.5 juga `@grant none` + `@sandbox raw` (Tampermonkey di Chromium baru harus konteks halaman). Naikkan `@version` + `SCRIPT_VERSION_FALLBACK` bersamaan, tulis CHANGELOG.
- Satu-satunya akses API di luar `AK-WRITE-BLOCK`: GET `master/product` untuk membaca stok (v0.8.3), dijaga tes. Di luar Medisin: GET `kunci.json` dan POST laporan perangkat ke Google Form dokter (v0.9.0, tanpa data pasien).
- Pertanyaan "AUTO KLINIK aktif di perangkat mana": baca Google Sheet `1DNuYWlGjp7-lYajU-hBwxua5wy-Fa4EIqtPU6_o6chw` (tab "Form responses 1", kolom Laporan = JSON) lewat konektor Google Sheets; kelompokkan per `id`, ambil baris terakhir. Waktu di Sheet = WIB.
- CEK VAKSIN (v0.10.0): aturan klinis HANYA di `vaksin/vaksin-rules.js` (sumber, tanggal_verifikasi, status_verifikasi); mesin `vaksin/vaksin-engine.js` tanpa angka klinis; UI `vaksin/vaksin-ui.js`. Build menyalin kedua file apa adanya (dites). Beda sumber → nilai paling ketat + `docs/vaksin/perbedaan-sumber.md`, tanya dokter. Setelah ubah aturan: `node tools/gen-aturan-vaksin.cjs > docs/vaksin/aturan.md`. Panel hanya menampilkan.
- STATUS GIZI ANAK (v0.12.0): kotak di Paket Resep bila < 18 th. Ambang/kategori HANYA di `gizi/gizi-rules.js` (Permenkes 2/2020); tabel LMS WHO 2006/2007 `gizi/gizi-who-data.js` (dari paket R WHO anthro/anthroplus, jangan diubah tangan); mesin `gizi/gizi-engine.js`; UI `gizi/gizi-ui.js`. v0.12.1: + baris IDAI ANP 2011 (CDC 2000, tabel `gizi/gizi-cdc-data.js`) berdampingan, dipilih Claude atas penyerahan dokter. Build menyalin apa adanya (dites). Hanya menampilkan.
- Kunci 7 jam (v0.11.0): localStorage `auto-klinik-medisin:mulai-pakai` (jam mulai); `akLocked()` = kunci jarak jauh ATAU ≥7 jam. PIN mengulang 7 jam. Script tidak bisa mendeteksi Violentmonkey dimatikan/dinyalakan.
- `npm test` harus lulus; tes `medisin.test.cjs` menjaga: tidak menimpa isian dokter, nama obat persis, simpan/API tulis hanya di blok `AK-WRITE-BLOCK`, SUBMIT/PCare tidak pernah.
- Uji di Medisin asli tanpa memasang: di Console halaman proses, `fetch` file raw dari GitHub lalu `(0,eval)(teks)`; ubah data hanya di memori, jangan tekan SIMPAN, muat ulang setelahnya, hapus kunci localStorage `auto-klinik-medisin:*` hasil uji.
