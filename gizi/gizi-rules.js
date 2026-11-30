// ============================================================================
// AUTO KLINIK — ATURAN KATEGORI STATUS GIZI ANAK (v0.12.0). SATU-SATUNYA TEMPAT ANGKA AMBANG.
// Mesin (gizi-engine.js) tidak memuat angka klinis; tabel LMS ada di gizi-who-data.js.
//
// KESEPAKATAN UMUM yang dipakai:
//  - Kurva WHO Child Growth Standards 2006 untuk umur 0–60 bulan dan WHO Growth Reference
//    2007 untuk umur >60 bulan–18 tahun (z-score metode LMS, algoritme paket resmi WHO
//    anthro/anthroplus termasuk koreksi z di luar ±3 untuk indeks berbasis berat).
//  - Kategori & ambang: Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak
//    (Pasal 4 + Lampiran), yang mengadopsi kurva WHO di atas.
//  - Indeks utama: BB/PB atau BB/TB = status gizi (kurus/gemuk) anak 0–60 bln; IMT/U = status
//    gizi anak >5 th (juga ditampilkan untuk 0–60 bln); PB/U atau TB/U = pendek/stunting;
//    BB/U = berat kurang/lebih (pemantauan) hanya 0–60 bln.
//  - Pelengkap (v0.12.1): baris "IDAI (CDC 2000)" sesuai Rekomendasi IDAI Asuhan Nutrisi
//    Pediatrik 2011, yang dipakai spesialis anak: anak >5–18 th = BB/TB % BB ideal (Waterlow,
//    CDC 2000); bila >110% dinilai IMT/U CDC 2000 (P85–P95 overweight, >P95 obesitas). Anak
//    2–5 th: IMT/U CDC 2000 bila BB/TB WHO > +1 SD. Dua acuan ditampilkan berdampingan.
//
// Sumber (dibaca 2026-11-30):
//  [PMK2020] Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak, Pasal 4 dan
//            Lampiran (Tabel kategori dan ambang batas status gizi anak).
//  [WHO2006] WHO Child Growth Standards 2006 — paket R resmi WHO "anthro" 1.1.0 (CRAN).
//  [WHO2007] WHO Growth Reference 5–19 years 2007 — paket R resmi WHO "anthroplus" 1.1.0 (CRAN).
//  [IDAI2011] Rekomendasi IDAI Asuhan Nutrisi Pediatrik (UKK Nutrisi & Penyakit Metabolik, 2011),
//            Tabel 1–3 dan Gambar 2 (idai.or.id).
//  [CDC2000] CDC 2000 Growth Charts, file LMS resmi CDC (bmiagerev, statage, wtage).
//
// Cara membaca batas: kategori dicek berurutan; `lt` = z kurang dari, `le` = z paling tinggi
// (termasuk). Baris terakhir tanpa batas = sisanya. z dibulatkan 2 desimal sebelum dicek.
// ============================================================================
const GIZI_RULES = {
  versi: "0.12.1",
  tanggal_verifikasi: "2026-11-30",
  status_verifikasi: "terverifikasi",
  sumber: {
    PMK2020: "Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak (Pasal 4 + Lampiran)",
    WHO2006: "WHO Child Growth Standards 2006 (paket resmi WHO anthro 1.1.0)",
    WHO2007: "WHO Growth Reference 5–19 tahun 2007 (paket resmi WHO anthroplus 1.1.0)",
    IDAI2011: "Rekomendasi IDAI Asuhan Nutrisi Pediatrik 2011 (Tabel 1–3, Gambar 2)",
    CDC2000: "CDC 2000 Growth Charts (LMS resmi CDC: bmiagerev, statage, wtage)",
  },
  kesepakatan:
    "WHO 2006 (0–60 bln) & WHO 2007 (>5–18 th), kategori Permenkes 2/2020; ditambah baris IDAI (CDC 2000) untuk >5 th dan gizi lebih 2–5 th.",
  // Batas umur (bulan). Anak = < umur_maks_tahun.
  umur_maks_tahun: 18,
  batas_balita_bulan: 60,
  // Panjang badan (berbaring) dipakai < 24 bulan, tinggi badan (berdiri) >= 24 bulan.
  batas_pb_tb_hari: 731,
  // z di luar batas ini = kemungkinan salah ukur/salah input (aturan flag WHO anthro/anthroplus).
  indeks: {
    BBU: {
      label: "BB/U",
      nama: "Berat badan menurut umur",
      umur: "0–60 bln",
      sumber: ["PMK2020", "WHO2006"],
      flag: { lt: -6, gt: 5 },
      batas: [
        { lt: -3, kategori: "Berat badan sangat kurang", en: "severely underweight", level: "bahaya" },
        { lt: -2, kategori: "Berat badan kurang", en: "underweight", level: "waspada" },
        { le: 1, kategori: "Berat badan normal", en: "normal", level: "normal" },
        { kategori: "Risiko berat badan lebih", en: "risk of overweight", level: "waspada", catatan: "konfirmasi dengan BB/PB atau BB/TB atau IMT/U" },
      ],
    },
    TBU: {
      label: "PB/U · TB/U",
      nama: "Panjang/tinggi badan menurut umur (stunting)",
      umur: "0–18 th",
      sumber: ["PMK2020", "WHO2006", "WHO2007"],
      flag: { lt: -6, gt: 6 },
      batas: [
        { lt: -3, kategori: "Sangat pendek", en: "severely stunted", level: "bahaya" },
        { lt: -2, kategori: "Pendek", en: "stunted", level: "waspada" },
        { le: 3, kategori: "Normal", en: "normal", level: "normal" },
        { kategori: "Tinggi", en: "tall", level: "info", catatan: "pertimbangkan kelainan endokrin bila sangat tinggi" },
      ],
    },
    BBTB: {
      label: "BB/PB · BB/TB",
      nama: "Berat badan menurut panjang/tinggi badan (kurus/gemuk)",
      umur: "0–60 bln",
      sumber: ["PMK2020", "WHO2006"],
      flag: { lt: -5, gt: 5 },
      batas: [
        { lt: -3, kategori: "Gizi buruk", en: "severely wasted", level: "bahaya" },
        { lt: -2, kategori: "Gizi kurang", en: "wasted", level: "waspada" },
        { le: 1, kategori: "Gizi baik", en: "normal", level: "normal" },
        { le: 2, kategori: "Berisiko gizi lebih", en: "possible risk of overweight", level: "waspada" },
        { le: 3, kategori: "Gizi lebih", en: "overweight", level: "waspada" },
        { kategori: "Obesitas", en: "obese", level: "bahaya" },
      ],
    },
    IMTU_BALITA: {
      label: "IMT/U",
      nama: "Indeks massa tubuh menurut umur",
      umur: "0–60 bln",
      sumber: ["PMK2020", "WHO2006"],
      flag: { lt: -5, gt: 5 },
      batas: [
        { lt: -3, kategori: "Gizi buruk", en: "severely wasted", level: "bahaya" },
        { lt: -2, kategori: "Gizi kurang", en: "wasted", level: "waspada" },
        { le: 1, kategori: "Gizi baik", en: "normal", level: "normal" },
        { le: 2, kategori: "Berisiko gizi lebih", en: "possible risk of overweight", level: "waspada" },
        { le: 3, kategori: "Gizi lebih", en: "overweight", level: "waspada" },
        { kategori: "Obesitas", en: "obese", level: "bahaya" },
      ],
    },
    IMTU_ANAK: {
      label: "IMT/U",
      nama: "Indeks massa tubuh menurut umur (kurus/gemuk)",
      umur: ">5–18 th",
      sumber: ["PMK2020", "WHO2007"],
      flag: { lt: -5, gt: 5 },
      batas: [
        { lt: -3, kategori: "Gizi buruk", en: "severely thinness", level: "bahaya" },
        { lt: -2, kategori: "Gizi kurang", en: "thinness", level: "waspada" },
        { le: 1, kategori: "Gizi baik", en: "normal", level: "normal" },
        { le: 2, kategori: "Gizi lebih", en: "overweight", level: "waspada" },
        { kategori: "Obesitas", en: "obese", level: "bahaya" },
      ],
    },
  },
  // IDAI ANP 2011 (pelengkap). BB ideal = median BB CDC 2000 pada "umur tinggi" (umur saat TB
  // pasien = median TB CDC 2000). % BB ideal = BB / BB ideal × 100 (1 desimal).
  idai: {
    sumber: ["IDAI2011", "CDC2000"],
    waterlow: {
      label: "BB/TB (% BB ideal)",
      batas: [
        { lt: 70, kategori: "Gizi buruk", level: "bahaya" },
        { le: 90, kategori: "Gizi kurang", level: "waspada" },
        { le: 110, kategori: "Normal", level: "normal" },
        { le: 120, kategori: "Overweight", level: "waspada" },
        { kategori: "Obesitas", level: "bahaya" },
      ],
    },
    // IMT/U CDC 2000 dinilai bila % BB ideal > batas ini (anak >5 th) ...
    cek_imt_persen_bbi: 110,
    catatan_imt: "→ penentu: IMT/U CDC",
    // IDAI Gambar 2: >110% = potensi gizi lebih; kategori akhir dari IMT/U CDC.
    kategori_bila_cek_imt: { kategori: "Potensi gizi lebih", level: "waspada" },
    // ... atau, untuk anak 2–5 th, bila BB/TB WHO z > batas ini.
    cek_imt_z_balita: 1,
    cek_imt_mulai_bulan: 24,
    imt_cdc: {
      label: "IMT/U CDC",
      batas: [
        { le: 85, kategori: "Tidak gizi lebih", level: "normal" },
        { le: 95, kategori: "Overweight", level: "waspada" },
        { kategori: "Obesitas", level: "bahaya" },
      ],
    },
  },
  // Indeks yang ditampilkan per kelompok umur; `utama` = penentu status gizi (Buku Saku/PMK).
  tampil: {
    balita: [
      { indeks: "BBTB", utama: true },
      { indeks: "TBU" },
      { indeks: "BBU" },
      { indeks: "IMTU_BALITA" },
    ],
    anak: [{ indeks: "IMTU_ANAK", utama: true }, { indeks: "TBU" }],
  },
};
if (typeof module === "object" && module && module.exports) module.exports = GIZI_RULES;
