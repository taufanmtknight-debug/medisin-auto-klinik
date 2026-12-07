// ==UserScript==
// @name         Medisin - AUTO KLINIK
// @namespace    medisin-auto-klinik
// @version      0.12.6
// @description  AUTO KLINIK untuk app.medisin.id — RESUME + DIAGNOSIS + RESEP, Resume, Paket Resep Golongan. Hanya mengisi; tidak pernah menekan SIMPAN/SUBMIT.
// @author       taufanmtknight-debug
// @match        https://app.medisin.id/*
// @run-at       document-start
// @noframes
// @inject-into  page
// @sandbox      raw
// @grant        none
// @homepageURL  https://github.com/taufanmtknight-debug/medisin-auto-klinik
// @updateURL    https://raw.githubusercontent.com/taufanmtknight-debug/medisin-auto-klinik/claude/project-thread-cg0a4l/Medisin_AUTO_KLINIK.user.js
// @downloadURL  https://raw.githubusercontent.com/taufanmtknight-debug/medisin-auto-klinik/claude/project-thread-cg0a4l/Medisin_AUTO_KLINIK.user.js
// ==/UserScript==

// PENTING: @name dan @namespace JANGAN diubah setelah script dipasang. Violentmonkey
// mengenali script dari pasangan keduanya; bila berubah, script dianggap baru.
// @inject-into HARUS "page": script membaca state Vue milik halaman Medisin.
//
// Aturan tetap: script hanya MENGISI. Tidak pernah menekan/memanggil SIMPAN, SUBMIT,
// SUBMIT BPJS, SUBMIT SATUSEHAT, PROSES KASIR. Isian dokter tidak ditimpa.
//
// Susunan file:
//   1. KONFIGURASI & DATA     — master obat, template resep/racikan, Paket Golongan
//   2. JEMBATAN MEDISIN       — akses Vue 2 / Vuex, pasien aktif
//   3. FORM PELAYANAN         — kesadaran, prognosa, status pulang, anamnesa, diagnosa
//   4. RESEP & RACIKAN        — pemetaan nama obat, isi resep & racikan
//   5. DATA PASIEN            — umur, BB, TTV, keluhan (dari store Medisin)
//   6. PAKET RESEP GOLONGAN   — audit, resolver, preview, eksekusi, picker
//   7. MENU                   — RESUME, RESUME + DIAGNOSIS + RESEP
//   8. UI & BOOT              — notifikasi, kunci proses, launcher, CSS


(function () {
  "use strict";

  // Versi diambil dari header (GM_info) agar label launcher tidak pernah beda
  // dengan @version. Nilai cadangan WAJIB sama dengan @version (dicek oleh test).
  const SCRIPT_VERSION_FALLBACK = "0.12.6";
  const VERSION =
    (typeof GM_info !== "undefined" && GM_info?.script?.version) ||
    SCRIPT_VERSION_FALLBACK;

  // Violentmonkey/Chrome compatibility: keep styling functional even if
  // GM_addStyle is unavailable in the selected injection context.
  const addStyle =
    typeof GM_addStyle === "function"
      ? GM_addStyle
      : (css) => {
          const style = document.createElement("style");
          style.textContent = css;
          // v0.12.5: di document-start <html> bisa belum ada (Tampermonkey/Chromium) -> tunggu.
          const put = () => {
            const p = document.head || document.documentElement;
            if (p) p.appendChild(style);
            else setTimeout(put, 10);
          };
          put();
          return style;
        };

  // ============================================================
  // 1. KONFIGURASI & DATA
  // ============================================================

  // MASTER ITEM DATABASE - NAMA TARGET KLINIK PINTAR
  // Keyword sengaja sama dengan nama target agar pencarian spesifik.
  // Semua resep/racikan WAJIB merujuk ke key di sini (diaudit otomatis).
  const ITEMS = {
    ZINC_20: { keyword: "BPJS -- ZINC 20 MG", target: "BPJS -- ZINC 20 MG", unit: "tablet" },
    ORALIT: { keyword: "BPJS -- ORALIT", target: "BPJS -- ORALIT", unit: "sachet" },
    AKITA: { keyword: "BPJS -- AKITA", target: "BPJS -- AKITA", unit: "tablet" },
    LODIA: { keyword: "BPJS -- LODIA", target: "BPJS -- LODIA", unit: "tablet" },
    BETAMETHASONE_SALEP: {
      keyword: "BPJS -- BETAMETHASONE 5GR SALEP",
      target: "BPJS -- BETAMETHASONE 5GR SALEP",
      unit: "tube",
      usageUnit: "OLES",
    },
    GENTAMICIN_SALEP: {
      keyword: "BPJS -- GENTAMICIN CR 5GR",
      target: "BPJS -- GENTAMICIN CR 5GR",
      unit: "tube",
      usageUnit: "OLES",
    },
    // v0.3.0 (Medisin): tetes mata/telinga pilihan dokter. Satuan minidose = 1 ampul tetes.
    CENDO_XITROL: { keyword: "BPJS -- CENDO XITROL MINIDOSE", target: "BPJS -- CENDO XITROL MINIDOSE", unit: "minidose", usageUnit: "TETES" },
    CENDO_LYTEERS: { keyword: "BPJS -- CENDO LYTEERS MINIDOSE", target: "BPJS -- CENDO LYTEERS MINIDOSE", unit: "minidose", usageUnit: "TETES" },
    RECO_TETES_TELINGA: { keyword: "BPJS -- RECO TETES TELINGA", target: "BPJS -- RECO TETES TELINGA", unit: "botol", usageUnit: "TETES" },
    RECO_SALEP_MATA: { keyword: "BPJS -- RECO SALEP MATA", target: "BPJS -- RECO SALEP MATA", unit: "tube", usageUnit: "OLES" },
    MICONAZOLE_SALEP: { keyword: "BPJS -- MICONAZOLE 10GR SALEP", target: "BPJS -- MICONAZOLE 10GR SALEP", unit: "tube", usageUnit: "OLES" },
    ACYCLOVIR_SALEP: { keyword: "BPJS -- ACYCLOVIR 5GR SALEP", target: "BPJS -- ACYCLOVIR 5GR SALEP", unit: "tube", usageUnit: "OLES" },
    BEDAK_SALICYL: { keyword: "BPJS -- BEDAK SALICYL", target: "BPJS -- BEDAK SALICYL", unit: "pcs", usageUnit: "TABUR" },
    ACYCLOVIR_400: { keyword: "BPJS -- ACYCLOVIR 400 MG", target: "BPJS -- ACYCLOVIR 400 MG", unit: "tablet" },
    SCOPMA: { keyword: "BPJS -- SCOPMA", target: "BPJS -- SCOPMA", unit: "tablet" },
    TABLET_TAMBAH_DARAH: { keyword: "BPJS -- TABLET TAMBAH DARAH", target: "BPJS -- TABLET TAMBAH DARAH", unit: "tablet" },
    MECOBALAMIN_500: { keyword: "BPJS -- MECOBALAMIN 500 MG", target: "BPJS -- MECOBALAMIN 500 MG", unit: "tablet" },
    SUPERHOID_SUPP: { keyword: "BPJS -- SUPERHOID SUPP", target: "BPJS -- SUPERHOID SUPP", unit: "suppositoria", usageUnit: "SUPP" },
    POT_PLASTIK: { keyword: "BPJS -- POT PLASTIK 30 CC", target: "BPJS -- POT PLASTIK 30 CC", unit: "pcs" },
    CETIRIZINE_10: { keyword: "BPJS -- CETIRIZINE HCL 10 MG", target: "BPJS -- CETIRIZINE HCL 10 MG", unit: "tablet" },
    ANTASIDA_TABLET: { keyword: "BPJS -- ANTASIDA DOEN TABLET", target: "BPJS -- ANTASIDA DOEN TABLET", unit: "tablet" },
    ANTASIDA_SYRUP: { keyword: "BPJS -- ANTASIDA DOEN SYRUP", target: "BPJS -- ANTASIDA DOEN SYRUP", unit: "bottle" },
    PARACETAMOL_500: { keyword: "BPJS -- PARACETAMOL 500 MG", target: "BPJS -- PARACETAMOL 500 MG", unit: "tablet" },
    DICLOFENAC_50: { keyword: "BPJS -- NATRIUM DICLOFENAC 50 MG", target: "BPJS -- NATRIUM DICLOFENAC 50 MG", unit: "tablet" },
    DEXAMETHASONE_05: { keyword: "BPJS -- DEXAMETHASONE 0,5 MG", target: "BPJS -- DEXAMETHASONE 0,5 MG", unit: "tablet" },
    CALCIUM_500: { keyword: "BPJS -- CALCIUM 500 MG", target: "BPJS -- CALCIUM 500 MG", unit: "tablet" },
    AMLODIPINE_5: { keyword: "BPJS -- AMLODIPINE 5 MG", target: "BPJS -- AMLODIPINE 5 MG", unit: "tablet" },
    AMLODIPINE_10: { keyword: "BPJS -- AMLODIPINE 10 MG", target: "BPJS -- AMLODIPINE 10 MG", unit: "tablet" },
    CAPTOPRIL_12_5: { keyword: "BPJS -- CAPTOPRIL 12,5 MG", target: "BPJS -- CAPTOPRIL 12,5 MG", unit: "tablet" },
    CAPTOPRIL_25: { keyword: "BPJS -- CAPTOPRIL 25 MG", target: "BPJS -- CAPTOPRIL 25 MG", unit: "tablet" },
    METFORMIN_500: { keyword: "BPJS -- METFORMIN HCL 500 MG", target: "BPJS -- METFORMIN HCL 500 MG", unit: "tablet" },
    GLIMEPIRIDE_1: { keyword: "BPJS -- GLIMEPIRIDE 1 MG", target: "BPJS -- GLIMEPIRIDE 1 MG", unit: "tablet" },
    GLIMEPIRIDE_2: { keyword: "BPJS -- GLIMEPIRIDE 2 MG", target: "BPJS -- GLIMEPIRIDE 2 MG", unit: "tablet" },
    SIMVASTATIN_10: { keyword: "BPJS -- SIMVASTATIN 10 MG", target: "BPJS -- SIMVASTATIN 10 MG", unit: "tablet" },
    ALLOPURINOL_100: { keyword: "BPJS -- ALLOPURINOL 100 MG", target: "BPJS -- ALLOPURINOL 100 MG", unit: "tablet" },

    // Pengecualian strip: item reguler/non-BPJS.
    STRIP_KOLESTEROL: { keyword: "STRIP KOLESTEROL", target: "STRIP KOLESTEROL", unit: "pcs", regularOnly: true },
    STRIP_ASAM_URAT: { keyword: "STRIP ASAM URAT", target: "STRIP ASAM URAT", unit: "pcs", regularOnly: true },

    STRIP_GULA: { keyword: "BPJS -- STRIP GULA DARAH", target: "BPJS -- STRIP GULA DARAH", unit: "pcs" },
    ALKOHOL_SWAB: { keyword: "BPJS -- ALKOHOL SWAB", target: "BPJS -- ALKOHOL SWAB", unit: "pcs" },
    BLOOD_LANCET_26G: { keyword: "BPJS -- BLOOD LANCET 26G", target: "BPJS -- BLOOD LANCET 26G", unit: "pcs" },
    SPUIT_1CC: { keyword: "BPJS -- SPUIT 1 CC", target: "BPJS -- SPUIT 1 CC", unit: "pcs" },
    SPUIT_5CC: { keyword: "BPJS -- SPUIT 5 CC", target: "BPJS -- SPUIT 5 CC", unit: "pcs" },
    HANDSCOON_S: { keyword: "BPJS -- HANDSCOON S", target: "BPJS -- HANDSCOON S", unit: "pcs" },
    VITAMIN_B_COMPLEX: { keyword: "BPJS -- VITAMIN B COMPLEX", target: "BPJS -- VITAMIN B COMPLEX", unit: "tablet" },
    GUAIFENESIN_100: { keyword: "BPJS -- GUAIFENESIN 100 MG", target: "BPJS -- GUAIFENESIN 100 MG", unit: "kaplet" },
    CTM_4: { keyword: "BPJS -- CTM 4 MG", target: "BPJS -- CTM 4 MG", unit: "tablet" },
    ALPARA: { keyword: "BPJS -- ALPARA", target: "BPJS -- ALPARA", unit: "tablet" },
    AMOXICILLIN_500: { keyword: "BPJS -- AMOXICILLIN 500 MG", target: "BPJS -- AMOXICILLIN 500 MG", unit: "tablet" },
    DOMPERIDONE_10: { keyword: "BPJS -- DOMPERIDONE 10 MG", target: "BPJS -- DOMPERIDONE 10 MG", unit: "tablet" },
    DOMPERIDONE_SYRUP: {
      keyword: "BPJS -- DOMPERIDONE 5 MG/5ML SYRUP",
      target: "BPJS -- DOMPERIDONE 5 MG/5ML SYRUP",
      unit: "bottle",
    },
    AMOXICILLIN_SYRUP: {
      keyword: "BPJS -- AMOXICILLIN TRIHYDRATE 125 MG/5ML SYRUP",
      target: "BPJS -- AMOXICILLIN TRIHYDRATE 125 MG/5ML SYRUP",
      unit: "bottle",
    },
    CEFADROXIL_500: {
      keyword: "BPJS -- CEFADROXIL MONOHYDRATE 500 MG",
      target: "BPJS -- CEFADROXIL MONOHYDRATE 500 MG",
      unit: "kapsul",
    },
    CEFADROXIL_SYRUP: {
      keyword: "BPJS -- CEFADROXIL 125 MG/5 ML SYR",
      target: "BPJS -- CEFADROXIL 125 MG/5 ML SYR",
      unit: "bottle",
    },
    RANITIDINE_HCL: { keyword: "BPJS -- RANITIDINE HCL", target: "BPJS -- RANITIDINE HCL", unit: "tablet" },
    AMBROXOL_30: { keyword: "BPJS -- AMBROXOL 30 MG", target: "BPJS -- AMBROXOL 30 MG", unit: "tablet" },
    IBUPROFEN_400: { keyword: "BPJS -- IBUPROFEN 400 MG", target: "BPJS -- IBUPROFEN 400 MG", unit: "tablet" },

    // v10: obat standar FKTP, nama persis sudah dicocokkan dengan daftar "Cari Obat"
    // Klinik Pintar. Obat baru yang belum dicocokkan diberi verify: true (test
    // mencegah rilis selama masih ada).
    // Di Klinik Pintar tertulis tanpa kekuatan ("BPJS -- BETAHISTINE MESILATE" = 6 mg).
    BETAHISTIN_6: { keyword: "BPJS -- BETAHISTINE MESILATE", target: "BPJS -- BETAHISTINE MESILATE", unit: "tablet" },
    OMEPRAZOLE_20: { keyword: "BPJS -- OMEPRAZOLE 20 MG", target: "BPJS -- OMEPRAZOLE 20 MG", unit: "kapsul" },
    ASAM_MEFENAMAT_500: { keyword: "BPJS -- ASAM MEFENAMAT 500 MG", target: "BPJS -- ASAM MEFENAMAT 500 MG", unit: "tablet" },
    METHYLPREDNISOLONE_4: { keyword: "BPJS -- METHYLPREDNISOLONE 4 MG", target: "BPJS -- METHYLPREDNISOLONE 4 MG", unit: "tablet" },
    LORATADINE_10: { keyword: "BPJS -- LORATADINE 10 MG", target: "BPJS -- LORATADINE 10 MG", unit: "tablet" },
    CIPROFLOXACIN_500: { keyword: "BPJS -- CIPROFLOXACIN 500 MG", target: "BPJS -- CIPROFLOXACIN 500 MG", unit: "tablet" },
    METRONIDAZOLE_500: { keyword: "BPJS -- METRONIDAZOLE 500 MG", target: "BPJS -- METRONIDAZOLE 500 MG", unit: "tablet" },
  };

  // Template rekam medis ISPA DEWASA (menu PENYAKIT dan tombol ISPA di Resep Manual).
  // v9: obat memakai format master ITEMS yang sama dengan semua resep lain.
  const TEMPLATE = {
    name: "ISPA DEWASA",
    consciousness: "Compos Mentis",
    diagnosisText:
      "Acute upper respiratory infections of multiple and unspecified sites (Spesialis)",
    diagnosisShort:
      "Acute upper respiratory infections of multiple and unspecified sites",
    prognosis: "Bonam (baik)",
    icd10: "J06",
    service: "BPJS - Dokter Umum Jasa Konsultasi",
    discharge: "Berobat Jalan",
    medicines: [
      { item: "DEXAMETHASONE_05", freq: "3", dose: "1", days: "3", total: "9", instruction: "SETELAH MAKAN" },
      { item: "VITAMIN_B_COMPLEX", freq: "1", dose: "1", days: "5", total: "5", instruction: "SETELAH MAKAN" },
      { item: "ALPARA", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
    ],
  };

  // TEMPLATE RESEP NON-RACIKAN
  // Hanya memasukkan regimen/aturan yang diberikan pengguna.
  const RECIPE_TEMPLATES = {
    DIARE_ANAK_KURANG_6_BULAN: {
      title: "DIARE ANAK <6 BULAN",
      medicines: [
        { item: "ZINC_20", freq: "1", dose: "0.5", days: "10", total: "5", instruction: "SETELAH MAKAN" },
        { item: "ORALIT", freq: "1", dose: "1", days: "1", total: "4", instruction: "SETIAP BAB CAIR" },
      ],
    },
    DIARE_ANAK_6_BULAN_PLUS: {
      title: "DIARE ANAK >6 BULAN",
      medicines: [
        { item: "ZINC_20", freq: "1", dose: "1", days: "10", total: "10", instruction: "SETELAH MAKAN" },
        { item: "ORALIT", freq: "1", dose: "1", days: "1", total: "4", instruction: "SETIAP BAB CAIR" },
      ],
    },
    GEA: {
      title: "GEA",
      medicines: [
        { item: "AKITA", freq: "1", dose: "2", days: "5", total: "10", instruction: "TIAP SELESAI BAB CAIR" },
      ],
    },
    DERMATITIS: {
      title: "DERMATITIS",
      medicines: [
        { item: "BETAMETHASONE_SALEP", freq: "2", dose: "1", days: "1", total: "1", instruction: "2 X 1 OLES" },
        { item: "GENTAMICIN_SALEP", freq: "2", dose: "1", days: "1", total: "1", instruction: "2 X 1 OLES" },
        { item: "POT_PLASTIK", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 POT" },
        { item: "CETIRIZINE_10", freq: "1", dose: "1", days: "5", total: "5", instruction: "SESUAI ATURAN PAKAI" },
      ],
    },
    DYSPEPSIA: {
      title: "DYSPEPSIA",
      medicines: [
        { item: "ANTASIDA_TABLET", freq: "3", dose: "1", days: "3", total: "10", instruction: "SEBELUM MAKAN" },
        { item: "PARACETAMOL_500", freq: "3", dose: "1", days: "3", total: "10", instruction: "KP NYERI; DAPAT DIULANG TIAP 4 JAM" },
      ],
    },
    DEMAM_DEWASA: {
      title: "DEMAM DEWASA",
      medicines: [
        { item: "PARACETAMOL_500", freq: "3", dose: "1", days: "3", total: "10", instruction: "JIKA DEMAM ATAU PUSING" },
      ],
    },
    LBP: {
      title: "LBP",
      medicines: [
        { item: "DICLOFENAC_50", freq: "3", dose: "1", days: "3", total: "10", instruction: "KP NYERI" },
        { item: "DEXAMETHASONE_05", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
      ],
    },
    OA_GENU: {
      title: "OA GENU",
      medicines: [
        { item: "DICLOFENAC_50", freq: "3", dose: "1", days: "3", total: "10", instruction: "KP NYERI" },
        { item: "DEXAMETHASONE_05", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
        { item: "CALCIUM_500", freq: "1", dose: "1", days: "5", total: "5", instruction: "SETELAH MAKAN" },
      ],
    },
    MYALGIA: {
      title: "MYALGIA",
      medicines: [
        { item: "PARACETAMOL_500", freq: "3", dose: "1", days: "3", total: "10", instruction: "KP NYERI" },
        { item: "VITAMIN_B_COMPLEX", freq: "1", dose: "1", days: "5", total: "5", instruction: "SETELAH MAKAN" },
      ],
    },

    // HT: setiap pilihan hanya satu obat, tidak dikombinasikan.
    HT_AMLODIPINE_5: {
      title: "HT - AMLODIPINE 5 MG",
      medicines: [{ item: "AMLODIPINE_5", freq: "1", dose: "1", days: "15", total: "15", instruction: "SESUAI ATURAN PAKAI" }],
    },
    HT_AMLODIPINE_10: {
      title: "HT - AMLODIPINE 10 MG",
      medicines: [{ item: "AMLODIPINE_10", freq: "1", dose: "1", days: "15", total: "15", instruction: "SESUAI ATURAN PAKAI" }],
    },
    HT_CAPTOPRIL_12_5: {
      title: "HT - CAPTOPRIL 12,5 MG",
      medicines: [{ item: "CAPTOPRIL_12_5", freq: "2", dose: "1", days: "15", total: "30", instruction: "SESUAI ATURAN PAKAI" }],
    },
    HT_CAPTOPRIL_25: {
      title: "HT - CAPTOPRIL 25 MG",
      medicines: [{ item: "CAPTOPRIL_25", freq: "2", dose: "1", days: "15", total: "30", instruction: "SESUAI ATURAN PAKAI" }],
    },

    // DM: setiap pilihan hanya satu obat, tidak dikombinasikan.
    DM_METFORMIN: {
      title: "DM - METFORMIN 500 MG",
      medicines: [{ item: "METFORMIN_500", freq: "3", dose: "1", days: "15", total: "45", instruction: "SESUAI ATURAN PAKAI" }],
    },
    DM_GLIMEPIRIDE_1: {
      title: "DM - GLIMEPIRIDE 1 MG",
      medicines: [{ item: "GLIMEPIRIDE_1", freq: "1", dose: "1", days: "15", total: "15", instruction: "SESUAI ATURAN PAKAI" }],
    },
    DM_GLIMEPIRIDE_2: {
      title: "DM - GLIMEPIRIDE 2 MG",
      medicines: [{ item: "GLIMEPIRIDE_2", freq: "1", dose: "1", days: "15", total: "15", instruction: "SESUAI ATURAN PAKAI" }],
    },

    CEK_GULA: {
      title: "CEK GULA DARAH",
      medicines: [
        { item: "STRIP_GULA", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PEMERIKSAAN" },
        { item: "ALKOHOL_SWAB", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
        { item: "BLOOD_LANCET_26G", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
      ],
    },
    ASAM_URAT: {
      title: "ASAM URAT",
      medicines: [{ item: "ALLOPURINOL_100", freq: "1", dose: "1", days: "10", total: "10", instruction: "SETELAH MAKAN" }],
    },
    KOLESTEROL: {
      title: "KOLESTEROL",
      medicines: [{ item: "SIMVASTATIN_10", freq: "1", dose: "1", days: "10", total: "10", instruction: "MALAM HARI" }],
    },
    CEK_ASAM_URAT: {
      title: "CEK ASAM URAT",
      medicines: [
        { item: "STRIP_ASAM_URAT", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PEMERIKSAAN" },
        { item: "ALKOHOL_SWAB", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
        { item: "BLOOD_LANCET_26G", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
      ],
    },
    CEK_KOLESTEROL: {
      title: "CEK KOLESTEROL",
      medicines: [
        { item: "STRIP_KOLESTEROL", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PEMERIKSAAN" },
        { item: "ALKOHOL_SWAB", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
        { item: "BLOOD_LANCET_26G", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
      ],
    },
    IMUNISASI: {
      title: "IMUNISASI",
      medicines: [
        { item: "SPUIT_1CC", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
        { item: "HANDSCOON_S", freq: "1", dose: "2", days: "1", total: "2", instruction: "2 PCS" },
        { item: "ALKOHOL_SWAB", freq: "1", dose: "1", days: "1", total: "1", instruction: "1 PCS" },
      ],
    },
  };

  // ------------------------------------------------------------
  // RENTANG BERAT BADAN (BB)
  // Rentang selalu BERSAMBUNG: rentang pertama [1, step] kg, berikutnya
  // (batas sebelumnya, batas + step] kg. Dosis/jumlah tablet = nomor rentang.
  //   step 5   : 1-5 kg, >5-10 kg, >10-15 kg, ...
  //   step 2,5 : 1-2,5 kg, >2,5-5 kg, >5-7,5 kg, ...
  // v9: sebelumnya rentang berikutnya dimulai dari "batas + 1" (6-10, 11-15)
  // atau "+2,5" (3,5-5) sehingga BB seperti 6, 11, 16 kg atau 3 kg tidak
  // mendapat template sama sekali. Untuk BB yang dulu sudah tercakup,
  // dosis/jumlah tablet TIDAK berubah.
  // ------------------------------------------------------------
  function weightBands(step, maxKg) {
    const bands = [];
    for (let i = 1; i * step <= maxKg + 1e-9; i++) {
      bands.push({ index: i, minKg: i === 1 ? 1 : (i - 1) * step, maxKg: i * step });
    }
    return bands;
  }

  function formatKg(kg) {
    return String(kg).replace(".", ",");
  }

  function bandLabel(band) {
    const min = band.index === 1 ? formatKg(band.minKg) : `>${formatKg(band.minKg)}`;
    return `${min}-${formatKg(band.maxKg)} KG`;
  }

  function bandKey(band) {
    const k = (n) => String(n).replace(".", "_");
    return `${k(band.minKg)}_${k(band.maxKg)}KG`;
  }

  function isWeightInBand(band, weightKg) {
    if (!band || !Number.isFinite(weightKg)) return false;
    return band.index === 1
      ? weightKg >= band.minKg && weightKg <= band.maxKg
      : weightKg > band.minKg && weightKg <= band.maxKg;
  }

  // v0.8.0 (permintaan dokter 2026-11-18): dosis anak dihitung per mg/kg.
  // Rentang BB lebih rapat (2-3, >3-4, ... kg); jumlah tablet per 10 bungkus
  // dibulatkan ke 1/4 tablet, dosis di batas BB terendah TIDAK melebihi batas atas.
  // perKg = target mg/kg/dosis, lo-hi = rentang wajar, maxDose = mg maksimal per dosis.
  const PEDIATRIC_DOSE_RULES = {
    PARACETAMOL_500: { mg: 500, perKg: 12.5, lo: 10, hi: 15, maxDose: 500, text: "10-15 mg/kg/dosis" },
    IBUPROFEN_400: { mg: 400, perKg: 7.5, lo: 5, hi: 10, maxDose: 400, text: "5-10 mg/kg/dosis" },
    DOMPERIDONE_10: { mg: 10, perKg: 0.2, lo: 0.15, hi: 0.25, maxDose: 10, text: "maks 0,25 mg/kg/dosis" },
    DOMPERIDONE_SYRUP: { mg: 1, perKg: 0.2, lo: 0.15, hi: 0.25, maxDose: 10, inc: 0.5, text: "maks 0,25 mg/kg/dosis (1 mg/mL)" },
    CTM_4: { mg: 4, perKg: 0.08, lo: 0.04, hi: 0.12, maxDose: 2, text: "dosis minimal ~0,08 mg/kg/dosis, maks 1 tab per 5 kg & 2 mg/dosis" },
    DEXAMETHASONE_05: { mg: 0.5, perKg: 0.0083, lo: 0.006, hi: 0.0125, maxDose: 0.5, text: "dosis minimal ~0,008 mg/kg/dosis (10 kg = 2 tab/12 bungkus)" },
    GUAIFENESIN_100: { mg: 100, perKg: 1.67, lo: 1.2, hi: 2.5, maxDose: 100, text: "dosis minimal ~1,7 mg/kg/dosis (10 kg = 2 tab/12 bungkus)" },
    AMBROXOL_30: { mg: 30, perKg: 0.5, lo: 0.35, hi: 0.75, maxDose: 30, text: "dosis minimal 0,5 mg/kg/dosis (10 kg = 2 tab/12 bungkus)" },
    CETIRIZINE_10: { mg: 10, perKg: 0.25, lo: 0.2, hi: 0.3, maxDose: 10, text: "0,25 mg/kg/hari 1x sehari" },
    RANITIDINE_HCL: { mg: 150, perKg: 1.5, lo: 1.2, hi: 2, maxDose: 150, text: "1,5 mg/kg/dosis 2x sehari" },
    // v0.12.2 (permintaan dokter): acyclovir varisela 20 mg/kg/dosis 4x sehari 5 hari, maks 800 mg/dosis
    // (AAFP/AAP; monograf Aciclovir PCH WA). Tablet 400 mg.
    // v0.12.3 (dokter: dosis paling minimal): tablet = bulat ke bawah dari 20 mg/kg x BB terendah rentang,
    // lalu dibatasi dosis menurut umur (PEDIATRIC_AGE_MAX_DOSE) bila lebih kecil.
    ACYCLOVIR_400: { mg: 400, perKg: 20, lo: 15, hi: 20, maxDose: 800, text: "maks 20 mg/kg/dosis 4x sehari; 2-5 th maks 400 mg, 6-11 th maks 800 mg" },
    // Antasida DOEN (Al(OH)3 200 mg + Mg(OH)2 200 mg): dalam tablet/kg.
    ANTASIDA_TABLET: { mg: 1, perKg: 0.025, lo: 0.02, hi: 0.03, maxDose: 1, text: "1/40 tablet/kg/dosis, maks 1 tablet" },
  };
  // Umur minimal (tahun) tiap bahan untuk anak. Bahan di bawah umur ini
  // tidak dimasukkan (racikan campuran dibuat tanpa bahan tsb.).
  const PEDIATRIC_MIN_AGE = {
    IBUPROFEN_400: 0.5,
    CTM_4: 0.5,
    DOMPERIDONE_10: 0.5,
    DOMPERIDONE_SYRUP: 0.5,
    RANITIDINE_HCL: 2,
    ANTASIDA_TABLET: 4,
    ACYCLOVIR_400: 2,
  };
  // v0.12.3: dosis maksimal per kali menurut umur [umurDari, umurSampai(<), mg] (HSE Chickenpox
  // guideline v2.1 / BNFc: 2-5 th 400 mg 4x, 6-11 th 800 mg 4x, 5 hari). Dipakai bila lebih kecil dari dosis per BB.
  const PEDIATRIC_AGE_MAX_DOSE = {
    ACYCLOVIR_400: [[2, 6, 400], [6, 12, 800], [12, 18, 800]],
  };
  // (pure, diuji) Batasi jumlah tablet racikan dengan dosis maksimal menurut umur.
  function capIngredientsForAge(tpl, ageYears) {
    if (!tpl || !Number.isFinite(ageYears)) return { tpl, capped: [] };
    const n = racikanQtyFor(tpl);
    const capped = [];
    const ingredients = tpl.ingredients.map((i) => {
      const rows = PEDIATRIC_AGE_MAX_DOSE[i.item];
      const r = PEDIATRIC_DOSE_RULES[i.item];
      const row = rows && r && rows.find(([a, b]) => ageYears >= a && ageYears < b);
      if (!row) return i;
      const maxQ = Math.floor((row[2] * n) / r.mg + 1e-9);
      if (Number(i.quantity) <= maxQ) return i;
      capped.push({ item: i.item, mg: row[2], from: row[0], to: row[1] - 1 });
      return { ...i, quantity: String(maxQ) };
    });
    if (!capped.length) return { tpl, capped };
    return { tpl: { ...tpl, title: `${tpl.title} (umur ${capped[0].from}-${capped[0].to} th: ${capped[0].mg} mg/dosis)`, ingredients }, capped };
  }
  const DOSE_BANDS_KG = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 25, 28, 30, 32, 35, 38, 40, 45, 50];
  // v0.8.6 (permintaan dokter): bahan berjumlah minimal tetap per kelipatan 5 kg. (pure, diuji)
  const FIXED_MIN_ITEMS = ["GUAIFENESIN_100", "AMBROXOL_30", "DEXAMETHASONE_05", "CTM_4"];
  // v0.8.7: dosis minimal per kg (10 kg = 2 tablet / 12 bungkus). Tablet = bulat dari BB atas
  // rentang, minimal 1; bila 1 tablet masih > 1,5x dosis minimal di BB terendah, bungkus ditambah.
  const MINIMAL_PER_KG = {
    GUAIFENESIN_100: { mg: 100, perKg: 200 / 120 }, // ~1,7 mg/kg/dosis
    AMBROXOL_30: { mg: 30, perKg: 60 / 120 }, // 0,5 mg/kg/dosis
    DEXAMETHASONE_05: { mg: 0.5, perKg: 1 / 120 }, // ~0,008 mg/kg/dosis
    // v0.8.8: CTM 1 tablet per 5 kg dalam 10 bungkus (0,08 mg/kg/dosis), bulat ke bawah,
    // maks 1 tablet per kelipatan 5 kg & maks 2 mg/dosis.
    CTM_4: { mg: 4, perKg: 0.08, roundDown: true, maxPer5Kg: true, maxDose: 2 },
  };
  const minimalQty = (k, band, n) => {
    const r = MINIMAL_PER_KG[k];
    const raw = (r.perKg * band.maxKg * n) / r.mg;
    let q = r.roundDown ? Math.floor(raw + 1e-6) : Math.round(raw + 1e-6);
    if (r.maxPer5Kg) q = Math.min(q, Math.ceil(band.maxKg / 5 - 1e-9));
    if (r.maxDose) q = Math.min(q, Math.floor((r.maxDose * n) / r.mg + 1e-9));
    return Math.max(1, q);
  };
  const fixedMinQty = (band, k = "GUAIFENESIN_100", n = 12) => minimalQty(k, band, n);
  function dosedBands(maxKg, minKg = DOSE_BANDS_KG[0]) {
    const edges = DOSE_BANDS_KG.filter((k) => k >= minKg && k <= maxKg);
    return edges.slice(1).map((b, i) => ({ index: i + 1, minKg: edges[i], maxKg: b }));
  }
  // Jumlah tablet (racikan, per `perPack` bungkus) atau mL (sirup, perPack 1). (pure, diuji)
  function pediatricQty(itemKey, band, perPack = 10) {
    const r = PEDIATRIC_DOSE_RULES[itemKey];
    if (!r || !band) return null;
    const inc = r.inc || 0.25;
    const unitsPerMg = perPack / r.mg;
    const mid = Math.sqrt(band.minKg * band.maxKg);
    const target = Math.round((r.perKg * mid * unitsPerMg) / inc) * inc;
    const safe = Math.floor((r.hi * band.minKg * unitsPerMg) / inc + 1e-9) * inc;
    const cap = Math.floor((r.maxDose * unitsPerMg) / inc + 1e-9) * inc;
    const q = Math.max(inc, Math.min(target, safe, cap));
    return Math.round(q * 100) / 100;
  }
  // v0.8.0 (koreksi dokter): Medisin hanya menerima jumlah tablet BULAT. Maka jumlah
  // bungkus (10-30) yang disesuaikan: dipilih jumlah bungkus terkecil yang membuat
  // semua bahan dekat target (±15%), dosis di BB terendah tidak melebihi batas atas. (pure, diuji)
  // fixedPacks (v0.12.2): jumlah bungkus tetap (mis. acyclovir 4x sehari 5 hari = 20).
  function dosedRacikanPlan(items, band, rules = {}, fixedPacks = 0) {
    const gm = Math.sqrt(band.minKg * band.maxKg);
    let best = null;
    for (let n = fixedPacks || 10; n <= (fixedPacks || 30); n++) {
      let ok = true;
      let worst = 0;
      const qty = {};
      for (const k of items) {
        if (FIXED_MIN_ITEMS.includes(k)) {
          qty[k] = minimalQty(k, band, n);
          // tidak lebih dari 1,5x dosis minimal: bungkus ditambah bila perlu (maks 30)
          const rf = MINIMAL_PER_KG[k];
          const over = (rf.mg * qty[k]) / n / band.minKg / (rf.perKg * 1.5);
          if (over > 1 + 1e-9) {
            ok = false;
            worst = Math.max(worst, over); // tidak bisa di bawah batas: pilih bungkus terbanyak
          }
          continue;
        }
        const r = rules[k] || PEDIATRIC_DOSE_RULES[k];
        const u = n / r.mg;
        const cap = Math.floor(r.maxDose * u + 1e-9);
        const q = Math.min(Math.round(r.perKg * gm * u), Math.floor(r.hi * band.minKg * u + 1e-9), cap);
        if (q < 1) {
          ok = false;
          worst = Infinity;
          break;
        }
        qty[k] = q;
        const mg = (r.mg * q) / n;
        if (q !== cap) {
          if (mg / band.maxKg < r.lo - 1e-9) ok = false;
          worst = Math.max(worst, Math.abs(mg / gm / r.perKg - 1));
        }
      }
      if (ok && worst <= 0.15) return { n, qty };
      if (worst < Infinity && (!best || worst < best.worst)) best = { n, qty, worst };
    }
    return best ? { n: best.n, qty: best.qty } : null;
  }
  function buildDosedRacikan(base, items, band) {
    const plan = dosedRacikanPlan(items, band, base.doseRules || {}, base.fixedPacks || 0);
    if (!plan) return null;
    const freq = Number(base.doseFreq) || 1;
    return {
      ...base,
      dosedItems: items.slice(),
      duration: String(Math.max(1, Math.round(plan.n / freq))),
      compoundInstruction: `buat ${plan.n}`,
      ingredients: items.map((k) => ({ item: k, quantity: String(plan.qty[k]) })),
    };
  }

  // Syrup anak (non-racikan) berbasis BB. dose = nomor rentang (ml).
  // days/total kosong = sengaja tidak diisi agar dokter menentukan sendiri.
  const CHILD_SYRUP_SERIES = [
    // Domperidone syrup: tiap 5 kg -> +1 ml, 3x sehari sebelum makan, 3 hari, 1 botol.
    { prefix: "MUAL_MUNTAH_SYRUP_ANAK_", title: "MUAL MUNTAH SYRUP", step: 5, maxKg: 50, dosed: true, item: "DOMPERIDONE_SYRUP", freq: "3", days: "3", total: "1", instruction: "SEBELUM MAKAN" },
    // Amoxicillin syrup: tiap 2,5 kg -> +1 ml, 3x sehari setelah makan, 1 botol (v10.0.6).
    { prefix: "ANTIBIOTIK_SYRUP_ANAK_", title: "ANTIBIOTIK SYRUP", step: 2.5, maxKg: 50, item: "AMOXICILLIN_SYRUP", freq: "3", days: "", total: "1", instruction: "SETELAH MAKAN" },
    // Cefadroxil syrup: pola dosis sama dengan Amoxicillin syrup, tetapi 2x sehari.
    { prefix: "CEFADROXIL_SYRUP_ANAK_", title: "CEFADROXIL SYRUP", step: 2.5, maxKg: 50, item: "CEFADROXIL_SYRUP", freq: "2", days: "", total: "1", instruction: "SETELAH MAKAN" },
  ];

  for (const s of CHILD_SYRUP_SERIES) {
    for (const band of s.dosed ? dosedBands(s.maxKg) : weightBands(s.step, s.maxKg)) {
      RECIPE_TEMPLATES[s.prefix + bandKey(band)] = {
        title: `${s.title} ${bandLabel(band)}`,
        band,
        medicines: [
          { item: s.item, freq: s.freq, dose: String(s.dosed ? pediatricQty(s.item, band, 1) : band.index), days: s.days, total: s.total, instruction: s.instruction },
        ],
      };
    }
  }

  // Racikan (puyer) anak berbasis BB: tiap 5 kg -> +1 tablet tiap bahan.
  // Semua: dosis 1 bungkus, satuan Pulvis, instruksi racikan "buat 10".
  // v9.3: semua kolom racikan wajib terisi. Durasi = 10 bungkus / frekuensi per hari
  // (3x -> 3 hari, 2x -> 5 hari, 1x -> 10 hari), sama dengan pola Racikan ISPA.
  const CHILD_PUYER_SERIES = [
    { prefix: "ISPA_ANAK_", dosed: true, title: "RACIKAN ISPA", name: "puyer batuk", maxKg: 50, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["GUAIFENESIN_100", "CTM_4", "DEXAMETHASONE_05"] },
    { prefix: "DEMAM_ANAK_", dosed: true, title: "DEMAM ANAK", name: "puyer demam", maxKg: 50, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["PARACETAMOL_500"] },
    // v10.0.9 (permintaan dokter): Ibuprofen 400 mg, tiap 7 kg -> +1 tablet, buat 10 puyer, 3x sehari.
    { prefix: "IBUPROFEN_ANAK_", dosed: true, title: "IBUPROFEN ANAK", name: "puyer ibuprofen", maxKg: 50, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["IBUPROFEN_400"] },
    { prefix: "ANTIBIOTIK_ANAK_", title: "ANTIBIOTIK ANAK", name: "puyer antibiotik", maxKg: 50, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["AMOXICILLIN_500"] },
    { prefix: "MUAL_MUNTAH_ANAK_", dosed: true, shortName: true, title: "MUAL MUNTAH ANAK", name: "puyer mual muntah", maxKg: 50, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["DOMPERIDONE_10"] },
    // Cefadroxil puyer: pola jumlah tablet sama seperti Amoxicillin, tetapi 2x sehari.
    { prefix: "CEFADROXIL_ANAK_", title: "CEFADROXIL", name: "cefadroxil", maxKg: 40, duration: "5", doseFreq: "2", instruction: "setelah makan", items: ["CEFADROXIL_500"] },
    // v7.4.2: racikan "baru" (BB <= 40 kg). Dosis/instruksi mengikuti input pengguna.
    // v0.5.2 (permintaan dokter): ranitidin 1,5 mg/kg/dosis 2x sehari = 1/2 tablet 150 mg per 5 kg dalam 10 bungkus (5 hari).
    { prefix: "BARU_LAMBUNG_MUAL_", dosed: true, shortName: true, minKg: 8, title: "RANITIDIN", name: "ranitidin", maxKg: 40, duration: "5", doseFreq: "2", instruction: "ac", items: [{ item: "RANITIDINE_HCL", perBand: 0.5 }] },
    { prefix: "BARU_MUAL_MUNTAH_", dosed: true, shortName: true, title: "MUAL MUNTAH BARU", name: "mual muntah", maxKg: 40, duration: "3", doseFreq: "3", instruction: "30 menit ac", items: ["DOMPERIDONE_10"] },
    { prefix: "BARU_AMOXICILLIN_", title: "AMOXICILLIN", name: "amoxicillin", maxKg: 40, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["AMOXICILLIN_500"] },
    { prefix: "BARU_CETIRIZINE_", dosed: true, title: "CETIRIZINE", name: "cetirizine", maxKg: 40, duration: "10", doseFreq: "1", instruction: "setelah makan", items: ["CETIRIZINE_10"] },
    { prefix: "BARU_BAPIL2_", dosed: true, title: "BAPIL 2", name: "batuk pilek 2", maxKg: 40, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["DEXAMETHASONE_05", "CTM_4", "AMBROXOL_30"] },
    // v0.8.4 (permintaan dokter): batuk pilek dengan CETIRIZINE pengganti CTM (guaifenesin + cetirizine + dexa), 3x sehari.
    // Cetirizine 0,25 mg/kg/hari dibagi 3 = 0,083 mg/kg/dosis.
    { prefix: "BARU_BAPIL_CTZ_", dosed: true, minKg: 4, title: "BAPIL CETIRIZIN", name: "batuk pilek cetirizin", maxKg: 40, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["GUAIFENESIN_100", "CETIRIZINE_10", "DEXAMETHASONE_05"],
      doseRules: { CETIRIZINE_10: { mg: 10, perKg: 0.083, lo: 0.067, hi: 0.1, maxDose: 3.33, text: "0,25 mg/kg/hari dibagi 3" } } },
    // v0.8.5 (permintaan dokter): ambroxol + cetirizine + dexa, 3x sehari.
    { prefix: "BARU_BAPIL_AMB_CTZ_", dosed: true, minKg: 4, title: "AMB-CTZ-DEXA", name: "batuk pilek amb ctz", maxKg: 40, duration: "3", doseFreq: "3", instruction: "setelah makan", items: ["AMBROXOL_30", "CETIRIZINE_10", "DEXAMETHASONE_05"],
      doseRules: { CETIRIZINE_10: { mg: 10, perKg: 0.083, lo: 0.067, hi: 0.1, maxDose: 3.33, text: "0,25 mg/kg/hari dibagi 3" } } },
    // v0.8.0 (permintaan dokter): puyer antasida anak >=4 tahun, 3x sehari sebelum makan.
    // v0.12.2 (permintaan dokter): racikan acyclovir anak (varisela) >=2 th, 20 mg/kg/dosis 4x sehari 5 hari = 20 bungkus.
    // v0.12.4 (dokter): 3 hari saja = 12 bungkus pas.
    { prefix: "BARU_ACYCLOVIR_", dosed: true, minKg: 10, fixedPacks: 12, title: "ACYCLOVIR ANAK", name: "acyclovir", maxKg: 40, duration: "3", doseFreq: "4", instruction: "setelah makan", items: ["ACYCLOVIR_400"] },
    { prefix: "BARU_ANTASIDA_", dosed: true, minKg: 8, title: "ANTASIDA ANAK", name: "antasida", maxKg: 40, duration: "3", doseFreq: "3", instruction: "ac", items: ["ANTASIDA_TABLET"] },
  ];

  const RACIKAN_TEMPLATES = {};
  for (const s of CHILD_PUYER_SERIES) {
    for (const band of s.dosed ? dosedBands(s.maxKg, s.minKg) : weightBands(s.step || 5, s.maxKg)) {
      RACIKAN_TEMPLATES[s.prefix + bandKey(band)] = {
        title: `${s.title} ${bandLabel(band)}`,
        band,
        name: s.name,
        duration: s.duration,
        doseFreq: s.doseFreq,
        doseAmount: "1",
        unit: "Pulvis",
        instruction: s.instruction,
        compoundInstruction: "buat 10",
        ingredients: s.items.map((it) => (typeof it === "string" ? { item: it, quantity: String(band.index) } : { item: it.item, quantity: String(band.index * it.perBand) })),
      };
    }
  }

  // v0.8.0: series per mg/kg -> tablet bulat, jumlah bungkus menyesuaikan.
  for (const s of CHILD_PUYER_SERIES.filter((x) => x.dosed)) {
    for (const band of dosedBands(s.maxKg, s.minKg)) {
      const key = s.prefix + bandKey(band);
      const tpl = buildDosedRacikan({ ...RACIKAN_TEMPLATES[key], ...(s.doseRules ? { doseRules: s.doseRules } : {}), ...(s.shortName ? { shortName: true } : {}), ...(s.fixedPacks ? { fixedPacks: s.fixedPacks } : {}) }, s.items.map((it) => (typeof it === "string" ? it : it.item)), band);
      if (tpl) RACIKAN_TEMPLATES[key] = tpl;
      else delete RACIKAN_TEMPLATES[key];
    }
  }

  const SALEP_RACIKAN = {
    title: "SALEP RACIKAN",
    name: "salep racikan",
    duration: "5",
    doseFreq: "2",
    doseAmount: "1",
    unit: "Oles",
    instruction: "oles di lesi",
    compoundInstruction: "mf ungt",
    ingredients: [
      { item: "BETAMETHASONE_SALEP", quantity: "1" },
      { item: "GENTAMICIN_SALEP", quantity: "1" },
      { item: "POT_PLASTIK", quantity: "1" },
    ],
  };

  // Resep anak berbasis UMUR (dibuat saat dipakai).
  function makeNyeriUluHatiAnakRecipe(ageYears) {
    if (ageYears >= 4 && ageYears <= 10) {
      return {
        title: "NYERI ULU HATI ANAK 4-10 TAHUN",
        medicines: [{ item: "ANTASIDA_TABLET", freq: "3", dose: "0.5", days: "3", total: "5", instruction: "SESUAI ATURAN PAKAI" }],
      };
    }
    if (ageYears > 10) {
      return {
        title: "NYERI ULU HATI ANAK >10 TAHUN",
        medicines: [{ item: "ANTASIDA_TABLET", freq: "3", dose: "1", days: "1", total: "5", instruction: "SESUAI ATURAN PAKAI" }],
      };
    }
    return null;
  }

  // v0.8.0 (permintaan dokter): antasida sirup hanya >=4 th: 4-<6 th 2,5 mL, 6-12 th 5 mL, >12 th 10 mL, 3x sehari ac.
  function makeAntasidaSyrupAnakRecipe(ageYears) {
    if (!Number.isFinite(ageYears) || ageYears < 4) return null;
    const dose = ageYears < 6 ? "2.5" : ageYears <= 12 ? "5" : "10";
    return {
      title: `ANTASIDA SIRUP ANAK ${ageYears < 6 ? "4-6" : ageYears <= 12 ? "6-12" : ">12"} TAHUN`,
      medicines: [{ item: "ANTASIDA_SYRUP", freq: "3", dose, days: "", total: "1", instruction: "SEBELUM MAKAN" }],
    };
  }

  function makeZincChildRecipe(ageYears) {
    if (ageYears == null) return null;
    if (ageYears < 0.5) {
      return {
        title: "ZINC 20 MG ANAK <6 BULAN",
        medicines: [{ item: "ZINC_20", freq: "1", dose: "0.5", days: "10", total: "5", instruction: "SETELAH MAKAN" }],
      };
    }
    return {
      title: "ZINC 20 MG ANAK ≥6 BULAN",
      medicines: [{ item: "ZINC_20", freq: "1", dose: "1", days: "10", total: "10", instruction: "SETELAH MAKAN" }],
    };
  }

  // Resep tindakan yang bisa ditambahkan ke Paket Resep Golongan.
  const PACKAGE_ACTIONS = [
    { key: "CEK_GULA", label: "Cek Gula Darah" },
    { key: "CEK_ASAM_URAT", label: "Cek Asam Urat" },
    { key: "CEK_KOLESTEROL", label: "Cek Kolesterol" },
    { key: "IMUNISASI", label: "Imunisasi" },
  ];

  // ============================================================
  // v7.5.1: Paket Resep Golongan memakai target ITEM yang sudah ada di master database.
  // CTM 4 mg menggunakan ITEMS.CTM_4 dan Alpara menggunakan ITEMS.ALPARA;
  // tidak membuat target obat baru/duplikat. Population filter tetap ketat adult/child/all.
  // Kategori pasien ditentukan lebih dulu:
  //   - umur >17 tahun => DEWASA, BB tidak diperlukan
  //   - umur <=17 tahun / umur tidak terdeteksi => BB wajib;
  //     BB >40 kg => DEWASA, BB <=40 kg => ANAK
  // Setelah kategori diketahui, semua pilihan obat ditampilkan langsung
  // tanpa pengelompokan golongan obat. ISPA Dewasa tidak lagi menjadi satu paket;
  // obat dewasa ditampilkan sebagai pilihan obat terpisah.
  // Satu racikan = satu pilihan; satu obat non-racikan = satu pilihan.
  // Sebelum input, selalu tampilkan PREVIEW obat/racikan yang akan diinput.
  // ============================================================
  const MEDICATION_GROUP_PACKAGES = [
    {
      key: "ANALGESIK_ANTIPIRETIK",
      label: "Analgesik / Antipiretik",
      items: [
        {
          key: "PARACETAMOL_DEWASA",
          label: "Paracetamol 500 mg",
          type: "recipe",
          recipeKey: "DEMAM_DEWASA",
          population: "adult",
        },
        {
          key: "PARACETAMOL_ANAK",
          label: "Racikan Demam — Anak (BB)",
          type: "weight-racikan",
          prefix: "DEMAM_ANAK_",
          title: "RACIKAN DEMAM ANAK",
          population: "child",
        },
      ],
    },
    {
      key: "NSAID",
      label: "NSAID",
      items: [
        {
          key: "IBUPROFEN_400",
          label: "Ibuprofen 400 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "IBUPROFEN_400",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "IBUPROFEN_ANAK",
          label: "Racikan Ibuprofen — Anak (BB)",
          type: "weight-racikan",
          prefix: "IBUPROFEN_ANAK_",
          title: "RACIKAN IBUPROFEN ANAK",
          population: "child",
          minAgeYears: 0.5,
        },
        {
          key: "DICLOFENAC_50",
          label: "Natrium Diclofenac 50 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "DICLOFENAC_50",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "KP NYERI",
          },
        },
      ],
    },
    {
      key: "KORTIKOSTEROID",
      label: "Kortikosteroid",
      items: [
        {
          key: "DEXAMETHASONE_05",
          label: "Dexamethasone 0,5 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "DEXAMETHASONE_05",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
      ],
    },
    {
      key: "ANTIHISTAMIN",
      label: "Antihistamin",
      items: [
        {
          key: "CETIRIZINE_10_DEWASA",
          label: "Cetirizine 10 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "CETIRIZINE_10",
            freq: "1",
            dose: "1",
            days: "5",
            total: "5",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "CETIRIZINE_RACIKAN_BARU",
          label: "Racikan Cetirizine — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_CETIRIZINE_",
          title: "RACIKAN CETIRIZINE",
          population: "child",
        },
      ],
    },
    {
      key: "RESPIRATORI",
      label: "Respiratori / Batuk-Pilek",
      items: [
        {
          key: "ISPA_ANAK",
          label: "Racikan ISPA GG-CTM-DEXA — Anak (BB)",
          type: "weight-racikan",
          prefix: "ISPA_ANAK_",
          title: "RACIKAN ISPA ANAK",
          population: "child",
        },
        {
          key: "BAPIL_2_ANAK",
          label: "Racikan Bapil 2 AMB-CTM-DEXA — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_BAPIL2_",
          title: "RACIKAN BAPIL 2",
          population: "child",
        },
        {
          key: "BAPIL_CETIRIZIN_ANAK",
          label: "Racikan GG-CTZ-DEXA (tanpa CTM) — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_BAPIL_CTZ_",
          title: "RACIKAN BAPIL CETIRIZIN",
          population: "child",
        },
        {
          key: "BAPIL_AMB_CTZ_ANAK",
          label: "Racikan AMB-CTZ-DEXA (tanpa CTM) — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_BAPIL_AMB_CTZ_",
          title: "RACIKAN AMB-CTZ-DEXA",
          population: "child",
        },
        {
          key: "AMBROXOL_30_DEWASA",
          label: "Ambroxol 30 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "AMBROXOL_30",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "GUAIFENESIN_100_DEWASA",
          label: "Guaifenesin 100 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "GUAIFENESIN_100",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "CTM_4_DEWASA",
          label: "CTM 4 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "CTM_4",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "ALPARA_DEWASA",
          label: "Alpara",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "ALPARA",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
      ],
    },
    {
      key: "GASTROINTESTINAL",
      label: "Gastrointestinal",
      items: [
        {
          key: "ANTASIDA_DEWASA",
          label: "Antasida DOEN",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "ANTASIDA_TABLET",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SEBELUM MAKAN",
          },
        },
        {
          key: "ANTASIDA_ANAK",
          label: "Antasida DOEN tablet — Anak ≥4 th (umur)",
          type: "age-antacid",
          population: "child",
          minAgeYears: 4,
        },
        {
          key: "ANTASIDA_SYRUP_ANAK",
          label: "Antasida DOEN sirup — Anak ≥4 th (umur)",
          type: "age-antacid-syrup",
          population: "child",
          minAgeYears: 4,
        },
        {
          key: "ANTASIDA_PUYER_ANAK",
          label: "Racikan Antasida — Anak ≥4 th (BB)",
          type: "weight-racikan",
          prefix: "BARU_ANTASIDA_",
          title: "RACIKAN ANTASIDA ANAK",
          population: "child",
          minAgeYears: 4,
        },
        {
          key: "AKITA",
          label: "Akita",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "AKITA",
            freq: "1",
            dose: "2",
            days: "5",
            total: "10",
            instruction: "TIAP SELESAI BAB CAIR",
          },
        },
        {
          key: "ZINC_ANAK",
          label: "Zinc 20 mg — Anak (umur)",
          type: "age-zinc",
          population: "child",
        },
        {
          key: "ORALIT_ANAK",
          label: "Oralit — Anak",
          type: "recipe-inline",
          population: "child",
          medicine: {
            item: "ORALIT",
            freq: "1",
            dose: "1",
            days: "1",
            total: "4",
            instruction: "SETIAP BAB CAIR",
          },
        },
        {
          key: "DOMPERIDONE_SYRUP",
          label: "Domperidone syrup — Anak (BB)",
          type: "weight-syrup",
          prefix: "MUAL_MUNTAH_SYRUP_ANAK_",
          title: "DOMPERIDONE SYRUP ANAK",
          population: "child",
          minAgeYears: 0.5,
        },
        {
          key: "DOMPERIDONE_10_DEWASA",
          label: "Domperidone 10 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "DOMPERIDONE_10",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SEBELUM MAKAN",
          },
        },
        {
          key: "LAMBUNG_MUAL_RACIKAN_BARU",
          label: "Racikan Ranitidin",
          type: "weight-racikan",
          prefix: "BARU_LAMBUNG_MUAL_",
          title: "RACIKAN RANITIDIN",
          population: "child",
          minAgeYears: 2,
        },
        {
          key: "MUAL_MUNTAH_RACIKAN_BARU",
          label: "Racikan Domperidon",
          type: "weight-racikan",
          prefix: "BARU_MUAL_MUNTAH_",
          title: "RACIKAN DOMPERIDON",
          population: "child",
          minAgeYears: 0.5,
        },
      ],
    },
    {
      key: "ANTIBIOTIK",
      label: "Antibiotik",
      items: [
        {
          key: "AMOXICILLIN_SYRUP",
          label: "Amoxicillin 125 mg/5 mL syrup — Anak (BB)",
          type: "weight-syrup",
          prefix: "ANTIBIOTIK_SYRUP_ANAK_",
          title: "AMOXICILLIN SYRUP ANAK",
          population: "child",
        },
        {
          key: "AMOXICILLIN_500_DEWASA",
          label: "Amoxicillin 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "AMOXICILLIN_500",
            freq: "3",
            dose: "1",
            days: "3",
            total: "10",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "AMOXICILLIN_500_RACIKAN_BARU",
          label: "Racikan Amoxicillin — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_AMOXICILLIN_",
          title: "RACIKAN AMOXICILLIN",
          population: "child",
        },
        {
          key: "CEFADROXIL_SYRUP",
          label: "Cefadroxil 125 mg/5 mL syrup — Anak (BB)",
          type: "weight-syrup",
          prefix: "CEFADROXIL_SYRUP_ANAK_",
          title: "CEFADROXIL SYRUP ANAK",
          population: "child",
        },
        {
          key: "CEFADROXIL_PUYER_ANAK",
          label: "Racikan Cefadroxil — Anak (BB)",
          type: "weight-racikan",
          prefix: "CEFADROXIL_ANAK_",
          title: "RACIKAN CEFADROXIL",
          population: "child",
        },
        {
          key: "ACYCLOVIR_RACIKAN_BARU",
          label: "Racikan Acyclovir — Anak (BB)",
          type: "weight-racikan",
          prefix: "BARU_ACYCLOVIR_",
          title: "RACIKAN ACYCLOVIR",
          population: "child",
          minAgeYears: 2,
        },
        {
          key: "CEFADROXIL_500_DEWASA",
          label: "Cefadroxil monohydrate 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "CEFADROXIL_500",
            freq: "2",
            dose: "1",
            days: "3",
            total: "6",
            instruction: "SETELAH MAKAN",
          },
        },
      ],
    },
    // v10: obat standar FKTP tambahan (regimen dewasa; mohon dievaluasi dokter).
    {
      key: "LAIN_LAIN_V10",
      label: "Obat Lain (FKTP)",
      items: [
        {
          key: "BETAHISTIN_6_DEWASA",
          label: "Betahistin 6 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "BETAHISTIN_6", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
        },
        {
          key: "OMEPRAZOLE_20_DEWASA",
          label: "Omeprazole 20 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "OMEPRAZOLE_20", freq: "1", dose: "1", days: "7", total: "7", instruction: "SEBELUM MAKAN" },
        },
        {
          key: "ASAM_MEFENAMAT_500_DEWASA",
          label: "Asam Mefenamat 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "ASAM_MEFENAMAT_500", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
        },
        {
          key: "METHYLPREDNISOLONE_4_DEWASA",
          label: "Methylprednisolone 4 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "METHYLPREDNISOLONE_4", freq: "3", dose: "1", days: "3", total: "10", instruction: "SETELAH MAKAN" },
        },
        {
          key: "LORATADINE_10_DEWASA",
          label: "Loratadine 10 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "LORATADINE_10", freq: "1", dose: "1", days: "5", total: "5", instruction: "SETELAH MAKAN" },
        },
        {
          key: "CIPROFLOXACIN_500_DEWASA",
          label: "Ciprofloxacin 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "CIPROFLOXACIN_500", freq: "2", dose: "1", days: "3", total: "6", instruction: "SETELAH MAKAN" },
        },
        {
          key: "METRONIDAZOLE_500_DEWASA",
          label: "Metronidazole 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: { item: "METRONIDAZOLE_500", freq: "3", dose: "1", days: "3", total: "9", instruction: "SETELAH MAKAN" },
        },
      ],
    },
    {
      key: "VITAMIN_SUPLEMEN",
      label: "Vitamin / Suplemen",
      items: [
        {
          key: "VITAMIN_B_COMPLEX",
          label: "Vitamin B Complex",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "VITAMIN_B_COMPLEX",
            freq: "1",
            dose: "1",
            days: "5",
            total: "5",
            instruction: "SETELAH MAKAN",
          },
        },
        {
          key: "CALCIUM_500",
          label: "Calcium 500 mg",
          type: "recipe-inline",
          population: "adult",
          medicine: {
            item: "CALCIUM_500",
            freq: "1",
            dose: "1",
            days: "5",
            total: "5",
            instruction: "SETELAH MAKAN",
          },
        },
      ],
    },
    {
      key: "MATA_TELINGA",
      label: "Tetes Mata / Telinga",
      items: [
        {
          key: "CENDO_XITROL_TETES",
          label: "Cendo Xitrol (tetes mata antibiotik)",
          type: "recipe-inline",
          population: "all",
          medicine: { item: "CENDO_XITROL", freq: "4", dose: "1", days: "1", total: "1", instruction: "PADA MATA YANG SAKIT" },
        },
        {
          key: "CENDO_LYTEERS_TETES",
          label: "Cendo Lyteers (tetes mata non-infeksi)",
          type: "recipe-inline",
          population: "all",
          medicine: { item: "CENDO_LYTEERS", freq: "4", dose: "1", days: "1", total: "1", instruction: "PADA MATA YANG SAKIT" },
        },
        {
          key: "RECO_TETES_TELINGA",
          label: "Reco tetes telinga",
          type: "recipe-inline",
          population: "all",
          medicine: { item: "RECO_TETES_TELINGA", freq: "3", dose: "3", days: "7", total: "1", instruction: "PADA TELINGA YANG SAKIT" },
        },
        {
          key: "RECO_SALEP_MATA",
          label: "Reco salep mata",
          type: "recipe-inline",
          population: "all",
          medicine: { item: "RECO_SALEP_MATA", freq: "3", dose: "1", days: "5", total: "1", instruction: "PADA MATA YANG SAKIT" },
        },
      ],
    },
    {
      key: "TAMBAHAN_MEDISIN",
      label: "Obat Lain (tambahan)",
      items: [
        { key: "MICONAZOLE_SALEP", label: "Miconazole salep (jamur)", type: "recipe-inline", population: "all",
          medicine: { item: "MICONAZOLE_SALEP", freq: "2", dose: "1", days: "14", total: "1", instruction: "DI LESI" } },
        { key: "ACYCLOVIR_SALEP", label: "Acyclovir salep", type: "recipe-inline", population: "all",
          medicine: { item: "ACYCLOVIR_SALEP", freq: "5", dose: "1", days: "5", total: "1", instruction: "DI LESI" } },
        { key: "ACYCLOVIR_400_DEWASA", label: "Acyclovir 400 mg (zoster)", type: "recipe-inline", population: "adult",
          medicine: { item: "ACYCLOVIR_400", freq: "5", dose: "2", days: "3", total: "30", instruction: "" } },
        { key: "BEDAK_SALICYL", label: "Bedak salicyl", type: "recipe-inline", population: "all",
          medicine: { item: "BEDAK_SALICYL", freq: "2", dose: "1", days: "7", total: "1", instruction: "DI KULIT YANG GATAL" } },
        { key: "SCOPMA_DEWASA", label: "Scopma (kolik/kram perut)", type: "recipe-inline", population: "adult",
          medicine: { item: "SCOPMA", freq: "3", dose: "1", days: "3", total: "9", instruction: "JIKA NYERI PERUT" } },
        { key: "TABLET_TAMBAH_DARAH", label: "Tablet tambah darah", type: "recipe-inline", population: "adult",
          medicine: { item: "TABLET_TAMBAH_DARAH", freq: "1", dose: "1", days: "5", total: "5", instruction: "SETELAH MAKAN" } },
        { key: "MECOBALAMIN_500_DEWASA", label: "Mecobalamin (kesemutan)", type: "recipe-inline", population: "adult",
          medicine: { item: "MECOBALAMIN_500", freq: "3", dose: "1", days: "2", total: "6", instruction: "SETELAH MAKAN" } },
        { key: "SUPERHOID_SUPP", label: "Superhoid supp (wasir)", type: "recipe-inline", population: "adult",
          medicine: { item: "SUPERHOID_SUPP", freq: "1", dose: "1", days: "1", total: "1", instruction: "DI ANUS" } },
      ],
    },
    {
      key: "TOPIKAL",
      label: "Topikal / Salep",
      items: [
        {
          key: "SALEP_RACIKAN_BARU",
          label: "Salep Racikan",
          type: "racikan-static",
          population: "all",
          tpl: SALEP_RACIKAN,
        },
      ],
    },
    {
      key: "ANTIHIPERTENSI",
      label: "Antihipertensi",
      items: [
        {
          key: "AMLODIPINE_5",
          label: "Amlodipine 5 mg",
          type: "recipe",
          recipeKey: "HT_AMLODIPINE_5",
          population: "adult",
        },
        {
          key: "AMLODIPINE_10",
          label: "Amlodipine 10 mg",
          type: "recipe",
          recipeKey: "HT_AMLODIPINE_10",
          population: "adult",
        },
        {
          key: "CAPTOPRIL_12_5",
          label: "Captopril 12,5 mg",
          type: "recipe",
          recipeKey: "HT_CAPTOPRIL_12_5",
          population: "adult",
        },
        {
          key: "CAPTOPRIL_25",
          label: "Captopril 25 mg",
          type: "recipe",
          recipeKey: "HT_CAPTOPRIL_25",
          population: "adult",
        },
      ],
    },
    {
      key: "ANTIDIABETES",
      label: "Antidiabetes",
      items: [
        {
          key: "METFORMIN_500",
          label: "Metformin 500 mg",
          type: "recipe",
          recipeKey: "DM_METFORMIN",
          population: "adult",
        },
        {
          key: "GLIMEPIRIDE_1",
          label: "Glimepiride 1 mg",
          type: "recipe",
          recipeKey: "DM_GLIMEPIRIDE_1",
          population: "adult",
        },
        {
          key: "GLIMEPIRIDE_2",
          label: "Glimepiride 2 mg",
          type: "recipe",
          recipeKey: "DM_GLIMEPIRIDE_2",
          population: "adult",
        },
      ],
    },
    {
      key: "DISLIPIDEMIA",
      label: "Antihiperlipidemia",
      items: [
        {
          key: "SIMVASTATIN_10",
          label: "Simvastatin 10 mg",
          type: "recipe",
          recipeKey: "KOLESTEROL",
          population: "adult",
        },
      ],
    },
    {
      key: "ASAM_URAT",
      label: "Penurun Asam Urat",
      items: [
        {
          key: "ALLOPURINOL_100",
          label: "Allopurinol 100 mg",
          type: "recipe",
          recipeKey: "ASAM_URAT",
          population: "adult",
        },
      ],
    },
  ];

  // v0.4.4 (permintaan dokter): golongan diringkas. Obat (kunci & dosis) sama; hanya
  // kelompok tampilannya digabung. Obat yang belum terdaftar di sini masuk "Lain-lain".
  {
    const REGROUP = [
      ["NYERI_DEMAM", "Analgesik / NSAID", ["PARACETAMOL_DEWASA", "PARACETAMOL_ANAK", "IBUPROFEN_400", "IBUPROFEN_ANAK", "DICLOFENAC_50", "ASAM_MEFENAMAT_500_DEWASA"]],
      ["BATUK_PILEK", "Batuk-Pilek", ["ISPA_ANAK", "BAPIL_2_ANAK", "BAPIL_CETIRIZIN_ANAK", "BAPIL_AMB_CTZ_ANAK", "AMBROXOL_30_DEWASA", "GUAIFENESIN_100_DEWASA", "ALPARA_DEWASA"]],
      ["ALERGI_STEROID", "Antihistamin / Kortikosteroid", ["CETIRIZINE_10_DEWASA", "CETIRIZINE_RACIKAN_BARU", "LORATADINE_10_DEWASA", "CTM_4_DEWASA", "DEXAMETHASONE_05", "METHYLPREDNISOLONE_4_DEWASA"]],
      ["ANTIINFEKSI", "Antibiotik / Antivirus", ["AMOXICILLIN_500_DEWASA", "AMOXICILLIN_SYRUP", "AMOXICILLIN_500_RACIKAN_BARU", "CEFADROXIL_500_DEWASA", "CEFADROXIL_SYRUP", "CEFADROXIL_PUYER_ANAK", "CIPROFLOXACIN_500_DEWASA", "METRONIDAZOLE_500_DEWASA", "ACYCLOVIR_400_DEWASA", "ACYCLOVIR_RACIKAN_BARU"]],
      ["SALURAN_CERNA", "Saluran Cerna", ["ANTASIDA_DEWASA", "ANTASIDA_ANAK", "ANTASIDA_SYRUP_ANAK", "ANTASIDA_PUYER_ANAK", "OMEPRAZOLE_20_DEWASA", "AKITA", "DOMPERIDONE_10_DEWASA", "DOMPERIDONE_SYRUP", "SCOPMA_DEWASA", "LAMBUNG_MUAL_RACIKAN_BARU", "MUAL_MUNTAH_RACIKAN_BARU", "ORALIT_ANAK", "ZINC_ANAK", "SUPERHOID_SUPP"]],
      ["KRONIS", "Obat Kronis (HT, DM, Kolesterol, Asam Urat)", ["AMLODIPINE_5", "AMLODIPINE_10", "CAPTOPRIL_12_5", "CAPTOPRIL_25", "METFORMIN_500", "GLIMEPIRIDE_1", "GLIMEPIRIDE_2", "SIMVASTATIN_10", "ALLOPURINOL_100"]],
      ["VITAMIN_SARAF", "Vitamin / Saraf", ["VITAMIN_B_COMPLEX", "CALCIUM_500", "TABLET_TAMBAH_DARAH", "MECOBALAMIN_500_DEWASA", "BETAHISTIN_6_DEWASA"]],
      ["MATA_TELINGA", "Mata / Telinga", ["CENDO_XITROL_TETES", "CENDO_LYTEERS_TETES", "RECO_SALEP_MATA", "RECO_TETES_TELINGA"]],
      ["KULIT_TOPIKAL", "Kulit / Topikal", ["MICONAZOLE_SALEP", "ACYCLOVIR_SALEP", "BEDAK_SALICYL", "SALEP_RACIKAN_BARU"]],
    ];
    const all = MEDICATION_GROUP_PACKAGES.flatMap((g) => g.items);
    const used = new Set();
    const groups = REGROUP.map(([key, label, keys]) => ({
      key,
      label,
      items: keys
        .map((k) => all.find((i) => i.key === k))
        .filter((i) => i && !used.has(i.key) && used.add(i.key)),
    })).filter((g) => g.items.length);
    const rest = all.filter((i) => !used.has(i.key));
    if (rest.length) groups.push({ key: "LAIN_LAIN", label: "Lain-lain", items: rest });
    MEDICATION_GROUP_PACKAGES.splice(0, MEDICATION_GROUP_PACKAGES.length, ...groups);
  }

  // SARAN OBAT DARI KELUHAN UTAMA (Paket Resep Golongan)
  // Kata kunci di Keluhan Utama (cadangan: Anamnesa) -> pilihan obat (key
  // MEDICATION_GROUP_PACKAGES) yang dicentang otomatis. Hanya SARAN: dokter tetap
  // mereview dan bisa menghapus centang. Kata kunci yang dinegasikan ("tidak demam",
  // "batuk (-)", "mual disangkal") diabaikan. Urutan aturan = urutan obat di resep.
  // Test memastikan setiap key ada dan cocok dengan kategorinya.
  const ANAMNESIS_SUGGESTION_RULES = [
    {
      label: "Demam",
      pattern: /demam|febris|meriang|sumeng|(?:badan|anak|suhu)\s+(?:terasa\s+)?panas|panas\s+(?:badan|tinggi|naik|sejak|\d)/,
      adult: ["PARACETAMOL_DEWASA"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Batuk / pilek",
      pattern: /batuk|pilek|\bbat?pil\b|\bflu\b|influenza|bersin|hidung\s+(?:tersumbat|mampet|meler)|ingus|\bispa\b|common cold/,
      // v10.0.9 (permintaan dokter): batuk dewasa = Paracetamol + Ambroxol + Cetirizine
      // (bukan Alpara); anak = racikan Guaifenesin + CTM + Dexamethasone (ISPA Anak).
      adult: ["PARACETAMOL_DEWASA", "AMBROXOL_30_DEWASA", "CETIRIZINE_10_DEWASA"], // = diagnosis ISPA
      child: ["ISPA_ANAK"],
    },
    {
      label: "Dahak",
      pattern: /dahak|sputum|\briak\b/,
      adult: ["AMBROXOL_30_DEWASA"],
      child: ["BAPIL_2_ANAK"],
    },
    {
      // v9.5: nyeri tenggorok biasa = paket ISPA (sesuai resep dokter di klinik:
      // "tenggorokan nyeri" -> Dexamethasone + Alpara), tanpa antibiotik. v10.0.4: Vit B
      // Complex tidak dicentang otomatis (dokter yang memilih).
      label: "Nyeri tenggorok",
      pattern: /(?:nyeri|sakit|perih|gatal)\s+(?:saat\s+)?(?:menelan|telan|tenggorok\w*)|tenggorok\w*\s+(?:sakit|nyeri|perih|gatal)|\bfaring\w*/,
      adult: ["ALPARA_DEWASA", "DEXAMETHASONE_05"],
      child: ["ISPA_ANAK"],
    },
    {
      // Amandel/tonsil meradang -> antibiotik + dexamethasone.
      label: "Radang amandel",
      // v9.4: "radang" saja tidak dipakai lagi ("radang sendi" dulu memicu antibiotik).
      pattern: /radang\s+(?:tenggorok\w*|amandel|tonsil)|tonsil\w*|amandel/,
      adult: ["AMOXICILLIN_500_DEWASA", "DEXAMETHASONE_05"],
      child: ["AMOXICILLIN_500_RACIKAN_BARU"],
    },
    {
      label: "Sakit telinga",
      pattern: /(?:sakit|nyeri)\s+telinga|telinga\b[^.,;\n]{0,15}?(?:sakit|nyeri|berair|bernanah|cairan)|otitis|congek|kopok/,
      adult: ["AMOXICILLIN_500_DEWASA", "PARACETAMOL_DEWASA", "RECO_TETES_TELINGA"],
      child: ["AMOXICILLIN_500_RACIKAN_BARU", "PARACETAMOL_ANAK", "RECO_TETES_TELINGA"],
    },
    {
      // v0.3.0: mata merah/belekan (infeksi) -> Cendo Xitrol.
      label: "Mata merah / belekan",
      pattern: /mata\s+(?:\w+\s+)?(?:merah|belek\w*|bernanah)|belekan|\bbelek\b|konjungtiv\w*/,
      adult: ["CENDO_XITROL_TETES"],
      child: ["CENDO_XITROL_TETES"],
    },
    {
      // v0.3.0: mata kering/perih/lelah/kelilipan tanpa tanda infeksi -> Cendo Lyteers.
      label: "Mata kering / perih",
      pattern: /mata\s+(?:\w+\s+)?(?:kering|perih|lelah|capek|kemasukan|kelilipan)|kelilipan|iritasi\s+mata/,
      adult: ["CENDO_LYTEERS_TETES"],
      child: ["CENDO_LYTEERS_TETES"],
    },
    {
      // v0.3.1: bintitan -> Reco salep mata.
      label: "Bintitan",
      pattern: /bintit\w*|timbil|hordeol\w*|kelopak\s+mata\s+(?:bengkak|benjol\w*)|benjolan\s+(?:di\s+)?kelopak/,
      adult: ["RECO_SALEP_MATA"],
      child: ["RECO_SALEP_MATA"],
    },
    {
      label: "Wasir",
      pattern: /wasir|ambei?y?en|hemoroid\w*|haemoroid\w*|benjolan\s+(?:di\s+)?(?:anus|dubur)/,
      adult: ["SUPERHOID_SUPP"],
      child: [],
    },
    {
      label: "Disentri (BAB berlendir/berdarah)",
      pattern: /disentri|(?:bab|berak|diare|mencret)\s+(?:\w+\s+)?(?:berlendir|lendir|berdarah|darah)/,
      adult: ["METRONIDAZOLE_500_DEWASA"],
      child: [],
    },
    {
      label: "Tifoid",
      pattern: /tifus|tipes|tifoid|typhoid|thypoid|demam\s+tifoid/,
      adult: ["CIPROFLOXACIN_500_DEWASA", "PARACETAMOL_DEWASA"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Kram / kolik perut",
      pattern: /melilit|kolik|kram\s+perut|perut\s+(?:kram|mules|melilit)/,
      adult: ["SCOPMA_DEWASA"],
      child: [],
    },
    {
      label: "Asam urat kambuh (gout)",
      pattern: /\bgout\b|pirai|asam\s+urat\s+(?:kambuh|nyeri|sakit|bengkak)|jempol\s+kaki\s+(?:bengkak|nyeri|sakit|merah)/,
      adult: ["DICLOFENAC_50"],
      child: [],
    },
    {
      label: "Kurap / panu / jamur",
      pattern: /kurap|kadas|tinea|jamur|kutu\s+air|\bpanu\b|versikolor|gatal\s+selangkangan/,
      adult: ["MICONAZOLE_SALEP"],
      child: ["MICONAZOLE_SALEP"],
    },
    {
      label: "Herpes zoster",
      pattern: /herpes\s+zoster|\bzoster\b|cacar\s+(?:ular|api)|dompo/,
      adult: ["ACYCLOVIR_400_DEWASA", "PARACETAMOL_DEWASA"],
      child: [],
    },
    {
      label: "Herpes bibir",
      pattern: /herpes\s+(?:bibir|labial\w*)|lepuh\w*\s+(?:di\s+)?bibir|bibir\s+(?:melepuh|lepuh)/,
      adult: ["ACYCLOVIR_SALEP"],
      child: ["ACYCLOVIR_SALEP"],
    },
    {
      label: "Biang keringat",
      pattern: /biang\s+keringat|keringat\s+buntet|miliaria/,
      adult: ["BEDAK_SALICYL"],
      child: ["BEDAK_SALICYL"],
    },
    {
      label: "Anemia",
      pattern: /anemi\w*|kurang\s+darah|\bhb\s+(?:rendah|turun)/,
      adult: ["TABLET_TAMBAH_DARAH"],
      child: [],
    },
    {
      label: "Kesemutan / kebas",
      pattern: /kesemutan|kebas|\bbaal\b|mati\s+rasa|neuropati\w*/,
      adult: ["MECOBALAMIN_500_DEWASA"],
      child: [],
    },
    {
      label: "Sinusitis",
      pattern: /sinusitis|\bsinus\b|(?:nyeri|sakit)\s+(?:di\s+)?(?:wajah|pipi|dahi)/,
      adult: ["AMOXICILLIN_500_DEWASA", "PARACETAMOL_DEWASA"],
      child: ["AMOXICILLIN_500_RACIKAN_BARU", "PARACETAMOL_ANAK"],
    },
    {
      label: "Sakit gigi",
      pattern: /(?:sakit|nyeri|ngilu)\s+gigi|gigi\s+(?:sakit|nyeri|ngilu|bengkak|berlubang|goyang)|pulpitis|abses\s+gigi|gusi\s+bengkak/,
      adult: ["IBUPROFEN_400", "AMOXICILLIN_500_DEWASA"],
      child: ["PARACETAMOL_ANAK", "AMOXICILLIN_500_RACIKAN_BARU"],
    },
    {
      label: "Infeksi saluran kemih",
      pattern: /anyang|disuria|\bisk\b|infeksi\s+saluran\s+kemih|(?:nyeri|sakit|perih|panas)\s+(?:saat\s+)?(?:bak|kencing|berkemih|pipis)|(?:bak|kencing|pipis)\s+(?:perih|panas|sakit|nyeri)/,
      adult: ["CEFADROXIL_500_DEWASA", "PARACETAMOL_DEWASA"],
      child: ["CEFADROXIL_PUYER_ANAK", "PARACETAMOL_ANAK"],
    },
    {
      label: "Infeksi kulit (bisul/abses)",
      pattern: /bisul|(?<!gigi\s)abses(?!\s+gigi)|bernanah|nanah|furunkel|impetigo|selulitis|luka\b[^.;\n]{0,40}?(?:infeksi|meradang|radang|bernanah|berair|bengkak|kemerahan)|infeksi\s+kulit/,
      adult: ["CEFADROXIL_500_DEWASA", "PARACETAMOL_DEWASA"],
      child: ["CEFADROXIL_PUYER_ANAK", "PARACETAMOL_ANAK"],
    },
    {
      label: "Sakit kepala",
      pattern: /(?:sakit|nyeri)\s+kepala|pusing|cekot|ce[fp]h?algia|migr[ae]i?n/,
      adult: ["PARACETAMOL_DEWASA"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Nyeri haid",
      pattern: /(?:nyeri|sakit)\s+(?:saat\s+)?(?:haid|mens\w*)|(?:haid|mens\w*)\s+(?:nyeri|sakit)|dismenore\w*|kram\s+(?:perut\s+)?(?:saat\s+)?haid/,
      adult: ["ASAM_MEFENAMAT_500_DEWASA"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Nyeri otot / sendi",
      pattern: /(?:nyeri|sakit)\s+(?:otot|sendi|pinggang|punggung|bahu|leher|badan)|pegal|pegel|linu|keseleo|terkilir|encok|m[iy]algia|art?h?ralgia|low back pain|\blbp\b/,
      adult: ["DICLOFENAC_50"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Nyeri lutut / pengapuran",
      pattern: /(?:nyeri|sakit|ngilu)\s+(?:di\s+)?lutut|lutut\s+(?:nyeri|sakit|kaku|bengkak|ngilu)|osteoart\w*|pengapuran|\boa\s+genu\b/,
      adult: ["DICLOFENAC_50", "CALCIUM_500"],
      child: ["PARACETAMOL_ANAK"],
    },
    {
      label: "Gatal / alergi",
      pattern: /gatal|alergi|biduran|kaligata|urtikaria|bentol|\bbidur|digigit\s+serangga/,
      adult: ["CETIRIZINE_10_DEWASA"],
      child: ["CETIRIZINE_RACIKAN_BARU"],
    },
    {
      label: "Eksim / dermatitis",
      // v9.4: jamur/panu/kurap DIHAPUS — salep racikan berisi steroid (betamethasone)
      // memperburuk infeksi jamur. "Lecet" juga dihapus.
      pattern: /ruam|eksim|eksema|dermatitis/,
      adult: ["SALEP_RACIKAN_BARU"],
      child: ["SALEP_RACIKAN_BARU"],
    },
    {
      label: "Cacar / campak (simptomatik)",
      pattern: /cacar|varisela|campak|morbili/,
      adult: ["PARACETAMOL_DEWASA", "CETIRIZINE_10_DEWASA"],
      child: ["PARACETAMOL_ANAK", "CETIRIZINE_RACIKAN_BARU"],
    },
    {
      label: "Maag / ulu hati",
      // v9.4: "perih" saja tidak dipakai lagi ("kencing perih" dulu memicu antasida).
      pattern: /\bmaa?g\b|ulu\s+hati|epigastri\w*|perih\s+(?:di\s+)?(?:ulu\s+hati|lambung|perut)|perut\s+perih|kembung|begah|sebah|dispepsia|gastritis|lambung|\bgerd\b|heartburn/,
      adult: ["ANTASIDA_DEWASA"],
      child: ["ANTASIDA_ANAK"],
    },
    {
      label: "Mual / muntah",
      pattern: /mual|muntah|nausea|vomit|\beneg\b/,
      adult: ["DOMPERIDONE_10_DEWASA"],
      child: ["MUAL_MUNTAH_RACIKAN_BARU"],
    },
    {
      label: "Diare",
      pattern: /diare|mencret|(?:bab|berak|buang air besar)\s+(?:cair|encer)|gastroenteritis|\bgea\b/,
      adult: ["AKITA"],
      child: ["ZINC_ANAK", "ORALIT_ANAK"],
    },
    {
      label: "Hipertensi",
      pattern: /hipertensi|darah\s+tinggi|tensi\s+tinggi|\bht\b|\bhtn\b/,
      adult: ["AMLODIPINE_5"],
      child: [],
    },
    {
      label: "Diabetes",
      pattern: /diabetes|kencing\s+manis|gula\s+(?:darah\s+)?(?:tinggi|naik)|\bdm\b/,
      adult: ["METFORMIN_500"],
      child: [],
    },
    {
      label: "Kolesterol",
      pattern: /kolesterol|dislipid\w*|lemak\s+darah/,
      adult: ["SIMVASTATIN_10"],
      child: [],
    },
    {
      label: "Asam urat",
      pattern: /asam\s+urat|\bgout\b|hiperurisemi\w*/,
      adult: ["ALLOPURINOL_100"],
      child: [],
    },
    // v10: keluhan untuk obat standar FKTP tambahan.
    {
      label: "Vertigo",
      pattern: /vertigo|pusing\s+berputar|kliyengan|(?:ruangan|sekitar)\s+berputar/,
      adult: ["BETAHISTIN_6_DEWASA"],
      child: [],
    },
    // v9.6: keluhan yang mengarah ke TINDAKAN (resep tindakan dicentang otomatis).
    // Hanya tindakan, tanpa obat: permintaan cek lab belum berarti perlu obat.
    // v9.7: cek lab HANYA bila tertulis "cek/periksa/tes ..." (keluhan DM, asam urat,
    // kolesterol, sering haus, dsb. TIDAK otomatis mencentang cek lab).
    {
      label: "Cek gula darah",
      pattern: /(?:cek|periksa|tes)\s+(?:gula|gds|gdp|gd2pp|kadar\s+gula)/,
      adult: [],
      child: [],
      actions: ["CEK_GULA"],
    },
    {
      label: "Cek kolesterol",
      pattern: /(?:cek|periksa|tes)\s+kolesterol/,
      adult: [],
      child: [],
      actions: ["CEK_KOLESTEROL"],
    },
    {
      label: "Cek asam urat",
      pattern: /(?:cek|periksa|tes)\s+(?:asam\s+urat|au\b)/,
      adult: [],
      child: [],
      actions: ["CEK_ASAM_URAT"],
    },
    {
      label: "Imunisasi",
      pattern: /imunisasi|vaksin\w*|\bbcg\b|\bdpt\w*|\bpolio\b|\bopv\b|\bipv\b|\bpcv\b|\brota\w*|campak\s+rubel\w*|\bmr\b|hepatitis\s+b\s+0|\bhb[\s-]?0\b|\btt\b|\btd\b|suntik\s+(?:tetanus|imunisasi)/,
      adult: [],
      child: [],
      actions: ["IMUNISASI"],
    },
  ];

  // MENU DIAGNOSIS (v9.6): hanya mengisi kolom Diagnosa dan ICD 10 (2010).
  // icd   = kode yang dipilih, urut prioritas (kode pertama yang ada di daftar
  //         Klinik Pintar dipakai; ICD-10 versi 2010 bisa memakai subkode).
  // query = teks yang diketik di kolom Diagnosa untuk memunculkan pilihannya.
  // adult/child/actions = obat & tindakan yang dicentang di Paket Resep setelah
  // RESUME + DIAGNOSIS (key MEDICATION_GROUP_PACKAGES / PACKAGE_ACTIONS; diaudit).
  // Isinya mengikuti template resep klinik yang sudah ada (ISPA Dewasa, GEA,
  // Dyspepsia, Myalgia, LBP, Dermatitis, dst.).
  const DIAGNOSIS_TEMPLATES = [
    { key: "ISPA", label: "ISPA", icd: ["J06"], query: "Acute upper respiratory infections of multiple and unspecified sites",
      adult: ["PARACETAMOL_DEWASA", "AMBROXOL_30_DEWASA", "CETIRIZINE_10_DEWASA"], child: ["ISPA_ANAK"] },
    { key: "FARINGITIS", label: "Faringitis akut", icd: ["J02.9", "J02"], query: "acute pharyngitis",
      adult: ["ALPARA_DEWASA", "DEXAMETHASONE_05"], child: ["ISPA_ANAK"] },
    { key: "TONSILITIS", label: "Tonsilitis akut", icd: ["J03.9", "J03"], query: "acute tonsillitis",
      adult: ["AMOXICILLIN_500_DEWASA", "DEXAMETHASONE_05"], child: ["AMOXICILLIN_500_RACIKAN_BARU"] },
    { key: "GEA", label: "GEA (Gastroenteritis akut)", icd: ["A09", "A09.9", "A09.0"], query: "gastroenteritis",
      adult: ["AKITA"], child: ["ZINC_ANAK", "ORALIT_ANAK"] },
    { key: "DISPEPSIA", label: "Dispepsia", icd: ["K30"], query: "dyspepsia",
      adult: ["ANTASIDA_DEWASA"], child: ["ANTASIDA_ANAK"] },
    { key: "FEVER", label: "Fever / Demam", icd: ["R50.9", "R50"], query: "fever",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"] },
    { key: "MYALGIA", label: "Myalgia", icd: ["M79.1"], query: "myalgia",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"] },
    { key: "LBP", label: "Low back pain (LBP)", icd: ["M54.5"], query: "low back pain",
      adult: ["DICLOFENAC_50", "DEXAMETHASONE_05"], child: ["PARACETAMOL_ANAK"] },
    { key: "CEPHALGIA", label: "Cephalgia / Sakit kepala", icd: ["R51"], query: "headache",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"] },
    // Betahistin 6 mg 3x1, 10 tablet (sesuai dokter klinik).
    { key: "VERTIGO", label: "Vertigo / Pusing", icd: ["R42"], query: "dizziness",
      adult: ["BETAHISTIN_6_DEWASA"], child: [] },
    { key: "DERMATITIS", label: "Dermatitis", icd: ["L30.9", "L30"], query: "dermatitis",
      adult: ["SALEP_RACIKAN_BARU", "CETIRIZINE_10_DEWASA"], child: ["SALEP_RACIKAN_BARU", "CETIRIZINE_RACIKAN_BARU"] },
    { key: "URTIKARIA", label: "Urtikaria / Gatal", icd: ["L50.9", "L50"], query: "urticaria",
      adult: ["CETIRIZINE_10_DEWASA"], child: ["CETIRIZINE_RACIKAN_BARU"] },
    { key: "DM", label: "DM tipe 2", icd: ["E11.9", "E11"], query: "non-insulin-dependent diabetes",
      adult: ["METFORMIN_500"], child: [] },
    { key: "HT", label: "Hipertensi", icd: ["I10"], query: "hypertension",
      adult: ["AMLODIPINE_5"], child: [] },
    { key: "IMUNISASI", label: "Imunisasi", icd: ["Z27.9", "Z27.8", "Z23.8"], query: "need for immunization",
      adult: [], child: [], actions: ["IMUNISASI"] },
    // v10: diagnosis tambahan yang sering di klinik (ICD-10 2010; dicek di Klinik Pintar).
    { key: "SINUSITIS", label: "Sinusitis akut", icd: ["J01.9", "J01"], query: "acute sinusitis",
      adult: ["AMOXICILLIN_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["AMOXICILLIN_500_RACIKAN_BARU", "PARACETAMOL_ANAK"] },
    { key: "OMA", label: "Otitis media akut", icd: ["H66.9", "H66.0", "H66"], query: "otitis media",
      adult: ["AMOXICILLIN_500_DEWASA", "PARACETAMOL_DEWASA", "RECO_TETES_TELINGA"], child: ["AMOXICILLIN_500_RACIKAN_BARU", "PARACETAMOL_ANAK", "RECO_TETES_TELINGA"] },
    { key: "RINITIS_ALERGI", label: "Rinitis alergi", icd: ["J30.4", "J30.3"], query: "allergic rhinitis",
      adult: ["LORATADINE_10_DEWASA"], child: ["CETIRIZINE_RACIKAN_BARU"] },
    { key: "ASMA", label: "Asma", icd: ["J45.9", "J45"], query: "asthma",
      adult: ["METHYLPREDNISOLONE_4_DEWASA"], child: [] },
    { key: "KONJUNGTIVITIS", label: "Konjungtivitis", icd: ["H10.9", "H10"], query: "conjunctivitis",
      adult: ["CENDO_XITROL_TETES"], child: ["CENDO_XITROL_TETES"] },
    { key: "GASTRITIS", label: "Gastritis", icd: ["K29.7", "K29"], query: "gastritis",
      adult: ["OMEPRAZOLE_20_DEWASA", "ANTASIDA_DEWASA"], child: ["ANTASIDA_ANAK"] },
    { key: "KONSTIPASI", label: "Konstipasi", icd: ["K59.0", "K59"], query: "constipation",
      adult: [], child: [] },
    { key: "NYERI_PERUT", label: "Nyeri perut / kolik", icd: ["R10.4", "R10"], query: "abdominal pain",
      adult: ["SCOPMA_DEWASA"], child: [] },
    { key: "HELMINTHIASIS", label: "Cacingan", icd: ["B82.0", "B82.9", "B83.9"], query: "helminthiasis",
      adult: [], child: [] },
    { key: "ISK", label: "Infeksi saluran kemih", icd: ["N39.0"], query: "urinary tract infection",
      adult: ["CEFADROXIL_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["CEFADROXIL_PUYER_ANAK", "PARACETAMOL_ANAK"] },
    { key: "DISMENORE", label: "Dismenore", icd: ["N94.6", "N94.4", "N94.5"], query: "dysmenorrh",
      adult: ["ASAM_MEFENAMAT_500_DEWASA"], child: ["PARACETAMOL_ANAK"] },
    { key: "PULPITIS", label: "Pulpitis / sakit gigi", icd: ["K04.0", "K02.9"], query: "pulpitis",
      adult: ["IBUPROFEN_400", "AMOXICILLIN_500_DEWASA"], child: ["PARACETAMOL_ANAK", "AMOXICILLIN_500_RACIKAN_BARU"] },
    { key: "ABSES", label: "Abses / bisul", icd: ["L02.9", "L02"], query: "cutaneous abscess",
      adult: ["CEFADROXIL_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["CEFADROXIL_PUYER_ANAK", "PARACETAMOL_ANAK"] },
    { key: "TINEA", label: "Tinea (kurap/jamur)", icd: ["B35.9", "B35.4"], query: "dermatophytosis",
      adult: ["MICONAZOLE_SALEP", "CETIRIZINE_10_DEWASA"], child: ["MICONAZOLE_SALEP"] },
    { key: "PANU", label: "Pitiriasis versikolor (panu)", icd: ["B36.0"], query: "pityriasis versicolor",
      adult: ["MICONAZOLE_SALEP"], child: ["MICONAZOLE_SALEP"] },
    { key: "VARICELLA", label: "Varisela (cacar air)", icd: ["B01.9", "B01"], query: "varicella",
      adult: ["PARACETAMOL_DEWASA", "CETIRIZINE_10_DEWASA"], child: ["PARACETAMOL_ANAK", "CETIRIZINE_RACIKAN_BARU", "ACYCLOVIR_RACIKAN_BARU"] },
    { key: "ZOSTER", label: "Herpes zoster", icd: ["B02.9", "B02"], query: "zoster",
      adult: ["ACYCLOVIR_400_DEWASA", "PARACETAMOL_DEWASA"], child: ["ACYCLOVIR_RACIKAN_BARU"] },
    { key: "STOMATITIS", label: "Stomatitis (sariawan)", icd: ["K12.0", "K12.1"], query: "stomatitis",
      adult: [], child: [] },
    { key: "OA_GENU", label: "Osteoartritis lutut", icd: ["M17.9", "M17"], query: "gonarthrosis",
      adult: ["DICLOFENAC_50", "CALCIUM_500"], child: [] },
    { key: "HIPERURISEMIA", label: "Hiperurisemia", icd: ["E79.0"], query: "hyperuricaemia",
      adult: ["ALLOPURINOL_100"], child: [] },
    { key: "DISLIPIDEMIA", label: "Dislipidemia", icd: ["E78.5", "E78.0"], query: "hyperlipidaemia",
      adult: ["SIMVASTATIN_10"], child: [] },
    // v0.3.1 (Medisin): diagnosis tambahan; obat hanya yang ada di stok BPJS klinik.
    { key: "HORDEOLUM", label: "Hordeolum (bintitan)", icd: ["H00.0"], query: "hordeolum",
      adult: ["RECO_SALEP_MATA"], child: ["RECO_SALEP_MATA"] },
    { key: "HEMOROID", label: "Hemoroid (wasir)", icd: ["I84.9", "K64.9"], query: "haemorrhoids",
      adult: ["SUPERHOID_SUPP"], child: [] },
    { key: "DISENTRI", label: "Disentri", icd: ["A06.0", "A03.9"], query: "dysentery",
      adult: ["METRONIDAZOLE_500_DEWASA"], child: ["ZINC_ANAK", "ORALIT_ANAK"] },
    { key: "TIFOID", label: "Demam tifoid", icd: ["A01.0"], query: "typhoid",
      adult: ["CIPROFLOXACIN_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"] },
    { key: "GOUT", label: "Gout arthritis", icd: ["M10.9", "M10"], query: "gout",
      adult: ["DICLOFENAC_50"], child: [] },
    { key: "HERPES_LABIALIS", label: "Herpes labialis", icd: ["B00.1"], query: "herpesviral vesicular dermatitis",
      adult: ["ACYCLOVIR_SALEP"], child: ["ACYCLOVIR_SALEP"] },
    { key: "MILIARIA", label: "Miliaria (biang keringat)", icd: ["L74.3", "L74.0"], query: "miliaria",
      adult: ["BEDAK_SALICYL"], child: ["BEDAK_SALICYL"] },
    { key: "ANEMIA", label: "Anemia", icd: ["D64.9"], query: "anaemia",
      adult: ["TABLET_TAMBAH_DARAH"], child: [] },
    { key: "PARESTESIA", label: "Parestesia (kesemutan)", icd: ["R20.2"], query: "paraesthesia",
      adult: ["MECOBALAMIN_500_DEWASA"], child: [] },
  ];

  // RESUME + DIAGNOSIS (uji coba): diagnosis dipilih dari Keluhan Utama.
  // tier = prioritas bila beberapa cocok (angka kecil didahulukan):
  //   1 keluhan akut spesifik (urutan daftar: tonsil > faring > ISPA > GEA > ...)
  //   2 penyakit kronis HT / DM -> yang DITULIS DULUAN di Keluhan Utama
  //   3 keluhan umum (vertigo > sakit kepala > pegal)
  //   4 demam saja (demam + batuk = ISPA, demam + diare = GEA)
  const DIAGNOSIS_FROM_COMPLAINT = [
    { key: "TONSILITIS", tier: 1, pattern: /tonsil\w*|amandel/ },
    { key: "FARINGITIS", tier: 1, pattern: /faring\w*/ },
    { key: "SINUSITIS", tier: 1, pattern: /sinusitis|\bsinus\b/ },
    { key: "OMA", tier: 1, pattern: /(?:sakit|nyeri)\s+telinga|telinga\b[^.,;\n]{0,15}?(?:sakit|nyeri|berair|bernanah|cairan)|otitis|congek|kopok/ },
    { key: "ASMA", tier: 1, pattern: /\basma\b|asthma|mengi|\bsesak\b/ },
    { key: "RINITIS_ALERGI", tier: 1, pattern: /rinitis|rhinitis|alergi\s+(?:debu|dingin|cuaca)|bersin[\s-]+bersin\s+(?:tiap|setiap|saat|kalau|jika)/ },
    { key: "ISPA", tier: 1, pattern: /batuk|pilek|\bbat?pil\b|\bflu\b|influenza|bersin|hidung\s+(?:tersumbat|mampet|meler)|ingus|\bispa\b|common cold|tenggorok\w*\s+(?:sakit|nyeri|perih|gatal)|(?:nyeri|sakit|perih|gatal)\s+(?:saat\s+)?(?:menelan|telan|tenggorok\w*)|radang\s+tenggorok\w*/ },
    { key: "HORDEOLUM", tier: 1, pattern: /bintit\w*|timbil|hordeol\w*|kelopak\s+mata\s+(?:bengkak|benjol\w*)|benjolan\s+(?:di\s+)?kelopak/ },
    { key: "KONJUNGTIVITIS", tier: 1, pattern: /mata\s+(?:\w+\s+)?(?:merah|belek\w*|gatal|berair|sakit|nyeri)|(?:sakit|nyeri)\s+mata|belekan|konjungtiv\w*|\bbelek\b/ },
    { key: "HEMOROID", tier: 1, pattern: /wasir|ambei?y?en|hemoroid\w*|haemoroid\w*|benjolan\s+(?:di\s+)?(?:anus|dubur)/ },
    { key: "TIFOID", tier: 1, pattern: /tifus|tipes|tifoid|typhoid|thypoid/ },
    { key: "DISENTRI", tier: 1, pattern: /disentri|(?:bab|berak|diare|mencret)\s+(?:\w+\s+)?(?:berlendir|lendir|berdarah|darah)/ },
    { key: "GEA", tier: 1, pattern: /diare|mencret|muntaber|(?:bab|berak|buang air besar)\s+(?:cair|encer)|gastroenteritis|\bgea\b/ },
    { key: "HELMINTHIASIS", tier: 1, pattern: /cacing\w*|kremi/ },
    { key: "GASTRITIS", tier: 1, pattern: /gastritis/ },
    { key: "DISPEPSIA", tier: 1, pattern: /\bmaa?g\b|ulu\s+hati|epigastri\w*|dispepsia|gastritis|kembung|begah|sebah|perih\s+(?:di\s+)?(?:ulu\s+hati|lambung|perut)|perut\s+perih|asam\s+lambung|\bgerd\b/ },
    { key: "KONSTIPASI", tier: 1, pattern: /sembelit|konstipasi|susah\s+(?:bab|buang\s+air\s+besar)|(?:tidak|belum)\s+bab\s+\d|bab\s+keras/ },
    { key: "NYERI_PERUT", tier: 1, pattern: /(?:sakit|nyeri)\s+perut|perut\s+(?:sakit|nyeri|melilit|mules)|melilit|kolik/ },
    { key: "ISK", tier: 1, pattern: /anyang|disuria|\bisk\b|infeksi\s+saluran\s+kemih|(?:nyeri|sakit|perih|panas)\s+(?:saat\s+)?(?:bak|kencing|berkemih|pipis)|(?:bak|kencing|pipis)\s+(?:perih|panas|sakit|nyeri)/ },
    { key: "DISMENORE", tier: 1, pattern: /(?:nyeri|sakit)\s+(?:saat\s+)?(?:haid|mens\w*)|(?:haid|mens\w*)\s+(?:nyeri|sakit)|dismenore\w*/ },
    { key: "PULPITIS", tier: 1, pattern: /(?:sakit|nyeri|ngilu)\s+gigi|gigi\s+(?:sakit|nyeri|ngilu|bengkak|berlubang|goyang)|pulpitis|gusi\s+bengkak/ },
    { key: "ABSES", tier: 1, pattern: /bisul|abses|bernanah|furunkel|luka\b[^.;\n]{0,40}?(?:infeksi|meradang|radang|bernanah|berair|bengkak)/ },
    { key: "VARICELLA", tier: 1, pattern: /cacar\s+air|varisela|varicella|\bcacar\b(?!\s+(?:ular|api))/ },
    { key: "ZOSTER", tier: 1, pattern: /herpes\s+zoster|\bzoster\b|cacar\s+(?:ular|api)|dompo/ },
    { key: "TINEA", tier: 1, pattern: /kurap|kadas|tinea|jamur|kutu\s+air|\bgatal\s+selangkangan/ },
    { key: "PANU", tier: 1, pattern: /\bpanu\b|versikolor|versicolor/ },
    { key: "STOMATITIS", tier: 1, pattern: /sariawan|stomatitis|\baft\w*/ },
    { key: "URTIKARIA", tier: 1, pattern: /biduran|kaligata|urtikaria|bentol|\bbidur/ },
    { key: "HERPES_LABIALIS", tier: 1, pattern: /herpes\s+(?:bibir|labial\w*)|lepuh\w*\s+(?:di\s+)?bibir|bibir\s+(?:melepuh|lepuh)/ },
    { key: "MILIARIA", tier: 1, pattern: /biang\s+keringat|keringat\s+buntet|miliaria/ },
    { key: "DERMATITIS", tier: 1, pattern: /ruam|eksim|eksema|dermatitis|gatal/ },
    { key: "IMUNISASI", tier: 1, pattern: /imunisasi|vaksin\w*|\bbcg\b|\bdpt\w*|\bpolio\b|\bopv\b|\bipv\b|\bpcv\b|campak\s+rubel\w*|\bmr\b|\bhb[\s-]?0\b/ },
    { key: "GOUT", tier: 1, pattern: /\bgout\b|pirai|asam\s+urat\s+(?:kambuh|nyeri|sakit|bengkak)|jempol\s+kaki\s+(?:bengkak|nyeri|sakit|merah)/ },
    { key: "OA_GENU", tier: 1, pattern: /(?:nyeri|sakit|ngilu)\s+(?:di\s+)?lutut|lutut\s+(?:nyeri|sakit|kaku|bengkak|ngilu)|osteoart\w*|pengapuran/ },
    { key: "LBP", tier: 1, pattern: /(?:nyeri|sakit|pegal)\s+(?:di\s+)?(?:pinggang|punggung)|low back pain|\blbp\b|encok/ },
    { key: "HT", tier: 2, pattern: /hipertensi|darah\s+tinggi|tensi\s+tinggi|\bht\b|\bhtn\b/ },
    { key: "HIPERURISEMIA", tier: 2, pattern: /asam\s+urat\s+(?:tinggi|naik)|kontrol\s+asam\s+urat|hiperurisemi\w*/ },
    { key: "DISLIPIDEMIA", tier: 2, pattern: /kolesterol\s+(?:tinggi|naik)|kontrol\s+kolesterol|dislipid\w*|hiperlipid\w*/ },
    { key: "ANEMIA", tier: 2, pattern: /anemi\w*|kurang\s+darah|\bhb\s+(?:rendah|turun)/ },
    { key: "PARESTESIA", tier: 2, pattern: /kesemutan|kebas|\bbaal\b|mati\s+rasa/ },
    { key: "DM", tier: 2, pattern: /diabetes|kencing\s+manis|gula\s+(?:darah\s+)?(?:tinggi|naik)|\bdm\b/ },
    // v10: vertigo khas (berputar) = keluhan utama, mengalahkan TD tinggi dari TTV.
    { key: "VERTIGO", tier: 1, pattern: /vertigo|pusing\s+berputar|(?:ruangan|sekitar|kepala)\s+(?:terasa\s+)?berputar/ },
    { key: "VERTIGO", tier: 3, pattern: /kliyengan|sempoyongan/ },
    { key: "CEPHALGIA", tier: 3, pattern: /(?:sakit|nyeri)\s+kepala|pusing|cekot|ce[fp]h?algia|migr[ae]i?n/ },
    // v10: mual/muntah saja = keluhan penyerta; kalah dari pusing, diare, dll.
    { key: "DISPEPSIA", tier: 3, pattern: /mual|muntah/ },
    { key: "MYALGIA", tier: 3, pattern: /pegal|pegel|linu|(?:nyeri|sakit)\s+(?:otot|badan)|m[iy]algia/ },
    { key: "FEVER", tier: 4, pattern: /demam|febris|meriang|sumeng|(?:badan|suhu)\s+(?:terasa\s+)?panas|panas\s+(?:badan|tinggi|naik|sejak|\d)/ },
  ];


  // ============================================================
  // v0.5.0: PENGETAHUAN KELUHAN → DIAGNOSIS DIPERLUAS
  // - Diagnosis umum FKTP tambahan (ICD-10) dengan obat HANYA dari daftar Paket Resep.
  //   Banyak diagnosis sengaja tanpa obat otomatis (dokter memilih sendiri).
  // - Ratusan kata keluhan awam (Bahasa Indonesia sehari-hari) untuk deteksi.
  // - TANDA BAHAYA (RED_FLAGS): diagnosis tier 0, peringatan merah & saran rujuk,
  //   obat TIDAK dicentang otomatis.
  // ============================================================
  const DIAGNOSIS_TEMPLATES_V05 = [
    // ---- tanda bahaya (tanpa obat otomatis) ----
    { key: "NYERI_DADA", label: "Nyeri dada (curiga SKA)", icd: ["R07.4", "R07.3"], query: "chest pain", adult: [], child: [],
      edu: "Nyeri dada perlu EKG/pemeriksaan segera. Ke IGD bila nyeri dada berat, menjalar, disertai keringat dingin atau sesak." },
    { key: "SESAK_BERAT", label: "Sesak napas berat", icd: ["R06.0"], query: "dyspnoea", adult: [], child: [],
      edu: "Segera ke IGD bila sesak bertambah berat, bibir kebiruan, atau sulit bicara." },
    { key: "STROKE", label: "Curiga stroke", icd: ["I64"], query: "stroke", adult: [], child: [],
      edu: "Curiga stroke: segera ke IGD rumah sakit, jangan menunggu di rumah (waktu emas penanganan)." },
    { key: "KEJANG", label: "Kejang", icd: ["R56.8", "R56.0"], query: "convulsions", adult: [], child: [],
      edu: "Saat kejang: miringkan badan, longgarkan pakaian, jangan masukkan benda ke mulut, segera ke IGD." },
    { key: "SINKOP", label: "Sinkop / penurunan kesadaran", icd: ["R55"], query: "syncope and collapse", adult: [], child: [],
      edu: "Bila pingsan berulang, nyeri dada, berdebar, atau kesadaran menurun segera ke IGD." },
    { key: "PERDARAHAN_GI", label: "Perdarahan saluran cerna", icd: ["K92.2", "K92.0", "K92.1"], query: "gastrointestinal haemorrhage", adult: [], child: [],
      edu: "Muntah darah atau BAB hitam perlu penanganan segera di IGD." },
    { key: "HEMOPTISIS", label: "Batuk darah (hemoptisis)", icd: ["R04.2"], query: "haemoptysis", adult: [], child: [],
      edu: "Batuk darah perlu pemeriksaan lanjut (rontgen, dahak TB). Ke IGD bila darah banyak atau sesak." },
    { key: "AKUT_ABDOMEN", label: "Nyeri perut akut (curiga apendisitis/akut abdomen)", icd: ["R10.0", "K35.8"], query: "acute abdomen", adult: [], child: [],
      edu: "Nyeri perut hebat/menetap perlu evaluasi bedah segera. Puasa dulu sampai diperiksa." },
    { key: "KEHAMILAN_BAHAYA", label: "Kehamilan dengan tanda bahaya", icd: ["O26.9", "O20.9"], query: "pregnancy related condition", adult: [], child: [],
      edu: "Perdarahan, keluar air ketuban, nyeri perut hebat, atau kejang saat hamil: segera ke bidan/IGD." },
    { key: "DEHIDRASI", label: "Dehidrasi", icd: ["E86"], query: "volume depletion", adult: [], child: [],
      edu: "Minum oralit sedikit-sedikit tapi sering. Segera kembali/ke IGD bila tidak bisa minum, sangat lemas, atau tidak kencing." },
    { key: "ANAFILAKSIS", label: "Reaksi alergi berat / angioedema", icd: ["T78.3", "T78.2"], query: "angioneurotic oedema", adult: [], child: [],
      edu: "Bengkak bibir/wajah atau sesak setelah makan/obat: hentikan pencetus, segera ke IGD." },
    { key: "IDE_BUNUH_DIRI", label: "Ide bunuh diri", icd: ["R45.8"], query: "symptoms involving emotional state", adult: [], child: [],
      edu: "Jangan biarkan pasien sendirian. Rujuk/konsultasi psikiater atau layanan kesehatan jiwa segera." },
    { key: "CEDERA_KEPALA", label: "Cedera kepala", icd: ["S09.9", "S06.0"], query: "injury of head", adult: [], child: [],
      edu: "Segera ke IGD bila muntah berulang, sakit kepala hebat, kejang, mengantuk terus, atau keluar darah dari telinga/hidung." },
    { key: "FRAKTUR", label: "Curiga fraktur (patah tulang)", icd: ["T14.2"], query: "fracture", adult: [], child: [],
      edu: "Jangan pijat/urut. Imobilisasi (bidai) dan rujuk untuk rontgen." },
    { key: "HIPOGLIKEMIA", label: "Hipoglikemia", icd: ["E16.2"], query: "hypoglycaemia", adult: [], child: [],
      edu: "Gula darah rendah: segera minum/makan manis. Bawa permen saat bepergian, jangan telat makan." },
    { key: "TETANUS", label: "Curiga tetanus / difteri", icd: ["A35", "A36.9"], query: "tetanus", adult: [], child: [],
      edu: "Kaku rahang/selaput putih di tenggorokan: rujuk segera ke rumah sakit." },
    { key: "CEDERA_MATA", label: "Trauma / bahan kimia pada mata", icd: ["S05.9", "T26.9"], query: "injury of eye", adult: [], child: [],
      edu: "Bahan kimia di mata: bilas air mengalir minimal 15 menit lalu rujuk ke dokter mata." },
    { key: "RETENSI_URIN", label: "Retensi urin (tidak bisa kencing)", icd: ["R33"], query: "retention of urine", adult: [], child: [],
      edu: "Tidak bisa kencing sama sekali perlu pemasangan kateter: segera ke IGD." },
    { key: "KERACUNAN_BAHAN", label: "Keracunan bahan kimia / obat", icd: ["T65.9", "T50.9"], query: "toxic effect", adult: [], child: [],
      edu: "Jangan dipancing muntah. Bawa kemasan bahan/obat dan segera ke IGD." },
    { key: "SAKIT_KEPALA_HEBAT", label: "Sakit kepala hebat / kaku kuduk", icd: ["R51", "G03.9"], query: "headache", adult: [], child: [],
      edu: "Sakit kepala terhebat, mendadak, atau disertai demam dan kaku kuduk: segera ke IGD." },

    // ---- napas / THT ----
    { key: "BRONKITIS", label: "Bronkitis akut", icd: ["J20.9", "J40"], query: "acute bronchitis",
      adult: ["AMBROXOL_30_DEWASA", "PARACETAMOL_DEWASA"], child: ["ISPA_ANAK"],
      edu: "Perbanyak minum air hangat, istirahat, hindari asap rokok. Kontrol bila batuk >2 minggu atau sesak." },
    { key: "PNEUMONIA", label: "Pneumonia", icd: ["J18.9"], query: "pneumonia",
      adult: ["AMOXICILLIN_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["AMOXICILLIN_SYRUP", "PARACETAMOL_ANAK"],
      edu: "Habiskan antibiotik, minum cukup. Segera ke IGD bila sesak, napas cepat, bibir biru, atau tidak mau minum." },
    { key: "TB_SUSPEK", label: "Suspek TB paru", icd: ["A16.2", "Z03.0"], query: "tuberculosis of lung",
      adult: [], child: [],
      edu: "Periksa dahak (TCM) sesuai jadwal, pakai masker, buka jendela rumah. Bila TB, obat harus diminum rutin sampai tuntas." },
    { key: "PPOK", label: "PPOK", icd: ["J44.9"], query: "chronic obstructive pulmonary disease", adult: [], child: [],
      edu: "Berhenti merokok, hindari asap/debu. Segera ke IGD bila sesak memberat." },
    { key: "GAGAL_JANTUNG", label: "Curiga gagal jantung", icd: ["I50.9"], query: "heart failure", adult: [], child: [],
      edu: "Batasi garam dan cairan sesuai anjuran, timbang BB rutin. Ke IGD bila sesak saat berbaring/istirahat." },
    { key: "LARINGITIS", label: "Laringitis akut (suara serak)", icd: ["J04.0"], query: "acute laryngitis",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahatkan suara, minum air hangat, hindari rokok. Kontrol bila serak >2 minggu." },
    { key: "EPISTAKSIS", label: "Epistaksis (mimisan)", icd: ["R04.0"], query: "epistaxis", adult: [], child: [],
      edu: "Saat mimisan: duduk condong ke depan, pencet cuping hidung 10 menit. Jangan mengorek hidung." },
    { key: "OTITIS_EKSTERNA", label: "Otitis eksterna", icd: ["H60.9"], query: "otitis externa",
      adult: ["RECO_TETES_TELINGA", "PARACETAMOL_DEWASA"], child: ["RECO_TETES_TELINGA", "PARACETAMOL_ANAK"],
      edu: "Jangan mengorek telinga, jaga telinga tetap kering saat mandi/berenang." },
    { key: "SERUMEN", label: "Serumen (kotoran telinga)", icd: ["H61.2"], query: "impacted cerumen", adult: [], child: [],
      edu: "Jangan membersihkan telinga dengan cotton bud terlalu dalam. Kotoran keras dilunakkan lalu dibersihkan tenaga kesehatan." },
    { key: "TINITUS", label: "Tinitus (telinga berdenging)", icd: ["H93.1"], query: "tinnitus", adult: [], child: [],
      edu: "Hindari suara keras, kurangi kopi. Kontrol bila disertai pendengaran turun atau pusing berputar." },
    { key: "BENDA_ASING", label: "Benda asing telinga / hidung", icd: ["T16", "T17.1"], query: "foreign body in ear", adult: [], child: [],
      edu: "Jangan mencoba mengambil sendiri dengan benda tajam. Kontrol bila keluar cairan atau nyeri." },

    // ---- mata ----
    { key: "KELILIPAN", label: "Benda asing mata (kelilipan)", icd: ["T15.9"], query: "foreign body on external eye",
      adult: ["CENDO_LYTEERS_TETES"], child: ["CENDO_LYTEERS_TETES"],
      edu: "Jangan mengucek mata. Bilas dengan air bersih. Kontrol bila mata tetap merah, nyeri, atau penglihatan kabur." },
    { key: "MATA_KERING", label: "Mata kering", icd: ["H04.1"], query: "dry eye",
      adult: ["CENDO_LYTEERS_TETES"], child: ["CENDO_LYTEERS_TETES"],
      edu: "Istirahatkan mata tiap 20 menit saat memakai HP/komputer, sering berkedip, cukup tidur." },
    { key: "REFRAKSI", label: "Gangguan refraksi / mata kabur", icd: ["H52.7", "H52.4"], query: "disorder of refraction", adult: [], child: [],
      edu: "Periksa ketajaman penglihatan / kacamata. Segera kontrol bila kabur mendadak atau disertai nyeri." },
    { key: "KATARAK", label: "Katarak", icd: ["H26.9"], query: "cataract", adult: [], child: [],
      edu: "Katarak ditangani dengan operasi; dirujuk ke dokter mata sesuai jadwal." },
    { key: "PTERIGIUM", label: "Pterigium", icd: ["H11.0"], query: "pterygium",
      adult: ["CENDO_LYTEERS_TETES"], child: ["CENDO_LYTEERS_TETES"],
      edu: "Lindungi mata dari debu, angin, dan sinar matahari (kacamata/topi)." },
    { key: "PERDARAHAN_SUBKONJ", label: "Perdarahan subkonjungtiva", icd: ["H11.3"], query: "conjunctival haemorrhage", adult: [], child: [],
      edu: "Biasanya hilang sendiri 1-2 minggu. Jangan mengucek mata; cek tekanan darah." },
    { key: "KALAZION", label: "Kalazion", icd: ["H00.1"], query: "chalazion", adult: [], child: [],
      edu: "Kompres hangat 3-4x sehari, jangan dipencet. Bila tidak mengecil, dirujuk untuk tindakan." },

    // ---- saluran cerna / mulut ----
    { key: "GERD", label: "GERD (refluks asam lambung)", icd: ["K21.9"], query: "gastro-oesophageal reflux disease",
      adult: ["OMEPRAZOLE_20_DEWASA", "ANTASIDA_DEWASA"], child: ["ANTASIDA_ANAK"],
      edu: "Makan porsi kecil tapi sering, jangan langsung berbaring setelah makan, kurangi kopi/pedas/asam, tinggikan kepala saat tidur." },
    { key: "KERACUNAN_MAKANAN", label: "Keracunan makanan", icd: ["A05.9"], query: "bacterial foodborne intoxication",
      adult: ["AKITA"], child: ["ZINC_ANAK", "ORALIT_ANAK"],
      edu: "Minum oralit sedikit-sedikit tapi sering, makan lunak. Segera kembali bila lemas, muntah terus, atau tidak kencing." },
    { key: "MUAL_HAMIL", label: "Emesis gravidarum (mual hamil)", icd: ["O21.0"], query: "mild hyperemesis gravidarum", adult: [], child: [],
      edu: "Makan porsi kecil tapi sering, hindari bau pencetus. Segera kembali bila muntah terus dan tidak bisa makan/minum." },
    { key: "HEPATITIS", label: "Ikterus / curiga hepatitis", icd: ["R17", "B15.9"], query: "jaundice", adult: [], child: [],
      edu: "Istirahat, makan bergizi, jangan berbagi alat makan. Periksa fungsi hati sesuai anjuran." },
    { key: "HERNIA", label: "Hernia", icd: ["K40.9", "K42.9"], query: "inguinal hernia", adult: [], child: [],
      edu: "Hindari mengangkat beban berat dan mengejan. Segera ke IGD bila benjolan nyeri, tidak bisa masuk, atau muntah." },
    { key: "FISURA_ANI", label: "Fisura ani", icd: ["K60.2"], query: "anal fissure", adult: [], child: [],
      edu: "Perbanyak sayur, buah, dan air putih agar BAB lunak; duduk berendam air hangat." },
    { key: "GINGIVITIS", label: "Gingivitis (radang gusi)", icd: ["K05.1", "K05.0"], query: "gingivitis", adult: [], child: [],
      edu: "Sikat gigi 2x sehari dengan lembut, pakai benang gigi, periksa ke dokter gigi untuk pembersihan karang gigi." },
    { key: "KANDIDIASIS_ORAL", label: "Kandidiasis oral", icd: ["B37.0"], query: "candidal stomatitis", adult: [], child: [],
      edu: "Jaga kebersihan mulut, bersihkan dot/botol susu, kontrol bila tidak membaik." },
    { key: "TUMBUH_GIGI", label: "Tumbuh gigi / gigi bungsu", icd: ["K00.7", "K01.1"], query: "teething syndrome",
      adult: ["IBUPROFEN_400"], child: ["PARACETAMOL_ANAK"],
      edu: "Kumur air garam hangat, makan makanan lunak. Gigi bungsu yang sering nyeri diperiksakan ke dokter gigi." },
    { key: "HALITOSIS", label: "Halitosis (bau mulut)", icd: ["R19.6"], query: "halitosis", adult: [], child: [],
      edu: "Sikat gigi dan lidah, cukup minum, periksa gigi/gusi ke dokter gigi." },
    { key: "PAROTITIS", label: "Parotitis (gondongan)", icd: ["B26.9"], query: "mumps",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat di rumah sampai bengkak hilang (menular), makan lunak, kompres hangat/dingin." },
    { key: "STRUMA", label: "Benjolan leher (struma / pembesaran kelenjar)", icd: ["E04.9", "R59.0"], query: "nontoxic goitre", adult: [], child: [],
      edu: "Benjolan leher perlu pemeriksaan lanjut (lab/USG). Kontrol bila membesar cepat, sulit menelan, atau suara serak." },
    { key: "CEGUKAN", label: "Cegukan (singultus)", icd: ["R06.6"], query: "hiccough", adult: [], child: [],
      edu: "Minum air pelan-pelan, tahan napas sebentar. Kontrol bila cegukan lebih dari 2 hari." },
    { key: "KOLIK_BAYI", label: "Bayi rewel / kolik infantil", icd: ["R68.1"], query: "excessive crying of infant", adult: [], child: [],
      edu: "Sendawakan bayi setelah menyusu, gendong dan tenangkan. Segera kembali bila demam, muntah terus, atau tidak mau menyusu." },
    { key: "IKTERUS_BAYI", label: "Ikterus neonatorum (bayi kuning)", icd: ["P59.9"], query: "neonatal jaundice", adult: [], child: [],
      edu: "Susui lebih sering (8-12x sehari). Segera kembali bila kuning sampai telapak, bayi lemas, atau tidak mau menyusu." },

    // ---- saluran kemih / kelamin / kebidanan ----
    { key: "UROLITIASIS", label: "Urolitiasis (batu saluran kemih)", icd: ["N20.9", "N23"], query: "calculus of kidney",
      adult: ["SCOPMA_DEWASA"], child: [],
      edu: "Minum air putih 2-3 liter sehari. Segera kembali bila nyeri hebat, demam, atau tidak bisa kencing." },
    { key: "BPH", label: "Pembesaran prostat (BPH)", icd: ["N40"], query: "hyperplasia of prostate", adult: [], child: [],
      edu: "Kurangi minum menjelang tidur, jangan menahan kencing. Segera ke IGD bila tidak bisa kencing sama sekali." },
    { key: "URETRITIS", label: "Uretritis / curiga IMS", icd: ["N34.1", "A54.9"], query: "urethritis", adult: [], child: [],
      edu: "Hindari hubungan seksual sampai sembuh, pasangan juga perlu diperiksa, gunakan kondom." },
    { key: "FLUOR_ALBUS", label: "Fluor albus (keputihan)", icd: ["N89.8", "N76.0"], query: "leukorrhoea", adult: [], child: [],
      edu: "Jaga area kewanitaan tetap kering, cebok dari depan ke belakang, ganti pakaian dalam katun, hindari sabun pembersih kewanitaan." },
    { key: "GANGGUAN_HAID", label: "Gangguan haid (tidak teratur / terlambat)", icd: ["N92.6", "N91.2"], query: "irregular menstruation", adult: [], child: [],
      edu: "Catat tanggal haid. Bila terlambat haid, lakukan tes kehamilan. Jaga berat badan dan kelola stres." },
    { key: "MENORAGIA", label: "Menoragia (haid banyak/lama)", icd: ["N92.0"], query: "excessive menstruation", adult: [], child: [],
      edu: "Catat lama dan banyaknya darah haid. Segera kembali bila pusing, lemas, atau perdarahan sangat banyak." },
    { key: "MASTITIS", label: "Mastitis", icd: ["N61"], query: "inflammatory disorders of breast",
      adult: ["PARACETAMOL_DEWASA", "CEFADROXIL_500_DEWASA"], child: [],
      edu: "Tetap susui/perah ASI sering dari payudara yang sakit, kompres hangat, habiskan antibiotik." },
    { key: "BENJOLAN_PAYUDARA", label: "Benjolan payudara", icd: ["N63"], query: "unspecified lump in breast", adult: [], child: [],
      edu: "Benjolan payudara perlu pemeriksaan lanjut (USG/dokter bedah). Lakukan SADARI tiap bulan." },
    { key: "KB", label: "Konsultasi KB / kontrasepsi", icd: ["Z30.0", "Z30.4"], query: "contraceptive management", adult: [], child: [],
      edu: "Gunakan kontrasepsi sesuai jadwal. Kontrol bila ada perdarahan banyak, nyeri, atau terlambat jadwal suntik." },
    { key: "ANC", label: "Pemeriksaan kehamilan (ANC)", icd: ["Z34.9"], query: "supervision of normal pregnancy", adult: [], child: [],
      edu: "Periksa hamil minimal 6x, minum tablet tambah darah, makan bergizi. Segera ke bidan/IGD bila perdarahan, ketuban pecah, kejang, atau gerak janin berkurang." },
    { key: "SUNAT", label: "Sirkumsisi (sunat)", icd: ["Z41.2"], query: "routine and ritual circumcision", adult: [], child: [],
      edu: "Jaga luka sunat tetap bersih dan kering, kontrol sesuai jadwal." },

    // ---- otot / tulang / saraf ----
    { key: "HNP", label: "Nyeri pinggang menjalar (iskialgia/HNP)", icd: ["M54.3", "M54.4", "M51.1"], query: "sciatica",
      adult: ["DICLOFENAC_50", "MECOBALAMIN_500_DEWASA"], child: [],
      edu: "Hindari mengangkat beban berat dan membungkuk; segera kembali bila kaki lemah atau sulit BAK/BAB." },
    { key: "NYERI_LEHER", label: "Nyeri leher (cervicalgia)", icd: ["M54.2"], query: "cervicalgia",
      adult: ["DICLOFENAC_50"], child: ["PARACETAMOL_ANAK"],
      edu: "Kompres hangat, perbaiki posisi tidur/bantal dan posisi kerja, peregangan leher pelan-pelan." },
    { key: "NYERI_BAHU", label: "Nyeri bahu / frozen shoulder", icd: ["M75.9", "M75.0"], query: "shoulder lesion",
      adult: ["DICLOFENAC_50"], child: [],
      edu: "Kompres hangat dan latihan gerak bahu pelan-pelan setiap hari; hindari beban berat." },
    { key: "ARTRALGIA", label: "Artralgia / nyeri sendi", icd: ["M25.5", "M13.9"], query: "pain in joint",
      adult: ["DICLOFENAC_50"], child: ["PARACETAMOL_ANAK"],
      edu: "Kompres hangat, istirahatkan sendi, jaga berat badan. Kontrol bila sendi bengkak merah atau demam." },
    { key: "SPRAIN", label: "Sprain / keseleo", icd: ["T14.3", "S93.4"], query: "sprain",
      adult: ["IBUPROFEN_400"], child: ["IBUPROFEN_ANAK"],
      edu: "Istirahatkan, kompres dingin 15 menit beberapa kali sehari, balut elastis, tinggikan bagian yang sakit. Jangan diurut." },
    { key: "KONTUSIO", label: "Kontusio / memar", icd: ["T14.0"], query: "superficial injury",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Kompres dingin 1-2 hari pertama, lalu kompres hangat. Kontrol bila bengkak bertambah atau tidak bisa digerakkan." },
    { key: "PERAWATAN_LUKA", label: "Perawatan luka / lepas jahitan", icd: ["Z48.0"], query: "attention to surgical dressings and sutures", adult: [], child: [],
      edu: "Jaga luka tetap bersih dan kering, ganti perban sesuai jadwal. Kontrol bila luka merah, bengkak, atau bernanah." },
    { key: "VULNUS", label: "Vulnus (luka)", icd: ["T14.1"], query: "open wound",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Jaga luka tetap bersih dan kering, ganti perban tiap hari. Kontrol bila merah, bengkak, bernanah, atau demam." },
    { key: "GIGITAN_HEWAN", label: "Luka gigitan hewan (risiko rabies/bisa)", icd: ["T14.1", "T63.0"], query: "open wound", adult: [], child: [],
      edu: "Cuci luka gigitan dengan sabun dan air mengalir 15 menit. Rujuk untuk vaksin anti rabies / serum anti bisa." },
    { key: "COMBUSTIO", label: "Luka bakar (combustio)", icd: ["T30.0"], query: "burn",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Aliri air bersih (bukan es) 20 menit, jangan dioles pasta gigi/kecap/mentega, jangan pecahkan lepuhan." },
    { key: "KRAM", label: "Kram otot", icd: ["R25.2"], query: "cramp and spasm", adult: [], child: [],
      edu: "Regangkan otot pelan-pelan, cukup minum, kurangi aktivitas berat mendadak." },
    { key: "CTS", label: "Carpal tunnel syndrome", icd: ["G56.0"], query: "carpal tunnel syndrome",
      adult: ["MECOBALAMIN_500_DEWASA"], child: [],
      edu: "Kurangi gerakan menekuk pergelangan berulang, istirahatkan tangan, kompres hangat." },
    { key: "TRIGGER_FINGER", label: "Trigger finger", icd: ["M65.3"], query: "trigger finger",
      adult: ["DICLOFENAC_50"], child: [],
      edu: "Kurangi menggenggam kuat berulang, kompres hangat, latihan gerak jari." },
    { key: "PLANTAR_FASCIITIS", label: "Nyeri tumit (plantar fasciitis)", icd: ["M72.2"], query: "plantar fascial fibromatosis",
      adult: ["DICLOFENAC_50"], child: [],
      edu: "Pakai alas kaki empuk, regangkan telapak dan betis pagi hari, kompres dingin, kurangi berdiri lama." },
    { key: "MIGREN", label: "Migren", icd: ["G43.9"], query: "migraine",
      adult: ["IBUPROFEN_400"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat di ruang gelap dan tenang, tidur cukup, hindari pencetus (telat makan, kurang tidur, stres)." },
    { key: "TTH", label: "Tension type headache", icd: ["G44.2"], query: "tension-type headache",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat cukup, kelola stres, pijat ringan leher/bahu, perbaiki posisi kerja." },
    { key: "BELLS_PALSY", label: "Bell's palsy", icd: ["G51.0"], query: "bell's palsy", adult: [], child: [],
      edu: "Lindungi mata yang tidak bisa menutup (kacamata, tetes mata). Pastikan bukan stroke; kontrol sesuai jadwal." },
    { key: "KUSTA", label: "Curiga kusta", icd: ["A30.9"], query: "leprosy", adult: [], child: [],
      edu: "Kusta bisa disembuhkan dengan obat teratur; periksa ke program kusta puskesmas. Lindungi bagian yang mati rasa dari luka." },

    // ---- kulit ----
    { key: "SKABIES", label: "Skabies (kudis)", icd: ["B86"], query: "scabies", adult: [], child: [],
      edu: "Semua anggota serumah diobati bersamaan. Cuci pakaian, sprei, handuk dengan air panas lalu jemur di bawah matahari." },
    { key: "IMPETIGO", label: "Impetigo", icd: ["L01.0"], query: "impetigo",
      adult: ["CEFADROXIL_500_DEWASA"], child: ["CEFADROXIL_SYRUP"],
      edu: "Jangan digaruk, bersihkan dengan air dan sabun, potong kuku, handuk tidak dipakai bersama (menular)." },
    { key: "SELULITIS", label: "Selulitis", icd: ["L03.9", "L03.1"], query: "cellulitis",
      adult: ["CEFADROXIL_500_DEWASA", "PARACETAMOL_DEWASA"], child: ["CEFADROXIL_PUYER_ANAK", "PARACETAMOL_ANAK"],
      edu: "Habiskan antibiotik, tinggikan bagian yang bengkak. Segera kembali bila merah meluas cepat atau demam tinggi." },
    { key: "PARONIKIA", label: "Paronikia / kuku cantengan", icd: ["L03.0", "L60.0"], query: "cellulitis of finger and toe",
      adult: ["CEFADROXIL_500_DEWASA"], child: ["CEFADROXIL_PUYER_ANAK"],
      edu: "Rendam air hangat 3-4x sehari, potong kuku lurus, jangan memakai sepatu sempit." },
    { key: "AKNE", label: "Akne vulgaris (jerawat)", icd: ["L70.0"], query: "acne vulgaris", adult: [], child: [],
      edu: "Cuci muka 2x sehari dengan sabun lembut, jangan memencet jerawat, hindari kosmetik berminyak." },
    { key: "KUTIL", label: "Kutil / mata ikan", icd: ["B07", "L84"], query: "viral warts", adult: [], child: [],
      edu: "Jangan digaruk/dicabut sendiri. Pakai alas kaki yang nyaman untuk mata ikan." },
    { key: "PEDIKULOSIS", label: "Pedikulosis (kutu rambut)", icd: ["B85.0"], query: "pediculosis capitis", adult: [], child: [],
      edu: "Sisir rambut dengan sisir serit, cuci sprei/sarung bantal, obati semua anggota keluarga yang berkutu." },
    { key: "SEBOROIK", label: "Dermatitis seboroik (ketombe)", icd: ["L21.9", "L21.0"], query: "seborrhoeic dermatitis", adult: [], child: [],
      edu: "Keramas teratur dengan sampo anti ketombe, jangan menggaruk kulit kepala." },
    { key: "RUAM_POPOK", label: "Dermatitis popok", icd: ["L22"], query: "diaper dermatitis", adult: [], child: [],
      edu: "Ganti popok lebih sering, bersihkan dengan air hangat, keringkan sebelum memakai popok baru, beri waktu tanpa popok." },
    { key: "ALERGI_OBAT", label: "Alergi obat (erupsi obat)", icd: ["L27.0", "T88.7"], query: "generalized skin eruption due to drugs",
      adult: ["CETIRIZINE_10_DEWASA"], child: ["CETIRIZINE_RACIKAN_BARU"],
      edu: "Hentikan obat yang dicurigai, catat namanya dan sampaikan setiap berobat. Segera ke IGD bila bengkak bibir/wajah atau sesak." },
    { key: "GIGITAN_SERANGGA", label: "Gigitan / sengatan serangga", icd: ["T63.4"], query: "venom of other arthropods",
      adult: ["CETIRIZINE_10_DEWASA"], child: ["CETIRIZINE_RACIKAN_BARU"],
      edu: "Cuci dengan sabun, kompres dingin, jangan digaruk. Segera ke IGD bila bengkak meluas atau sesak." },
    { key: "ULKUS_DM", label: "Ulkus diabetikum (luka kaki DM)", icd: ["E11.5", "L97"], query: "diabetic foot ulcer", adult: [], child: [],
      edu: "Rawat luka rutin, kontrol gula darah, periksa kaki setiap hari, jangan berjalan tanpa alas kaki." },
    { key: "PSORIASIS", label: "Psoriasis", icd: ["L40.9"], query: "psoriasis", adult: [], child: [],
      edu: "Jaga kulit tetap lembap, hindari menggaruk dan stres. Kontrol rutin." },
    { key: "ALOPESIA", label: "Kerontokan rambut", icd: ["L65.9", "L63.9"], query: "nonscarring hair loss", adult: [], child: [],
      edu: "Makan bergizi, kelola stres, hindari menarik/mengikat rambut terlalu kencang." },
    { key: "BENJOLAN", label: "Benjolan kulit / bawah kulit", icd: ["R22.9", "D17.9"], query: "localized swelling, mass and lump", adult: [], child: [],
      edu: "Kontrol bila benjolan membesar cepat, nyeri, merah, atau bernanah." },

    // ---- infeksi tropis / anak ----
    { key: "DENGUE", label: "Demam dengue / curiga DBD", icd: ["A90", "A91"], query: "dengue fever",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Minum banyak (air, jus, oralit), periksa darah sesuai anjuran. Segera ke IGD bila muntah terus, nyeri perut, perdarahan, lemas, atau tangan-kaki dingin." },
    { key: "MALARIA", label: "Malaria", icd: ["B54"], query: "malaria", adult: [], child: [],
      edu: "Periksa darah malaria (RDT/mikroskop). Bila positif, obat harus diminum sampai habis. Pakai kelambu." },
    { key: "CHIKUNGUNYA", label: "Chikungunya", icd: ["A92.0"], query: "chikungunya virus disease",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat, minum banyak, kompres sendi. Berantas sarang nyamuk (3M plus)." },
    { key: "CAMPAK", label: "Campak (morbili)", icd: ["B05.9"], query: "measles",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat di rumah (menular), minum cukup, makan bergizi. Segera kembali bila sesak, diare berat, atau kejang." },
    { key: "HFMD", label: "Flu Singapura (HFMD)", icd: ["B08.4"], query: "enteroviral vesicular stomatitis with exanthem",
      adult: ["PARACETAMOL_DEWASA"], child: ["PARACETAMOL_ANAK"],
      edu: "Istirahat di rumah sampai sembuh (menular), cuci tangan, makan/minum dingin dan lunak." },
    { key: "LEPTOSPIROSIS", label: "Curiga leptospirosis", icd: ["A27.9"], query: "leptospirosis", adult: [], child: [],
      edu: "Hindari genangan/banjir tanpa sepatu bot. Segera ke IGD bila kuning, kencing sedikit, atau perdarahan." },
    { key: "GIZI_KURANG", label: "Gizi kurang / BB sulit naik", icd: ["E44.1", "R62.8"], query: "mild protein-energy malnutrition", adult: [], child: [],
      edu: "Beri makan bergizi seimbang dengan protein hewani tiap hari, pantau BB di posyandu tiap bulan." },

    // ---- umum / jiwa / jantung-pembuluh ----
    { key: "INSOMNIA", label: "Insomnia", icd: ["G47.0", "F51.0"], query: "insomnia", adult: [], child: [],
      edu: "Tidur dan bangun di jam yang sama, kurangi kopi/HP sebelum tidur, olahraga ringan pagi/sore." },
    { key: "ANSIETAS", label: "Gangguan cemas (ansietas)", icd: ["F41.9", "F41.1"], query: "anxiety disorder", adult: [], child: [],
      edu: "Latihan napas dalam, olahraga teratur, cerita ke orang terpercaya. Kontrol bila mengganggu aktivitas." },
    { key: "DEPRESI", label: "Depresi", icd: ["F32.9"], query: "depressive episode", adult: [], child: [],
      edu: "Jangan dipendam sendiri, libatkan keluarga, kontrol rutin. Segera minta bantuan bila muncul pikiran menyakiti diri." },
    { key: "PALPITASI", label: "Palpitasi (berdebar)", icd: ["R00.2"], query: "palpitations", adult: [], child: [],
      edu: "Kurangi kopi, rokok, dan minuman energi. Segera ke IGD bila berdebar disertai nyeri dada, sesak, atau pingsan." },
    { key: "EDEMA", label: "Edema (bengkak kaki)", icd: ["R60.0"], query: "localized oedema", adult: [], child: [],
      edu: "Tinggikan kaki saat istirahat, kurangi garam. Kontrol untuk cek jantung, ginjal, dan hati." },
    { key: "VARISES", label: "Varises", icd: ["I83.9"], query: "varicose veins of lower extremities", adult: [], child: [],
      edu: "Hindari berdiri/duduk terlalu lama, tinggikan kaki saat istirahat, olahraga jalan kaki." },
    { key: "HIPOTENSI", label: "Hipotensi", icd: ["I95.9"], query: "hypotension", adult: [], child: [],
      edu: "Cukup minum dan makan teratur, bangun dari duduk/tidur pelan-pelan." },
    { key: "MALAISE", label: "Malaise / lemas", icd: ["R53"], query: "malaise and fatigue", adult: [], child: [],
      edu: "Istirahat cukup, makan bergizi, minum air putih cukup. Kontrol bila lemas berlanjut atau memberat." },
    { key: "ANOREKSIA", label: "Nafsu makan turun", icd: ["R63.0"], query: "anorexia", adult: [], child: [],
      edu: "Makan porsi kecil tapi sering dengan menu yang disukai. Kontrol bila BB terus turun." },
    { key: "BB_TURUN", label: "Penurunan berat badan", icd: ["R63.4"], query: "abnormal weight loss", adult: [], child: [],
      edu: "Penurunan berat badan tanpa sebab perlu pemeriksaan lanjut (gula darah, TB, tiroid)." },
    { key: "OBESITAS", label: "Obesitas", icd: ["E66.9"], query: "obesity", adult: [], child: [],
      edu: "Kurangi gula, gorengan, dan porsi nasi; olahraga 30 menit 5x seminggu; timbang BB rutin." },
    { key: "CHECKUP", label: "Pemeriksaan kesehatan umum", icd: ["Z00.0", "Z02.7"], query: "general medical examination", adult: [], child: [],
      edu: "Jaga pola makan, olahraga teratur, periksa kesehatan berkala." },
  ];
  DIAGNOSIS_TEMPLATES.push(...DIAGNOSIS_TEMPLATES_V05);

  // Tanda bahaya & hati-hati. level "bahaya" = kotak merah, obat tidak dicentang
  // otomatis, `dx` dipakai sebagai diagnosis tier 0. level "hati" = kotak kuning;
  // `noAuto: true` juga menahan centang otomatis (hamil, alergi obat).
  const RED_FLAGS = [
    { key: "NYERI_DADA", level: "bahaya", dx: "NYERI_DADA", label: "Nyeri dada",
      pattern: /(?:nyeri|sakit|ngilu|perih|tertekan|tertindih)\s+(?:di\s+)?(?:\w+\s+)?dada|dada\s+(?:kiri\s+|kanan\s+|tengah\s+)?(?:terasa\s+)?(?:sakit|nyeri|berat|tertekan|ditekan|ditindih|tertindih|ditimpa|diremas|seperti\s+ditimpa|seperti\s+ditekan|sesak)|angina|serangan\s+jantung|jantung\s+(?:sakit|nyeri)|chest\s+pain/,
      advice: "Pikirkan sindrom koroner akut: EKG segera, nilai TTV & SpO2; bila curiga, beri penanganan awal dan rujuk IGD." },
    { key: "SESAK_BERAT", level: "bahaya", dx: "SESAK_BERAT", label: "Sesak berat",
      pattern: /sesak\s+(?:napas\s+|nafas\s+)?(?:berat|sekali|hebat|parah|banget|terus[\s-]+menerus|makin\s+berat)|(?:sulit|susah|tidak\s+bisa|gak\s+bisa|ga\s+bisa)\s+(?:ber)?na[fp]as|na[fp]as\s+(?:\w+\s+)?(?:tersengal|megap|cuping\s+hidung)|tarikan\s+dinding\s+dada|bibir\s+(?:\w+\s+)?(?:biru|kebiruan)|(?:tidak\s+bisa|sulit|susah)\s+bicara\s+(?:karena\s+)?sesak/,
      advice: "Nilai SpO2, laju napas, dan tanda distres. Beri oksigen bila ada; rujuk IGD bila tidak membaik." },
    { key: "STROKE", level: "bahaya", dx: "STROKE", label: "Curiga stroke",
      pattern: /stroke|lemah\s+(?:\w+\s+)?(?:separuh|sebelah|setengah)\s+(?:badan|tubuh)|(?:separuh|sebelah|setengah)\s+(?:badan|tubuh)\s+(?:\w+\s+)?(?:lemah|lumpuh|kebas|baal|mati\s+rasa)|(?:tangan|kaki|lengan|tungkai)\s+(?:kiri\s+|kanan\s+)?(?:\w+\s+)?(?:lumpuh|tiba[\s-]+tiba\s+lemah|mendadak\s+lemah|tidak\s+bisa\s+digerakkan)|\blumpuh\b|(?:mulut|bibir|wajah|muka)\s+(?:\w+\s+)?(?:mencong|merot|perot|miring|menceng)|bicara\s+(?:\w+\s+)?(?:pelo|cadel\s+mendadak|tidak\s+jelas\s+mendadak)|\bpelo\b/,
      advice: "Nilai FAST (wajah, lengan, bicara) dan waktu awal gejala. Cek GDS & TD, rujuk IGD RS segera." },
    { key: "KEJANG", level: "bahaya", dx: "KEJANG", label: "Kejang",
      pattern: /kejang(?!\s+otot)|\bstep\b|\bstip\b|\bstuip\b|epilep\w*|\bayan\b|konvulsi/,
      advice: "Amankan jalan napas. Kejang demam anak: nilai lama kejang & kesadaran. Kejang >5 menit, berulang, atau tidak sadar: rujuk IGD." },
    { key: "SINKOP", level: "bahaya", dx: "SINKOP", label: "Pingsan / penurunan kesadaran",
      pattern: /pingsan|semaput|tidak\s+sadar(?:kan\s+diri)?|hilang\s+kesadaran|penurunan\s+kesadaran|kesadaran\s+(?:\w+\s+)?menurun|sulit\s+dibangunkan|tidak\s+merespons?|linglung|bingung\s+mendadak|ngomong\s+ngelantur/,
      advice: "Nilai GCS, TTV, GDS, dan EKG. Penurunan kesadaran: stabilkan dan rujuk IGD." },
    { key: "PERDARAHAN_GI", level: "bahaya", dx: "PERDARAHAN_GI", label: "Perdarahan saluran cerna",
      pattern: /muntah\s+(?:\w+\s+)?darah|muntah\s+(?:\w+\s+)?(?:seperti\s+)?(?:kopi|hitam)|(?:bab|berak|feses|tinja|kotoran)\s+(?:\w+\s+)?(?:hitam|seperti\s+aspal|seperti\s+kopi)|melena|hematemesis/,
      advice: "Nilai tanda syok (TD, nadi, akral). Pasang akses IV bila ada dan rujuk IGD." },
    { key: "HEMOPTISIS", level: "bahaya", dx: "HEMOPTISIS", label: "Batuk darah",
      pattern: /batuk\s+(?:\w+\s+)?(?:berdarah|darah)|(?:dahak|riak)\s+(?:\w+\s+)?(?:berdarah|bercampur\s+darah|ada\s+darah)|hemoptisis|haemoptysis/,
      advice: "Pikirkan TB, pneumonia, atau keganasan. Periksa dahak/rontgen; darah banyak atau sesak: rujuk IGD." },
    { key: "AKUT_ABDOMEN", level: "bahaya", dx: "AKUT_ABDOMEN", label: "Nyeri perut akut",
      pattern: /(?:nyeri|sakit)\s+perut\s+(?:\w+\s+)?(?:hebat|sekali|parah|luar\s+biasa|tidak\s+tertahan|melilit\s+hebat)|perut\s+(?:\w+\s+)?(?:keras|tegang)\s+(?:seperti\s+)?papan|usus\s+buntu|apendi[sc]\w*|appendi\w*|(?:nyeri|sakit)\s+(?:di\s+)?perut\s+kanan\s+bawah|perut\s+kanan\s+bawah\s+(?:\w+\s+)?(?:sakit|nyeri)|tidak\s+bisa\s+(?:kentut|buang\s+angin|flatus)/,
      advice: "Periksa nyeri tekan/lepas, McBurney, defans. Curiga apendisitis/akut abdomen: puasakan dan rujuk." },
    { key: "KEHAMILAN_BAHAYA", level: "bahaya", dx: "KEHAMILAN_BAHAYA", label: "Kehamilan dengan tanda bahaya",
      pattern: /(?:hamil|kehamilan)[^.;\n]{0,40}?(?:flek|perdarahan|berdarah|keluar\s+darah|nyeri\s+perut\s+hebat|kejang|bengkak\s+(?:wajah|muka)|pandangan\s+kabur|ketuban)|(?:keluar\s+air\s+ketuban|ketuban\s+pecah|ketuban\s+rembes)|gerak(?:an)?\s+janin\s+(?:\w+\s+)?(?:berkurang|tidak\s+terasa|hilang)|janin\s+(?:tidak|tak)\s+bergerak|perdarahan\s+(?:dari\s+)?jalan\s+lahir/,
      advice: "Tanda bahaya kehamilan: nilai TD, perdarahan, DJJ; rujuk ke PONEK/IGD kebidanan." },
    { key: "DEHIDRASI", level: "bahaya", dx: "DEHIDRASI", label: "Dehidrasi / tidak bisa minum",
      pattern: /(?:tidak|tak|gak|ga|nggak)\s+(?:mau|bisa)\s+(?:minum|menyusu|netek|nyusu)|mata\s+(?:\w+\s+)?cekung|ubun[\s-]+ubun\s+cekung|(?:tidak|tak|belum)\s+(?:kencing|bak|pipis)\s+(?:sejak|seharian|lebih\s+dari|\d)|lemas\s+(?:sekali|banget|lunglai)|sangat\s+lemas|muntah\s+(?:terus[\s-]*(?:menerus)?|setiap\s+(?:kali\s+)?(?:minum|makan)|tiap\s+(?:minum|makan))|turgor\s+(?:kulit\s+)?(?:menurun|lambat|jelek)|dehidrasi/,
      advice: "Nilai derajat dehidrasi (kesadaran, mata, turgor, minum). Dehidrasi berat / tidak bisa minum: cairan IV dan rujuk." },
    { key: "GIGITAN_HEWAN", level: "bahaya", dx: "GIGITAN_HEWAN", label: "Gigitan hewan",
      pattern: /(?:digigit|gigitan|dicakar|cakaran|dipatuk|patukan)\s+(?:\w+\s+)?(?:anjing|kucing|monyet|kera|tikus|kelelawar|ular|musang|hewan|binatang)/,
      advice: "Cuci luka dengan sabun air mengalir 15 menit. Nilai risiko rabies (VAR/SAR) atau bisa ular (imobilisasi, SABU); rujuk." },
    { key: "ANAFILAKSIS", level: "bahaya", dx: "ANAFILAKSIS", label: "Reaksi alergi berat",
      pattern: /(?:bibir|wajah|muka|lidah|tenggorok\w*)\s+(?:\w+\s+)?(?:bengkak|membengkak|tebal)|bengkak\s+(?:di\s+)?(?:bibir|wajah|muka|lidah)|anafila\w*|angioedema|sesak\s+(?:\w+\s+){0,2}?(?:setelah|habis|sesudah)\s+(?:makan|minum\s+obat|disuntik|disengat|digigit)/,
      advice: "Nilai jalan napas, TD, dan sesak. Anafilaksis: epinefrin IM, oksigen, cairan, rujuk IGD." },
    { key: "IDE_BUNUH_DIRI", level: "bahaya", dx: "IDE_BUNUH_DIRI", label: "Risiko bunuh diri",
      pattern: /bunuh\s+diri|ingin\s+mati|pengen\s+mati|mau\s+mati\s+saja|menyakiti\s+diri|melukai\s+diri|(?:tidak|tak|gak)\s+(?:ingin|mau)\s+hidup\s+lagi|mengakhiri\s+hidup|self[\s-]+harm/,
      advice: "Jangan tinggalkan pasien sendiri, jauhkan benda berbahaya. Konsultasi/rujuk psikiater atau layanan jiwa segera." },
    { key: "CEDERA_KEPALA", level: "bahaya", dx: "CEDERA_KEPALA", label: "Cedera kepala",
      pattern: /(?:kepala|pelipis|dahi)\s+(?:\w+\s+)?(?:terbentur|kebentur|terbentur|kejedot|terhantam|dipukul)|(?:terbentur|kebentur|jatuh|kejedot)\s+(?:\w+\s+){0,2}?kepala|cedera\s+kepala|trauma\s+kepala|(?:muntah|pingsan)\s+(?:\w+\s+){0,2}?(?:setelah|habis|sesudah)\s+(?:jatuh|kecelakaan|terbentur)/,
      advice: "Nilai GCS, pupil, muntah, amnesia, dan sakit kepala. Ada tanda bahaya cedera kepala: rujuk untuk CT scan." },
    { key: "FRAKTUR", level: "bahaya", dx: "FRAKTUR", label: "Curiga patah tulang",
      pattern: /patah\s+tulang|tulang\s+(?:\w+\s+)?patah|(?:tangan|kaki|lengan|tungkai|jari)\s+(?:\w+\s+)?patah|fraktur|bengkak\s+(?:dan\s+)?(?:berubah\s+bentuk|bengkok)|(?:tidak\s+bisa|tak\s+bisa)\s+(?:berjalan|menapak|digerakkan)\s+(?:setelah|habis|sesudah)\s+(?:jatuh|kecelakaan|terbentur)/,
      advice: "Bidai/imobilisasi, jangan diurut; rujuk untuk rontgen." },
    { key: "HIPOGLIKEMIA", level: "bahaya", dx: "HIPOGLIKEMIA", label: "Curiga hipoglikemia",
      pattern: /gula\s+(?:darah\s+)?(?:\w+\s+)?(?:rendah|drop|anjlok)|hipoglikemi\w*|(?:lemas|gemetar|pingsan)\s+(?:\w+\s+){0,2}?keringat\s+dingin\s+(?:\w+\s+){0,2}?(?:dm|diabetes|kencing\s+manis|insulin)/,
      advice: "Cek GDS segera. Bila <70 mg/dL: beri gula oral/dekstrosa sesuai kesadaran." },
    { key: "TETANUS", level: "bahaya", dx: "TETANUS", label: "Curiga tetanus / difteri",
      pattern: /kaku\s+rahang|mulut\s+(?:\w+\s+)?(?:sulit|susah|tidak\s+bisa)\s+dibuka|trismus|tetanus|difteri|diphther\w*|selaput\s+(?:\w+\s+)?putih\s+(?:di\s+)?(?:tenggorok\w*|amandel)|bull\s+neck/,
      advice: "Kaku rahang/opistotonus atau selaput putih tenggorokan: isolasi bila perlu, laporkan, rujuk RS segera." },
    { key: "CEDERA_MATA", level: "bahaya", dx: "CEDERA_MATA", label: "Trauma / bahan kimia mata",
      pattern: /mata\s+(?:\w+\s+){0,2}?(?:terkena|kena|kemasukan|kecipratan|terciprat)\s+(?:\w+\s+)?(?:bahan\s+kimia|cairan\s+kimia|kapur|air\s+aki|aki|soda|cairan\s+pembersih|pemutih|semen|cairan\s+panas)|(?:tertusuk|tertancap|terkena\s+benda\s+tajam|terkena\s+gram)\s+(?:\w+\s+){0,2}?mata|penglihatan\s+(?:\w+\s+)?(?:hilang|gelap)\s+(?:mendadak|tiba[\s-]+tiba)|(?:mendadak|tiba[\s-]+tiba)\s+(?:tidak\s+bisa\s+melihat|buta)|buta\s+mendadak/,
      advice: "Bahan kimia: irigasi mata segera ≥15 menit. Trauma tembus/penglihatan hilang mendadak: rujuk dokter mata segera." },
    { key: "RETENSI_URIN", level: "bahaya", dx: "RETENSI_URIN", label: "Tidak bisa kencing",
      pattern: /(?:tidak|tak|gak|ga|nggak)\s+bisa\s+(?:kencing|bak|pipis|buang\s+air\s+kecil)|(?:kencing|air\s+kencing)\s+(?:tidak|tak)\s+(?:bisa\s+)?keluar|anuria|retensi\s+urin/,
      advice: "Periksa kandung kemih penuh. Retensi urin: kateterisasi/rujuk." },
    { key: "KERACUNAN_BAHAN", level: "bahaya", dx: "KERACUNAN_BAHAN", label: "Keracunan bahan/obat",
      pattern: /(?:minum|menelan|tertelan|keminum|keracunan)\s+(?:\w+\s+)?(?:racun|baygon|pestisida|insektisida|obat\s+nyamuk|minyak\s+tanah|bensin|pembersih\s+lantai|pemutih|cairan\s+kimia|obat\s+(?:banyak|sekaligus|satu\s+strip|berlebihan))|overdosis|keracunan\s+(?:obat|bahan|zat|gas|jengkol|singkong|jamur)/,
      advice: "Identifikasi bahan dan jumlah, jangan dipancing muntah (zat korosif/minyak). Stabilkan dan rujuk IGD." },
    { key: "SAKIT_KEPALA_HEBAT", level: "bahaya", dx: "SAKIT_KEPALA_HEBAT", label: "Sakit kepala hebat",
      pattern: /(?:sakit|nyeri)\s+kepala\s+(?:\w+\s+)?(?:hebat|terhebat|luar\s+biasa|sangat\s+berat|mendadak\s+hebat|seperti\s+(?:dipukul|disambar|meledak))|kaku\s+kuduk|(?:leher|tengkuk)\s+kaku\s+(?:\w+\s+)?(?:demam|panas)|(?:demam|panas)\s+(?:\w+\s+){0,3}?(?:leher|tengkuk)\s+kaku/,
      advice: "Pikirkan perdarahan subaraknoid/meningitis/hipertensi emergensi: cek TD, tanda rangsang meningeal, neurologis; rujuk." },

    // ---- hati-hati (kuning) ----
    { key: "HAMIL", level: "hati", noAuto: true, label: "Hamil / curiga hamil",
      pattern: /\bhamil\b|kehamilan|\bgravid\w*|\bbumil\b|\bg\d+\s*p\d+|(?:telat|terlambat)\s+(?:haid|mens\w*|datang\s+bulan)|test\s*pack\s+(?:\+|positif)|tespek\s+(?:\+|positif)/,
      advice: "Obat TIDAK dicentang otomatis. Pilih obat yang aman untuk kehamilan (hindari NSAID, ciprofloxacin, dll)." },
    { key: "MENYUSUI", level: "hati", label: "Ibu menyusui",
      pattern: /menyusui|ibu\s+menyusu|\bbusui\b|sedang\s+(?:memberi\s+)?asi/,
      advice: "Periksa keamanan obat untuk ASI." },
    { key: "ALERGI_OBAT", level: "hati", noAuto: true, label: "Riwayat alergi obat",
      pattern: /alergi\s+(?:\w+\s+)?(?:obat|antibiotik|amox\w*|penisilin|penicillin|parasetamol|paracetamol|ibuprofen|asam\s+mefenamat|mefenamat|sulfa|nsaid|antalgin|metamizol|cipro\w*|cefadroxil|sefalosporin|cephalosporin|dexamethason\w*|natrium\s+diklofenak|diclofenac)/,
      advice: "Obat TIDAK dicentang otomatis. Cocokkan nama obat dengan riwayat alergi sebelum memilih." },
    { key: "SESAK", level: "hati", unless: "SESAK_BERAT", label: "Sesak",
      pattern: /\bsesak\b|ngos[\s-]*ngosan|napas\s+pendek|nafas\s+pendek|mengi|\bngik\b/,
      advice: "Cek SpO2, laju napas, dan suara paru sebelum memberi obat." },
    { key: "BATUK_LAMA", level: "hati", label: "Batuk lama (≥2 minggu)",
      pattern: /batuk\s+(?:\w+\s+)?(?:sudah\s+|sejak\s+|selama\s+)?(?:lebih\s+dari\s+|>\s*)?(?:(?:1[4-9]|[2-9]\d)\s*(?:hari|hr)|(?:[2-9]|dua|tiga|empat)\s*minggu|(?:\d+|se|satu|dua|tiga)\s*bulan|sebulan)|batuk\s+(?:lama|menahun|berbulan[\s-]+bulan|berminggu[\s-]+minggu|(?:tidak|tak|gak|ga|nggak)\s+(?:sembuh[\s-]+sembuh|sembuh|hilang))|keringat\s+malam/,
      advice: "Pikirkan TB: periksa dahak (TCM), tanyakan BB turun, keringat malam, kontak TB." },
    { key: "DEMAM_LAMA", level: "hati", label: "Demam lama (≥5 hari)",
      pattern: /demam\s+(?:\w+\s+)?(?:sudah\s+|sejak\s+|selama\s+)?(?:lebih\s+dari\s+|>\s*)?(?:(?:[5-9]|[1-9]\d)\s*(?:hari|hr)|lima\s+hari|enam\s+hari|tujuh\s+hari|seminggu|(?:\d+|se|satu|dua)\s*minggu)/,
      advice: "Demam ≥5 hari: pikirkan tifoid, DBD, ISK, malaria, TB; pertimbangkan cek darah." },
    { key: "DBD_CURIGA", level: "hati", label: "Curiga DBD",
      pattern: /bintik[\s-]+(?:bintik\s+)?merah|petek\w*|ptek\w*|trombosit\s+(?:\w+\s+)?(?:turun|rendah|menurun)|demam\s+berdarah|\bdbd\b|\bdhf\b|gusi\s+berdarah\s+(?:\w+\s+){0,3}?demam|demam\s+(?:\w+\s+){0,3}?(?:mimisan|gusi\s+berdarah)/,
      advice: "Cek darah (trombosit, hematokrit), uji tourniquet; nilai tanda bahaya DBD (nyeri perut, muntah terus, perdarahan, akral dingin)." },
    { key: "KUNING", level: "hati", label: "Kuning (ikterus)",
      pattern: /(?:mata|kulit|badan|bayi|wajah|muka)\s+(?:\w+\s+)?kuning|ikterus|ikterik|(?:kencing|air\s+kencing|bak|pipis|urin)\s+(?:\w+\s+)?(?:seperti\s+)?(?:teh|coklat\s+pekat|coklat\s+tua)/,
      advice: "Pikirkan hepatitis/sumbatan empedu; cek bilirubin & SGOT/SGPT. Bayi kuning <24 jam atau sampai telapak: rujuk." },
    { key: "BERDEBAR", level: "hati", label: "Berdebar",
      pattern: /berdebar|deg[\s-]*degan|jantung\s+(?:\w+\s+)?(?:berdebar|cepat|kencang|tidak\s+teratur)|palpitasi/,
      advice: "Hitung nadi dan iramanya, cek TD; pertimbangkan EKG." },
    { key: "BB_TURUN", level: "hati", label: "Berat badan turun",
      pattern: /(?:berat\s+badan|\bbb\b)\s+(?:\w+\s+)?(?:turun|menurun|berkurang|susut)\s+(?:\w+\s+)?(?:drastis|banyak|terus|tanpa\s+sebab|\d+\s*kg)|(?:makin|tambah|semakin)\s+kurus/,
      advice: "BB turun tanpa sebab: pikirkan DM, TB, hipertiroid, keganasan." },
    { key: "LUKA_TETANUS", level: "hati", label: "Luka kotor / tusuk",
      pattern: /(?:tertusuk|kena|menginjak)\s+(?:\w+\s+)?(?:paku|seng|kawat|besi)|(?:paku|seng|besi|kawat)\s+(?:\w+\s+)?berkarat|luka\s+(?:\w+\s+)?(?:kotor|tusuk)|kena\s+tanah/,
      advice: "Nilai status imunisasi tetanus; pertimbangkan TT/ATS dan cuci luka bersih." },
    { key: "DM_LUKA", level: "hati", label: "Luka pada pasien DM",
      pattern: /luka\s+(?:\w+\s+){0,3}?(?:dm|diabetes|kencing\s+manis|gula)|(?:dm|diabetes|kencing\s+manis)\s+(?:\w+\s+){0,3}?luka|ulkus\s+diabet\w*|kaki\s+diabet\w*|luka\s+(?:\w+\s+)?(?:tidak|tak|gak)\s+(?:kunjung\s+)?sembuh/,
      advice: "Cek GDS, nilai infeksi/gangren; ulkus dalam atau berbau: rujuk." },
  ];

  // Tanda bahaya ber-`dx` = diagnosis tier 0 (mengalahkan semua keluhan & TTV).
  DIAGNOSIS_FROM_COMPLAINT.splice(
    0,
    0,
    ...RED_FLAGS.filter((f) => f.dx).map((f) => ({ key: f.dx, tier: 0, pattern: f.pattern })),
  );

  // Kata keluhan awam tambahan. `before`: disisipkan sebelum entri pertama kunci itu
  // (urutan menentukan pemenang bila tier sama). Tanpa `before` = di akhir daftar.
  const COMPLAINT_PATTERNS_V05 = [
    // napas / THT
    { key: "PPOK", tier: 1, before: "ASMA", pattern: /\bppok\b|\bcopd\b|bronkitis\s+kronis|emfisema|sesak\s+(?:\w+\s+){0,2}?(?:perokok|merokok\s+(?:lama|bertahun))/ },
    { key: "GAGAL_JANTUNG", tier: 1, before: "ASMA", pattern: /gagal\s+jantung|\bchf\b|lemah\s+jantung|sesak\s+(?:\w+\s+){0,2}?(?:saat|bila|kalau|jika|waktu)\s+(?:berbaring|tidur\s+telentang|terlentang|tiduran|jalan\s+(?:sedikit|dekat)|naik\s+tangga)|tidur\s+(?:\w+\s+){0,2}?bantal\s+(?:tinggi|banyak|\d)|terbangun\s+(?:\w+\s+){0,2}?(?:karena\s+)?sesak/ },
    { key: "ASMA", tier: 1, before: "ASMA", pattern: /bengek|mengi|ngik[\s-]*ngik|na[fp]as\s+(?:\w+\s+)?bunyi|asma\s+kambuh|sesak\s+(?:na[fp]as\s+)?kambuh|sesak\s+(?:na[fp]as\s+)?(?:kalau|saat|bila)\s+(?:dingin|debu|capek)/ },
    { key: "TB_SUSPEK", tier: 1, before: "ISPA", pattern: /\btb\b|\btbc\b|tuberkulos\w*|flek\s+(?:di\s+)?paru|batuk\s+(?:\w+\s+)?(?:sudah\s+|sejak\s+|selama\s+)?(?:lebih\s+dari\s+|>\s*)?(?:(?:1[4-9]|[2-9]\d)\s*(?:hari|hr)|(?:[2-9]|dua|tiga|empat)\s*minggu|(?:\d+|se|satu|dua|tiga)\s*bulan|sebulan)|batuk\s+(?:lama|menahun|berbulan[\s-]+bulan|berminggu[\s-]+minggu)|batuk\s+(?:tidak|tak|gak|ga|nggak)\s+(?:sembuh[\s-]+sembuh|sembuh|hilang)|keringat\s+malam|kontak\s+(?:\w+\s+)?(?:tb|tbc|pasien\s+tb)/ },
    { key: "PNEUMONIA", tier: 1, before: "ISPA", pattern: /pneumoni\w*|radang\s+paru|paru[\s-]+paru\s+basah|paru\s+basah|bronkopneumoni\w*|napas\s+cepat\s+(?:\w+\s+){0,2}?(?:demam|batuk)/ },
    { key: "BRONKITIS", tier: 1, before: "ISPA", pattern: /bronkitis|bronchitis|batuk\s+(?:\w+\s+)?dahak\s+(?:\w+\s+)?(?:kental|kuning|hijau)|dahak\s+(?:\w+\s+)?(?:kuning|hijau|kental)|riak\s+(?:kuning|hijau|kental)|dada\s+(?:\w+\s+)?grok[\s-]*grok/ },
    { key: "HFMD", tier: 1, before: "ISPA", pattern: /flu\s+singapura|\bhfmd\b|hand\s+foot|(?:ruam|bintil|lepuh|bintik|sariawan)\s+(?:\w+\s+){0,3}?(?:di\s+)?(?:telapak\s+)?tangan(?:,|\s+dan|\s+&)?\s+(?:telapak\s+)?kaki/ },
    { key: "CAMPAK", tier: 1, before: "ISPA", pattern: /(?<!(?:imunisasi|vaksin\w*|suntik)\s+)campak(?!\s+rubel)|morbili|tampek|gabagen|measles/ },
    { key: "EPISTAKSIS", tier: 1, before: "ISPA", pattern: /mimisan|epista\w*|hidung\s+(?:\w+\s+)?(?:berdarah|keluar\s+darah)|darah\s+(?:keluar\s+)?dari\s+hidung/ },
    { key: "SINUSITIS", tier: 1, before: "ISPA", pattern: /(?:nyeri|sakit)\s+(?:di\s+)?(?:pipi|dahi|sekitar\s+hidung)\s+(?:\w+\s+){0,2}?(?:pilek|ingus|menunduk)|ingus\s+(?:\w+\s+)?(?:kental|kuning|hijau|berbau)\s+(?:\w+\s+){0,3}?(?:lama|minggu)|post\s*nasal\s+drip|lendir\s+(?:turun|mengalir)\s+(?:ke\s+)?tenggorok\w*/ },
    { key: "TONSILITIS", tier: 1, before: "ISPA", pattern: /amandel\w*|tonsil\w*/ },
    { key: "FARINGITIS", tier: 1, before: "ISPA", pattern: /tenggorok\w*\s+(?:\w+\s+)?(?:merah|meradang|bengkak|seperti\s+tertusuk)|radang\s+tenggorok\w*\s+(?:\w+\s+)?(?:demam|panas)/ },
    { key: "ISPA", tier: 1, pattern: /batuk\s+(?:kering|berdahak|grok[\s-]*grok|ngikil|terus)|ingusan|meler|hidung\s+(?:\w+\s+)?(?:buntu|mampet|tersumbat|berair|meler)|selesma|salesma|pilek\s+(?:\w+\s+)?(?:terus|kambuh)|tenggorok\w*\s+(?:\w+\s+)?(?:gatal|kering|serak|tidak\s+enak|ganjal|nyeri|sakit|perih|panas)|serak\s+(?:\w+\s+)?batuk|bersin[\s-]*bersin|flu\s+(?:dan\s+)?batuk|\buhuk\b|grok[\s-]*grok|ngekel|\bwatuk\b|batuk[\s-]+batuk|\bsesek\b\s+(?:\w+\s+)?pilek/ },
    { key: "LARINGITIS", tier: 1, pattern: /laringitis|suara\s+(?:\w+\s+)?(?:serak|parau|hilang|habis|tidak\s+keluar)|\bserak\b|\bparau\b/ },
    { key: "BENDA_ASING", tier: 1, before: "OMA", pattern: /(?:kemasukan|kemasukkan|masuk)\s+(?:\w+\s+){0,3}?(?:ke\s+(?:dalam\s+)?|di\s+)?(?:lubang\s+)?(?:telinga|kuping|hidung)|(?:serangga|semut|kecoa|nyamuk|kacang|biji|manik[\s-]*manik|mainan|kapas|batu)\s+(?:\w+\s+){0,2}?(?:di|ke|dalam)\s+(?:lubang\s+)?(?:telinga|kuping|hidung)|benda\s+asing\s+(?:di\s+)?(?:telinga|kuping|hidung)/ },
    { key: "OTITIS_EKSTERNA", tier: 1, before: "OMA", pattern: /otitis\s+eksterna|(?:liang|lubang|daun)\s+telinga\s+(?:\w+\s+)?(?:sakit|nyeri|gatal|bengkak|merah)|(?:telinga|kuping)\s+(?:\w+\s+)?gatal|(?:telinga|kuping)\s+(?:\w+\s+)?(?:sakit|nyeri)\s+(?:\w+\s+)?(?:habis|setelah|karena|sesudah)\s+(?:dikorek|korek|mengorek|berenang|cotton\s+bud)|(?:habis|setelah)\s+(?:dikorek|mengorek|korek)\s+(?:telinga|kuping)/ },
    { key: "OMA", tier: 1, before: "OMA", pattern: /(?:sakit|nyeri)\s+kuping|kuping\s+(?:\w+\s+)?(?:sakit|nyeri|berair|bernanah|keluar\s+cairan|keluar\s+nanah)|telinga\s+(?:\w+\s+)?keluar\s+(?:nanah|cairan|air)|(?:anak\s+)?(?:menarik|memegang)\s+(?:\w+\s+)?telinga\s+(?:\w+\s+)?(?:rewel|menangis|nangis)/ },
    { key: "SERUMEN", tier: 1, pattern: /serumen|kotoran\s+(?:telinga|kuping)|(?:telinga|kuping)\s+(?:\w+\s+)?(?:tersumbat|buntu|mampet|penuh|budeg|budek|tuli|kurang\s+dengar)|\bbude[gk]\b|pendengaran\s+(?:\w+\s+)?(?:berkurang|menurun|terganggu|kurang)|kurang\s+(?:dengar|mendengar|jelas\s+mendengar)/ },
    { key: "TINITUS", tier: 1, pattern: /tinn?itus|(?:telinga|kuping)\s+(?:\w+\s+)?(?:berdenging|mendenging|berdengung|mendengung|berbunyi|bunyi\s+nging)|berdenging|mendenging|\bnging\b/ },
    // mata
    { key: "CEDERA_MATA", tier: 0, before: "KONJUNGTIVITIS", pattern: /mata\s+(?:\w+\s+)?(?:terkena|kena)\s+(?:bahan\s+kimia|air\s+aki|kapur|semen)/ },
    { key: "KELILIPAN", tier: 1, before: "KONJUNGTIVITIS", pattern: /kelilipan|kelilipen|kemasukan\s+(?:\w+\s+){0,2}?(?:ke\s+|di\s+)?mata|mata\s+(?:\w+\s+)?kemasukan|(?:debu|pasir|serpihan|gram|geram|serangga|kotoran|bulu\s+mata|kayu|besi)\s+(?:\w+\s+){0,2}?(?:masuk\s+(?:ke\s+)?|di\s+)mata|benda\s+asing\s+(?:di\s+)?mata|mata\s+(?:\w+\s+)?(?:mengganjal|terasa\s+ada\s+yang\s+mengganjal|seperti\s+ada\s+pasir)/ },
    { key: "PERDARAHAN_SUBKONJ", tier: 1, before: "KONJUNGTIVITIS", pattern: /(?:bercak|gumpalan|noda)\s+darah\s+(?:di\s+)?(?:putih\s+)?mata|mata\s+(?:\w+\s+)?(?:merah\s+darah|merah\s+seperti\s+darah|berdarah)|pembuluh\s+(?:darah\s+)?(?:di\s+)?mata\s+pecah|subkonjungtiva/ },
    { key: "PTERIGIUM", tier: 1, before: "KONJUNGTIVITIS", pattern: /pter[iy]gi\w*|daging\s+(?:tumbuh\s+)?(?:di\s+)?mata|selaput\s+(?:\w+\s+)?(?:di\s+)?(?:pinggir|ujung|sudut|tepi)\s+mata/ },
    { key: "KATARAK", tier: 1, before: "KONJUNGTIVITIS", pattern: /katarak|mata\s+(?:\w+\s+)?(?:berkabut|keruh|seperti\s+berasap|ada\s+putih[\s-]*putih)|selaput\s+putih\s+(?:di\s+)?(?:bola\s+|tengah\s+)?mata|(?:silau|berkabut)\s+(?:\w+\s+){0,2}?(?:malam|lampu)/ },
    { key: "MATA_KERING", tier: 1, before: "KONJUNGTIVITIS", pattern: /mata\s+(?:\w+\s+)?(?:kering|sepet|pedes|cepat\s+lelah|lelah|capek|capai)|dry\s+eye|mata\s+(?:\w+\s+)?(?:perih|pedih)\s+(?:\w+\s+){0,2}?(?:hp|komputer|laptop|layar|gadget)/ },
    { key: "KONJUNGTIVITIS", tier: 1, before: "KONJUNGTIVITIS", pattern: /mata\s+(?:\w+\s+)?(?:lengket|bengkak\s+merah|merah\s+berair|kemerahan|perih|pedih|silau)|belekan|blekan|kotoran\s+mata\s+(?:\w+\s+)?(?:banyak|kuning|hijau)|sakit\s+mata\s+(?:menular|belekan)/ },
    { key: "REFRAKSI", tier: 1, pattern: /mata\s+(?:\w+\s+)?(?:kabur|buram|burem|rabun|tidak\s+jelas|kurang\s+jelas|minus|plus|silinder|berbayang|dobel)|penglihatan\s+(?:\w+\s+)?(?:kabur|buram|berkurang|menurun|berbayang|ganda)|rabun\s+(?:jauh|dekat|senja)|(?:ganti|minta|periksa|buat)\s+kacamata|kacamata\s+(?:\w+\s+)?(?:tidak\s+cocok|baru)|presbiop\w*|miop\w*|hipermetrop\w*|astigmat\w*|(?:susah|sulit)\s+(?:membaca|baca|melihat)\s+(?:dekat|jauh|tulisan)/ },
    { key: "KALAZION", tier: 1, before: "HORDEOLUM", pattern: /kalazion|chalazion|benjolan\s+(?:\w+\s+)?keras\s+(?:\w+\s+)?(?:di\s+)?kelopak|benjolan\s+(?:di\s+)?kelopak\s+(?:\w+\s+)?(?:tidak\s+sakit|lama|berbulan)/ },
    { key: "HORDEOLUM", tier: 1, before: "HORDEOLUM", pattern: /tembel|kelopak\s+(?:mata\s+)?(?:\w+\s+)?(?:merah|nyeri|sakit|bernanah)|bintil\s+(?:di\s+)?kelopak/ },
    // saluran cerna
    { key: "KERACUNAN_MAKANAN", tier: 1, before: "GEA", pattern: /keracunan\s+(?:makanan|makan)|(?:mual|muntah|diare|mencret|sakit\s+perut|mules)\s+(?:\w+\s+){0,3}?(?:setelah|habis|sesudah)\s+(?:makan|jajan|minum\s+es|kondangan|hajatan)|makanan\s+(?:basi|kedaluwarsa|kadaluarsa)|(?:serumah|sekeluarga|bersama)\s+(?:\w+\s+){0,2}?(?:muntah|mencret|diare)/ },
    { key: "MUAL_HAMIL", tier: 1, before: "GEA", pattern: /(?:mual|muntah)\s+(?:\w+\s+){0,3}?(?:hamil|kehamilan)|(?:hamil|kehamilan)\s+(?:\w+\s+){0,4}?(?:mual|muntah)|morning\s+sickness|hiperemesis|emesis\s+gravidarum|ngidam/ },
    { key: "GEA", tier: 1, before: "GEA", pattern: /(?:bab|berak|buang\s+air\s+besar|beol|eek|pup)\s+(?:\w+\s+)?(?:cair|encer|terus|terus[\s-]+menerus|lebih\s+dari\s+\d|\d+\s*(?:x|kali))|murus|mencret[\s-]+mencret|berak[\s-]+berak|bolak[\s-]+balik\s+(?:ke\s+)?(?:wc|kamar\s+mandi|toilet|jamban)|buang\s+air\s+terus|muntaber|muntah\s+(?:dan|\+)\s+(?:mencret|diare|berak)/ },
    { key: "GERD", tier: 1, before: "DISPEPSIA", pattern: /\bgerd\b|refluks|reflux|asam\s+lambung\s+(?:\w+\s+)?(?:naik|tinggi|kambuh)|dada\s+(?:\w+\s+)?(?:terasa\s+)?(?:panas|terbakar|perih)|panas\s+(?:di\s+)?(?:dada|ulu\s+hati\s+sampai\s+dada)|(?:mulut|tenggorok\w*|lidah)\s+(?:\w+\s+)?(?:terasa\s+)?(?:asam|pahit)|(?:sering\s+)?sendawa\s+(?:asam|terus)|heartburn|nyesek\s+(?:ke\s+|di\s+)?dada\s+(?:\w+\s+){0,2}?(?:setelah|habis)\s+makan/ },
    { key: "DISPEPSIA", tier: 1, before: "DISPEPSIA", pattern: /perut\s+(?:\w+\s+)?(?:begah|penuh|kembung|sebah|panas|perih|tidak\s+enak|kaya\s+ada\s+angin)|cepat\s+kenyang|sendawa|serdawa|(?:magh|mag|maag)\s+(?:\w+\s+)?(?:kambuh|kumat)|lambung\s+(?:\w+\s+)?(?:sakit|perih|nyeri|kumat)|banyak\s+angin|perut\s+(?:\w+\s+)?bunyi|ulu\s+hati/ },
    { key: "FISURA_ANI", tier: 1, before: "HEMOROID", pattern: /fisura|fissura|fissure|(?:anus|dubur|pantat|lubang\s+pantat)\s+(?:\w+\s+)?(?:perih|sobek|robek|luka|lecet)|perih\s+(?:saat|waktu|ketika|kalau)\s+(?:bab|berak|beol)/ },
    { key: "HEMOROID", tier: 1, before: "HEMOROID", pattern: /ambeien|ambeyen|wasir|(?:bab|berak|beol)\s+(?:\w+\s+)?(?:darah\s+segar|menetes\s+darah)|benjolan\s+(?:\w+\s+)?(?:keluar\s+)?(?:dari\s+)?(?:anus|dubur|pantat)|(?:anus|dubur)\s+(?:\w+\s+)?(?:benjol\w*|bengkak|keluar\s+daging)/ },
    { key: "KONSTIPASI", tier: 1, before: "KONSTIPASI", pattern: /(?:susah|sulit|tidak\s+lancar|jarang|belum)\s+(?:bab|berak|beol|buang\s+air\s+besar|pup|eek)|(?:bab|berak|beol|feses|kotoran)\s+(?:\w+\s+)?(?:keras|seperti\s+kotoran\s+kambing|mampet)|(?:tidak|belum)\s+(?:bab|berak|beol)\s+(?:sejak|selama|\d+|beberapa)|sembelit|mengejan\s+(?:saat|waktu|kalau)\s+(?:bab|berak)/ },
    { key: "UROLITIASIS", tier: 1, before: "NYERI_PERUT", pattern: /batu\s+(?:ginjal|saluran\s+kemih|kencing|ureter|kandung\s+kemih|buli)|kencing\s+batu|urolit\w*|nefrolit\w*|ureterolit\w*|kolik\s+(?:ginjal|renal|ureter)|(?:nyeri|sakit)\s+pinggang\s+(?:\w+\s+){0,3}?menjalar\s+(?:ke\s+)?(?:perut|selangkangan|kemaluan|depan|bawah\s+perut)|(?:kencing|bak|pipis|urin|air\s+kencing)\s+(?:\w+\s+)?(?:berpasir|berdarah|merah|seperti\s+air\s+cucian\s+daging|keluar\s+batu|keluar\s+pasir)|hematuri\w*/ },
    { key: "NYERI_PERUT", tier: 1, before: "NYERI_PERUT", pattern: /mules|mulas|perut\s+(?:\w+\s+)?(?:kram|keram|kaku|mules|mulas|sakit|nyeri|perih\s+melilit)|(?:nyeri|sakit)\s+(?:di\s+)?perut\s+(?:\w+\s+)?(?:bawah|kiri|kanan\s+atas|tengah|atas)|(?:nyeri|sakit)\s+(?:di\s+)?(?:sekitar\s+)?pusar/ },
    { key: "HERNIA", tier: 1, pattern: /hernia|turun\s+berok|\bberok\b|\bburut\b|(?:benjolan|bengkak)\s+(?:\w+\s+)?(?:di\s+)?(?:selangkangan|lipat\s+paha|lipatan\s+paha|kantong\s+(?:buah\s+)?zakar|buah\s+zakar|skrotum)|(?:benjolan|bengkak)\s+(?:\w+\s+)?(?:di\s+)?pusar|pusar\s+(?:\w+\s+)?(?:bodong|menonjol)|benjolan\s+(?:\w+\s+)?(?:keluar\s+masuk|hilang\s+timbul)/ },
    { key: "HEPATITIS", tier: 1, pattern: /hepatitis|sakit\s+kuning|penyakit\s+kuning|liver\s+(?:\w+\s+)?(?:bengkak|naik|tinggi)|sgot\s+(?:\w+\s+)?(?:tinggi|naik)|sgpt\s+(?:\w+\s+)?(?:tinggi|naik)|(?:mata|kulit|badan|wajah|muka)\s+(?:\w+\s+)?kuning|ikterus|ikterik|(?:kencing|bak|pipis|urin)\s+(?:\w+\s+)?(?:seperti\s+)?(?:teh|coklat\s+pekat)/ },
    { key: "IKTERUS_BAYI", tier: 1, before: "HEPATITIS", pattern: /bayi\s+(?:\w+\s+)?kuning|kuning\s+(?:pada\s+)?bayi|ikterus\s+neonat\w*|neonatal\s+jaundice/ },
    { key: "HELMINTHIASIS", tier: 1, before: "HELMINTHIASIS", pattern: /cacingan|kremian|(?:gatal|garuk)\s+(?:\w+\s+)?(?:di\s+)?(?:anus|dubur|pantat|lubang\s+pantat)|(?:keluar|ada)\s+cacing|cacing\s+(?:keluar|di\s+(?:bab|berak|feses))/ },
    { key: "TIFOID", tier: 1, before: "TIFOID", pattern: /gejala\s+tipes|tipus|thypus|typus|widal\s+(?:\w+\s+)?(?:positif|\+)/ },
    { key: "DISENTRI", tier: 1, before: "DISENTRI", pattern: /(?:bab|berak|beol|feses)\s+(?:\w+\s+)?(?:berlendir|lendir|bercampur\s+darah|berdarah\s+lendir|seperti\s+ingus)|(?:mencret|diare)\s+(?:\w+\s+)?(?:lendir|darah)/ },
    // mulut / gigi
    { key: "KANDIDIASIS_ORAL", tier: 1, before: "STOMATITIS", pattern: /(?:lidah|mulut|langit[\s-]+langit|pipi\s+dalam)\s+(?:\w+\s+)?(?:putih[\s-]*putih|berjamur|bercak\s+putih|ada\s+bercak\s+putih|ada\s+putih[\s-]*putih)|jamur\s+(?:di\s+)?(?:mulut|lidah)|oral\s+thrush|\bthrush\b|sariawan\s+putih[\s-]*putih/ },
    { key: "HFMD", tier: 1, before: "STOMATITIS", pattern: /sariawan\s+(?:\w+\s+){0,3}?(?:bintil|ruam|lepuh)\s+(?:\w+\s+){0,2}?(?:tangan|kaki)/ },
    { key: "STOMATITIS", tier: 1, before: "STOMATITIS", pattern: /seriawan|panas\s+dalam|lidah\s+(?:\w+\s+)?(?:luka|perih|lecet)|(?:mulut|bibir\s+dalam|pipi\s+dalam|gusi)\s+(?:\w+\s+)?(?:luka|perih|lecet)|luka\s+(?:di\s+)?(?:dalam\s+)?mulut/ },
    { key: "TUMBUH_GIGI", tier: 1, before: "PULPITIS", pattern: /tumbuh\s+gigi|gigi\s+(?:\w+\s+)?(?:tumbuh|bungsu)|geraham\s+(?:bungsu|belakang)\s+(?:\w+\s+)?(?:sakit|nyeri|tumbuh|bengkak)|teething|impaksi/ },
    { key: "GINGIVITIS", tier: 1, before: "PULPITIS", pattern: /gingivitis|radang\s+gusi|gusi\s+(?:\w+\s+)?(?:berdarah|turun|merah|gampang\s+berdarah)|karang\s+gigi/ },
    { key: "PULPITIS", tier: 1, before: "PULPITIS", pattern: /gigi\s+(?:\w+\s+)?(?:bolong|linu|cenat[\s-]*cenut|nyut[\s-]*nyutan|patah|keropos|sensitif)|geraham\s+(?:\w+\s+)?(?:sakit|nyeri|bolong|ngilu)|sakit\s+geraham|(?:pipi|gusi)\s+(?:\w+\s+)?bengkak\s+(?:\w+\s+){0,2}?gigi|gigi\s+(?:\w+\s+)?(?:sakit|nyeri)/ },
    { key: "HALITOSIS", tier: 1, pattern: /bau\s+mulut|mulut\s+(?:\w+\s+)?bau|na[fp]as\s+(?:\w+\s+)?bau|halitos\w*/ },
    { key: "PAROTITIS", tier: 1, pattern: /gondong\w*|parotit\w*|mumps|(?:pipi|rahang|bawah\s+telinga|depan\s+telinga)\s+(?:\w+\s+)?bengkak|bengkak\s+(?:di\s+)?(?:pipi|bawah\s+telinga|depan\s+telinga|rahang)/ },
    { key: "STRUMA", tier: 1, pattern: /\bgondok\b|struma|goiter|tiroid|thyroid|benjol\w*\s+(?:\w+\s+)?(?:di\s+)?leher|leher\s+(?:\w+\s+)?(?:benjol\w*|membesar|bengkak)|(?:pembesaran|bengkak)\s+kelenjar\s+(?:getah\s+bening|leher)|kelenjar\s+(?:\w+\s+)?(?:bengkak|membesar)/ },
    { key: "CEGUKAN", tier: 1, pattern: /cegukan|sesenggukan|singultus|hiccup/ },
    // kemih / kelamin / kebidanan
    { key: "URETRITIS", tier: 1, before: "ISK", pattern: /kencing\s+(?:\w+\s+)?nanah|(?:keluar|ada)\s+nanah\s+(?:\w+\s+)?(?:dari|di)\s+(?:kemaluan|penis|alat\s+kelamin|saluran\s+kencing)|gonore\w*|kencing\s+nanah|raja\s+singa|sifilis|syphilis|\bims\b|penyakit\s+kelamin|(?:luka|lecet|kutil|bintil)\s+(?:\w+\s+)?(?:di\s+)?(?:kemaluan|alat\s+kelamin|penis|kelamin)/ },
    { key: "DM", tier: 1, before: "ISK", pattern: /(?:sering|banyak)\s+(?:haus|minum)\s+(?:\w+\s+){0,3}?(?:sering|banyak)\s+(?:kencing|bak|pipis)|(?:sering|banyak)\s+(?:kencing|bak|pipis)\s+(?:\w+\s+){0,3}?(?:sering|banyak)\s+(?:haus|minum|makan|lapar)|poliuri\w*|polidipsi\w*|polifagi\w*/ },
    { key: "ISK", tier: 1, before: "ISK", pattern: /anyang[\s-]*anyangan|beser|(?:kencing|bak|pipis)\s+(?:\w+\s+)?(?:sedikit[\s-]+sedikit|sering|terus|anyang|bau\s+menyengat|keruh)|sering\s+(?:kencing|bak|pipis)(?!\s+(?:di\s+)?malam)|(?:nyeri|sakit)\s+(?:di\s+)?(?:perut\s+bawah|bawah\s+perut)\s+(?:\w+\s+){0,2}?(?:kencing|bak|pipis)/ },
    { key: "BPH", tier: 1, pattern: /prostat\w*|\bbph\b|(?:kencing|bak|pipis)\s+(?:\w+\s+)?(?:tidak\s+(?:tuntas|lampias|lancar|puas)|kurang\s+lampias|menetes|netes|lemah|mengejan|ngeden|harus\s+mengejan|tersendat|putus[\s-]+putus)|(?:pancaran|pancuran)\s+(?:kencing\s+)?(?:\w+\s+)?(?:lemah|kecil|melemah)|sering\s+(?:kencing|bak|pipis)\s+(?:di\s+)?malam|terbangun\s+(?:\w+\s+){0,2}?(?:untuk\s+)?(?:kencing|bak|pipis)|nokturia/ },
    { key: "FLUOR_ALBUS", tier: 1, before: "TINEA", pattern: /keputihan|fluor\s+albus|leukore\w*|(?:vagina|miss\s*v|kewanitaan|organ\s+intim\s+wanita)\s+(?:\w+\s+)?(?:gatal|berbau|bau|perih|keluar\s+cairan|basah)|gatal\s+(?:di\s+)?(?:vagina|miss\s*v|kewanitaan)|vaginitis|vaginosis|kandidiasis\s+vagina/ },
    { key: "MENORAGIA", tier: 1, before: "DISMENORE", pattern: /(?:haid|mens\w*|datang\s+bulan)\s+(?:\w+\s+)?(?:banyak\s+sekali|sangat\s+banyak|banyak|deras|lama|lebih\s+dari\s+(?:7|seminggu)|tidak\s+berhenti[\s-]*berhenti|tidak\s+berhenti|menggumpal|bergumpal)|menoragi\w*|metroragi\w*|perdarahan\s+(?:\w+\s+)?(?:dari\s+)?(?:vagina|kemaluan)/ },
    { key: "GANGGUAN_HAID", tier: 1, before: "DISMENORE", pattern: /(?:haid|mens\w*|datang\s+bulan)\s+(?:\w+\s+)?(?:tidak\s+teratur|tidak\s+lancar|berantakan|kacau|jarang|tidak\s+keluar|telat|terlambat|maju|mundur|2\s*(?:x|kali)\s+sebulan|dua\s+kali\s+sebulan)|(?:telat|terlambat|belum|tidak)\s+(?:haid|mens\w*|datang\s+bulan)\s+(?:\w+\s+)?(?:\d+|sejak|selama|beberapa|sudah)|amenore\w*|oligomenore\w*|flek\s+(?:\w+\s+)?(?:di\s+luar|di\s+antara|sebelum)\s+(?:jadwal\s+)?haid|\bpcos\b|polikistik/ },
    { key: "DISMENORE", tier: 1, before: "DISMENORE", pattern: /kram\s+(?:\w+\s+)?(?:haid|mens\w*|datang\s+bulan)|(?:nyeri|sakit)\s+(?:\w+\s+)?(?:saat\s+|waktu\s+|ketika\s+)?datang\s+bulan|(?:perut|pinggang)\s+(?:\w+\s+)?(?:sakit|nyeri|mules|mulas|kram)\s+(?:\w+\s+)?(?:saat|waktu|ketika|kalau|tiap)\s+(?:haid|mens\w*|datang\s+bulan)|(?:haid|mens\w*)\s+(?:hari\s+(?:pertama|ke[\s-]*\d)\s+)?(?:\w+\s+)?(?:mules|mulas|kram)/ },
    { key: "BENJOLAN_PAYUDARA", tier: 1, pattern: /benjol\w*\s+(?:\w+\s+)?(?:di\s+)?(?:payudara|dada\s+(?:kiri|kanan)\s+wanita|buah\s+dada|tetek|susu)|(?:payudara|buah\s+dada|tetek)\s+(?:\w+\s+)?(?:benjol\w*|ada\s+benjolan)|tumor\s+payudara|kanker\s+payudara/ },
    { key: "MASTITIS", tier: 1, pattern: /mastitis|(?:payudara|buah\s+dada|tetek|susu)\s+(?:\w+\s+)?(?:bengkak|merah|nyeri|sakit|panas|keras|bernanah)|(?:nyeri|sakit)\s+(?:di\s+)?(?:payudara|buah\s+dada|tetek)|puting\s+(?:\w+\s+)?(?:lecet|luka|nyeri|sakit|pecah)|asi\s+(?:\w+\s+)?(?:bengkak|tersumbat|mampet|bendungan)|bendungan\s+asi/ },
    { key: "KB", tier: 1, pattern: /\bkb\b|kontrasepsi|keluarga\s+berencana|(?:suntik|pil|susuk|implan|implant|iud|spiral|kondom)\s+(?:\w+\s+)?kb|(?:pasang|lepas|bongkar|cabut)\s+(?:\w+\s+)?(?:iud|spiral|implan|implant|susuk|kb)|\bakdr\b|\bakbk\b|suntik\s+(?:1|3|satu|tiga)\s+bulan/ },
    { key: "ANC", tier: 2, pattern: /(?:periksa|kontrol|cek)\s+(?:\w+\s+)?(?:hamil|kehamilan|kandungan)|\banc\b|antenatal|ibu\s+hamil|\bbumil\b|hamil\s+(?:\d+|muda|tua|anak\s+ke)|kehamilan\s+(?:\d+|ke[\s-]*\d|trimester)|\bg\d+\s*p\d+|usia\s+kehamilan|(?:test\s*pack|tespek|tes\s+kehamilan)\s+(?:\w+\s+)?(?:positif|\+)/ },
    { key: "SUNAT", tier: 1, pattern: /sunat|khitan|sirkumsisi|circumcision|supit/ },
    // otot / tulang / saraf
    { key: "HNP", tier: 1, before: "LBP", pattern: /ischialgia|iskialgia|sciatica|siatika|skiatika|\bhnp\b|saraf\s+(?:\w+\s+)?(?:kejepit|terjepit|kejepet|jepit)|syaraf\s+(?:\w+\s+)?(?:kejepit|terjepit|jepit)|(?:nyeri|sakit|kesemutan|pegal|kebas)\s+(?:\w+\s+){0,3}?menjalar\s+(?:ke\s+|sampai\s+(?:ke\s+)?)?(?:kaki|tungkai|paha|betis|bokong|pantat|telapak)|pinggang\s+(?:\w+\s+){0,3}?menjalar\s+(?:ke\s+|sampai\s+(?:ke\s+)?)?(?:kaki|tungkai|paha|betis|bokong|pantat)/ },
    { key: "LBP", tier: 1, before: "LBP", pattern: /boyok|cangkeng|pinggang\s+(?:\w+\s+)?(?:sakit|nyeri|pegal|pegel|linu|kaku|encok|kencang|panas|ngilu)|punggung\s+(?:\w+\s+)?(?:sakit|nyeri|pegal|pegel|kaku|ngilu|panas)|(?:sakit|nyeri|pegal|pegel)\s+(?:di\s+)?(?:punggung|pinggang)\s+(?:bawah|atas)|tulang\s+(?:belakang|ekor)\s+(?:\w+\s+)?(?:sakit|nyeri)|kecetit\s+(?:di\s+)?pinggang|salah\s+angkat/ },
    { key: "NYERI_LEHER", tier: 1, pattern: /cervicalgia|servikalgia|salah\s+bantal|tengeng|tengleng|(?:nyeri|sakit)\s+(?:di\s+)?leher|leher\s+(?:\w+\s+)?(?:sakit|nyeri|kaku|tidak\s+bisa\s+(?:menoleh|digerakkan))/ },
    { key: "NYERI_LEHER", tier: 3, pattern: /(?:pegal|pegel|kaku|kencang|tegang|berat)\s+(?:di\s+)?(?:leher|tengkuk|pundak)|(?:leher|tengkuk|pundak)\s+(?:\w+\s+)?(?:pegal|pegel|kencang|tegang|berat|kenceng)/ },
    { key: "NYERI_BAHU", tier: 1, pattern: /frozen\s+shoulder|(?:nyeri|sakit|pegal|kaku|ngilu|linu)\s+(?:di\s+)?bahu|bahu\s+(?:\w+\s+)?(?:sakit|nyeri|kaku|ngilu|pegal|linu)|lengan\s+(?:\w+\s+)?(?:tidak\s+bisa|susah|sulit)\s+(?:diangkat|diangkat\s+ke\s+atas|digerakkan\s+ke\s+atas)/ },
    { key: "CHIKUNGUNYA", tier: 1, pattern: /chikungunya|cikungunya|chikun\w*|flu\s+tulang|demam\s+(?:\w+\s+){0,2}?(?:dan|dengan|disertai|\+)\s+(?:nyeri|sakit|ngilu|linu)\s+(?:\w+\s+)?(?:sendi|tulang)|(?:nyeri|sakit|ngilu|linu)\s+(?:\w+\s+)?sendi\s+(?:\w+\s+){0,2}?(?:dan|dengan|disertai|\+)\s+demam/ },
    { key: "GOUT", tier: 1, before: "GOUT", pattern: /asam\s+urat\s+(?:\w+\s+)?(?:kumat|kambuh)|(?:jempol|ibu\s+jari)\s+kaki\s+(?:\w+\s+)?(?:bengkak|nyeri|sakit|merah|panas)|tofus|tophus/ },
    { key: "OA_GENU", tier: 1, before: "OA_GENU", pattern: /dengkul\s+(?:\w+\s+)?(?:sakit|nyeri|linu|ngilu|kaku|bengkak|bunyi)|(?:sakit|nyeri|linu|ngilu)\s+(?:di\s+)?dengkul|lutut\s+(?:\w+\s+)?(?:bunyi|krek|kretek|goyang|lemas)|(?:susah|sulit)\s+(?:jongkok|naik\s+tangga|berdiri\s+dari\s+duduk)/ },
    { key: "ARTRALGIA", tier: 1, pattern: /artralgia|arthralgia|(?:nyeri|sakit|ngilu|linu|kaku)\s+(?:\w+\s+)?sendi|sendi\s+(?:\w+\s+)?(?:sakit|nyeri|ngilu|linu|kaku|bengkak)|rematik|reumati\w*|rheumat\w*|encok\s+sendi|(?:pergelangan(?:\s+tangan|\s+kaki)?|jari[\s-]+jari(?:\s+tangan)?|siku|engkel|mata\s+kaki|pinggul)\s+(?:\w+\s+)?(?:sakit|nyeri|bengkak|kaku|ngilu|linu)|kaku\s+(?:\w+\s+)?(?:pagi|bangun\s+tidur)/ },
    { key: "SPRAIN", tier: 1, pattern: /keseleo|terkilir|kekilir|kecetit|keceklik|kesleo|terpelintir|salah\s+urat|sprain|(?:kaki|tangan|pergelangan|engkel)\s+(?:\w+\s+)?(?:keseleo|terkilir|terpelintir|kecetit)/ },
    { key: "KONTUSIO", tier: 1, pattern: /memar|lebam|biru[\s-]+biru|kebentur|terbentur|terantuk|kejedot|terjatuh|\bjatuh\s+(?:dari|di|saat|waktu|ketika|terpeleset)|terpeleset|kepeleset|kontusi\w*|(?:benjol|bengkak)\s+(?:karena|habis|setelah)\s+(?:jatuh|terbentur|kebentur)|kecelakaan|tabrakan|keserempet|serempetan/ },
    { key: "PERAWATAN_LUKA", tier: 1, before: "ABSES", pattern: /(?:kontrol|rawat|ganti\s+perban|ganti\s+balutan|perawatan)\s+(?:\w+\s+)?(?:luka|jahitan|perban)|(?:lepas|buka|aff|angkat)\s+(?:\w+\s+)?(?:jahitan|hecting|hecting|hechting|benang)|aff\s+hec?h?ting/ },
    { key: "ULKUS_DM", tier: 1, before: "ABSES", pattern: /luka\s+(?:\w+\s+){0,3}?(?:dm|diabetes|kencing\s+manis|gula)|(?:dm|diabetes|kencing\s+manis)\s+(?:\w+\s+){0,3}?luka|ulkus\s+diabet\w*|kaki\s+diabet\w*|gangren\w*|luka\s+(?:\w+\s+)?(?:tidak|tak|gak)\s+(?:kunjung\s+)?sembuh[\s-]*sembuh|luka\s+(?:\w+\s+)?(?:tidak|tak|gak)\s+(?:kunjung\s+)?sembuh/ },
    { key: "VULNUS", tier: 1, before: "DERMATITIS", pattern: /luka\s+(?:\w+\s+)?(?:robek|sobek|terbuka|gores|goresan|iris|irisan|tusuk|bacok|potong|menganga|jahit)|tergores|teriris|tersayat|tertusuk|terpotong|kena\s+(?:pisau|paku|kaca|seng|beling|parang|golok|cutter|gunting|silet)|vulnus|\blecet\b|babras|ekskoriasi/ },
    { key: "COMBUSTIO", tier: 1, before: "ABSES", pattern: /luka\s+bakar|combust\w*|kombust\w*|tersiram\s+(?:\w+\s+)?(?:air|minyak|kuah|kopi|teh)\s+(?:\w+\s+)?(?:panas|mendidih)|kesiram\s+(?:\w+\s+)?(?:air|minyak|kuah)|kena\s+(?:(?:air|minyak|kuah)\s+(?:panas|mendidih)|knalpot|setrika|api)|(?:kulit|tangan|kaki)\s+(?:\w+\s+)?terbakar|melepuh\s+(?:\w+\s+)?(?:karena|kena|habis|setelah)/ },
    { key: "IMPETIGO", tier: 1, before: "ABSES", pattern: /impetigo|koreng|keropeng\s+(?:\w+\s+)?(?:kuning|madu|basah)|luka\s+(?:\w+\s+)?(?:berkeropeng|keropeng)|lepuh\s+(?:\w+\s+)?(?:berisi\s+)?nanah|bintil\s+(?:\w+\s+)?(?:berisi\s+)?nanah|(?:bisul|bintil)\s+kecil[\s-]+kecil|borok|kudis\s+bernanah/ },
    { key: "SELULITIS", tier: 1, before: "ABSES", pattern: /selulitis|cellulitis|erisipelas|(?:kaki|tungkai|tangan|lengan|betis|wajah|punggung\s+kaki)\s+(?:\w+\s+){0,2}?(?:merah|kemerahan)\s+(?:\w+\s+){0,2}?(?:bengkak|panas|nyeri|meluas)|(?:bengkak|kemerahan)\s+(?:\w+\s+)?(?:panas\s+dan\s+)?(?:meluas|menjalar)/ },
    { key: "PARONIKIA", tier: 1, before: "ABSES", pattern: /cantengan|paronik\w*|kuku\s+(?:\w+\s+)?(?:bengkak|bernanah|masuk\s+(?:ke\s+)?daging|tumbuh\s+ke\s+dalam|meradang|nyeri)|(?:sekitar|pinggir|samping)\s+kuku\s+(?:\w+\s+)?(?:bengkak|merah|bernanah|nyeri)|ingrown/ },
    { key: "AKNE", tier: 1, before: "ABSES", pattern: /jerawat\w*|\bakne\b|\bacne\b|komedo|beruntusan|bruntusan/ },
    { key: "GIGITAN_SERANGGA", tier: 1, before: "URTIKARIA", pattern: /(?:digigit|gigitan|disengat|sengatan|dicokot|kena|kesengat|disentuh)\s+(?:\w+\s+)?(?:serangga|semut|nyamuk|tawon|lebah|kalajengking|ulat|kelabang|lipan|tomcat|laba[\s-]*laba|kutu\s+busuk|tungau)|ulat\s+bulu|tomcat|kesengat/ },
    { key: "ALERGI_OBAT", tier: 1, before: "URTIKARIA", pattern: /(?:gatal|bentol|ruam|merah|bintik|bengkak)\s+(?:\w+\s+){0,3}?(?:setelah|habis|sesudah)\s+(?:minum|makan|disuntik|diberi|konsumsi|pakai)\s+obat|erupsi\s+obat|reaksi\s+(?:alergi\s+)?obat|alergi\s+(?:\w+\s+)?obat\s+(?:\w+\s+)?(?:kambuh|muncul|timbul)/ },
    { key: "URTIKARIA", tier: 1, before: "DERMATITIS", pattern: /bentol[\s-]*bentol|duduran|kulit\s+(?:\w+\s+)?(?:bentol|menonjol\s+merah)|alergi\s+(?:\w+\s+)?(?:makanan|udang|seafood|telur|ikan|kacang|ayam|dingin)|gatal\s+(?:\w+\s+){0,3}?(?:setelah|habis|sesudah)\s+makan|kaligata|bidur/ },
    { key: "SKABIES", tier: 1, before: "TINEA", pattern: /skabies|scabies|kudis|gudik|gudig|budug|gatal\s+(?:\w+\s+){0,2}?(?:malam|terutama\s+malam|kalau\s+malam|saat\s+malam|di\s+malam\s+hari)|gatal\s+(?:\w+\s+)?(?:di\s+)?sela[\s-]+(?:sela\s+)?jari\s+tangan|(?:satu\s+)?(?:keluarga|serumah|adik|kakak|teman\s+(?:asrama|pondok|kamar)|santri)\s+(?:\w+\s+){0,3}?(?:juga\s+)?gatal/ },
    { key: "PEDIKULOSIS", tier: 1, before: "TINEA", pattern: /kutu\s+(?:rambut|kepala)|pedikulos\w*|\bkutuan\b|telur\s+kutu|\bkutu\b(?!\s+(?:air|busuk))|kepala\s+(?:\w+\s+)?gatal\s+(?:\w+\s+){0,2}?kutu/ },
    { key: "TINEA", tier: 1, before: "TINEA", pattern: /gatal\s+(?:\w+\s+)?melingkar|(?:bercak|ruam)\s+(?:\w+\s+)?(?:melingkar|bulat|cincin)|gatal\s+(?:\w+\s+)?(?:di\s+)?(?:selangkangan|lipat\s+paha|lipatan|ketiak|bokong|pantat|sela\s+jari\s+kaki)|(?:sela|celah)\s+(?:\w+\s+)?jari\s+kaki\s+(?:\w+\s+)?(?:gatal|lecet|putih|mengelupas)|kuku\s+(?:\w+\s+)?(?:rusak|tebal|kuning|rapuh|berjamur)|jamuran|tinea|ringworm|eksim\s+basah\s+selangkangan/ },
    { key: "PANU", tier: 1, before: "PANU", pattern: /bercak\s+(?:\w+\s+)?(?:putih|coklat)\s+(?:\w+\s+){0,2}?(?:bersisik|halus|gatal\s+saat\s+berkeringat)|kulit\s+(?:\w+\s+)?belang\s+(?:putih|putih[\s-]*putih)|panuan|kadas\s+putih/ },
    { key: "SEBOROIK", tier: 1, before: "DERMATITIS", pattern: /ketombe|seboroi?k|kulit\s+kepala\s+(?:\w+\s+)?(?:gatal|bersisik|berminyak|mengelupas|merah)|kepala\s+(?:\w+\s+)?gatal(?!\s+(?:\w+\s+){0,2}?kutu)/ },
    { key: "RUAM_POPOK", tier: 1, before: "DERMATITIS", pattern: /ruam\s+popok|iritasi\s+popok|(?:pantat|bokong|selangkangan)\s+(?:bayi\s+|anak\s+)?(?:\w+\s+)?(?:merah|lecet|iritasi|ruam)\s+(?:\w+\s+){0,2}?(?:popok|pampers|diapers?)|diaper\s+rash|kena\s+(?:popok|pampers)|(?:popok|pampers)\s+(?:\w+\s+){0,2}?(?:merah|lecet|ruam)/ },
    { key: "PSORIASIS", tier: 1, before: "DERMATITIS", pattern: /psoria\w*|kulit\s+(?:\w+\s+)?bersisik\s+(?:\w+\s+)?(?:tebal|perak|putih|seperti\s+lilin)|bercak\s+merah\s+bersisik\s+tebal/ },
    { key: "ZOSTER", tier: 1, before: "ZOSTER", pattern: /cacar\s+(?:ular|api)|dompo|dompu|(?:lepuh|bintil)\s+(?:\w+\s+){0,3}?(?:berkelompok|bergerombol|sebaris|memanjang|melingkar\s+(?:di\s+)?pinggang)/ },
    { key: "VARICELLA", tier: 1, before: "VARICELLA", pattern: /cacar\s+air|(?:lepuh|bintil|bintik)\s+(?:\w+\s+){0,2}?berair\s+(?:\w+\s+){0,2}?(?:seluruh|sekujur|menyebar|di\s+badan)|(?:bintil|lepuh)\s+(?:\w+\s+)?(?:menyebar|di\s+seluruh\s+badan)/ },
    { key: "MILIARIA", tier: 1, before: "MILIARIA", pattern: /keringet\s+buntet|biang\s+keringet|(?:bintik|bintil|ruam)\s+(?:\w+\s+)?(?:kecil[\s-]*kecil\s+)?(?:gatal\s+)?(?:\w+\s+)?(?:di\s+)?(?:leher|dahi|punggung|dada)\s+(?:\w+\s+){0,2}?(?:keringat|kepanasan|gerah)|kepanasan\s+(?:\w+\s+){0,2}?(?:bintik|ruam)/ },
    { key: "HERPES_LABIALIS", tier: 1, before: "HERPES_LABIALIS", pattern: /(?:lepuh|bintil|luka)\s+(?:\w+\s+)?(?:di\s+)?(?:sudut\s+)?bibir|bibir\s+(?:\w+\s+)?(?:bintil|lepuh|luka\s+berair)|demam\s+bibir/ },
    { key: "KUTIL", tier: 1, before: "KONJUNGTIVITIS", pattern: /kutil|veruk\w*|verruc\w*|mata\s+ikan|kapalan|kalus/ },
    { key: "ALOPESIA", tier: 1, pattern: /rambut\s+(?:\w+\s+)?(?:rontok|botak|menipis)|kerontokan|kebotakan|botak\s+(?:\w+\s+)?(?:bulat|pitak)|pitak|alopesia|alopecia/ },
    { key: "DERMATITIS", tier: 1, before: "DERMATITIS", pattern: /kulit\s+(?:\w+\s+)?(?:merah|kemerahan|kering|bersisik|mengelupas|pecah[\s-]*pecah|iritasi|melepuh|perih|gatal)|iritasi\s+kulit|alergi\s+kulit|gatal[\s-]+gatal|garuk[\s-]+garuk|eksim|eczema|(?:kena|alergi)\s+(?:\w+\s+)?(?:sabun|deterjen|detergen|kosmetik|cat\s+rambut|semen|perhiasan|imitasi|jam\s+tangan)|bintik[\s-]*bintik\s+(?:\w+\s+)?gatal|ruam[\s-]*ruam/ },
    // umum / tropis / anak / jiwa
    { key: "DENGUE", tier: 1, pattern: /\bdbd\b|\bdhf\b|demam\s+berdarah|dengue|bintik[\s-]+(?:bintik\s+)?merah[^.;\n]{0,30}?(?:demam|panas)|(?:demam|panas)[^.;\n]{0,30}?bintik[\s-]+(?:bintik\s+)?merah|petek\w*|ptek\w*|trombosit\s+(?:\w+\s+)?(?:turun|rendah|menurun)|\bns1\b\s+(?:positif|\+)/ },
    { key: "MALARIA", tier: 1, pattern: /malaria|demam\s+(?:\w+\s+)?menggigil\s+(?:\w+\s+)?(?:berkala|tiap|setiap|hilang\s+timbul|selang\s+sehari)|(?:pulang|baru|habis|kembali)\s+(?:\w+\s+){0,2}?dari\s+(?:papua|ntt|maluku|daerah\s+endemis|lampung\s+selatan|kalimantan\s+pedalaman)/ },
    { key: "LEPTOSPIROSIS", tier: 1, pattern: /leptospir\w*|kencing\s+tikus|(?:demam|nyeri\s+betis)\s+(?:\w+\s+){0,3}?(?:setelah|habis|sesudah)\s+(?:banjir|kebanjiran|ke\s+sawah|membersihkan\s+(?:got|selokan|gorong))|nyeri\s+betis\s+(?:hebat|sekali)/ },
    { key: "KUSTA", tier: 1, pattern: /kusta|lepra|morbus\s+hansen|bercak\s+(?:\w+\s+){0,2}?(?:mati\s+rasa|baal|kebas|tidak\s+terasa|tidak\s+gatal\s+dan\s+tidak\s+sakit)/ },
    { key: "CTS", tier: 1, pattern: /carpal|\bcts\b|(?:jari[\s-]*(?:jari)?(?:\s+tangan)?|telapak\s+tangan|pergelangan\s+tangan)\s+(?:\w+\s+)?(?:kesemutan|kebas|baal|mati\s+rasa|semutan)|(?:kesemutan|kebas|baal|semutan)\s+(?:\w+\s+)?(?:di\s+)?(?:jari|telapak)\s+tangan/ },
    { key: "PARESTESIA", tier: 2, before: "PARESTESIA", pattern: /gringgingen|semutan|(?:tangan|kaki)\s+(?:\w+\s+)?(?:kebas|baal|kesemutan|tebal|seperti\s+tertusuk[\s-]*tusuk|panas\s+terbakar)|neuropat\w*/ },
    { key: "TRIGGER_FINGER", tier: 1, pattern: /trigger\s+finger|jari\s+(?:\w+\s+)?(?:terkunci|macet|nyangkut|kaku\s+saat\s+ditekuk|bunyi\s+klik|susah\s+diluruskan)/ },
    { key: "PLANTAR_FASCIITIS", tier: 1, pattern: /(?:nyeri|sakit|ngilu)\s+(?:di\s+)?(?:tumit|telapak\s+kaki)|tumit\s+(?:\w+\s+)?(?:sakit|nyeri|ngilu)|telapak\s+kaki\s+(?:\w+\s+)?(?:sakit|nyeri)\s+(?:\w+\s+){0,2}?(?:pagi|bangun)|plantar\s+fasc\w*|taji\s+tumit/ },
    { key: "KRAM", tier: 1, pattern: /\bkram\b|\bkeram\b|kramp|kejang\s+otot|(?:betis|paha|kaki)\s+(?:\w+\s+)?(?:kram|keram|kaku\s+tiba[\s-]+tiba|ketarik)/ },
    { key: "MIGREN", tier: 1, pattern: /migr[ae]i?n\w*|sakit\s+kepala\s+sebelah|(?:nyeri|sakit)\s+kepala\s+(?:\w+\s+)?sebelah|pusing\s+sebelah|kepala\s+(?:\w+\s+)?sebelah|sebelah\s+kepala|kepala\s+(?:\w+\s+){0,2}?berdenyut\s+(?:\w+\s+){0,3}?(?:mual|silau)/ },
    { key: "BELLS_PALSY", tier: 1, pattern: /bell'?s\s+palsy|bells\s+palsy|kelumpuhan\s+(?:saraf\s+)?wajah|wajah\s+(?:\w+\s+)?(?:sebelah\s+)?(?:lumpuh|kaku|tidak\s+bisa\s+digerakkan)|mata\s+(?:\w+\s+)?(?:tidak\s+bisa|tak\s+bisa|susah)\s+(?:menutup|merem|dipejam|terpejam)/ },
    { key: "TTH", tier: 3, pattern: /tension|(?:kepala|dahi|pelipis)\s+(?:\w+\s+)?(?:seperti\s+)?(?:diikat|terikat|ditekan|kencang|kenceng|tegang|berat)|kepala\s+(?:\w+\s+)?(?:cekot[\s-]*cekot|nyut[\s-]*nyutan|senut[\s-]*senut|kemeng)|ikat\s+kepala/ },
    { key: "CEPHALGIA", tier: 3, before: "CEPHALGIA", pattern: /ngelu|mumet|puyeng|pening|kepala\s+(?:\w+\s+)?(?:sakit|nyeri|pusing)|nyut[\s-]*nyutan|kliyeng/ },
    { key: "VERTIGO", tier: 1, before: "VERTIGO", pattern: /dunia\s+(?:\w+\s+)?berputar|muter[\s-]*muter|pusing\s+(?:tujuh\s+keliling|muter|goyang|seperti\s+naik\s+kapal|oleng)|(?:rumah|kamar|langit[\s-]*langit|plafon)\s+(?:\w+\s+)?(?:berputar|muter)|kepala\s+(?:\w+\s+)?muter|limbung|oleng|goyang\s+(?:\w+\s+)?(?:saat|kalau|bila)\s+(?:bangun|berdiri)/ },
    { key: "INSOMNIA", tier: 1, pattern: /insomnia|(?:susah|sulit|tidak\s+bisa|gak\s+bisa|ga\s+bisa|nggak\s+bisa|tak\s+bisa|kurang)\s+tidur|tidur\s+(?:\w+\s+)?(?:tidak\s+nyenyak|gelisah|terganggu|kurang|tidak\s+pulas|sering\s+terbangun)|sering\s+terbangun\s+(?:\w+\s+)?(?:malam|tengah\s+malam)|begadang/ },
    { key: "DEPRESI", tier: 1, pattern: /depresi|sedih\s+(?:\w+\s+)?(?:terus|berkepanjangan|berlarut|setiap\s+hari)|putus\s+asa|(?:tidak|tak|gak)\s+(?:ada\s+)?semangat\s+(?:hidup|melakukan\s+apa[\s-]*apa)|murung|hilang\s+minat|merasa\s+(?:tidak|tak)\s+berguna|merasa\s+hampa/ },
    { key: "PALPITASI", tier: 1, pattern: /berdebar|deg[\s-]*degan|dag[\s-]*dig[\s-]*dug|jantung\s+(?:\w+\s+)?(?:berdebar|cepat|kencang|tidak\s+teratur|loncat|deg[\s-]*degan)|palpitasi/ },
    { key: "EDEMA", tier: 1, pattern: /(?:kaki|tungkai|betis|pergelangan\s+kaki|kedua\s+kaki|punggung\s+kaki)\s+(?:\w+\s+)?(?:bengkak|sembab|membengkak|bengkak[\s-]*bengkak)|bengkak\s+(?:di\s+|pada\s+)?(?:kedua\s+)?(?:kaki|tungkai)|\bedema\b|sembab|(?:wajah|muka|kelopak\s+mata)\s+(?:\w+\s+)?sembab/ },
    { key: "VARISES", tier: 1, pattern: /varises|varices|(?:urat|vena|pembuluh\s+darah)\s+(?:\w+\s+)?(?:kaki\s+)?(?:menonjol|biru|keluar|berkelok|seperti\s+cacing)/ },
    { key: "HT", tier: 2, before: "HT", pattern: /tensi\s+(?:\w+\s+)?(?:naik|tinggi|tidak\s+terkontrol)|tekanan\s+darah\s+(?:\w+\s+)?(?:tinggi|naik)|kontrol\s+(?:\w+\s+)?(?:tensi|darah\s+tinggi|tekanan\s+darah)|(?:obat|minta\s+obat)\s+(?:\w+\s+)?(?:tensi|darah\s+tinggi|hipertensi)|darting/ },
    { key: "DM", tier: 2, before: "DM", pattern: /diabet\w*|kontrol\s+(?:\w+\s+)?(?:gula|dm|diabetes)|(?:obat|minta\s+obat)\s+(?:\w+\s+)?(?:gula|kencing\s+manis|diabetes)|gula\s+(?:darah\s+)?(?:\w+\s+)?(?:\d{3})|\bgd[sp]\b\s+(?:\w+\s+)?(?:tinggi|naik|\d{3})|sering\s+(?:haus|lapar)\s+(?:\w+\s+){0,3}?(?:sering\s+)?(?:kencing|bak|pipis)/ },
    { key: "HIPOTENSI", tier: 2, pattern: /hipotensi|darah\s+rendah|tensi\s+(?:\w+\s+)?(?:rendah|drop|turun)|tekanan\s+darah\s+(?:\w+\s+)?(?:rendah|drop|turun)/ },
    { key: "DISLIPIDEMIA", tier: 2, before: "DISLIPIDEMIA", pattern: /kolesterol|lemak\s+darah|trigliserid\w*|\bldl\b\s+(?:\w+\s+)?(?:tinggi|naik)/ },
    { key: "HIPERURISEMIA", tier: 2, before: "HIPERURISEMIA", pattern: /asam\s+urat(?!\s+(?:\w+\s+)?(?:kumat|kambuh|nyeri|sakit|bengkak))|\burat\s+(?:tinggi|naik)/ },
    { key: "ANEMIA", tier: 2, before: "ANEMIA", pattern: /pucat|kurang\s+darah|\bhb\b\s+(?:\w+\s+)?(?:rendah|turun|\d(?:[.,]\d)?\b)|mata\s+(?:\w+\s+)?berkunang|kunang[\s-]*kunang/ },
    { key: "OBESITAS", tier: 2, pattern: /obesitas|\bobes\b|kegemukan|kelebihan\s+berat\s+badan|berat\s+badan\s+(?:\w+\s+)?(?:berlebih|naik\s+terus)|(?:ingin|mau|pengen)\s+(?:diet|menurunkan\s+berat\s+badan|kurus|langsing)/ },
    { key: "CHECKUP", tier: 2, pattern: /cek\s+kesehatan|check[\s-]*up|medical\s+check|\bmcu\b|surat\s+(?:keterangan\s+)?sehat|keterangan\s+(?:berbadan\s+)?sehat|periksa\s+kesehatan|skrining|screening|syarat\s+(?:kerja|sekolah|melamar|nikah|haji)|surat\s+(?:kerja|nikah)/ },
    { key: "GIZI_KURANG", tier: 1, pattern: /gizi\s+(?:kurang|buruk)|kurang\s+gizi|stunting|stunted|(?:berat\s+badan|\bbb\b)\s+(?:\w+\s+)?(?:tidak|tak|susah|sulit|belum)\s+naik|bawah\s+garis\s+merah|\bbgm\b|kurus\s+(?:sekali|kering)/ },
    { key: "BB_TURUN", tier: 3, pattern: /(?:berat\s+badan|\bbb\b)\s+(?:\w+\s+)?(?:turun|menurun|berkurang|susut)|(?:makin|tambah|semakin)\s+kurus/ },
    { key: "KOLIK_BAYI", tier: 3, pattern: /bayi\s+(?:\w+\s+)?(?:rewel|menangis\s+terus|nangis\s+terus|kolik|melengking)|kolik\s+(?:bayi|infantil)|rewel\s+(?:\w+\s+)?(?:terus|malam|sepanjang)|\brewel\b/ },
    { key: "ANSIETAS", tier: 3, pattern: /cemas|ansietas|anxiety|gelisah|khawatir\s+berlebih\w*|was[\s-]*was|panik|serangan\s+panik|takut\s+(?:mati|berlebihan|sakit\s+jantung)|\bstres\b|\bstress\b|banyak\s+pikiran|overthinking|tertekan\s+(?:batin|pikiran)|pikiran\s+(?:\w+\s+)?(?:kacau|kalut|ruwet)/ },
    { key: "ANOREKSIA", tier: 5, pattern: /na[fp]su\s+makan\s+(?:\w+\s+)?(?:turun|menurun|kurang|berkurang|hilang|jelek|buruk)|(?:tidak|gak|ga|nggak|susah|sulit|malas|males)\s+(?:mau\s+)?makan|(?:tidak|gak)\s+na[fp]su\s+makan|anoreksi\w*|makan\s+(?:\w+\s+)?sedikit\s+(?:sekali|terus)|picky\s+eater|gtm\b/ },
    { key: "MALAISE", tier: 5, pattern: /lemas|lemes|lesu|letih|lelah|capek|capai|loyo|(?:tidak|kurang)\s+bertenaga|badan\s+(?:\w+\s+)?(?:lemah|lemas|tidak\s+enak|ga\s+enak|gak\s+enak)|(?:tidak|gak|ga|nggak)\s+enak\s+badan|masuk\s+angin|kecapekan|kelelahan|malaise|fatigue|kurang\s+fit|drop/ },
    { key: "MYALGIA", tier: 3, before: "MYALGIA", pattern: /badan\s+(?:\w+\s+)?(?:pegal|pegel|remuk|sakit\s+semua|ngilu|linu|kaku|nyeri)|pegal[\s-]*linu|(?:otot|betis|paha|lengan)\s+(?:\w+\s+)?(?:sakit|nyeri|pegal|pegel|tegang)|kemeng|greges|nyeri\s+(?:di\s+)?seluruh\s+badan|sakit\s+(?:di\s+)?seluruh\s+badan/ },
    { key: "FEVER", tier: 4, before: "FEVER", pattern: /\banget\b|badan\s+(?:\w+\s+)?(?:hangat|anget|panas\s+dingin)|panas\s+dingin|menggigil|demam\s+(?:\w+\s+)?(?:naik\s+turun|tinggi|terus)|\bpanas\s+(?:\w+\s+)?(?:anak|bayi)|(?:anak|bayi)\s+(?:\w+\s+)?panas\b/ },
    { key: "VULNUS", tier: 1, pattern: /\bluka\b/ },
    { key: "BENJOLAN", tier: 3, pattern: /benjol\w*|lipoma|\bkista\b|ateroma|menjendol|(?:ada\s+)?daging\s+tumbuh/ },
  ];
  for (const e of COMPLAINT_PATTERNS_V05) {
    const entry = { key: e.key, tier: e.tier, pattern: e.pattern };
    const at = e.before ? DIAGNOSIS_FROM_COMPLAINT.findIndex((d) => d.key === e.before) : -1;
    if (at >= 0) DIAGNOSIS_FROM_COMPLAINT.splice(at, 0, entry);
    else DIAGNOSIS_FROM_COMPLAINT.push(entry);
  }

  // ============================================================
  // v0.7.0: KELUHAN KULIT (bintik, bintik berair, bercak) + DIAGNOSIS BANYAK + BANDING
  // - Diagnosis baru tanpa obat otomatis (dokter memilih obat sendiri).
  // - detectDiagnoses(): beberapa keluhan berbeda -> 2-3 diagnosis; diagnosis lain
  //   yang mirip menjadi pilihan DIAGNOSIS BANDING (ditambah dokter bila sesuai).
  // ============================================================
  const DIAGNOSIS_TEMPLATES_V07 = [
    { key: "RUAM_KULIT", label: "Ruam kulit (belum khas)", icd: ["R21"], query: "rash and other nonspecific skin eruption", adult: [], child: [],
      edu: "Catat kapan bintik/bercak muncul, makanan/obat baru, dan demam. Kembali bila menyebar cepat, melepuh, demam tinggi, atau sesak." },
    { key: "DERMATITIS_VENENATA", label: "Dermatitis venenata (tomcat)", icd: ["L24.8", "L24.9"], query: "irritant contact dermatitis due to other agents", adult: [], child: [],
      edu: "Cuci kulit dengan sabun & air mengalir, jangan digaruk/dipecahkan, kompres dingin. Jangan memencet serangga di kulit; tutup lampu/jendela malam hari." },
    { key: "FOLIKULITIS", label: "Folikulitis", icd: ["L73.9"], query: "follicular disorder", adult: [], child: [],
      edu: "Mandi teratur, jangan memencet bintik bernanah, ganti pakaian/handuk bersih, hindari mencukur area yang meradang." },
    { key: "PITIRIASIS_ROSEA", label: "Pitiriasis rosea", icd: ["L42"], query: "pityriasis rosea", adult: [], child: [],
      edu: "Biasanya sembuh sendiri dalam 6-8 minggu dan tidak menular berat. Hindari sabun keras dan garukan." },
    { key: "PITIRIASIS_ALBA", label: "Pitiriasis alba", icd: ["L30.5"], query: "pityriasis alba", adult: [], child: [],
      edu: "Pakai pelembap dan tabir surya, mandi dengan sabun lembut. Bercak memudar perlahan dalam beberapa bulan." },
    { key: "VITILIGO", label: "Vitiligo", icd: ["L80"], query: "vitiligo", adult: [], child: [],
      edu: "Tidak menular. Lindungi bercak dari sinar matahari. Kontrol bila bercak cepat meluas." },
    { key: "MELASMA", label: "Melasma (flek wajah)", icd: ["L81.1"], query: "chloasma", adult: [], child: [],
      edu: "Pakai tabir surya setiap hari, hindari kosmetik pemutih tanpa izin edar (merkuri)." },
    { key: "MOLUSKUM", label: "Moluskum kontagiosum", icd: ["B08.1"], query: "molluscum contagiosum", adult: [], child: [],
      edu: "Menular lewat kontak: jangan digaruk/dipencet, jangan berbagi handuk. Sering sembuh sendiri dalam beberapa bulan." },
    { key: "KANDIDIASIS_KULIT", label: "Kandidiasis kulit", icd: ["B37.2"], query: "candidiasis of skin and nail", adult: [], child: [],
      edu: "Jaga lipatan kulit tetap kering, ganti pakaian basah/berkeringat, kontrol gula darah bila diabetes." },
    { key: "INTERTRIGO", label: "Intertrigo (lecet lipatan)", icd: ["L30.4"], query: "erythema intertrigo", adult: [], child: [],
      edu: "Keringkan lipatan kulit setelah mandi, pakai pakaian longgar menyerap keringat." },
    { key: "BLEFARITIS", label: "Blefaritis / kelopak mata bengkak", icd: ["H01.0"], query: "blepharitis", adult: [], child: [],
      edu: "Kompres hangat kelopak mata 2x sehari, bersihkan tepi kelopak, jangan mengucek mata." },
    { key: "KEILITIS", label: "Keilitis (bibir pecah / sudut bibir luka)", icd: ["K13.0"], query: "diseases of lips", adult: [], child: [],
      edu: "Jangan menjilat bibir, pakai pelembap bibir, cukup minum air, makan sayur & buah." },
    { key: "LIMFADENOPATI", label: "Pembesaran kelenjar getah bening", icd: ["R59.0", "L04.9"], query: "localized enlarged lymph nodes", adult: [], child: [],
      edu: "Kontrol 2 minggu. Kembali lebih cepat bila benjolan membesar, keras, tidak nyeri, demam lama, atau BB turun." },
    { key: "TREMOR", label: "Tremor (gemetar)", icd: ["R25.1"], query: "tremor", adult: [], child: [],
      edu: "Kurangi kopi/rokok, tidur cukup. Periksa gula darah & tiroid bila gemetar disertai berdebar/BB turun." },
    { key: "AMENORE", label: "Terlambat haid (amenore)", icd: ["N91.2"], query: "amenorrhoea", adult: [], child: [],
      edu: "Lakukan tes kehamilan. Bila negatif dan belum haid >3 bulan, kontrol untuk pemeriksaan lanjut." },
    { key: "ROKOK", label: "Konseling berhenti merokok", icd: ["Z71.6", "F17.2"], query: "tobacco abuse counselling", adult: [], child: [],
      edu: "Tentukan tanggal berhenti, jauhi pemicu (kopi, teman merokok), minta dukungan keluarga. Layanan berhenti merokok: 0800-177-6565." },
    { key: "XEROSIS", label: "Kulit kering / tumit pecah (xerosis)", icd: ["L85.3"], query: "xerosis cutis", adult: [], child: [],
      edu: "Pakai pelembap setelah mandi, kurangi sabun keras & air panas, rendam kaki air hangat lalu oles pelembap untuk tumit pecah." },
    { key: "KALUS", label: "Kalus / mata ikan (kapalan)", icd: ["L84"], query: "corns and callosities", adult: [], child: [],
      edu: "Pakai alas kaki yang pas & empuk, rendam air hangat lalu kikis perlahan. Penderita diabetes jangan mengikis sendiri." },
    { key: "KELOID", label: "Keloid", icd: ["L91.0"], query: "hypertrophic scar", adult: [], child: [],
      edu: "Jangan digaruk/ditekan. Hindari tindik/tato baru. Keloid besar atau mengganggu dapat dirujuk." },
    { key: "NEVUS", label: "Tahi lalat (nevus)", icd: ["D22.9"], query: "melanocytic naevi", adult: [], child: [],
      edu: "Kembali/rujuk bila tahi lalat membesar cepat, warna tidak rata, tepi tidak rata, gatal, atau berdarah." },
    { key: "HIPERHIDROSIS", label: "Keringat berlebih (hiperhidrosis)", icd: ["R61.9", "R61"], query: "hyperhidrosis", adult: [], child: [],
      edu: "Pakai pakaian menyerap keringat, antiperspiran malam hari. Periksa gula darah/tiroid bila disertai berdebar atau BB turun." },
    { key: "BAU_BADAN", label: "Bau badan (bromhidrosis)", icd: ["L75.0"], query: "bromhidrosis", adult: [], child: [],
      edu: "Mandi 2x sehari dengan sabun, keringkan ketiak, ganti pakaian berkeringat, pakai deodoran/antiperspiran." },
    { key: "GUMOH", label: "Gumoh / regurgitasi bayi", icd: ["P92.1"], query: "regurgitation and rumination of newborn", adult: [], child: [],
      edu: "Sendawakan bayi setelah menyusu, posisi kepala lebih tinggi, jangan langsung ditidurkan. Kembali bila muntah menyemprot, hijau, atau BB tidak naik." },
    { key: "ENURESIS", label: "Mengompol (enuresis)", icd: ["F98.0", "R32"], query: "nonorganic enuresis", adult: [], child: [],
      edu: "Batasi minum 1-2 jam sebelum tidur, ajak buang air kecil sebelum tidur, beri pujian saat tidak mengompol, jangan dimarahi." },
    { key: "TALI_PUSAT", label: "Infeksi tali pusat (omfalitis)", icd: ["P38"], query: "omphalitis of newborn", adult: [], child: [],
      edu: "Rawat tali pusat kering & bersih, jangan diberi ramuan/bedak. Segera kembali bila kemerahan meluas, berbau, atau bayi demam/malas menyusu." },
    { key: "MENYUSUI", label: "Masalah menyusui / ASI", icd: ["O92.7", "O92.0"], query: "disorders of lactation", adult: [], child: [],
      edu: "Susui sesering mungkin (8-12x/hari), pelekatan yang benar, ibu cukup minum & istirahat. Konseling laktasi bila perlu." },
    { key: "DISPAREUNIA", label: "Nyeri saat berhubungan (dispareunia)", icd: ["N94.1"], query: "dyspareunia", adult: [], child: [],
      edu: "Perlu pemeriksaan lanjut (infeksi, keputihan). Perdarahan setelah berhubungan perlu skrining IVA/pap smear." },
    { key: "DISFAGIA", label: "Sulit menelan (disfagia)", icd: ["R13"], query: "dysphagia", adult: [], child: [],
      edu: "Makan lunak, potongan kecil, kunyah pelan. Kembali/rujuk bila makin sulit menelan, BB turun, atau muntah darah." },
    { key: "HEMATURIA", label: "Kencing darah (hematuria)", icd: ["R31"], query: "unspecified haematuria", adult: [], child: [],
      edu: "Perlu cek urin. Banyak minum air putih. Segera kembali bila tidak bisa kencing, nyeri pinggang hebat, atau demam." },
    { key: "PELUPA", label: "Mudah lupa", icd: ["R41.3"], query: "other amnesia", adult: [], child: [],
      edu: "Tidur cukup, aktif bergerak & bersosialisasi, kontrol tensi/gula. Kembali bila lupa makin berat atau mengganggu kegiatan harian." },
    { key: "TUMBUH_KEMBANG", label: "Keterlambatan tumbuh kembang", icd: ["R62.0"], query: "delayed milestone", adult: [], child: [],
      edu: "Stimulasi anak setiap hari (bicara, bermain), gizi seimbang, pantau di posyandu. Perlu skrining perkembangan (KPSP) dan rujuk bila terlambat." },
    { key: "STRABISMUS", label: "Mata juling (strabismus)", icd: ["H50.9"], query: "strabismus", adult: [], child: [],
      edu: "Juling pada anak perlu diperiksa dokter mata sedini mungkin agar penglihatan tidak malas (ambliopia)." },
  ];
  DIAGNOSIS_TEMPLATES.push(...DIAGNOSIS_TEMPLATES_V07);

  // Tier pecahan (0.9) = kalimat sangat khas, mengalahkan kata umum ("gatal" -> dermatitis).
  const COMPLAINT_PATTERNS_V07 = [
    // ---- kulit: bintik / bintik berair / bercak ----
    { key: "DERMATITIS_VENENATA", tier: 0.9, pattern: /tomcat|semut\s+(?:semai|kanal|charlie)|dermatitis\s+venenata|(?:kena|terkena|tergencet|memencet)\s+(?:\w+\s+)?serangga\s+(?:\w+\s+){0,3}?(?:melepuh|perih|panas|merah)|(?:melepuh|lepuh)\s+(?:\w+\s+){0,3}?(?:kena|karena)\s+(?:\w+\s+)?serangga/ },
    { key: "HERPES_LABIALIS", tier: 0.9, pattern: /(?:bintik|bintil|lenting|lepuh|gelembung)\w*\s+(?:\w+\s+){0,2}?(?:berair\s+|berisi\s+air\s+)?(?:di\s+)?(?:bibir|sudut\s+bibir|pinggir\s+bibir)/ },
    { key: "ZOSTER", tier: 0.9, pattern: /(?:bintik|bintil|lenting|lepuh|gelembung)\w*[\s-]+(?:\w+[\s-]+){0,3}?(?:berair|berisi\s+air|bening)\s+(?:\w+\s+){0,4}?(?:sebelah|satu\s+sisi|melingkar|berderet|bergerombol|seperti\s+sabuk|menjalar|terbakar|nyeri\s+panas)(?:\s+(?:\w+\s+){0,2}?(?:pinggang|dada|punggung|perut|leher|wajah|muka|lengan|paha))?/ },
    { key: "HFMD", tier: 0.9, pattern: /(?:bintik|bintil|lenting|lepuh)\w*\s+(?:\w+\s+){0,3}?(?:di\s+)?(?:telapak\s+)?tangan\s+(?:\w+\s+){0,2}?(?:kaki|mulut)|(?:bintik|bintil|lenting|lepuh)\w*\s+(?:\w+\s+){0,3}?(?:di\s+)?mulut\s+(?:\w+\s+){0,2}?(?:tangan|kaki)/ },
    { key: "IMPETIGO", tier: 0.9, pattern: /(?:koreng|keropeng|kerak|krusta)\s+(?:\w+\s+){0,2}?(?:kuning|madu|menyebar)|(?:lepuh|bintil|bintik)\w*\s+(?:\w+\s+){0,2}?(?:pecah\s+)?(?:jadi\s+|menjadi\s+)?(?:koreng|keropeng)\s+(?:\w+\s+)?kuning|impetigo/ },
    { key: "FOLIKULITIS", tier: 0.9, pattern: /folikulitis|(?:bintik|bintil)\w*\s+(?:\w+\s+){0,2}?(?:bernanah|nanah|isi\s+nanah|berisi\s+nanah|putih\s+di\s+tengah)|(?:jerawat|bintik\s+nanah)\s+(?:di\s+)?(?:badan|punggung|dada|ketiak|paha|bokong|pantat|kepala|kulit\s+kepala)/ },
    { key: "MOLUSKUM", tier: 0.9, pattern: /moluskum|molluscum|(?:bintik|bintil|benjolan\s+kecil)\w*\s+(?:\w+\s+){0,3}?(?:seperti\s+mutiara|mengkilap|mengkilat|berlubang\s+(?:di\s+)?tengah|ada\s+lekukan|cekung\s+di\s+tengah)/ },
    { key: "KANDIDIASIS_ORAL", tier: 0.9, pattern: /(?:bercak|bintik|lapisan|selaput)\w*\s+(?:\w+\s+)?(?:putih|keputihan)\s+(?:\w+\s+){0,2}?(?:di\s+)?(?:lidah|mulut|langit[\s-]*langit|pipi\s+dalam|bibir\s+dalam)|lidah\s+(?:\w+\s+)?(?:berjamur|putih[\s-]*putih|keputihan)|(?:mulut|lidah)\s+bayi\s+(?:\w+\s+)?putih/ },
    { key: "PITIRIASIS_ALBA", tier: 0.9, pattern: /pitiriasis\s+alba|(?:bercak|belang|panu)\w*\s+(?:\w+\s+){0,2}?putih\w*\s+(?:\w+\s+){0,3}?(?:di\s+)?(?:wajah|muka|pipi)|(?:wajah|muka|pipi)\s+(?:\w+\s+){0,2}?(?:bercak|belang)\s+(?:\w+\s+)?putih/ },
    { key: "VITILIGO", tier: 0.9, pattern: /vitiligo|(?:bercak|belang|kulit)\s+(?:\w+\s+)?putih\s+(?:\w+\s+){0,2}?(?:seperti\s+susu|seperti\s+kapur|susu|makin\s+(?:lebar|luas|banyak)|melebar)|kulit\s+(?:\w+\s+)?(?:kehilangan\s+warna|belang\s+putih\s+susu)/ },
    { key: "KUSTA", tier: 0.9, pattern: /(?:bercak|belang)\s+(?:\w+\s+){0,3}?(?:mati\s+rasa|baal|kebas|tidak\s+terasa|tak\s+terasa)/ },
    { key: "PSORIASIS", tier: 0.9, pattern: /(?:bercak|plak|kulit)\s+(?:\w+\s+){0,2}?(?:merah\s+)?(?:bersisik\s+)?(?:tebal|seperti\s+lilin|putih\s+perak|keperakan)\s+(?:\w+\s+){0,3}?(?:siku|lutut|kulit\s+kepala|punggung\s+bawah)|(?:siku|lutut)\s+(?:\w+\s+){0,2}?(?:bersisik\s+tebal|bercak\s+(?:\w+\s+)?bersisik\s+tebal)/ },
    { key: "PITIRIASIS_ROSEA", tier: 0.9, pattern: /pitiriasis\s+rosea|(?:bercak|ruam)\s+(?:\w+\s+){0,3}?(?:pohon\s+cemara|bercak\s+induk|lonjong[\s-]+lonjong|oval\s+(?:\w+\s+)?(?:di\s+)?(?:dada|punggung|badan))|(?:satu|1)\s+bercak\s+(?:\w+\s+){0,2}?(?:besar\s+)?(?:dulu|duluan)\s+(?:\w+\s+){0,3}?(?:menyebar|banyak)/ },
    { key: "MELASMA", tier: 0.9, pattern: /melasma|kloasma|flek\s+(?:\w+\s+)?(?:hitam|coklat|gelap)?\s*(?:di\s+)?(?:wajah|muka|pipi|dahi)|(?:bercak|noda)\s+(?:\w+\s+)?(?:hitam|coklat|gelap|kecoklatan)\s+(?:\w+\s+){0,2}?(?:di\s+)?(?:wajah|muka|pipi|dahi)/ },
    { key: "INTERTRIGO", tier: 0.9, pattern: /intertrigo|(?:lecet|merah|perih)\s+(?:\w+\s+){0,2}?(?:di\s+)?(?:lipatan|lipat\s+paha|bawah\s+(?:payudara|perut|leher))|lipatan\s+(?:\w+\s+){0,3}?(?:merah|lecet|lembab|perih|basah)|(?:selangkangan|ketiak)\s+(?:\w+\s+)?(?:lecet|merah\s+lecet|lecet\s+perih)/ },
    { key: "KANDIDIASIS_KULIT", tier: 0.9, pattern: /kandidiasis\s+kulit|(?:jamur|ruam|bintik)\s+(?:\w+\s+){0,2}?(?:merah\s+)?(?:basah|lembab)\s+(?:\w+\s+){0,2}?(?:di\s+)?(?:lipatan|bawah\s+payudara|sela\s+jari\s+tangan)|(?:sela\s+jari\s+tangan)\s+(?:\w+\s+)?(?:merah|lecet|gatal\s+basah)/ },
    { key: "SKABIES", tier: 0.9, pattern: /(?:bintik|bintil|bentol)\w*\s+(?:\w+\s+){0,3}?gatal\s+(?:\w+\s+){0,3}?(?:malam|sela\s+jari)|(?:bintik|bintil)\w*\s+(?:\w+\s+){0,2}?(?:di\s+)?sela[\s-]+(?:sela\s+)?jari\s+(?:\w+\s+){0,2}?gatal|(?:serumah|satu\s+rumah|keluarga|teman\s+(?:asrama|pondok))\s+(?:\w+\s+){0,2}?(?:juga\s+)?gatal/ },
    { key: "VARICELLA", tier: 3, pattern: /(?:bintik|bintil|lenting|lepuh|gelembung|bentol)\w*[\s-]+(?:\w+[\s-]+){0,2}?(?:berair|berisi\s+air|bening|berisi\s+cairan|berisi\s+cairan\s+bening)|\blenting\w*|bintik\s+air\b/ },
    { key: "TINEA", tier: 3, pattern: /bercak\w*[\s-]+(?:\w+[\s-]+){0,2}?(?:merah\s+)?(?:bersisik|berkerak|bersisik\s+gatal)|bercak\s+(?:\w+\s+)?(?:melingkar|bulat\s+(?:\w+\s+)?gatal|seperti\s+cincin|tepi\s+(?:merah|aktif|meninggi))/ },
    { key: "PANU", tier: 3, pattern: /bercak[\s-]*(?:bercak\s+)?(?:putih|keputihan|coklat\s+muda)|belang[\s-]+belang|kulit\s+(?:\w+\s+)?belang/ },
    // v0.8.2 (permintaan dokter): keluhan "bintik"/"bintil"/"bercak merah" saja = Dermatitis.
    { key: "RUAM_KULIT", tier: 3, pattern: /bintik[\s-]*(?:bintik\s+)?(?:hitam|coklat)|bercak[\s-]*(?:bercak\s+)?(?:hitam|coklat|ungu|biru|gelap)|ruam\s+(?:\w+\s+)?(?:tidak|tak|gak|ga)\s+gatal/ },
    { key: "DERMATITIS", tier: 3, pattern: /bintik[\s-]*(?:bintik\s+)?(?:merah|kecil)|bercak[\s-]*(?:bercak\s+)?merah|\bbintik\w*|\bbercak\w*|\bbintil\w*|kemerahan\s+(?:di\s+)?kulit|kulit\s+(?:\w+\s+)?kemerahan/ },
    // ---- keluhan umum lain ----
    { key: "LIMFADENOPATI", tier: 1, before: "STRUMA", pattern: /kelenjar\s+(?:getah\s+bening\s+)?(?:\w+\s+)?(?:bengkak|membesar|teraba)|getah\s+bening|limfadeno\w*|limfadeni\w*|(?:bengkak|benjol\w*)\s+(?:\w+\s+)?(?:di\s+)?(?:ketiak|lipat\s+paha|selangkangan|bawah\s+rahang|belakang\s+telinga|bawah\s+telinga)|bengkak\s+(?:di\s+)?leher/ },
    { key: "KEILITIS", tier: 1, pattern: /keilitis|cheilitis|angular|bibir\s+(?:\w+\s+)?(?:pecah[\s-]*pecah|kering\s+(?:\w+\s+)?(?:pecah|mengelupas|perih)|mengelupas|luka\s+(?:di\s+)?sudut)|sudut\s+(?:bibir|mulut)\s+(?:\w+\s+)?(?:luka|pecah|perih|lecet|robek)|(?:luka|lecet)\s+(?:di\s+)?sudut\s+(?:bibir|mulut)/ },
    { key: "BLEFARITIS", tier: 0.9, pattern: /blefaritis|kelopak\s+mata\s+(?:\w+\s+){0,2}?(?:bersisik|berketombe|berkerak)|bulu\s+mata\s+(?:\w+\s+)?(?:berketombe|berkerak|rontok)/ },
    { key: "BLEFARITIS", tier: 3, pattern: /(?:mata|kelopak\s+mata|kelopak)\s+(?:\w+\s+)?(?:bengkak|sembab|membengkak)/ },
    { key: "OTITIS_EKSTERNA", tier: 3, pattern: /(?:telinga|kuping)\s+(?:\w+\s+){0,2}?kemasukan\s+air|(?:telinga|kuping)\s+(?:\w+\s+)?(?:kemasukan\s+)?air\s+(?:\w+\s+)?(?:habis|setelah|sesudah)\s+(?:berenang|mandi|keramas)/ },
    { key: "TREMOR", tier: 3, pattern: /tremor|(?:tangan|jari|badan)\s+(?:\w+\s+)?(?:gemetar|gemeter|bergetar)|gemetaran/ },
    { key: "AMENORE", tier: 1, before: "GANGGUAN_HAID", pattern: /amenore\w*|telat\s+(?:datang\s+)?(?:haid|mens\w*|datang\s+bulan|bulan)|(?:haid|mens\w*|datang\s+bulan)\s+(?:\w+\s+)?(?:telat|terlambat|tidak\s+datang|belum\s+datang|tidak\s+keluar|berhenti)|(?:belum|tidak|gak|ga)\s+(?:haid|mens\w*|datang\s+bulan)\s+(?:\w+\s+){0,2}?(?:\d+|dua|tiga|empat|se)\s*bulan/ },
    { key: "XEROSIS", tier: 1, pattern: /(?:tumit|kaki|telapak\s+kaki|tangan)\s+(?:\w+\s+)?pecah[\s-]*(?:pecah)?|kulit\s+(?:\w+\s+)?(?:kering\s+(?:bersisik|pecah|kasar)|bersisik\s+kering|kasar\s+kering)|xerosis/ },
    { key: "KALUS", tier: 0.9, pattern: /kapalan|mata\s+ikan|kalus|tumit\s+(?:\w+\s+)?(?:tebal|keras\s+tebal)/ },
    { key: "KELOID", tier: 1, pattern: /keloid|bekas\s+luka\s+(?:\w+\s+){0,2}?(?:menonjol|menebal|membesar|tumbuh|timbul)/ },
    { key: "NEVUS", tier: 1, pattern: /tahi\s+lalat|\bnevus\b|\btompel\b/ },
    { key: "HIPERHIDROSIS", tier: 1, pattern: /hiperhidrosis|keringat\s+(?:\w+\s+)?(?:berlebih\w*|banyak\s+sekali|terus[\s-]*terusan|bercucuran)|(?:tangan|telapak\s+tangan|kaki|ketiak)\s+(?:\w+\s+)?berkeringat\s+(?:\w+\s+)?(?:terus|banyak|basah)|sering\s+berkeringat\s+(?:banyak|berlebihan)/ },
    { key: "BAU_BADAN", tier: 1, pattern: /bau\s+badan|badan\s+(?:\w+\s+)?bau|ketiak\s+(?:\w+\s+)?bau|bau\s+ketiak|bromhidrosis|kaki\s+(?:\w+\s+)?bau/ },
    { key: "GUMOH", tier: 1, before: "DISPEPSIA", pattern: /gumoh|(?:bayi|anak\s+bayi)\s+(?:\w+\s+){0,2}?(?:muntah|keluar\s+susu)\s+(?:\w+\s+){0,3}?(?:setelah|habis|sesudah)\s+(?:minum\s+susu|menyusu|nyusu|minum\s+asi|netek)/ },
    { key: "ENURESIS", tier: 1, pattern: /ngompol|mengompol|ompol|enuresis|kencing\s+(?:\w+\s+)?(?:di\s+kasur|saat\s+tidur|waktu\s+tidur)/ },
    { key: "TALI_PUSAT", tier: 0.9, pattern: /(?:tali\s+pusat|pusar|pusat)\s+(?:bayi\s+)?(?:\w+\s+)?(?:basah|bau|bernanah|merah|berdarah|lembab|keluar\s+cairan)|omfalitis/ },
    { key: "MENYUSUI", tier: 1, pattern: /asi\s+(?:\w+\s+)?(?:sedikit|kurang|tidak\s+lancar|seret|tidak\s+keluar|belum\s+keluar)|puting\s+(?:\w+\s+)?(?:masuk|datar|tenggelam|lecet|luka)|susah\s+menyusui|bayi\s+(?:\w+\s+)?(?:tidak\s+mau|susah)\s+(?:menyusu|nyusu|netek)/ },
    { key: "DISPAREUNIA", tier: 1, pattern: /dispareunia|(?:nyeri|sakit|perih)\s+(?:saat|waktu|ketika|kalau|setelah)\s+(?:berhubungan|hubungan\s+(?:suami\s+istri|intim|badan)|bersenggama|senggama)|(?:perdarahan|keluar\s+darah|flek)\s+(?:\w+\s+)?(?:setelah|sehabis|saat)\s+(?:berhubungan|senggama)/ },
    { key: "DISFAGIA", tier: 1, before: "FARINGITIS", pattern: /disfagia|(?:susah|sulit|sakit)\s+(?:untuk\s+)?menelan\s+(?:\w+\s+){0,2}?(?:makanan|nasi|lama|terus)|(?:tenggorokan|leher)\s+(?:\w+\s+){0,3}?(?:mengganjal|ada\s+yang\s+(?:nyangkut|mengganjal))|makanan\s+(?:\w+\s+)?(?:nyangkut|tersangkut)|\b(?:susah|sulit)\s+menelan\b/ },
    { key: "HEMATURIA", tier: 1, before: "ISK", pattern: /hematuri\w*|kencing\s+(?:\w+\s+)?(?:darah|berdarah|merah\s+(?:seperti\s+)?darah|warna\s+merah)|(?:bak|pipis)\s+(?:\w+\s+)?(?:darah|berdarah)/ },
    { key: "PELUPA", tier: 3, pattern: /(?:sering|mudah|gampang|cepat)\s+lupa|pikun|pelupa|daya\s+ingat\s+(?:\w+\s+)?(?:menurun|berkurang)/ },
    { key: "TUMBUH_KEMBANG", tier: 1, pattern: /(?:belum|tidak)\s+bisa\s+(?:jalan|berjalan|bicara|ngomong|duduk|merangkak|tengkurap)\b|terlambat\s+(?:bicara|jalan|berjalan)|telat\s+(?:bicara|ngomong|jalan)|speech\s+delay|\bgagap\b|tumbuh\s+kembang\s+(?:\w+\s+)?(?:terlambat|lambat)/ },
    { key: "STRABISMUS", tier: 1, pattern: /juling|strabismus|mata\s+(?:\w+\s+)?(?:tidak\s+sejajar|miring\s+ke\s+(?:dalam|luar))/ },
    // kata awam tambahan untuk diagnosis yang sudah ada
    { key: "VULNUS", tier: 1, pattern: /(?:kena|tertusuk|ketusuk|tergores|kegores)\s+(?:\w+\s+)?(?:duri|pecahan\s+kaca|beling|kaca|seng|pisau|parang|sabit|gunting|kawat|paku|kail)|tertusuk|ketusuk|tergores|kegores/ },
    { key: "KONTUSIO", tier: 1, pattern: /terjepit|kejepit|kejedot|terbentur|kebentur|tertimpa|ketiban/ },
    { key: "GIGITAN_SERANGGA", tier: 1, pattern: /(?:tersengat|kena|disengat)\s+(?:\w+\s+)?(?:ubur[\s-]*ubur|ulat\s+bulu|lebah|tawon|kalajengking)|ulat\s+bulu/ },
    { key: "KANDIDIASIS_ORAL", tier: 0.9, pattern: /lidah\s+(?:\w+\s+)?putih|sariawan\s+putih\s+(?:\w+\s+)?bayi/ },
    { key: "KELILIPAN", tier: 0.9, pattern: /mata\s+(?:\w+\s+)?(?:kena|kemasukan|terkena|kecipratan)\s+(?:\w+\s+)?(?:sabun|sampo|shampo|cairan|minyak|getah|air\s+sabun|deterjen|pasir|serbuk)/ },
    { key: "GIZI_KURANG", tier: 1, pattern: /(?:tidak|tak|belum|susah|sulit)\s+naik\s+(?:\w+\s+)?(?:berat\s+badan|bb)\b|berat\s+badan\s+(?:\w+\s+)?(?:tetap|segitu[\s-]*segitu|tidak\s+bertambah)/ },
    { key: "PAROTITIS", tier: 3, pattern: /(?:sakit|nyeri|bengkak)\s+(?:\w+\s+)?(?:di\s+)?(?:bawah|depan)\s+telinga/ },
    { key: "BPH", tier: 3, pattern: /(?:susah|sulit|tidak\s+lancar|seret)\s+(?:untuk\s+)?(?:kencing|bak|pipis)|kencing\s+(?:\w+\s+)?(?:tidak\s+lancar|menetes|lemah|harus\s+mengejan|ngeden)/ },
    { key: "DM", tier: 2, pattern: /sering\s+(?:merasa\s+)?(?:haus|lapar)|(?:haus|lapar)\s+terus/ },
    { key: "CEPHALGIA", tier: 3, pattern: /nyeri\s+(?:di\s+)?belakang\s+(?:bola\s+)?mata|(?:sakit|nyeri)\s+(?:di\s+)?(?:belakang|balik)\s+mata/ },
    { key: "TTH", tier: 3, pattern: /kepala\s+(?:bagian\s+)?belakang\s+(?:\w+\s+)?(?:sakit|nyeri|berat|kencang|tegang)|(?:sakit|nyeri)\s+kepala\s+(?:bagian\s+)?belakang/ },
    { key: "MYALGIA", tier: 3, pattern: /otot\s+(?:\w+\s+)?kaku|kaku\s+otot/ },
    { key: "ARTRALGIA", tier: 3, pattern: /(?:jari|sendi)\s+(?:\w+\s+)?(?:kaku|bengkak)/ },
    { key: "LBP", tier: 3, pattern: /(?:tulang\s+ekor|tulang\s+duduk)\s+(?:\w+\s+)?(?:sakit|nyeri)|(?:sakit|nyeri)\s+(?:di\s+)?tulang\s+ekor/ },
    { key: "ASMA", tier: 3, pattern: /na[fp]as\s+(?:\w+\s+)?(?:pendek|berat|ngos[\s-]*ngosan)|ngos[\s-]*ngosan/ },
    { key: "HEMOROID", tier: 3, pattern: /(?:anus|dubur|pantat|anal)\s+(?:\w+\s+)?(?:nyeri|sakit|perih|berdarah)|(?:nyeri|sakit|perih)\s+(?:di\s+)?(?:anus|dubur)/ },
    { key: "OBESITAS", tier: 3, pattern: /perut\s+(?:\w+\s+)?buncit|buncit/ },
    { key: "FARINGITIS", tier: 3, pattern: /(?:sakit|nyeri)\s+(?:saat|waktu|kalau)\s+menelan|menelan\s+(?:\w+\s+)?sakit/ },
    { key: "ROKOK", tier: 2, pattern: /berhenti\s+merokok|(?:kecanduan|ketergantungan|candu)\s+(?:rokok|merokok|nikotin|vape)|(?:ingin|mau|pengen)\s+(?:berhenti|stop)\s+(?:rokok|merokok|vape|ngerokok)|konseling\s+(?:berhenti\s+)?rokok/ },
  ];
  for (const e of COMPLAINT_PATTERNS_V07) {
    const entry = { key: e.key, tier: e.tier, pattern: e.pattern };
    const at = e.before ? DIAGNOSIS_FROM_COMPLAINT.findIndex((d) => d.key === e.before) : -1;
    if (at >= 0) DIAGNOSIS_FROM_COMPLAINT.splice(at, 0, entry);
    else DIAGNOSIS_FROM_COMPLAINT.push(entry);
  }

  // ---- Banyak diagnosis + diagnosis banding ----
  // Keluarga: dari satu keluarga hanya satu diagnosis yang diisi; sisanya jadi banding.
  const DX_FAMILY = {};
  for (const [fam, keys] of Object.entries({
    napas: "ISPA FARINGITIS TONSILITIS SINUSITIS RINITIS_ALERGI ASMA BRONKITIS PNEUMONIA TB_SUSPEK PPOK LARINGITIS HEMOPTISIS SESAK_BERAT",
    cerna: "GEA DISPEPSIA GASTRITIS GERD KONSTIPASI NYERI_PERUT DISENTRI KERACUNAN_MAKANAN AKUT_ABDOMEN PERDARAHAN_GI MUAL_HAMIL",
    anus: "HEMOROID FISURA_ANI",
    kepala: "CEPHALGIA TTH MIGREN SAKIT_KEPALA_HEBAT VERTIGO",
    kulit: "DERMATITIS URTIKARIA MILIARIA RUAM_KULIT GIGITAN_SERANGGA ALERGI_OBAT",
    kulitLepuh: "VARICELLA ZOSTER HFMD IMPETIGO DERMATITIS_VENENATA HERPES_LABIALIS",
    kulitPutih: "PANU PITIRIASIS_ALBA VITILIGO KUSTA",
    kulitLipat: "TINEA INTERTRIGO KANDIDIASIS_KULIT RUAM_POPOK",
    demam: "FEVER DENGUE TIFOID MALARIA CHIKUNGUNYA LEPTOSPIROSIS CAMPAK",
    mata: "KONJUNGTIVITIS HORDEOLUM KALAZION BLEFARITIS KELILIPAN MATA_KERING CEDERA_MATA PERDARAHAN_SUBKONJ",
    telinga: "OMA OTITIS_EKSTERNA SERUMEN TINITUS",
    mulut: "STOMATITIS GINGIVITIS PULPITIS KANDIDIASIS_ORAL HALITOSIS TUMBUH_GIGI KEILITIS HERPES_LABIALIS",
    kemih: "ISK URETRITIS UROLITIASIS BPH RETENSI_URIN",
    haid: "GANGGUAN_HAID MENORAGIA DISMENORE AMENORE",
    leher: "LIMFADENOPATI STRUMA PAROTITIS",
    bayi: "GUMOH KOLIK_BAYI",
  }))
    for (const k of keys.split(" ")) DX_FAMILY[k] = fam;
  // Gejala umum: tidak diisi sebagai diagnosis tambahan (hanya bila satu-satunya).
  const DX_SYMPTOM_ONLY = new Set(["FEVER", "MALAISE", "ANOREKSIA", "MYALGIA", "BB_TURUN", "BENJOLAN", "RUAM_KULIT"]);
  // Diagnosis banding yang lazim di FKTP (dipilih/ditambah dokter, tidak otomatis).
  const DX_BANDING_RAW = {
    ISPA: "FARINGITIS RINITIS_ALERGI SINUSITIS BRONKITIS PNEUMONIA",
    FARINGITIS: "TONSILITIS ISPA LARINGITIS",
    TONSILITIS: "FARINGITIS ISPA LIMFADENOPATI",
    LARINGITIS: "FARINGITIS ISPA",
    BRONKITIS: "ISPA PNEUMONIA ASMA TB_SUSPEK",
    PNEUMONIA: "BRONKITIS TB_SUSPEK ASMA",
    TB_SUSPEK: "BRONKITIS PNEUMONIA PPOK",
    ASMA: "PPOK BRONKITIS GAGAL_JANTUNG",
    RINITIS_ALERGI: "ISPA SINUSITIS",
    SINUSITIS: "RINITIS_ALERGI ISPA CEPHALGIA",
    GEA: "DISENTRI KERACUNAN_MAKANAN TIFOID HELMINTHIASIS",
    DISENTRI: "GEA HEMOROID",
    KERACUNAN_MAKANAN: "GEA DISPEPSIA",
    DISPEPSIA: "GASTRITIS GERD NYERI_DADA",
    GASTRITIS: "DISPEPSIA GERD",
    GERD: "DISPEPSIA GASTRITIS NYERI_DADA",
    NYERI_PERUT: "DISPEPSIA GEA ISK AKUT_ABDOMEN DISMENORE",
    KONSTIPASI: "HEMOROID NYERI_PERUT",
    HEMOROID: "FISURA_ANI KONSTIPASI",
    FEVER: "ISPA DENGUE TIFOID ISK MALARIA",
    DENGUE: "FEVER TIFOID CHIKUNGUNYA LEPTOSPIROSIS",
    TIFOID: "DENGUE GEA FEVER MALARIA",
    CHIKUNGUNYA: "DENGUE ARTRALGIA",
    CEPHALGIA: "TTH MIGREN HT VERTIGO SINUSITIS",
    TTH: "CEPHALGIA MIGREN HT",
    MIGREN: "TTH CEPHALGIA",
    VERTIGO: "CEPHALGIA HT HIPOTENSI ANEMIA",
    MYALGIA: "FEVER DENGUE CHIKUNGUNYA ARTRALGIA",
    LBP: "HNP UROLITIASIS ISK MYALGIA",
    HNP: "LBP",
    NYERI_LEHER: "TTH HT MYALGIA",
    OA_GENU: "GOUT ARTRALGIA HIPERURISEMIA",
    GOUT: "OA_GENU ARTRALGIA SELULITIS",
    ARTRALGIA: "OA_GENU GOUT CHIKUNGUNYA",
    DERMATITIS: "URTIKARIA TINEA SKABIES MILIARIA GIGITAN_SERANGGA RUAM_KULIT",
    URTIKARIA: "DERMATITIS GIGITAN_SERANGGA ALERGI_OBAT ANAFILAKSIS",
    TINEA: "DERMATITIS KANDIDIASIS_KULIT PSORIASIS PITIRIASIS_ROSEA INTERTRIGO",
    PANU: "PITIRIASIS_ALBA VITILIGO TINEA KUSTA",
    SKABIES: "DERMATITIS GIGITAN_SERANGGA IMPETIGO",
    MILIARIA: "DERMATITIS FOLIKULITIS KANDIDIASIS_KULIT",
    RUAM_KULIT: "DERMATITIS URTIKARIA MILIARIA GIGITAN_SERANGGA ALERGI_OBAT CAMPAK DENGUE",
    VARICELLA: "ZOSTER HFMD IMPETIGO GIGITAN_SERANGGA DERMATITIS_VENENATA",
    ZOSTER: "VARICELLA DERMATITIS_VENENATA HERPES_LABIALIS",
    HERPES_LABIALIS: "ZOSTER STOMATITIS IMPETIGO KEILITIS",
    IMPETIGO: "VARICELLA FOLIKULITIS DERMATITIS HERPES_LABIALIS",
    FOLIKULITIS: "AKNE IMPETIGO MILIARIA ABSES",
    ABSES: "FOLIKULITIS SELULITIS",
    SELULITIS: "ABSES GIGITAN_SERANGGA GOUT",
    GIGITAN_SERANGGA: "URTIKARIA DERMATITIS_VENENATA SKABIES DERMATITIS",
    DERMATITIS_VENENATA: "ZOSTER COMBUSTIO DERMATITIS IMPETIGO",
    HFMD: "VARICELLA STOMATITIS CAMPAK",
    CAMPAK: "DENGUE RUAM_KULIT ALERGI_OBAT",
    PITIRIASIS_ROSEA: "TINEA PSORIASIS PANU",
    PITIRIASIS_ALBA: "PANU VITILIGO",
    VITILIGO: "PANU PITIRIASIS_ALBA KUSTA",
    MOLUSKUM: "KUTIL FOLIKULITIS AKNE",
    KUTIL: "MOLUSKUM",
    PSORIASIS: "DERMATITIS TINEA SEBOROIK",
    SEBOROIK: "PSORIASIS TINEA DERMATITIS",
    KANDIDIASIS_KULIT: "TINEA INTERTRIGO RUAM_POPOK",
    INTERTRIGO: "KANDIDIASIS_KULIT TINEA",
    RUAM_POPOK: "KANDIDIASIS_KULIT MILIARIA",
    ALERGI_OBAT: "URTIKARIA CAMPAK RUAM_KULIT",
    AKNE: "FOLIKULITIS MILIARIA",
    KONJUNGTIVITIS: "KELILIPAN HORDEOLUM MATA_KERING PERDARAHAN_SUBKONJ BLEFARITIS",
    HORDEOLUM: "KALAZION BLEFARITIS",
    BLEFARITIS: "HORDEOLUM KONJUNGTIVITIS KALAZION URTIKARIA",
    OMA: "OTITIS_EKSTERNA SERUMEN",
    OTITIS_EKSTERNA: "OMA SERUMEN",
    SERUMEN: "OMA OTITIS_EKSTERNA BENDA_ASING",
    ISK: "URETRITIS UROLITIASIS FLUOR_ALBUS",
    UROLITIASIS: "ISK LBP",
    FLUOR_ALBUS: "ISK URETRITIS",
    DISMENORE: "NYERI_PERUT GANGGUAN_HAID",
    GANGGUAN_HAID: "AMENORE ANC",
    AMENORE: "ANC GANGGUAN_HAID",
    STOMATITIS: "KANDIDIASIS_ORAL HFMD HERPES_LABIALIS",
    PULPITIS: "GINGIVITIS ABSES",
    GINGIVITIS: "PULPITIS STOMATITIS",
    KEILITIS: "HERPES_LABIALIS STOMATITIS",
    PALPITASI: "ANSIETAS ANEMIA HT",
    INSOMNIA: "ANSIETAS DEPRESI",
    ANSIETAS: "DEPRESI INSOMNIA PALPITASI",
    MALAISE: "ANEMIA DM FEVER HIPOTENSI",
    ANOREKSIA: "DISPEPSIA HELMINTHIASIS GIZI_KURANG",
    PARESTESIA: "DM CTS HNP",
    EDEMA: "GAGAL_JANTUNG VARISES SELULITIS",
    LIMFADENOPATI: "TONSILITIS PAROTITIS STRUMA TB_SUSPEK",
    BENJOLAN: "LIMFADENOPATI ABSES",
    TREMOR: "ANSIETAS HIPOGLIKEMIA",
    ROKOK: "PPOK",
    XEROSIS: "DERMATITIS PSORIASIS TINEA",
    KALUS: "KUTIL",
    KELOID: "BENJOLAN",
    NEVUS: "KUTIL BENJOLAN",
    HIPERHIDROSIS: "ANSIETAS DM",
    BAU_BADAN: "HIPERHIDROSIS",
    GUMOH: "KOLIK_BAYI GEA",
    ENURESIS: "ISK DM",
    TALI_PUSAT: "SELULITIS",
    MENYUSUI: "MASTITIS",
    DISPAREUNIA: "FLUOR_ALBUS ISK",
    DISFAGIA: "FARINGITIS GERD TONSILITIS",
    HEMATURIA: "ISK UROLITIASIS",
    PELUPA: "ANSIETAS DEPRESI HT",
    TUMBUH_KEMBANG: "GIZI_KURANG",
    STRABISMUS: "REFRAKSI",
    KUSTA: "PANU VITILIGO",
  };
  // Diagnosis yang tercakup diagnosis lain bila keduanya ada (mis. mimisan pada DBD).
  const DX_SUBSUMED_BY = {
    EPISTAKSIS: ["DENGUE"],
    NYERI_PERUT: ["GEA", "DISENTRI", "DISMENORE", "UROLITIASIS", "AKUT_ABDOMEN", "ISK", "KONSTIPASI", "HELMINTHIASIS"],
    DISPEPSIA: ["GEA", "KERACUNAN_MAKANAN", "MUAL_HAMIL", "TIFOID"],
    CEPHALGIA: ["DENGUE", "TIFOID", "MALARIA", "SINUSITIS", "HT"],
    RUAM_KULIT: ["DENGUE", "CAMPAK", "HFMD", "VARICELLA"],
    PARESTESIA: ["DM"],
  };
  // Kata umum yang hanya menerangkan keluhan di sebelahnya ("keputihan gatal").
  const DX_MODIFIER_WORD = /^(?:gatal(?:[\s-]*gatal)?|perih|nyeri|sakit|bengkak|merah|panas)$/;
  const DX_BANDING = Object.fromEntries(Object.entries(DX_BANDING_RAW).map(([k, v]) => [k, v.split(" ")]));

  // Keluhan -> daftar diagnosis (maks `max`, yang pertama = primer) + diagnosis banding.
  // Diagnosis tambahan diambil dari keluhan LAIN (kata kunci tidak tumpang tindih, keluarga
  // berbeda, bukan sekadar gejala umum). TTV saja tidak menambah diagnosis. (pure, diuji)
  function detectDiagnoses(rawText, vitals, { max = 3 } = {}) {
    const found = detectDiagnosisFromComplaint(rawText, { vitals });
    if (!found) return { list: [], banding: [] };
    const all0 = found.all || [{ key: found.key, keyword: found.keyword, pos: 0 }];
    const subsumed = all0.filter((f) => (DX_SUBSUMED_BY[f.key] || []).some((k) => all0.some((g) => g.key === k)));
    const all = all0.filter((f) => !subsumed.includes(f));
    const has = (k) => DIAGNOSIS_TEMPLATES.some((d) => d.key === k);
    const list = [all[0]];
    const extra = [];
    const span = (f) => [f.pos, f.pos + String(f.keyword || "").length];
    const overlaps = (a, b) => {
      if (!Number.isFinite(a.pos) || !Number.isFinite(b.pos)) return false;
      const [a0, a1] = span(a);
      const [b0, b1] = span(b);
      if (a0 < b1 && b0 < a1) return true;
      // Kata umum tepat di sebelah keluhan lain = keterangan keluhan itu, bukan keluhan baru.
      const text = String(rawText || "").toLowerCase();
      const gap = a1 <= b0 ? text.slice(a1, b0) : text.slice(b1, a0);
      const word = (a1 <= b0 ? b : a).keyword;
      return /^\s*$/.test(gap) && DX_MODIFIER_WORD.test(String(word || "").trim());
    };
    for (const f of all.slice(1)) {
      const fromVitals = !Number.isFinite(f.pos);
      const sameFamily = DX_FAMILY[f.key] && list.some((x) => DX_FAMILY[x.key] === DX_FAMILY[f.key]);
      if (
        list.length >= max ||
        fromVitals ||
        DX_SYMPTOM_ONLY.has(f.key) ||
        sameFamily ||
        list.some((x) => overlaps(x, f))
      ) {
        extra.push(f.key);
        continue;
      }
      list.push(f);
    }
    const chosen = new Set(list.map((f) => f.key));
    const banding = [];
    const addB = (k) => k && has(k) && !chosen.has(k) && !banding.includes(k) && banding.push(k);
    // Bergantian per diagnosis, supaya tiap diagnosis punya pilihan bandingnya.
    const lists = list.map((f) => DX_BANDING[f.key] || []);
    for (let i = 0; i < 6; i++) for (const l of lists) addB(l[i]);
    for (const k of extra) if (!DX_SYMPTOM_ONLY.has(k)) addB(k);
    for (const f of subsumed) if (!DX_SYMPTOM_ONLY.has(f.key)) addB(f.key);
    return { list: list.map((f) => ({ key: f.key, keyword: f.keyword })), banding: banding.slice(0, 6) };
  }

  // Tanda bahaya / hati-hati dari keluhan + TTV. (pure, diuji)
  // Hasil: [{ key, level: "bahaya"|"hati", label, advice, keyword, noAuto }]
  function detectRedFlags(rawText, vitals) {
    const lower = String(rawText || "").toLowerCase().replace(/ /g, " ");
    const out = [];
    if (lower.trim()) {
      for (const f of RED_FLAGS) {
        if (f.unless && out.some((o) => o.key === f.unless)) continue;
        const re = new RegExp(f.pattern.source, "g");
        let m;
        while ((m = re.exec(lower))) {
          if (!m[0]) {
            re.lastIndex++;
            continue;
          }
          if (!isKeywordNegated(lower, m.index, m.index + m[0].length)) {
            out.push({ key: f.key, level: f.level, label: f.label, advice: f.advice, keyword: m[0].trim(), noAuto: f.noAuto ?? f.level === "bahaya" });
            break;
          }
        }
      }
    }
    // TTV berbahaya (krisis hipertensi, hipotensi, SpO2 <90). Demam tinggi tidak menahan obat.
    for (const v of vitals?.flags || []) {
      if (v.level !== "danger" || /^suhu/i.test(v.text)) continue;
      out.push({ key: "TTV", level: "bahaya", label: v.text, advice: "Nilai ulang TTV dan stabilkan; pertimbangkan rujuk IGD.", keyword: "TTV", noAuto: true });
    }
    return out;
  }

  function redFlagHtml(flags, held) {
    if (!flags || !flags.length) return "";
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const danger = flags.filter((f) => f.level === "bahaya");
    const warn = flags.filter((f) => f.level !== "bahaya");
    const row = (f) => `<div class="ak-rf-row"><b>${esc(f.label)}</b>${f.keyword && f.keyword !== "TTV" ? ` <small>("${esc(f.keyword)}")</small>` : ""}<br><small>${esc(f.advice)}</small></div>`;
    return (
      (danger.length
        ? `<div class="ak-rf ak-rf-danger"><div class="ak-rf-title">⚠ TANDA BAHAYA — pertimbangkan rujuk / IGD</div>${danger.map(row).join("")}</div>`
        : "") +
      (warn.length ? `<div class="ak-rf ak-rf-warn"><div class="ak-rf-title">⚠ Perhatian</div>${warn.map(row).join("")}</div>` : "") +
      (held ? `<div class="ak-rf-held">Obat saran TIDAK dicentang otomatis. Centang manual bila sesuai.</div>` : "")
    );
  }

  // Hasil: { key, keyword, others: [kunci lain yang juga cocok] } atau null.
  // options.vitals = hasil assessVitals(): demam dari suhu (tier 4) dan TD tinggi
  // (tier 2,5: di bawah keluhan akut & HT/DM tertulis, di atas pusing/pegal).
  function detectDiagnosisFromComplaint(rawText, options = {}) {
    const lower = String(rawText || "").toLowerCase().replace(/\u00a0/g, " ");
    const vit = options.vitals || null;
    if (!lower.trim() && !vit?.fever && !vit?.hypertension) return null;
    const found = [];
    for (const d of DIAGNOSIS_FROM_COMPLAINT) {
      // kata lemah untuk diagnosis yang sudah cocok; v0.5.0: entri ber-tier lebih kecil menggantikan.
      const same = found.findIndex((f) => f.key === d.key);
      if (same >= 0 && found[same].tier <= d.tier) continue;
      const re = new RegExp(d.pattern.source, "g");
      let m;
      while ((m = re.exec(lower))) {
        if (!m[0]) {
          re.lastIndex++;
          continue;
        }
        if (!isKeywordNegated(lower, m.index, m.index + m[0].length)) {
          if (same >= 0) found.splice(same, 1);
          found.push({ key: d.key, keyword: m[0], tier: d.tier, pos: m.index, order: found.length });
          break;
        }
      }
    }
    if (vit?.hypertension && !found.some((f) => f.key === "HT"))
      found.push({ key: "HT", keyword: `TD ${vit.bp}`, tier: 2.5, pos: Infinity, order: found.length });
    if (vit?.fever && !found.some((f) => f.key === "FEVER"))
      found.push({ key: "FEVER", keyword: `suhu ${String(vit.temp).replace(".", ",")} °C`, tier: 4, pos: Infinity, order: found.length });
    if (!found.length) return null;
    // Tier kecil dulu; tier 2 (HT/DM) menurut posisi tulisan, tier lain menurut urutan daftar.
    found.sort((a, b) => a.tier - b.tier || (a.tier === 2 ? a.pos - b.pos : a.order - b.order));
    const { key, keyword } = found[0];
    return {
      key,
      keyword,
      others: found.slice(1).map((f) => f.key),
      // v0.7.0: semua yang cocok (untuk banyak diagnosis & banding)
      all: found.map((f) => ({ key: f.key, keyword: f.keyword, tier: f.tier, pos: f.pos })),
    };
  }

  // Jika obat `when` disarankan, obat `drop` tidak disarankan (isi tumpang tindih).
  const ANAMNESIS_SUGGESTION_OVERLAPS = [
    {
      when: "ALPARA_DEWASA",
      drop: ["PARACETAMOL_DEWASA"],
      note: "Paracetamol tidak disarankan terpisah karena Alpara sudah mengandung paracetamol",
    },
    {
      when: "IBUPROFEN_400",
      drop: ["DICLOFENAC_50"],
      note: "Diclofenac tidak disarankan bersamaan dengan Ibuprofen (sama-sama NSAID)",
    },
    {
      when: "BAPIL_2_ANAK",
      drop: ["ISPA_ANAK"],
      note: "Racikan ISPA Anak diganti Racikan Bapil 2 (berisi ambroxol untuk dahak)",
    },
  ];

  // ============================================================
  // 2. JEMBATAN MEDISIN — membaca & mengisi lewat state Vue 2 / Vuex
  // ============================================================
  // Medisin ("App Sintasi") = Vue 2 + Quasar v1 + Vuex. Form halaman proses
  // terikat ke store.state.pelayanan.pasien dan data komponen (Diagnosa, Resep,
  // Racikan), jadi script mengisi STATE-nya, bukan mengetik di DOM.
  // Script TIDAK PERNAH memanggil fungsi simpan/submit milik Medisin.

  const LOG = (...args) => console.log("[AUTO KLINIK]", ...args);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  async function waitFor(fn, timeout = 8000, step = 150, label = "elemen") {
    const start = Date.now();
    let lastErr;
    while (Date.now() - start < timeout) {
      try {
        const v = fn();
        if (v) return v;
      } catch (e) {
        lastErr = e;
      }
      await sleep(step);
    }
    throw new Error(`Timeout menunggu ${label}${lastErr ? ": " + lastErr.message : ""}`);
  }

  const MEDISIN_HOST = "app.medisin.id";
  // /admin/pelayanan/proses/<tab>/<base64 id_kunjungan>
  const PROSES_PATH = /^\/admin\/pelayanan\/proses(?:-dokter)?\/[^/]+\/([^/]+)/;

  // Id kunjungan dari URL (pure, diuji).
  function kunjunganIdFromPath(pathname) {
    const m = String(pathname || "").match(PROSES_PATH);
    if (!m) return null;
    try {
      return atob(decodeURIComponent(m[1])) || null;
    } catch (_) {
      return null;
    }
  }
  const urlKunjunganId = () => kunjunganIdFromPath(location.pathname);

  function vueRoot() {
    try {
      return document.querySelector("#q-app")?.__vue__?.$root || null;
    } catch (_) {
      return null;
    }
  }

  // Semua komponen Vue di halaman (pohon $children dari root).
  function allVm() {
    const root = vueRoot();
    const out = [];
    if (!root) return out;
    const walk = (v) => {
      out.push(v);
      for (const c of v.$children || []) walk(c);
    };
    walk(root);
    return out;
  }
  // Komponen Medisin dikenali dari name ATAU tag pendaftarannya (mis. "Resep").
  const vmName = (v) => v?.$options?.name || v?.$options?._componentTag || "";
  const findVm = (name) => allVm().find((v) => vmName(v) === name) || null;

  const storePasien = () => vueRoot()?.$store?.state?.pelayanan?.pasien || null;

  // Sesaat setelah pindah pasien, store masih berisi pasien SEBELUMNYA. Data hanya
  // dipakai bila id kunjungan di store sama dengan yang ada di URL.
  function pasienAktif() {
    const p = storePasien();
    const id = urlKunjunganId();
    return p && id && String(p.id_kunjungan) === id ? p : null;
  }

  async function waitPasienReady(timeout = 15000) {
    if (!vueRoot())
      throw new Error("Aplikasi Medisin tidak terbaca. Pastikan script dijalankan dengan mode inject \"page\".");
    try {
      return await waitFor(pasienAktif, timeout, 200, "data pasien");
    } catch (_) {
      throw new Error("Data pasien di halaman ini belum selesai dimuat. Tunggu sebentar lalu coba lagi.");
    }
  }

  function needPasien() {
    const p = pasienAktif();
    if (!p) throw new Error("Data pasien di halaman ini belum selesai dimuat. Tunggu sebentar lalu coba lagi.");
    return p;
  }

  function needVm(name, label) {
    needPasien();
    const v = findVm(name);
    if (!v) throw new Error(`Bagian ${label} tidak ada di tab ini. Buka tab DOKTER pada halaman pelayanan pasien.`);
    return v;
  }

  const isBlank = (v) => v == null || String(v).trim() === "";
  // Set reaktif (kunci yang belum ada di objek tetap terpantau Vue).
  function setReactive(obj, key, value) {
    const root = vueRoot();
    if (root?.$set) root.$set(obj, key, value);
    else obj[key] = value;
  }

  // ============================================================
  // 3. FORM PELAYANAN — kesadaran, prognosa, status pulang, anamnesa, diagnosa
  // ============================================================

  // QSelect yang v-model-nya cocok (mis. "pasien.jenis_prognosa").
  function findSelectByModel(re) {
    return (
      allVm().find((v) => v.$options?.name === "QSelect" && re.test(v.$vnode?.data?.model?.expression || "")) ||
      null
    );
  }

  // Isi pilihan pasien[field] dengan opsi yang labelnya cocok `wantRe`, HANYA bila
  // masih kosong. Mengembalikan {kept} bila dokter sudah memilih nilai lain.
  function setSelectIfBlank(field, wantRe, label) {
    const p = needPasien();
    const sel = findSelectByModel(new RegExp(`(?:^|\\.)pasien\\.${field}$`));
    const opts = sel?.$props?.options || [];
    const ov = sel?.$props?.optionValue || "value";
    const ol = sel?.$props?.optionLabel || "label";
    const pick = (o, key) => (typeof key === "function" ? key(o) : o && typeof o === "object" ? o[key] : o);
    const cur = p[field];
    if (!isBlank(cur)) {
      const curVal = cur && typeof cur === "object" ? pick(cur, ov) : cur;
      const o = opts.find((x) => String(pick(x, ov)) === String(curVal));
      const shown = o ? String(pick(o, ol)) : String(curVal);
      return o && !wantRe.test(shown) ? { kept: shown } : false;
    }
    if (!sel) throw new Error(`Kolom ${label} tidak ditemukan`);
    const want = opts.find((x) => wantRe.test(String(pick(x, ol))));
    if (!want) throw new Error(`Pilihan ${label} yang sesuai tidak ada di daftar`);
    setReactive(p, field, sel.$props.emitValue ? pick(want, ov) : want);
    LOG(`${label} -> ${pick(want, ol)}`);
    return true;
  }

  const setConsciousness = async () => setSelectIfBlank("kesadaran_id", /compos\s*mentis/i, "Kesadaran");
  const setPrognosis = async () => setSelectIfBlank("jenis_prognosa", /bonam/i, "Jenis Prognosa");
  const setDischarge = async () => setSelectIfBlank("status_pulang", /^(?:berobat|rawat) jalan$/i, "Status Pulang");

  // Keluhan Utama (pasien.keluhan) -> Anamnesa (pasien.keluhan_lainya) bila masih kosong.
  async function copyChiefComplaintToAnamnesis() {
    const p = needPasien();
    const chief = String(p.keluhan || "").trim();
    if (!chief) {
      LOG("Resume: Keluhan Utama kosong -> Anamnesa tidak disalin");
      return false;
    }
    const current = String(p.keluhan_lainya || "").trim();
    if (current === chief) return false;
    if (current) {
      LOG("Resume: Anamnesa sudah diisi -> tidak ditimpa");
      return { kept: current.length > 40 ? current.slice(0, 40) + "…" : current };
    }
    setReactive(p, "keluhan_lainya", chief);
    return true;
  }

  // Keluhan yang diubah di Paket Resep -> Keluhan Utama dan Anamnesa.
  function writeComplaintToPage(textNew, textBefore) {
    const p = pasienAktif();
    if (!p) return false;
    // v0.4.2 (permintaan dokter): teks yang diedit di panel menjadi Keluhan Utama DAN Anamnesa.
    setReactive(p, "keluhan", textNew);
    setReactive(p, "keluhan_lainya", textNew);
    return true;
  }

  // ---------------- DIAGNOSA (ICD-10) ----------------
  const ICD_CODE = /^[A-Z]\d{2}(?:\.\d{1,2})?$/;
  const icdOptionCode = (o) => {
    const direct = String(o?.icd_kode || o?.value || "").toUpperCase().trim();
    if (ICD_CODE.test(direct)) return direct;
    const m = String(o?.label || "").toUpperCase().match(/\b[A-Z]\d{2}(?:\.\d{1,2})?\b/);
    return m ? m[0] : "";
  };

  // Kode template "J06" cocok dengan "J06" maupun turunannya "J06.9" (pure, diuji).
  function icdCodeMatches(templateCode, pageCode) {
    const t = String(templateCode || "").toUpperCase().trim();
    const c = String(pageCode || "").toUpperCase().trim();
    if (!t || !c) return false;
    return c === t || (!t.includes(".") && c.startsWith(t + "."));
  }

  // Opsi ICD untuk kode template: kode persis; bila kode 3 karakter tidak ada sebagai
  // pilihan, dipakai turunan ".9" (tidak spesifik). Tidak pernah memilih yang lain. (pure)
  function pickIcdOption(options, code) {
    const want = String(code || "").toUpperCase().trim();
    const list = options || [];
    return (
      list.find((o) => icdOptionCode(o) === want) ||
      (!want.includes(".") ? list.find((o) => icdOptionCode(o) === want + ".9") : null) ||
      null
    );
  }

  // Kode ICD dari baris diagnosa yang SUDAH tersimpan (nama kolom bisa berbeda).
  function savedIcdCode(d) {
    for (const k of ["icd_kode", "icdx_kode", "kode_icdx", "kd_diag", "kdDiag", "kode"]) {
      const v = String(d?.[k] || "").toUpperCase().trim();
      if (ICD_CODE.test(v)) return v;
    }
    for (const v of Object.values(d || {})) {
      const s = typeof v === "string" ? v.toUpperCase().trim() : "";
      if (ICD_CODE.test(s)) return s;
    }
    return "";
  }

  // Diagnosa di halaman: yang sudah tersimpan + yang baru terisi di baris input.
  function selectedIcdEntries() {
    const dg = pasienAktif() ? findVm("Diagnosa") : null;
    if (!dg) return [];
    const out = [];
    const push = (code, name) => {
      if (!code || out.some((e) => e.code === code)) return;
      out.push({ code, name: String(name || "").trim(), role: out.length ? "Sekunder" : "Primer" });
    };
    for (const d of Array.isArray(dg.data) ? dg.data : [])
      push(savedIcdCode(d), d?.en || d?.icd_en || d?.kasus || d?.nama || d?.ind || "");
    for (const r of dg.input_icdx || []) if (r?.val) push(icdOptionCode(r.val), r.val.en || r.kasus || "");
    return out;
  }

  // Cari ICD lewat fungsi Medisin sendiri (otomatis memakai daftar PCare untuk pasien BPJS).
  async function searchIcd(code) {
    const dg = needVm("Diagnosa", "Diagnosa");
    dg.icdx_opt = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Pencarian ICD ${code} terlalu lama`)), 25000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      Promise.resolve(
        dg.loadIcdx(
          code,
          (apply) => {
            try {
              if (typeof apply === "function") apply();
            } finally {
              done();
            }
          },
          done,
        ),
      ).catch((e) => {
        clearTimeout(timer);
        reject(new Error(`Pencarian ICD ${code} gagal: ${e?.message || e}`));
      });
    });
    return Array.isArray(dg.icdx_opt) ? dg.icdx_opt : [];
  }

  // ICD yang diisi SCRIPT di halaman ini. Hanya ini yang boleh diganti otomatis
  // saat keluhan diubah; diagnosa pilihan dokter tidak disentuh.
  const autoDx = { href: "", codes: new Set() };
  function autoDxForPage() {
    if (autoDx.href !== location.pathname) {
      autoDx.href = location.pathname;
      autoDx.codes.clear();
    }
    return autoDx;
  }

  // Isi satu baris Diagnosa dengan kode pertama dx.icd yang tersedia. TIDAK menekan SIMPAN.
  async function fillDiagnosis(dx) {
    const dg = needVm("Diagnosa", "Diagnosa");
    const codes = dx.icd.map((c) => c.toUpperCase());
    const existing = selectedIcdEntries().find((e) => codes.some((c) => icdCodeMatches(c, e.code)));
    if (existing) return { diagCode: null, icdCode: existing.code, skipped: true, diagnosisText: existing.name };

    const errors = [];
    for (const code of codes) {
      let opt = null;
      try {
        opt = pickIcdOption(await searchIcd(code), code);
      } catch (e) {
        errors.push(e.message);
        continue;
      }
      if (!opt) {
        errors.push(`ICD ${code} tidak ada di daftar Medisin.`);
        continue;
      }
      let row = (dg.input_icdx || []).find((r) => !r.val);
      if (!row) {
        dg.addColom();
        row = dg.input_icdx[dg.input_icdx.length - 1];
      }
      row.val = opt;
      try {
        dg.setIcdx(opt, row);
      } catch (_) {
        row.kasus = opt.en || row.kasus;
      }
      if (!row.kasus && opt.en) row.kasus = opt.en;
      row.tacc = "-1"; // Tanpa TACC (bawaan Medisin)
      const icdCode = icdOptionCode(opt);
      autoDxForPage().codes.add(icdCode);
      LOG(`Diagnosa terisi: ${icdCode} ${opt.en || ""} (belum disimpan)`);
      return { diagCode: null, icdCode, skipped: false, diagnosisText: opt.en || dx.query || "" };
    }
    throw new Error(errors.join(" "));
  }

  // Keluhan diubah di Paket Resep -> diagnosa ikut diperbarui. Baris yang dulu diisi
  // script (belum disimpan) diganti; diagnosa dokter / yang sudah tersimpan dibiarkan.
  // v0.7.0: keluhan diubah -> SEMUA diagnosis dari keluhan diperbarui. Baris yang dulu
  // diisi script (belum disimpan) dan tidak dipakai lagi dikosongkan; diagnosa dokter /
  // yang sudah tersimpan dibiarkan. TIDAK menyimpan.
  async function updateDiagnosisFromComplaint(complaint) {
    const vitals = assessVitals(readVitalsFromPage(), getPatientAgeFromIdentity()?.ageYears ?? null);
    const dxs = detectDiagnoses(complaint, vitals)
      .list.map((f) => DIAGNOSIS_TEMPLATES.find((d) => d.key === f.key))
      .filter(Boolean);
    if (!dxs.length) return { dx: null, dxs: [], note: "diagnosis tidak dikenali dari keluhan; Diagnosa tidak diubah" };
    const page = selectedIcdEntries();
    const isOn = (dx) => dx.icd.some((c) => page.some((e) => icdCodeMatches(c, e.code)));
    if (dxs.every(isOn)) return { dx: dxs[0], dxs, note: `${dxs.map((d) => d.label).join(", ")} sudah terisi` };
    const dg = needVm("Diagnosa", "Diagnosa");
    const auto = autoDxForPage();
    const saved = new Set((Array.isArray(dg.data) ? dg.data : []).map(savedIcdCode));
    const doctorIcd = page.filter((e) => !auto.codes.has(e.code) || saved.has(e.code));
    const wanted = (code) => dxs.some((d) => d.icd.some((c) => icdCodeMatches(c, code)));
    for (const code of [...auto.codes]) {
      if (wanted(code)) continue;
      const row = (dg.input_icdx || []).find((r) => r.val && icdOptionCode(r.val) === code);
      if (row && !saved.has(code)) {
        row.val = null;
        row.kasus = null;
      }
      auto.codes.delete(code);
    }
    const r = await fillDiagnoses(dxs);
    if (!r.filled.length && r.failed.length) throw r.failed[0].error;
    return {
      dx: dxs[0],
      dxs,
      note:
        r.filled.map((x) => `${x.dx.label} (ICD ${x.icdCode})`).join(", ") +
        (r.failed.length ? ` · gagal diisi: ${r.failed.map((x) => x.dx.label).join(", ")}` : "") +
        (doctorIcd.length ? ` · diagnosa lain dibiarkan: ${doctorIcd.map((e) => e.code).join(", ")}` : ""),
    };
  }

  // v0.7.0: isi beberapa diagnosis berurutan (yang pertama = primer). TIDAK menyimpan.
  async function fillDiagnoses(dxList) {
    const filled = [];
    const failed = [];
    for (const dx of dxList) {
      try {
        filled.push({ dx, ...(await fillDiagnosis(dx)) });
      } catch (e) {
        failed.push({ dx, error: e });
      }
    }
    return { filled, failed };
  }

  // v0.7.1: diagnosa TERSIMPAN yang ditandai ✕ di panel ("akan dihapus"); dihapus
  // saat dokter menekan SIMPAN SEMUA. Tanda hanya di memori halaman ini.
  const dxDeleteMarks = { href: "", codes: new Set() };
  function dxDeleteMarksForPage() {
    if (dxDeleteMarks.href !== location.pathname) {
      dxDeleteMarks.href = location.pathname;
      dxDeleteMarks.codes.clear();
    }
    return dxDeleteMarks.codes;
  }
  function toggleSavedDiagnosisDelete(code) {
    const marks = dxDeleteMarksForPage();
    if (marks.has(code)) marks.delete(code);
    else marks.add(code);
    return marks.has(code);
  }

  // Template diagnosis untuk ICD yang terisi di halaman (urut Primer, Sekunder), tanpa yang akan dihapus.
  function pageDiagnosisTemplates() {
    const marks = dxDeleteMarksForPage();
    return selectedIcdEntries()
      .filter((e) => !marks.has(e.code))
      .map((e) => DIAGNOSIS_TEMPLATES.find((d) => d.icd.some((c) => icdCodeMatches(c, e.code))))
      .filter((d, i, a) => d && a.indexOf(d) === i);
  }

  function savedIcdCodesOnPage() {
    const dg = pasienAktif() ? findVm("Diagnosa") : null;
    return new Set((Array.isArray(dg?.data) ? dg.data : []).map(savedIcdCode));
  }

  // Hapus satu diagnosa yang BELUM tersimpan dari baris input Diagnosa (permintaan dokter).
  // Diagnosa yang sudah tersimpan TIDAK dihapus script (hapus lewat ikon Medisin sendiri).
  function removeUnsavedDiagnosis(code) {
    const dg = needVm("Diagnosa", "Diagnosa");
    const saved = new Set((Array.isArray(dg.data) ? dg.data : []).map(savedIcdCode));
    if (saved.has(code)) return { code, removed: false, saved: true };
    const rows = dg.input_icdx || [];
    const row = rows.find((r) => r.val && icdOptionCode(r.val) === code);
    if (!row) return { code, removed: false };
    if (rows.length > 1 && typeof dg.removeColom === "function") dg.removeColom(row);
    else {
      row.val = null;
      row.kasus = null;
      row.tacc = "-1";
    }
    autoDxForPage().codes.delete(code);
    LOG(`Diagnosa ${code} dihapus dari isian (belum disimpan)`);
    return { code, removed: true };
  }

  // Tambah diagnosis pilihan dokter (banding/pencarian) TANPA mengganti yang sudah ada.
  // Tidak dihitung "isian script", jadi tidak diganti otomatis saat keluhan diubah.
  async function addDiagnosisChoice(dx) {
    const page = selectedIcdEntries();
    if (dx.icd.some((c) => page.some((e) => icdCodeMatches(c, e.code)))) return { dx, added: false, note: `${dx.label} sudah terisi` };
    const r = await fillDiagnosis(dx);
    autoDxForPage().codes.delete(r.icdCode);
    return { dx, added: true, note: `${dx.label} (ICD ${r.icdCode}) ditambahkan` };
  }

  // Template ISPA lama (tidak ada di menu; dipertahankan untuk runTemplate("ispa")).
  async function setDiagnosisAndIcd() {
    await fillDiagnosis(DIAGNOSIS_TEMPLATES.find((d) => d.key === "ISPA"));
    await setPrognosis();
  }

  // ---------------- TINDAKAN (tarif jasa konsultasi) ----------------
  // Nama tarif mengikuti penjamin: "BPJS - Dokter Umum Jasa Konsultasi",
  // "Dokter Umum Jasa Konsultasi" (UMUM), "BPJS TK - …", "Inhealth - …". (pure, diuji)
  function serviceNameFor(penjamin) {
    const base = String(TEMPLATE.service || "").replace(/^BPJS\s*-\s*/i, "").trim();
    const prefix = penjaminPrefix(penjamin);
    return prefix ? `${prefix} - ${base}` : base;
  }

  async function warmServiceList() {}

  // Isi satu baris Tindakan dengan jasa konsultasi dokter umum sesuai penjamin.
  // Hanya nama tarif yang SAMA PERSIS; hanya di poli umum; tidak dobel. TIDAK menekan SIMPAN.
  async function addService() {
    const p = needPasien();
    const td = findVm("Tindakan");
    if (!td) throw new Error("bagian Tindakan tidak ada di tab ini");
    const poli = String(p.poli_nm || p.nama_poli || "");
    if (poli && !/umum/i.test(poli)) {
      LOG(`Tindakan: poli "${poli}" bukan poli umum -> jasa konsultasi tidak diisi`);
      return false;
    }
    const name = serviceNameFor(p.penjamin_nm);
    const same = (x) => drugNameKey(x) === drugNameKey(name);
    const savedHas = (Array.isArray(p.tindakan) ? p.tindakan : []).some(
      (t) => t && Object.values(t).some((v) => typeof v === "string" && same(v)),
    );
    if (savedHas || (td.input_tindakan || []).some((r) => r.val && same(tindakanRowName(td, r)))) return false;

    const base = serviceNameFor("UMUM");
    td.tarif_opt = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("pencarian tarif terlalu lama")), 15000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      td.loadTarif(
        base,
        (apply) => {
          try {
            if (typeof apply === "function") apply();
          } finally {
            done();
          }
        },
        done,
      );
    });
    const opt = (Array.isArray(td.tarif_opt) ? td.tarif_opt : []).find((o) => same(o?.tarif_nm));
    if (!opt) throw new Error(`tarif "${name}" tidak ada di daftar tarif`);
    let row = (td.input_tindakan || []).find((r) => !r.val);
    if (!row) {
      td.addColom();
      row = td.input_tindakan[td.input_tindakan.length - 1];
    }
    // Kolom Jenis Tindakan Medisin memakai emit-value: nilainya tarif_id (bukan objek).
    // Dengan objek, validasi Medisin menolak ("Jenis Tindakan tidak boleh kosong").
    row.val = opt.tarif_id;
    TINDAKAN_NAMES.set(row, opt.tarif_nm);
    // Tampilan HP memakai komponen tarif-tindakan dengan daftar opsi sendiri.
    const walk = (v) => {
      for (const c of v?.$children || []) {
        if (Array.isArray(c.tarif_opt) && !c.tarif_opt.some((o) => o?.tarif_id === opt.tarif_id)) c.tarif_opt.push(opt);
        walk(c);
      }
    };
    walk(td);
    try {
      td.onUpdateInput(opt, row); // harga tindakan
    } catch (e) {
      LOG("Harga tindakan tidak terisi otomatis: " + (e?.message || e));
    }
    LOG(`Tindakan terisi: ${opt.tarif_nm} (belum disimpan)`);
    return true;
  }
  // Baris tindakan yang diisi tetapi belum disimpan dokter (bagian Tindakan punya SIMPAN sendiri).
  // Nama tarif baris tindakan (nilai baris = tarif_id, atau objek pada versi lama). (dipakai tes)
  const TINDAKAN_NAMES = new WeakMap();
  function tindakanRowName(td, r) {
    const v = r?.val;
    if (!v) return "";
    if (typeof v === "object") return String(v.tarif_nm || "");
    const o = (td?.tarif_opt || []).find((x) => String(x?.tarif_id) === String(v));
    return String(o?.tarif_nm || TINDAKAN_NAMES.get(r) || v);
  }
  function unsavedServiceNote() {
    const td = findVm("Tindakan");
    const names = (td?.input_tindakan || []).filter((r) => r?.val).map((r) => tindakanRowName(td, r));
    if (!names.length) return "";
    if (serviceAutoSave.running) return ` Tindakan (${names.join(", ")}) sedang disimpan otomatis.`;
    return ` Tindakan diisi (${names.join(", ")}): tekan SIMPAN di bagian Tindakan.`;
  }
  function validateAndReport() {}

  // ============================================================
  // 4. RESEP & RACIKAN
  // ============================================================

  function isMedicalSupplyItem(drug) {
    const key = norm(drug?.key || "");
    return ["strip ", "alkohol swab", "blood lancet", "spuit ", "handscoon", "pot plastik"].some((k) =>
      key.includes(k),
    );
  }

  // Sediaan sirup (satuan pemakaian ml).
  function isSyrupMedication(drug) {
    const key = norm(drug?.key || "");
    const unit = norm(drug?.unit || "");
    const usage = norm(drug?.usageUnit || "");
    if (usage && usage !== "ml") return false;
    return ["ml", "bottle", "botol"].includes(unit) || /syrup|sirup|\bsyr\b|suspensi|\bsusp\b/.test(key);
  }

  function getItemUnit(itemKey) {
    return String(ITEMS?.[itemKey]?.unit || "").trim();
  }

  function buildDrugForItem(itemKey, recipe) {
    const item = ITEMS[itemKey];
    if (!item) throw new Error(`Item database tidak ditemukan: ${itemKey}`);
    return {
      key: item.target,
      search: item.keyword,
      freq: recipe.freq,
      dose: recipe.dose,
      days: recipe.days,
      total: recipe.total,
      instruction: recipe.instruction,
      unit: item.unit,
      usageUnit: item.usageUnit || "",
    };
  }

  function collectBhpForActions(actionKeys) {
    const totals = new Map();
    const labels = [];
    for (const key of [...new Set(actionKeys || [])]) {
      const action = PACKAGE_ACTIONS.find((x) => x.key === key);
      const tpl = action ? RECIPE_TEMPLATES[action.key] : null;
      if (!action || !tpl?.medicines?.length) continue;
      labels.push(action.label);
      for (const m of tpl.medicines) {
        const qty = Number(m.total || m.dose || 1) || 1;
        totals.set(m.item, (totals.get(m.item) || 0) + qty);
      }
    }
    return { labels, items: [...totals].map(([item, total]) => ({ item, total: String(total) })) };
  }

  function parseStockText(raw) {
    const m = String(raw || "").match(/sisa\s*:?\s*(-?[\d.,]+)/i);
    if (!m) return null;
    const n = Number(m[1].replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }

  // ---------------- SIGNA ----------------
  // Medisin hanya punya SATU kolom signa (teks). Disusun dari template lama:
  // "<frekuensi> x <dosis> [satuan] [instruksi]", mis. "3 x 1 setelah makan",
  // "3 x 5 ml setelah makan", "2 x 1 oles". (pure, diuji)
  function signaText(freq, dose, unitWord, instruction) {
    const f = String(freq ?? "").trim();
    const d = String(dose ?? "").trim();
    const head = f && d ? `${f} x ${d}` : f || d;
    return [head, String(unitWord || "").trim().toLowerCase(), String(instruction || "").trim().toLowerCase()]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildSigna(drug) {
    if (isMedicalSupplyItem(drug)) return "";
    const usage = norm(drug.usageUnit || "");
    const unitWord = usage || (isSyrupMedication(drug) ? "ml" : "");
    // Sama seperti versi Klinik Pintar: instruksi kosong = "setelah makan" (kecuali obat oles/tetes).
    const instruction = drug.instruction || (usage && usage !== "ml" ? "" : "SETELAH MAKAN");
    return signaText(drug.freq, drug.dose, unitWord, instruction);
  }

  // Bila master signa Medisin punya tulisan yang sama (beda huruf besar/spasi saja),
  // tulisan master yang dipakai. (pure, diuji)
  const signaKey = (s) => String(s || "").toLowerCase().replace(/[\s.]+/g, "");
  function matchSignaMaster(signaOptions, wanted) {
    const w = signaKey(wanted);
    if (!w) return "";
    const hit = (signaOptions || []).find((o) => signaKey(o?.nama ?? o) === w);
    return hit ? String(hit.nama ?? hit) : wanted;
  }

  // ---------------- PEMETAAN NAMA OBAT ----------------
  // Master obat klinik memakai awalan per penjamin dengan stok terpisah:
  // "BPJS -- X" (BPJS), "X" (UMUM), "BPJS TK -- X", "IMR -- X", "IDN -- X".
  // Aturan: dipilih otomatis HANYA obat bernama persis "<awalan penjamin> -- <nama template>"
  // (UMUM: tanpa awalan). Selain itu dokter memilih sekali dari daftar Medisin; pilihannya
  // disimpan di browser ini (localStorage) per klinik + penjamin.
  const DRUG_MAP_PREFIX = "auto-klinik-medisin:obat:";
  const drugNameKey = (s) => String(s || "").replace(/\s+/g, " ").trim().toUpperCase();
  const itemBaseName = (itemKey) =>
    String(ITEMS[itemKey]?.target || itemKey)
      .replace(/^BPJS\s*--\s*/i, "")
      .trim();

  // "BPJS -- ZINC 20 MG" -> {prefix:"BPJS", base:"ZINC 20 MG"}; tanpa awalan -> prefix "". (pure, diuji)
  function splitProductPrefix(name) {
    const text = String(name || "").trim();
    const m = text.match(/^(.+?)\s*--\s*(.+)$/);
    return m ? { prefix: drugNameKey(m[1]), base: m[2].trim() } : { prefix: "", base: text };
  }

  // Awalan nama obat/tarif untuk penjamin pasien. (pure, diuji)
  function penjaminPrefix(penjamin) {
    const p = drugNameKey(penjamin);
    if (!p || p === "UMUM") return "";
    if (/^BPJS(?: KESEHATAN)?$/.test(p)) return "BPJS";
    if (/^BPJS\b.*\b(?:TK|KET|KETENAGAKERJAAN)\b/.test(p)) return "BPJS TK";
    return p;
  }

  // Obat bernama persis "<awalan penjamin> -- <nama>" (UMUM: tanpa awalan). (pure, diuji)
  function pickProductForPenjamin(options, baseName, penjamin) {
    const want = penjaminPrefix(penjamin);
    const base = drugNameKey(baseName);
    return (
      (options || []).find((o) => {
        const s = splitProductPrefix(productName(o));
        return s.prefix === want && drugNameKey(s.base) === base;
      }) || null
    );
  }

  // Kata pencarian awal untuk daftar pilihan: 6 huruf pertama dari kata pertama (≥3 huruf)
  // nama obat, supaya beda ejaan tetap ketemu (CETIRIZINE -> "CETIRI" cocok "CETIRIZIN"). (pure)
  function drugSearchWord(name) {
    const words = String(name || "").split(/[^A-Za-z]+/).filter(Boolean);
    return (words.find((w) => w.length >= 3) || String(name || "").trim()).slice(0, 6);
  }

  function drugMapStorageKey() {
    return DRUG_MAP_PREFIX + String(storePasien()?.klinik_id || "klinik");
  }
  function loadDrugMap() {
    try {
      const v = JSON.parse(localStorage.getItem(drugMapStorageKey()) || "{}");
      return v && typeof v === "object" ? v : {};
    } catch (_) {
      return {};
    }
  }
  function saveDrugMap(map) {
    try {
      localStorage.setItem(drugMapStorageKey(), JSON.stringify(map));
    } catch (e) {
      LOG("Pemetaan obat tidak bisa disimpan: " + (e?.message || e));
    }
  }
  const currentPenjamin = () => String(pasienAktif()?.penjamin_nm || "UMUM").trim().toUpperCase();

  const productName = (opt) => String(opt?.value?.produk_nm || "").trim();
  const exactProduct = (options, name) =>
    (options || []).find((o) => drugNameKey(productName(o)) === drugNameKey(name)) || null;

  // Cari obat lewat fungsi Medisin sendiri (loadObat milik Resep/Racikan): hasilnya
  // sudah disaring penjamin & hanya obat yang punya stok di lokasi non-gudang.
  async function searchProducts(vm, query, kategori) {
    const q = String(query || "").trim();
    if (q.length < 2) return [];
    const keep = Array.isArray(vm.obat_opt) ? vm.obat_opt.slice() : [];
    let got = null;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Pencarian obat "${q}" gagal/terlalu lama`)), 15000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      Promise.resolve(
        vm.loadObat(
          q,
          (apply) => {
            try {
              if (typeof apply === "function") apply();
              got = Array.isArray(vm.obat_opt) ? vm.obat_opt.slice() : [];
            } finally {
              done();
            }
          },
          done,
          kategori, // "BHP" untuk daftar BHP; kosong untuk obat
        ),
      ).catch((e) => {
        clearTimeout(timer);
        reject(new Error(`Pencarian obat "${q}" gagal: ${e?.message || e}`));
      });
    });
    // Opsi lama digabung kembali agar label baris yang sudah terisi tetap tampil.
    const merged = (got || []).slice();
    for (const o of keep) if (!merged.some((x) => x.produk_id === o.produk_id)) merged.push(o);
    vm.obat_opt = merged;
    return got || [];
  }

  // Dialog: dokter memilih obat Medisin untuk satu nama template. null = dilewati.
  function askDrugMapping({ base, penjamin, staleName, candidates, search }) {
    return new Promise((resolve) => {
      document.getElementById("ak-drugmap")?.remove();
      const shade = document.createElement("div");
      shade.id = "ak-drugmap";
      shade.innerHTML = `
        <div class="akd-card" role="dialog" aria-modal="true">
          <div class="akd-title">Pilih obat di Medisin</div>
          <div class="akd-sub">Template: <b>${escapePreviewHtml(base)}</b> · penjamin <b>${escapePreviewHtml(penjamin || "UMUM")}</b><br>Obat dengan nama ini untuk penjamin tersebut tidak ada di daftar Medisin${
            staleName ? ` (pilihan sebelumnya "${escapePreviewHtml(staleName)}" tidak ditemukan / stok kosong)` : ""
          }. Pilih obat yang sama. Pilihan diingat untuk berikutnya.</div>
          <input id="ak-drugmap-q" type="text" autocomplete="off" placeholder="Cari nama obat (min. 2 huruf)" value="${escapePreviewHtml(drugSearchWord(base))}">
          <div id="ak-drugmap-list" class="akd-list"></div>
          <div class="akd-foot">
            <span class="akd-hint">Hanya obat yang punya stok yang tampil.</span>
            <button id="ak-drugmap-skip" type="button">Lewati obat ini</button>
          </div>
        </div>`;
      (document.body || document.documentElement).appendChild(shade);
      const listEl = shade.querySelector("#ak-drugmap-list");
      const input = shade.querySelector("#ak-drugmap-q");
      let current = [];
      const finish = (opt) => {
        shade.remove();
        resolve(opt);
      };
      const render = (list, note = "") => {
        current = list || [];
        listEl.innerHTML = current.length
          ? current
              .map(
                (o, i) =>
                  `<button type="button" class="akd-opt" data-i="${i}"><span>${escapePreviewHtml(productName(o))}</span><small>stok ${escapePreviewHtml(o.totalStockSystem ?? "?")}</small></button>`,
              )
              .join("")
          : `<div class="akd-empty">${escapePreviewHtml(note || "Tidak ada obat yang cocok. Coba kata lain.")}</div>`;
      };
      render(candidates);
      listEl.addEventListener("click", (ev) => {
        const b = ev.target.closest?.(".akd-opt");
        if (b) finish(current[Number(b.dataset.i)] || null);
      });
      let timer = null;
      let seq = 0;
      input.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const q = input.value.trim();
          if (q.length < 2) return;
          const mine = ++seq;
          render([], "Mencari…");
          try {
            const r = await search(q);
            if (mine === seq) render(r);
          } catch (e) {
            if (mine === seq) render([], e?.message || String(e));
          }
        }, 350);
      });
      shade.querySelector("#ak-drugmap-skip").addEventListener("click", () => finish(null));
    });
  }

  // Opsi obat Medisin untuk satu item template; null bila dokter melewati.
  // v0.8.3 (permintaan dokter): stok obat untuk panel Paket Resep. Satu GET daftar
  // produk Medisin (sama dengan pencarian obat Medisin, tanpa batas 15 hasil). Hanya baca.
  let stockCache = null;
  async function loadStockOptions() {
    const p = pasienAktif();
    const vm = findVm("Resep") || findVm("Racikan");
    if (!p || !vm) return null;
    const cacheKey = `${p.penjamin_nm}|${p.antrian_poli_id}`;
    if (stockCache && stockCache.key === cacheKey && Date.now() - stockCache.at < 180000) return stockCache.opts;
    const params = { filter: "", penjamin: p.penjamin_nm, kategori_type: null, poli_id: p.antrian_poli_id, rowsPerPage: 5000 };
    const r = await vm.$klinik.get("master/product", { params });
    const opts = productOptionsFromList(r?.data?.data);
    stockCache = { key: cacheKey, at: Date.now(), opts };
    return opts;
  }
  // Bentuk opsi sama seperti loadObat Medisin: stok = jumlah stock_system lokasi non-gudang. (pure, diuji)
  function productOptionsFromList(list) {
    return (Array.isArray(list) ? list : []).map((a) => {
      const det = (a?.produk_detail || []).filter((d) => Number(d.is_storage) === 0);
      return {
        label: a?.produk_nm,
        value: a,
        produk_id: a?.produk_id,
        totalStockSystem: det.reduce((sum, d) => sum + (Number(d.stock_system) || 0), 0),
        hasValidDetails: det.length > 0,
      };
    });
  }
  // Produk Medisin untuk item master tanpa dialog: pemetaan dokter dulu, lalu nama persis penjamin. (pure)
  function productForItemSync(opts, itemKey, penjamin) {
    const mine = loadDrugMap()?.[penjamin]?.[itemKey] || "";
    if (mine) {
      const hit = exactProduct(opts, mine);
      if (hit) return hit;
    }
    return pickProductForPenjamin(opts, itemBaseName(itemKey), penjamin);
  }
  // Obat-obat (ITEMS) yang dipakai satu pilihan Paket Resep, untuk umur ini. (pure)
  function packageItemDrugKeys(item, ageYears) {
    const keys = new Set();
    const add = (k) => k && keys.add(k);
    const child = !(Number.isFinite(ageYears) && ageYears > 17);
    const ageOk = (k) => !child || !PEDIATRIC_MIN_AGE[k] || (Number.isFinite(ageYears) && ageYears >= PEDIATRIC_MIN_AGE[k]);
    switch (item?.type) {
      case "recipe":
        for (const m of RECIPE_TEMPLATES[item.recipeKey]?.medicines || []) add(m.item);
        break;
      case "recipe-inline":
        add(item.medicine?.item);
        break;
      case "racikan-static":
        for (const i of item.tpl?.ingredients || []) add(i.item);
        break;
      case "weight-racikan":
        for (const [k, t] of Object.entries(RACIKAN_TEMPLATES))
          if (k.startsWith(item.prefix)) for (const i of t.ingredients || []) if (ageOk(i.item)) add(i.item);
        break;
      case "weight-syrup":
        for (const [k, t] of Object.entries(RECIPE_TEMPLATES))
          if (k.startsWith(item.prefix)) for (const m of t.medicines || []) add(m.item);
        break;
      case "age-antacid":
        add("ANTASIDA_TABLET");
        break;
      case "age-antacid-syrup":
        add("ANTASIDA_SYRUP");
        break;
      case "age-zinc":
        add("ZINC_20");
        break;
    }
    return [...keys];
  }
  // "" bila boleh; selain itu keterangan "stok 0: …". Obat yang tidak ditemukan tidak dikunci. (pure, diuji)
  function itemStockBlock(item, opts, penjamin, ageYears) {
    if (!opts) return "";
    const empty = [];
    for (const k of packageItemDrugKeys(item, ageYears)) {
      if (ITEMS[k]?.regularOnly) continue;
      const opt = productForItemSync(opts, k, penjamin);
      if (opt && !(Number(opt.totalStockSystem) > 0)) empty.push(splitProductPrefix(productName(opt)).base);
    }
    return empty.length ? `stok 0: ${empty.join(", ")}` : "";
  }

  async function resolveProduct(vm, itemKey, kategori) {
    const base = itemBaseName(itemKey);
    const penjamin = currentPenjamin();
    const mine = loadDrugMap()?.[penjamin]?.[itemKey] || "";
    if (mine) {
      const hit = exactProduct(await searchProducts(vm, mine, kategori), mine);
      if (hit) return hit;
    }
    const found = await searchProducts(vm, base, kategori);
    const auto = pickProductForPenjamin(found, base, penjamin);
    if (auto) return auto;
    const want = penjaminPrefix(penjamin);
    const list = found.length ? found : await searchProducts(vm, drugSearchWord(base), kategori);
    // Obat dengan awalan penjamin pasien ditaruh paling atas.
    const candidates = list
      .slice()
      .sort(
        (a, b) =>
          Number(splitProductPrefix(productName(b)).prefix === want) -
          Number(splitProductPrefix(productName(a)).prefix === want),
      );
    const pick = await askDrugMapping({
      base,
      penjamin,
      staleName: mine,
      candidates,
      search: (q) => searchProducts(vm, q, kategori),
    });
    if (!pick) return null;
    const fresh = loadDrugMap();
    (fresh[penjamin] ||= {})[itemKey] = productName(pick);
    saveDrugMap(fresh);
    LOG(`Pemetaan obat disimpan (${penjamin}): ${base} -> ${productName(pick)}`);
    return pick;
  }

  // Baris resep kosong pertama; bila tidak ada, tambah baris.
  function nextEmptyRow(vm, listKey) {
    let row = (vm[listKey] || []).find((r) => !r.val);
    if (!row) {
      vm.addColom();
      row = vm[listKey][vm[listKey].length - 1];
    }
    return row;
  }

  function putProductInRow(vm, row, opt, qty) {
    if (!(vm.obat_opt || []).some((o) => o.produk_id === opt.produk_id)) vm.obat_opt = [...(vm.obat_opt || []), opt];
    row.val = opt.value;
    try {
      vm.loadBatchDetails(row); // batch pertama yang masih ada stok
    } catch (e) {
      LOG(`Batch ${productName(opt)} tidak terisi otomatis: ${e?.message || e}`);
    }
    const n = Number(String(qty ?? "").replace(",", "."));
    row.jumlah = Number.isFinite(n) && n > 0 ? n : 1;
  }

  // Obat sudah ada di resep (baris input atau daftar yang sudah tersimpan)?
  function productAlreadyInRecipe(rs, opt) {
    const id = opt.produk_id;
    const name = drugNameKey(productName(opt));
    if ((rs.input_resep || []).some((r) => r.val && r.val.produk_id === id)) return true;
    const saved = [...(Array.isArray(rs.resep) ? rs.resep : []), ...(Array.isArray(pasienAktif()?.resep) ? pasienAktif().resep : [])];
    return saved.some((x) => x && (x.produk_id === id || drugNameKey(x.produk_nm) === name));
  }

  // BHP untuk tindakan (strip, lancet, swab, spuit…): diisi di tab BHP bagian Resep.
  // TIDAK menekan SIMPAN. Mengembalikan catatan (yang sudah ada / belum terisi).
  async function addBhpItems(list) {
    const rs = needVm("Resep", "Resep");
    if (!Array.isArray(rs.input_bhp)) throw new Error("bagian BHP tidak ada di halaman ini");
    const p = needPasien();
    const notes = [];
    let filled = 0;
    for (const it of list || []) {
      const label = itemBaseName(it.item);
      let opt = null;
      try {
        opt = await resolveProduct(rs, it.item, "BHP");
      } catch (e) {
        notes.push(`${label} belum terisi (${String(e?.message || e).replace(/\.$/, "")})`);
        continue;
      }
      if (!opt) {
        notes.push(`${label} belum terisi (dilewati)`);
        continue;
      }
      const id = opt.produk_id;
      const saved = Array.isArray(p.tarif_bhp) ? p.tarif_bhp : [];
      if (
        rs.input_bhp.some((r) => r.produk_id && r.produk_id.produk_id === id) ||
        saved.some((x) => x && (x.produk_id === id || drugNameKey(x.produk_nm) === drugNameKey(productName(opt))))
      ) {
        notes.push(`${productName(opt)} sudah ada`);
        continue;
      }
      let row = rs.input_bhp.find((r) => !r.produk_id);
      if (!row) {
        rs.input_bhp.push({ produk_id: "", qty: 0, batches: [], produk_detail_id: "" });
        row = rs.input_bhp[rs.input_bhp.length - 1];
      }
      if (!(rs.obat_opt || []).some((o) => o.produk_id === id)) rs.obat_opt = [...(rs.obat_opt || []), opt];
      setReactive(row, "produk_id", opt);
      try {
        rs.batchDetailTarif(row); // batch yang masih ada stok
      } catch (_) {
        notes.push(`${productName(opt)}: stok kosong, batch belum terpilih`);
      }
      const n = Number(it.total);
      row.qty = Number.isFinite(n) && n > 0 ? n : 1;
      filled++;
      LOG(`BHP: ${productName(opt)} x ${row.qty}`);
    }
    if (filled)
      notify("BHP terisi di tab BHP (bagian Resep). Buka tab BHP, periksa, lalu tekan SIMPAN di sana.", "info", 15000);
    else if ((list || []).length && notes.every((n) => /belum terisi/.test(n))) throw new Error(notes.join("; "));
    return notes;
  }

  function findRacikanModal() {
    const rk = findVm("Racikan");
    return rk && (rk.modal_add || rk.modal_add_template) ? rk : null;
  }

  // Isi baris Resep (Obat Satuan). TIDAK menekan SIMPAN: dokter meninjau lebih dulu.
  async function addRecipeItems(medicines) {
    const rs = needVm("Resep", "Resep");
    const alreadyInRecipe = [];
    const lowStock = [];
    const notFilled = [];

    for (let i = 0; i < medicines.length; i++) {
      const recipe = medicines[i];
      const drug = buildDrugForItem(recipe.item, recipe);
      const label = itemBaseName(recipe.item);
      let opt = null;
      try {
        opt = await resolveProduct(rs, recipe.item);
      } catch (e) {
        notFilled.push(`${label} (${String(e?.message || e).replace(/\.$/, "")})`);
        continue;
      }
      if (!opt) {
        notFilled.push(`${label} (dilewati, belum dipilih di daftar Medisin)`);
        continue;
      }
      if (productAlreadyInRecipe(rs, opt)) {
        alreadyInRecipe.push(productName(opt));
        continue;
      }
      const row = nextEmptyRow(rs, "input_resep");
      putProductInRow(rs, row, opt, drug.total);
      row.signa = matchSignaMaster(rs.signa_opt, buildSigna(drug));
      const stock = Number(opt.totalStockSystem);
      if (Number.isFinite(stock) && Number(row.jumlah) > stock)
        lowStock.push(`${productName(opt)} (butuh ${row.jumlah}, stok ${stock})`);
      LOG(`RESEP ${i + 1}/${medicines.length}: ${productName(opt)} | ${row.jumlah} | ${row.signa}`);
      await sleep(60);
    }

    if (lowStock.length)
      notify(`Stok kurang, ganti obat/jumlah sebelum SIMPAN resep: ${lowStock.join(", ")}.`, "error", 15000);
    if (alreadyInRecipe.length)
      notify(`Sudah ada di resep, tidak ditambahkan lagi (periksa dosisnya): ${alreadyInRecipe.join(", ")}.`, "warn", 12000);
    if (notFilled.length) throw new Error("belum terisi: " + notFilled.join("; "));
    return { alreadyInRecipe };
  }

  // ---------------- RACIKAN ----------------
  // Satuan template lama -> Jenis Racikan Medisin. (pure, diuji)
  // v0.8.4 (permintaan dokter): puyer berisi >=2 obat dinamai singkatan obatnya,
  // mis. "GG-CTM-DEXA". (pure, diuji)
  const DRUG_SHORT = [
    [/PARACETAMOL/, "PCT"], [/IBUPROFEN/, "IBU"], [/GUAIFENESIN/, "GG"], [/\bCTM\b|CHLORPHENIRAMIN/, "CTM"],
    [/DEXAMETHASON/, "DEXA"], [/AMBROXOL/, "AMB"], [/CETIRIZIN/, "CTZ"], [/DOMPERIDON/, "DOMP"],
    [/RANITIDIN/, "RANI"], [/ANTASIDA/, "ANTS"], [/AMOXICILLIN/, "AMOX"], [/CEFADROXIL/, "CFD"],
    [/METHYLPREDNISOLON/, "MP"], [/SALBUTAMOL/, "SALB"], [/LORATADIN/, "LORA"], [/ZINC/, "ZINC"],
  ];
  function drugShortName(itemKey) {
    const t = String(ITEMS[itemKey]?.target || itemKey).toUpperCase();
    const hit = DRUG_SHORT.find(([re]) => re.test(t));
    return hit ? hit[1] : splitProductPrefix(t).base.split(/\s+/)[0];
  }
  function racikanShortName(tpl) {
    if (!tpl || racikanJenisFor(tpl) !== "kertas_puyer") return "";
    const drugs = (tpl.ingredients || []).filter((i) => i.item !== "POT_PLASTIK" && ITEMS[i.item]?.unit !== "pcs");
    // v0.9.1: racikan bertanda shortName juga dinamai singkatan walau isinya 1 obat (mis. DOMP).
    if (drugs.length < (tpl.shortName ? 1 : 2)) return "";
    const ORDER = ["PCT", "IBU", "GG", "AMB", "CTM", "CTZ", "LORA", "DEXA", "MP", "DOMP", "ANTS", "RANI", "AMOX", "CFD", "ZINC"];
    const rank = (x) => (ORDER.indexOf(x) < 0 ? 99 : ORDER.indexOf(x));
    return [...new Set(drugs.map((i) => drugShortName(i.item)))].sort((a, b) => rank(a) - rank(b)).join("-");
  }

  function racikanJenisFor(tpl) {
    const unit = norm(tpl?.unit || "pulvis");
    if (unit === "oles") return "pot_salep";
    if (unit === "kapsul" || unit === "capsule") return "kapsul";
    if (unit === "ml") return "botol_sirup";
    return "kertas_puyer";
  }
  // "buat 10" -> 10 bungkus; tanpa angka (mis. "mf ungt") -> 1. (pure, diuji)
  function racikanQtyFor(tpl) {
    const m = String(tpl?.compoundInstruction || "").match(/(\d+)/);
    const n = m ? Number(m[1]) : 1;
    return n > 0 ? n : 1;
  }
  function racikanSignaFor(tpl) {
    const unit = norm(tpl?.unit || "");
    const instruction = String(tpl?.instruction || "");
    // "oles di lesi" sudah memuat kata oles; jangan ditulis dua kali.
    const unitWord = unit === "oles" && !/\boles\b/i.test(instruction) ? "oles" : "";
    return signaText(tpl?.doseFreq, tpl?.doseAmount, unitWord, instruction);
  }

  // Buka dialog "Tambah Racikan", isi semuanya, lalu (v0.5.1, disetujui dokter
  // 2026-11-17) langsung tekan SIMPAN dialog itu bila semua bahan masuk & stok cukup,
  // agar racikan berikutnya bisa lanjut. Bila tidak, TUNGGU dokter menyimpan/menutup.
  const lastAutoRacikan = { rk: null, name: "" };
  async function addRacikan(tpl) {
    const rk = needVm("Racikan", "Racikan");
    const title = tpl.title || tpl.name || "racikan";
    if (rk.modal_add || rk.modal_add_template)
      throw new Error(`${title}: dialog racikan masih terbuka. Simpan atau tutup dulu.`);

    // Bahan dicocokkan dulu (dialog pilih obat bisa muncul) sebelum dialog racikan dibuka.
    const parts = [];
    const missing = [];
    for (const ing of tpl.ingredients || []) {
      const opt = await resolveProduct(rk, ing.item);
      if (opt) parts.push({ opt, quantity: ing.quantity });
      else missing.push(itemBaseName(ing.item));
    }
    if (!parts.length) throw new Error(`${title}: tidak ada bahan yang dipilih di daftar Medisin.`);

    rk.modal_add = true;
    await sleep(350);
    let dirty = !isBlank(rk.form?.racikan_nama) || (rk.input_racikan || []).some((r) => r.val);
    // Sisa isian SCRIPT sendiri (dokter menutup dialog tanpa simpan) boleh dikosongkan.
    if (dirty && lastAutoRacikan.rk === rk && lastAutoRacikan.name === rk.form?.racikan_nama) {
      Object.assign(rk.form, { racikan_nama: null, racikan_jenis: null, racikan_qty: 0, racikan_signa: null });
      rk.input_racikan = [{ no: 1, val: "", batch: "", batches: [], jumlah: 1, diskon_resep: 0, signa: "" }];
      await sleep(100);
      dirty = false;
    }
    if (dirty) {
      throw new Error(
        `${title}: dialog Tambah Racikan masih berisi isian lain. Simpan atau kosongkan dulu, lalu input lagi.`,
      );
    }
    const signa = matchSignaMaster(rk.signa_opt, racikanSignaFor(tpl));
    rk.form.racikan_nama = racikanShortName(tpl) || tpl.name || title;
    lastAutoRacikan.rk = rk;
    lastAutoRacikan.name = rk.form.racikan_nama;
    rk.form.racikan_jenis = racikanJenisFor(tpl);
    rk.form.racikan_qty = racikanQtyFor(tpl);
    rk.form.racikan_signa = signa;
    const lowStock = [];
    for (const part of parts) {
      const row = nextEmptyRow(rk, "input_racikan");
      putProductInRow(rk, row, part.opt, part.quantity);
      row.signa = signa;
      const stock = Number(part.opt.totalStockSystem);
      if (Number.isFinite(stock) && Number(row.jumlah) > stock)
        lowStock.push(`${productName(part.opt)} (butuh ${row.jumlah}, stok ${stock})`);
    }
    LOG(`Racikan ${title} terisi di dialog`);
    if (!missing.length && !lowStock.length) {
      await sleep(300);
      const saved = await saveRacikanDialog(rk).catch((e) => ({ errors: [String(e?.message || e)] }));
      if (!rk.modal_add) {
        notify(`Racikan ${title} tersimpan. Review di daftar Racikan.`, "success", 6000);
        await sleep(300);
        return { saved: true };
      }
      LOG(`Racikan ${title} belum tersimpan otomatis: ${(saved?.errors || []).join("; ")}`);
    }
    notify(
      `Racikan terisi di dialog Tambah Racikan: ${title}. Belum tersimpan: periksa, lalu tekan SIMPAN di dialog itu (atau tutup bila batal).` +
        (missing.length ? ` Bahan belum masuk: ${missing.join(", ")}.` : "") +
        (lowStock.length ? ` STOK KURANG: ${lowStock.join(", ")}.` : ""),
      lowStock.length ? "error" : missing.length ? "warn" : "info",
      20000,
    );
    // Racikan berikutnya menunggu dialog ini selesai (maks. 10 menit).
    await waitFor(() => !rk.modal_add, 600000, 400, `dialog racikan ${title} ditutup`).catch(() => {
      throw new Error(`${title}: dialog racikan belum disimpan/ditutup.`);
    });
    await sleep(300);
  }

  // ============================================================
  // 5. DATA PASIEN — umur dari identitas, BB, pencarian template BB
  // Aturan kategori (Paket Resep Golongan):
  //   umur >17 tahun                    -> DEWASA (BB tidak diperlukan)
  //   umur <=17 tahun / tidak terbaca   -> BB wajib; BB >40 kg DEWASA, <=40 kg ANAK
  // ============================================================

  function parseWeightKg(value) {
    const normalized = String(value ?? "")
      .replace(",", ".")
      .replace(/[^0-9.]/g, "");
    const kg = Number(normalized);
    return Number.isFinite(kg) && kg > 0 ? kg : null;
  }

  // Format umur lama (dipertahankan untuk tes), misalnya
  // "<tanggal lahir> (30 tahun, 2 bulan, 5 hari)" atau "(30 tahun)".
  function parsePatientAge(rawText) {
    const textContent = String(rawText || "")
      .replace(/ /g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!textContent) return null;

    const patterns = [
      /\((\d+)\s*tahun\s*,\s*(\d+)\s*bulan\s*,\s*(\d+)\s*hari\)/i,
      /\((\d+)\s*tahun\s*,\s*(\d+)\s*bulan\)/i,
      /\((\d+)\s*tahun\s*,\s*(\d+)\s*bulan\s*,?\s*(\d+)\s*hari?\)/i,
    ];

    for (const re of patterns) {
      const m = textContent.match(re);
      if (!m) continue;
      const years = Number(m[1]) || 0;
      const months = Number(m[2]) || 0;
      const days = Number(m[3]) || 0;
      const ageYears = years + months / 12 + days / 365;
      return { years, months, days, ageYears, source: m[0] };
    }

    // Fallback untuk format singkat, misalnya "(30 tahun)".
    const simple = textContent.match(/\((\d+)\s*tahun\)/i);
    if (simple) {
      const years = Number(simple[1]);
      if (Number.isFinite(years)) {
        return { years, months: 0, days: 0, ageYears: years, source: simple[0] };
      }
    }

    return null;
  }

  // Umur dari store Medisin: pasien.umur "36 tahun 10 bulan 15 hari" (pure, diuji).
  function parseMedisinAge(raw) {
    const t = String(raw || "").toLowerCase();
    const num = (re) => {
      const m = t.match(re);
      return m ? Number(m[1]) : null;
    };
    const years = num(/(\d+)\s*(?:tahun|thn|th)\b/);
    const months = num(/(\d+)\s*(?:bulan|bln|bl)\b/);
    const days = num(/(\d+)\s*(?:hari|hr)\b/);
    if (years == null && months == null && days == null) return null;
    const y = years || 0;
    const m = months || 0;
    const d = days || 0;
    return { years: y, months: m, days: d, ageYears: y + m / 12 + d / 365, source: String(raw).trim() };
  }

  function getPatientAgeFromIdentity() {
    const p = pasienAktif();
    return p ? parseMedisinAge(p.umur) : null;
  }

  function formatPatientAge(info) {
    if (!info) return "Umur pasien dari identitas belum terdeteksi";
    const parts = [];
    if (info.years) parts.push(`${info.years} tahun`);
    if (info.months) parts.push(`${info.months} bulan`);
    if (info.days) parts.push(`${info.days} hari`);
    return parts.length
      ? `Umur dari identitas: ${parts.join(", ")}`
      : "Umur dari identitas: 0 tahun";
  }

  const isPlausibleWeight = (kg) => Number.isFinite(kg) && kg >= 0.5 && kg < 300;

  // Elemen milik script sendiri (launcher, overlay) tidak boleh ikut dibaca.
  const isOwnUi = (el) => !!el?.closest?.('#auto-klinik-box, [id^="ak-"]');

  // Cadangan berbasis teks: "Berat badan 18 kg" / "Berat badan 17 18 kg"
  // (beberapa kunjungan) -> ambil angka terakhir sebelum "kg" (kunjungan terbaru).
  function parseWeightFromVitalsText(rawText) {
    const pageText = String(rawText || "")
      .replace(/ /g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const patterns = [
      /berat\s*badan[\s:]*((?:[0-9]+(?:[.,][0-9]+)?\s+)*[0-9]+(?:[.,][0-9]+)?)\s*kg/i,
      /berat\s*badan[\s\S]{0,120}?([0-9]+(?:[.,][0-9]+)?)\s*kg/i,
    ];
    for (const re of patterns) {
      const m = pageText.match(re);
      if (!m) continue;
      const values = m[1].split(/\s+/).map(parseWeightKg).filter(isPlausibleWeight);
      if (values.length) return values[values.length - 1];
    }
    return null;
  }

  // BB terbaru dari tabel Tanda-Tanda Vital (dipulihkan dari v8.1.6).
  // Tabel bisa berupa <table> maupun <div>; kunjungan terbaru = kolom paling kanan.
  function getPatientWeightFromLatestVitals() {
    const kg = parseWeightKg(pasienAktif()?.berat_badan);
    return isPlausibleWeight(kg) ? { kg, source: "kolom Berat Badan" } : null;
  }

  // ---------------- TANDA-TANDA VITAL (v9.9) ----------------
  const VITAL_FIELDS = {
    temp: { names: ["suhu tubuh", "suhu"], ok: (v) => v >= 30 && v <= 45 },
    sys: { names: ["sistole", "sistolik", "tekanan darah sistolik"], ok: (v) => v >= 40 && v <= 300 },
    dia: { names: ["diastole", "diastolik", "tekanan darah diastolik"], ok: (v) => v >= 20 && v <= 200 },
    pulse: { names: ["nadi", "denyut nadi"], ok: (v) => v >= 20 && v <= 250 },
    rr: { names: ["frekuensi pernafasan", "frekuensi pernapasan", "pernapasan", "respirasi"], ok: (v) => v >= 4 && v <= 80 },
    spo2: { names: ["saturasi oksigen", "saturasi", "spo2"], ok: (v) => v >= 50 && v <= 100 },
  };

  function parseVitalNumber(raw) {
    const n = Number(String(raw ?? "").trim().replace(",", "."));
    return String(raw ?? "").trim() !== "" && Number.isFinite(n) ? n : null;
  }

  // TTV dibaca dari store Medisin (kolom Anamnesa/TTV kunjungan ini).
  const VITAL_STORE_KEYS = { temp: "suhu", sys: "sistole", dia: "diastole", pulse: "nadi", rr: "respirasi", spo2: "saturasi" };
  function readVitalsFromPage() {
    const p = pasienAktif();
    const out = {};
    for (const [key, field] of Object.entries(VITAL_FIELDS)) {
      const v = p ? parseVitalNumber(p[VITAL_STORE_KEYS[key]]) : null;
      out[key] = v != null && field.ok(v) ? v : null;
    }
    return out;
  }

  // Penilaian TTV (pure, diuji). Ambang: demam ≥37,5 °C; hipertensi ≥140/90
  // (krisis ≥180/110); hipotensi sistolik <90; takikardia >100; bradikardia <50;
  // takipnea >24; SpO2 <95 (berat <90). TD/nadi/napas hanya dinilai untuk umur ≥18
  // (anak memakai nilai normal sesuai umur, tidak dinilai otomatis).
  function assessVitals(v, ageYears = null) {
    const vit = v || {};
    const fmt = (n) => String(n).replace(".", ",");
    const adult = !(Number.isFinite(ageYears) && ageYears < 18);
    const flags = [];
    const add = (level, textMsg) => flags.push({ level, text: textMsg });
    const res = { fever: false, highFever: false, hypertension: false, crisis: false, flags, bp: null, temp: vit.temp ?? null };

    if (vit.temp != null && vit.temp >= 37.5) {
      res.fever = true;
      res.highFever = vit.temp >= 39;
      add(res.highFever ? "danger" : "warn", `Suhu ${fmt(vit.temp)} °C (${res.highFever ? "demam tinggi" : "demam"})`);
    }
    if (vit.sys != null && vit.dia != null) res.bp = `${vit.sys}/${vit.dia}`;
    if (adult && vit.sys != null) {
      const dia = vit.dia ?? 0;
      if (vit.sys >= 180 || dia >= 110) {
        res.hypertension = res.crisis = true;
        add("danger", `TD ${res.bp || vit.sys} mmHg: krisis hipertensi, evaluasi segera`);
      } else if (vit.sys >= 140 || dia >= 90) {
        res.hypertension = true;
        add("warn", `TD ${res.bp || vit.sys} mmHg (≥140/90)`);
      } else if (vit.sys < 90) {
        add("danger", `TD ${res.bp || vit.sys} mmHg: hipotensi`);
      }
    }
    if (adult && vit.pulse != null) {
      if (vit.pulse > 100) add("warn", `Nadi ${vit.pulse}/menit (takikardia)`);
      else if (vit.pulse < 50) add("warn", `Nadi ${vit.pulse}/menit (bradikardia)`);
    }
    if (adult && vit.rr != null && vit.rr > 24) add("warn", `Napas ${vit.rr}/menit (takipnea)`);
    if (vit.spo2 != null && vit.spo2 < 95)
      add(vit.spo2 < 90 ? "danger" : "warn", `SpO2 ${vit.spo2}% (${vit.spo2 < 90 ? "hipoksia berat" : "rendah"})`);
    return res;
  }

  function formatVitalsSummary(v) {
    const fmt = (n) => String(n).replace(".", ",");
    const parts = [];
    if (v?.temp != null) parts.push(`Suhu ${fmt(v.temp)}`);
    if (v?.sys != null || v?.dia != null) parts.push(`TD ${v.sys ?? "-"}/${v.dia ?? "-"}`);
    if (v?.pulse != null) parts.push(`Nadi ${v.pulse}`);
    if (v?.rr != null) parts.push(`RR ${v.rr}`);
    if (v?.spo2 != null) parts.push(`SpO2 ${v.spo2}%`);
    return parts.join(" · ");
  }

  // Isi teks kolom halaman, "" bila tidak ada. Medisin tidak punya kolom teks
  // "Diagnosa" (diagnosa = baris ICD), jadi label itu selalu "".
  const FIELD_KEYS = { "keluhan utama": "keluhan", anamnesa: "keluhan_lainya" };
  function readFieldText(label) {
    const key = FIELD_KEYS[norm(label)];
    const p = key ? pasienAktif() : null;
    return p ? String(p[key] || "").trim() : "";
  }

  // v0.4.2 (permintaan dokter): keluhan dibaca dari ANAMNESA; Keluhan Utama hanya
  // cadangan bila Anamnesa kosong.
  function readChiefComplaintFromPage() {
    const anamnesis = readFieldText("Anamnesa");
    if (anamnesis) return { text: anamnesis, source: "Anamnesa" };
    const chief = readFieldText("Keluhan Utama");
    if (chief) return { text: chief, source: "Keluhan Utama (Anamnesa kosong)" };
    return { text: "", source: "" };
  }

  // Cari template yang rentang BB-nya memuat weightKg (lihat weightBands).
  function findWeightTemplate(templates, prefix, weightKg) {
    for (const [key, tpl] of Object.entries(templates)) {
      if (key.startsWith(prefix) && isWeightInBand(tpl.band, weightKg)) {
        return { key, tpl };
      }
    }
    return null;
  }

  // Racikan (RACIKAN_TEMPLATES) berbasis BB.
  function getWeightTemplate(prefix, weightKg) {
    return findWeightTemplate(RACIKAN_TEMPLATES, prefix, weightKg);
  }

  // Syrup non-racikan (RECIPE_TEMPLATES) berbasis BB.
  function getWeightRecipeTemplate(prefix, weightKg) {
    return findWeightTemplate(RECIPE_TEMPLATES, prefix, weightKg);
  }

  function getTemplateMedicineList(templateKey) {
    const tpl = RECIPE_TEMPLATES[templateKey];
    if (!tpl?.medicines?.length)
      throw new Error(`Template resep "${templateKey}" tidak ditemukan.`);
    return tpl.medicines;
  }

  function escapePreviewHtml(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[ch],
    );
  }

  // v0.7.1: kekuatan obat (mg) dari nama produk; ranitidin tanpa kekuatan = 150 mg. (pure, diuji)
  function drugStrengthMg(name) {
    const t = String(name || "").toUpperCase();
    const per = t.match(/(\d+(?:[.,]\d+)?)\s*MG\s*\/\s*(\d+(?:[.,]\d+)?)?\s*ML/);
    if (per) return { mg: parseFloat(per[1].replace(",", ".")), perMl: parseFloat((per[2] || "1").replace(",", ".")) };
    const m = t.match(/(\d+(?:[.,]\d+)?)\s*(MG|MCG)\b/);
    if (m) return { mg: parseFloat(m[1].replace(",", ".")) / (m[2] === "MCG" ? 1000 : 1), perMl: null };
    if (/RANITIDIN/.test(t)) return { mg: 150, perMl: null, assumed: true };
    return null;
  }
  const fmtNum = (n, d = 1) => {
    const r = Math.round(n * 10 ** d) / 10 ** d;
    return String(r).replace(".", ",");
  };
  const shortDrugName = (name) => splitProductPrefix(name).base;
  // Dosis per kali minum (mg) & per kg untuk satu bahan racikan puyer/kapsul. (pure, diuji)
  function racikanIngredientDose(tpl, ing, weightKg) {
    const jenis = racikanJenisFor(tpl);
    if (jenis !== "kertas_puyer" && jenis !== "kapsul") return null;
    const st = drugStrengthMg(ITEMS[ing.item]?.target || ing.item);
    const q = Number(String(ing.quantity ?? "").replace(",", "."));
    if (!st || st.perMl || !Number.isFinite(q) || q <= 0) return null;
    const amount = Number(String(tpl.doseAmount || 1).replace(",", ".")) || 1;
    const mg = (st.mg * q * amount) / racikanQtyFor(tpl);
    return { mg, mgKg: Number.isFinite(weightKg) && weightKg > 0 ? mg / weightKg : null, assumed: !!st.assumed };
  }

  function formatPreviewMedicineRow(m, weightKg) {
    const info = ITEMS[m.item] || {};
    const masterUnit = String(info.unit || getItemUnit(m.item || "") || "").trim();
    const syrup = isSyrupMedication(m) || norm(masterUnit) === "bottle";
    const dose = String(m.dose ?? "").trim() || "-";
    const freq = String(m.freq ?? "").trim() || "-";
    const days = String(m.days ?? "").trim();
    const total = String(m.total ?? "").trim();
    const unit = syrup ? "mL" : masterUnit;
    let perKg = "";
    const st = drugStrengthMg(info.target || m.item);
    const d = Number(String(dose).replace(",", "."));
    if (st && Number.isFinite(d) && Number.isFinite(weightKg) && weightKg > 0) {
      const mg = syrup && st.perMl ? (st.mg / st.perMl) * d : !syrup && !st.perMl ? st.mg * d : null;
      if (mg != null) perKg = ` <span class="akr-kg">${fmtNum(mg)} mg = ${fmtNum(mg / weightKg, 2)} mg/kg</span>`;
    }
    const line = [`${escapePreviewHtml(dose)} ${escapePreviewHtml(unit)} × ${escapePreviewHtml(freq)}/hari`, days ? `${escapePreviewHtml(days)} hari` : ""]
      .filter(Boolean)
      .join(" · ");
    const qty = total ? ` → <b>${escapePreviewHtml(total)} ${escapePreviewHtml(syrup ? "botol" : masterUnit)}</b>` : "";
    return `<div class="ak-live-preview-row akr-compact"><div class="akr-name"><b>${escapePreviewHtml(shortDrugName(info.target || m.item))}</b></div><div class="akr-signa">${line}${qty}${perKg}${m.instruction ? ` · <small>${escapePreviewHtml(String(m.instruction).toLowerCase())}</small>` : ""}</div></div>`;
  }

  function formatPreviewRacikanRow(r, weightKg) {
    const tpl = r.tpl || {};
    const ingredients = Array.isArray(tpl.ingredients) ? tpl.ingredients : [];
    const n = racikanQtyFor(tpl);
    const jenis = racikanJenisFor(tpl);
    const unitWord = { kertas_puyer: "bungkus", kapsul: "kapsul", botol_sirup: "mL", pot_salep: "oles" }[jenis];
    const form = { kertas_puyer: `Puyer ${n} bungkus`, kapsul: `Kapsul ${n}`, botol_sirup: "Sirup racikan", pot_salep: "Salep racikan" }[jenis];
    const ing = ingredients
      .map((i) => {
        const info = ITEMS[i.item] || {};
        const qUnit = String(info.unit || "").replace(/^tablet$/i, "tab");
        const dose = racikanIngredientDose(tpl, i, weightKg);
        const doseText = dose
          ? ` <span class="akr-kg">→ ${fmtNum(dose.mg, dose.mg < 1 ? 3 : 1)} mg/${unitWord}${dose.mgKg != null ? ` = ${fmtNum(dose.mgKg, dose.mgKg < 0.1 ? 3 : 2)} mg/kg` : ""}${dose.assumed ? " (anggap 150 mg)" : ""}</span>`
          : "";
        return `<div>• ${escapePreviewHtml(shortDrugName(info.target || i.item))} <b>${escapePreviewHtml(String(i.quantity).replace(".", ","))} ${escapePreviewHtml(qUnit)}</b>${doseText}</div>`;
      })
      .join("");
    const signa = [
      tpl.doseFreq ? `${escapePreviewHtml(tpl.doseFreq)} × ${escapePreviewHtml(tpl.doseAmount || 1)} ${unitWord}/hari` : "",
      tpl.duration ? `${escapePreviewHtml(tpl.duration)} hari` : "",
      tpl.instruction ? escapePreviewHtml(tpl.instruction) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const shortNm = racikanShortName(tpl);
    return `<div class="ak-live-preview-racikan"><div class="akr-head"><b>${escapePreviewHtml(tpl.title || tpl.name || r.sourceLabel || "RACIKAN")}${shortNm ? ` · ${escapePreviewHtml(shortNm)}` : ""}</b><span class="akr-form">${escapePreviewHtml(form)}</span></div><div class="akr-signa">${signa}</div><div class="akr-ing">${ing || "<span>Komponen racikan tidak tersedia.</span>"}</div></div>`;
  }

  // v0.7.1: peringatan obat untuk bayi <6 bulan atau <7 kg (dosis TIDAK diubah). (pure, diuji)
  const INFANT_CAUTIONS = [
    // v0.8.0: ibuprofen/CTM/domperidon (<6 bln), ranitidin (<2 th), antasida (<4 th) sudah dikunci umur.
    { re: /BETAMETHASON/, text: "Salep steroid kuat (betametason): hindari wajah & area popok bayi." },
    { re: /XITROL/, text: "Tetes mata ber-steroid (Xitrol) pada bayi: hati-hati; mata bernanah pada neonatus dirujuk." },
  ];
  function infantCautions(preview, ageYears, weightKg) {
    const infant = (Number.isFinite(ageYears) && ageYears < 0.5) || (Number.isFinite(weightKg) && weightKg < 7);
    if (!infant || !preview) return [];
    const names = [
      ...(preview.medicines || []).map((m) => ITEMS[m.item]?.target || m.item),
      ...(preview.racikans || []).flatMap((r) => (r.tpl?.ingredients || []).map((i) => ITEMS[i.item]?.target || i.item)),
    ].map((x) => String(x).toUpperCase());
    return INFANT_CAUTIONS.filter((c) => names.some((n) => c.re.test(n))).map((c) => c.text);
  }

  function buildLivePreviewHtml(preview, title = "PREVIEW OBAT TERPILIH") {
    const medRows = (preview.medicines || []).map((m) => formatPreviewMedicineRow(m, preview.weightKg)).join("");
    const racikanRows = (preview.racikans || []).map((r) => formatPreviewRacikanRow(r, preview.weightKg)).join("");
    const cautions = infantCautions(preview, preview.ageYears, preview.weightKg);
    const notes = [
      ...(preview.skipped || []),
      ...(preview.skippedDuplicates || []).map(
        (x) => `Duplikat dilewati: ${x.split(": ")[1] || x}`,
      ),
      ...(preview.notes || []),
    ];
    const cautionHtml = cautions.length
      ? `<div class="akr-caution"><b>⚠ Bayi:</b>${cautions.map((c) => `<div>• ${escapePreviewHtml(c)}</div>`).join("")}</div>`
      : "";
    return `${cautionHtml}<div class="ak-live-preview-box"><div class="ak-live-preview-head"><div><div class="ak-live-preview-title">${escapePreviewHtml(title)}</div></div><div class="ak-live-preview-count">${(preview.medicines || []).length + (preview.racikans || []).length} pilihan</div></div><div class="ak-preview-section"><div class="ak-rp-label">OBAT NON-RACIKAN (${(preview.medicines || []).length})</div>${medRows || '<div class="ak-preview-empty">Belum ada obat non-racikan yang dipilih.</div>'}</div><div class="ak-preview-section"><div class="ak-rp-label">RACIKAN (${(preview.racikans || []).length})</div>${racikanRows || '<div class="ak-preview-empty">Belum ada racikan yang dipilih.</div>'}</div>${notes.length ? `<div class="ak-preview-notes"><b>Catatan:</b><br>${notes.map((n) => `• ${escapePreviewHtml(n)}`).join("<br>")}</div>` : ""}</div>`;
  }

  function updateMedicationGroupLivePreview(shade, ageYears) {
    const box = shade.querySelector("#ak-medgroup-live-preview");
    if (!box) return;
    const itemKeys = [...shade.querySelectorAll("[data-med-item]:checked")].map(
      (x) => x.value,
    );
    const actionKeys = [
      ...shade.querySelectorAll("[data-med-action]:checked"),
    ].map((x) => x.value);
    const weight = shade.querySelector("#ak-medgroup-weight");
    const weightKg =
      Number.isFinite(ageYears) && ageYears > 17
        ? null
        : parseWeightKg(weight?.value || "");
    if (
      getMedicationPackageNeedsWeight(ageYears) &&
      !Number.isFinite(weightKg)
    ) {
      box.innerHTML = `<div class="ak-live-preview-box ak-live-preview-waiting"><div class="ak-live-preview-title">PREVIEW OBAT TERPILIH</div><div class="ak-preview-empty">Isi BB dulu.</div></div>`;
      return;
    }
    if (!itemKeys.length && !actionKeys.length) {
      box.innerHTML = `<div class="ak-live-preview-box ak-live-preview-waiting"><div class="ak-live-preview-title">PREVIEW OBAT TERPILIH</div><div class="ak-preview-empty">Belum ada pilihan.</div></div>`;
      return;
    }
    try {
      const preview = buildMedicationPackagePreview(
        itemKeys,
        weightKg,
        ageYears,
        actionKeys,
      );
      preview.weightKg = weightKg;
      preview.ageYears = ageYears;
      const group = getMedicationPackageGroup(weightKg, ageYears);
      const groupText = group === "adult" ? "DEWASA" : "ANAK";
      box.innerHTML = `<div class="ak-package-preview-meta"><b>Kategori:</b> ${groupText} · <b>BB:</b> ${weightKg == null ? "tidak diperlukan" : `${escapePreviewHtml(String(weightKg).replace(".", ","))} kg`}</div>${buildLivePreviewHtml(preview, "PREVIEW OBAT TERPILIH")}`;
    } catch (e) {
      box.innerHTML = `<div class="ak-live-preview-box"><div class="ak-live-preview-title">PREVIEW OBAT TERPILIH</div><div class="ak-preview-notes">Preview belum dapat dibuat: ${escapePreviewHtml(e.message || e)}</div></div>`;
    }
  }

  // ============================================================
  // 6. PAKET RESEP GOLONGAN — audit, resolver, preview, eksekusi, picker
  // ============================================================

  // Flatten satu kali untuk seluruh engine Paket Resep Golongan.
  // sourceGroup hanya metadata tampilan/diagnostik; logika resep tidak bergantung pada golongan.
  const MEDICATION_ITEMS_FLAT = MEDICATION_GROUP_PACKAGES.flatMap((group) =>
    group.items.map((item) => ({ ...item, sourceGroup: group.label })),
  );

  // Kata kunci dinegasikan: "tidak demam", "tanpa batuk", "tidak disertai mual",
  // "batuk tidak berdahak", "demam (-)", "mual disangkal".
  function isKeywordNegated(lowerText, start, end) {
    let wordStart = start;
    while (wordStart > 0 && /[a-z0-9]/.test(lowerText[wordStart - 1])) wordStart--;
    const before = lowerText
      .slice(Math.max(0, wordStart - 30), wordStart)
      .split(/[,.;:\n()]/)
      .pop();
    if (
      /(?:^|\s)(?:tidak|tdk|tak|tanpa|bukan|gak|ga|nggak|ngga|belum|disangkal)\s+(?:ada\s+)?(?:[a-z]+\s+)?$/.test(
        before,
      )
    )
      return true;
    const after = lowerText.slice(end, end + 40);
    // v9.4: penanda negasi boleh berjarak 2 kata ("alergi obat disangkal", "demam tidak ada").
    return /^[a-z]*(?:\s+[a-z]+){0,2}\s*(?::\s*)?(?:\(\s*-\s*\)|\(\s*neg|-\s*(?:[,.;\n]|$)|negatif|disangkal|tidak\s+ada)/.test(
      after,
    );
  }

  // Saran pilihan obat dari teks anamnesa untuk kategori `group` (adult/child).
  // Hasil: keys (urut, unik, sesuai kategori), matches (alasan), notes.
  // options.diagnosis = entri DIAGNOSIS_TEMPLATES (dari RESUME + DIAGNOSIS):
  // obat/tindakannya ikut disarankan, ditampilkan sebagai "Diagnosis ...".
  function suggestMedicationsFromAnamnesis(rawText, group, options = {}) {
    const result = { keys: [], actionKeys: [], matches: [], notes: [] };
    const lower = String(rawText || "").toLowerCase().replace(/ /g, " ");
    // v0.7.0: options.diagnoses = semua diagnosis terisi; obat tiap diagnosis ikut disarankan.
    const dxs = (options.diagnoses || [options.diagnosis]).filter((d, i, a) => d && a.indexOf(d) === i);
    const dx = dxs[0] || null;
    const vit = options.vitals || null; // hasil assessVitals()
    if ((!lower.trim() && !dx && !vit?.fever) || (group !== "adult" && group !== "child")) return result;

    for (const dx of dxs) {
      const keys = dx[group] || [];
      const actions = dx.actions || [];
      result.matches.push({ label: `Diagnosis ${dx.label}`, keyword: dx.icd[0], keys: [...keys], actions: [...actions] });
      for (const k of keys) if (!result.keys.includes(k)) result.keys.push(k);
      for (const a of actions) if (!result.actionKeys.includes(a)) result.actionKeys.push(a);
    }

    for (const rule of ANAMNESIS_SUGGESTION_RULES) {
      const keys = rule[group] || [];
      const actions = rule.actions || [];
      if (!keys.length && !actions.length) continue;
      const re = new RegExp(rule.pattern.source, "g");
      let m;
      let keyword = null;
      while ((m = re.exec(lower))) {
        if (!m[0]) {
          re.lastIndex++;
          continue;
        }
        if (!isKeywordNegated(lower, m.index, m.index + m[0].length)) {
          keyword = m[0];
          break;
        }
      }
      if (!keyword) continue;
      result.matches.push({ label: rule.label, keyword, keys: [...keys], actions: [...actions] });
      for (const k of keys) if (!result.keys.includes(k)) result.keys.push(k);
      for (const a of actions) if (!result.actionKeys.includes(a)) result.actionKeys.push(a);
    }

    // v9.9: TTV — suhu ≥37,5 °C = demam walau tidak tertulis di keluhan.
    if (vit?.fever) {
      const k = group === "adult" ? "PARACETAMOL_DEWASA" : "PARACETAMOL_ANAK";
      result.matches.push({ label: "TTV: demam", keyword: `suhu ${String(vit.temp).replace(".", ",")} °C`, keys: [k], actions: [] });
      if (!result.keys.includes(k)) result.keys.push(k);
    }

    for (const o of ANAMNESIS_SUGGESTION_OVERLAPS) {
      if (!result.keys.includes(o.when) || !o.drop.some((k) => result.keys.includes(k)))
        continue;
      result.keys = result.keys.filter((k) => !o.drop.includes(k));
      for (const match of result.matches)
        match.keys = match.keys.filter((k) => !o.drop.includes(k));
      result.notes.push(o.note);
    }

    // v9.9: TTV sebagai pertimbangan terapi (catatan, tidak mencentang obat).
    if (vit?.hypertension && group === "adult") {
      if (!result.keys.includes("AMLODIPINE_5") && !result.keys.includes("AMLODIPINE_10"))
        result.notes.push(`TD ${vit.bp || ""} tinggi: pertimbangkan hipertensi. Antihipertensi tidak dicentang otomatis dari TTV saja.`);
      const nsaid = result.keys.filter((k) => ["DICLOFENAC_50", "IBUPROFEN_400"].includes(k));
      if (nsaid.length)
        result.notes.push(`TD tinggi: ${nsaid.map((k) => (k === "IBUPROFEN_400" ? "Ibuprofen" : "Diclofenac")).join(" & ")} (NSAID) dapat menaikkan tekanan darah; pertimbangkan Paracetamol.`);
    }
    if (vit?.crisis) result.notes.push("Krisis hipertensi: evaluasi/rujuk segera sebelum resep rutin.");
    if (vit?.fever && result.actionKeys.includes("IMUNISASI"))
      result.notes.push(`Suhu ${String(vit.temp).replace(".", ",")} °C: pertimbangkan menunda imunisasi sampai tidak demam.`);

    result.keys = result.keys.filter((k) =>
      isMedicationItemAllowedForGroup(
        MEDICATION_ITEMS_FLAT.find((x) => x.key === k),
        group,
      ),
    );
    // v0.8.0: obat anak yang belum boleh untuk umur ini tidak disarankan.
    if (group === "child" && "ageYears" in options) {
      const blocked = result.keys.filter((k) => itemAgeBlock(MEDICATION_ITEMS_FLAT.find((x) => x.key === k), options.ageYears));
      if (blocked.length) {
        result.keys = result.keys.filter((k) => !blocked.includes(k));
        for (const m of result.matches) m.keys = m.keys.filter((k) => !blocked.includes(k));
        if (blocked.includes("IBUPROFEN_ANAK") && !result.keys.includes("PARACETAMOL_ANAK")) result.keys.push("PARACETAMOL_ANAK");
        result.notes.push(
          `Tidak disarankan untuk umur ini: ${blocked.map((k) => MEDICATION_ITEMS_FLAT.find((x) => x.key === k)?.label || k).join(", ")}.` +
            (blocked.includes("IBUPROFEN_ANAK") ? " Demam/nyeri: pakai paracetamol." : ""),
        );
      }
    }
    return result;
  }

  // Validasi terpusat untuk Paket Resep Golongan. Audit ini memastikan semua
  // referensi item obat/racikan merujuk ke master ITEMS atau template resep
  // yang pada akhirnya hanya memakai item yang terdaftar di ITEMS.
  function auditMedicationPackageDefinitions() {
    const errors = [];
    const warnings = [];
    const seenKeys = new Map();

    const assertItem = (itemKey, context) => {
      if (!itemKey || !ITEMS[itemKey]) {
        errors.push(
          `${context}: item master "${itemKey || "(kosong)"}" tidak ditemukan di ITEMS.`,
        );
        return false;
      }
      if (!ITEMS[itemKey].target) {
        errors.push(`${context}: target untuk ITEMS.${itemKey} kosong.`);
        return false;
      }
      return true;
    };

    const auditMedicines = (medicines, context) => {
      for (const m of medicines || []) assertItem(m?.item, context);
    };

    const auditTemplate = (tpl, context) => {
      if (!tpl) {
        errors.push(`${context}: template tidak ditemukan.`);
        return;
      }
      auditMedicines(tpl.medicines, context);
      for (const ingredient of tpl.ingredients || [])
        assertItem(ingredient?.item, context);
    };

    for (const item of MEDICATION_ITEMS_FLAT) {
      if (seenKeys.has(item.key)) {
        errors.push(
          `Key pilihan duplikat: ${item.key} (${seenKeys.get(item.key)} dan ${item.sourceGroup}).`,
        );
      } else {
        seenKeys.set(item.key, item.sourceGroup);
      }
      if (!["adult", "child", "all"].includes(item.population)) {
        errors.push(`${item.key}: population harus adult, child, atau all.`);
      }

      switch (item.type) {
        case "recipe":
          auditTemplate(
            RECIPE_TEMPLATES[item.recipeKey],
            `${item.key} → ${item.recipeKey}`,
          );
          break;
        case "recipe-inline":
          auditMedicines(
            item.medicine ? [item.medicine] : [],
            `${item.key} → recipe-inline`,
          );
          break;
        case "racikan-static":
          auditTemplate(item.tpl, `${item.key} → racikan-static`);
          break;
        case "weight-racikan": {
          const matches = Object.entries(RACIKAN_TEMPLATES).filter(([key]) =>
            key.startsWith(item.prefix || ""),
          );
          if (!matches.length)
            warnings.push(
              `${item.key}: belum ada template berat badan untuk prefix ${item.prefix || "(kosong)"}.`,
            );
          matches.forEach(([key, tpl]) =>
            auditTemplate(tpl, `${item.key} → ${key}`),
          );
          break;
        }
        case "weight-syrup": {
          const matches = Object.entries(RECIPE_TEMPLATES).filter(([key]) =>
            key.startsWith(item.prefix || ""),
          );
          if (!matches.length)
            warnings.push(
              `${item.key}: belum ada template syrup untuk prefix ${item.prefix || "(kosong)"}.`,
            );
          matches.forEach(([key, tpl]) =>
            auditTemplate(tpl, `${item.key} → ${key}`),
          );
          break;
        }
        case "age-antacid":
        case "age-antacid-syrup":
        case "age-zinc":
          // Template dibuat dinamis melalui resolver; target komponennya diaudit
          // dari object resep yang dihasilkan saat runtime.
          break;
        default:
          errors.push(
            `${item.key}: type ${item.type || "(kosong)"} tidak dikenali.`,
          );
      }
    }

    for (const dx of DIAGNOSIS_TEMPLATES) {
      for (const a of dx.actions || [])
        if (!PACKAGE_ACTIONS.some((x) => x.key === a))
          errors.push(`Diagnosis ${dx.key}: tindakan ${a} tidak ada.`);
      for (const group of ["adult", "child"])
        for (const key of dx[group] || []) {
          const item = MEDICATION_ITEMS_FLAT.find((x) => x.key === key);
          if (!isMedicationItemAllowedForGroup(item, group))
            errors.push(`Diagnosis ${dx.key}: obat ${key} tidak tersedia untuk ${group}.`);
        }
    }
    for (const rule of ANAMNESIS_SUGGESTION_RULES) {
      for (const a of rule.actions || []) {
        if (!PACKAGE_ACTIONS.some((x) => x.key === a))
          errors.push(`Saran keluhan "${rule.label}": tindakan ${a} tidak ada di PACKAGE_ACTIONS.`);
      }
      for (const group of ["adult", "child"]) {
        for (const key of rule[group] || []) {
          const item = MEDICATION_ITEMS_FLAT.find((x) => x.key === key);
          if (!isMedicationItemAllowedForGroup(item, group))
            errors.push(
              `Saran anamnesa "${rule.label}": ${key} ${item ? `tidak tersedia untuk ${group}` : "tidak ada di Paket Golongan"}.`,
            );
        }
      }
    }

    // Audit target seluruh template aktif yang dipakai oleh Paket Resep Golongan.
    for (const [key, tpl] of Object.entries(RECIPE_TEMPLATES)) {
      if (
        MEDICATION_ITEMS_FLAT.some(
          (x) => x.recipeKey === key || (x.prefix && key.startsWith(x.prefix)),
        )
      ) {
        auditTemplate(tpl, `RECIPE_TEMPLATES.${key}`);
      }
    }

    return { ok: errors.length === 0, errors, warnings };
  }

  // Uji resolver dinamis dengan sampel batas umur/BB. Ini menangkap error yang
  // tidak terlihat hanya dengan memeriksa keberadaan key di master ITEMS.
  function auditMedicationPackageRuntimeResolvers() {
    const errors = [];
    const dynamicItems = MEDICATION_ITEMS_FLAT.filter((x) =>
      ["weight-racikan", "weight-syrup", "age-antacid", "age-antacid-syrup", "age-zinc"].includes(
        x.type,
      ),
    );
    const samplesByType = {
      "weight-racikan": [
        { weightKg: 1, ageYears: 1 },
        { weightKg: 5, ageYears: 3 },
        { weightKg: 10, ageYears: 5 },
        { weightKg: 20, ageYears: 10 },
        { weightKg: 40, ageYears: 17 },
      ],
      "weight-syrup": [
        { weightKg: 1, ageYears: 1 },
        { weightKg: 5, ageYears: 3 },
        { weightKg: 10, ageYears: 5 },
        { weightKg: 20, ageYears: 10 },
        { weightKg: 40, ageYears: 17 },
      ],
      "age-antacid": [
        { weightKg: 10, ageYears: 4 },
        { weightKg: 20, ageYears: 10 },
        { weightKg: 30, ageYears: 17 },
      ],
      "age-antacid-syrup": [
        { weightKg: 16, ageYears: 4 },
        { weightKg: 20, ageYears: 7 },
        { weightKg: 40, ageYears: 13 },
      ],
      "age-zinc": [
        { weightKg: 5, ageYears: 0.25 },
        { weightKg: 10, ageYears: 1 },
        { weightKg: 20, ageYears: 10 },
      ],
    };
    for (const item of dynamicItems) {
      for (const sample of samplesByType[item.type] || []) {
        try {
          const resolved = resolveMedicationItem(
            item,
            sample.weightKg,
            sample.ageYears,
          );
          if (resolved.note) continue; // sample boleh berada di luar rentang template
          for (const m of resolved.medicines || []) {
            if (!ITEMS[m.item] || !ITEMS[m.item].target)
              errors.push(
                `${item.key}: resolver runtime menghasilkan item/target tidak valid ${m.item || "(kosong)"}.`,
              );
          }
          for (const rc of resolved.racikans || []) {
            const tpl = rc?.tpl;
            if (!tpl) {
              errors.push(
                `${item.key}: resolver runtime menghasilkan racikan kosong.`,
              );
              continue;
            }
            // v9: dulu memanggil auditTemplate (fungsi lokal milik audit lain)
            // sehingga selalu ReferenceError dan mencetak error palsu di console.
            for (const ing of tpl.ingredients || []) {
              if (!ITEMS[ing?.item]?.target)
                errors.push(
                  `${item.key}: racikan runtime memakai item tidak valid ${ing?.item || "(kosong)"}.`,
                );
            }
          }
        } catch (e) {
          errors.push(`${item.key}: resolver runtime gagal (${e.message}).`);
        }
      }
    }
    return errors;
  }

  const MEDICATION_PACKAGE_AUDIT = auditMedicationPackageDefinitions();
  if (
    !MEDICATION_PACKAGE_AUDIT.ok ||
    MEDICATION_PACKAGE_AUDIT.warnings.length
  ) {
    console.groupCollapsed("[AUTO KLINIK] Audit Paket Resep Golongan");
    if (MEDICATION_PACKAGE_AUDIT.errors.length)
      console.error(...MEDICATION_PACKAGE_AUDIT.errors);
    if (MEDICATION_PACKAGE_AUDIT.warnings.length)
      console.warn(...MEDICATION_PACKAGE_AUDIT.warnings);
    console.groupEnd();
  }

  function getMedicationPackageGroup(weightKg, ageYears) {
    if (Number.isFinite(ageYears) && ageYears > 17) return "adult";
    if (!Number.isFinite(weightKg)) return null;
    return weightKg > 40 ? "adult" : "child";
  }

  function getMedicationPackageNeedsWeight(ageYears) {
    return !(Number.isFinite(ageYears) && ageYears > 17);
  }

  // v0.8.0: umur minimal pilihan obat anak. Umur tak terbaca = dianggap belum cukup. (pure, diuji)
  function ageLabelYears(y) {
    return y < 1 ? `${Math.round(y * 12)} bulan` : `${String(y).replace(".", ",")} tahun`;
  }
  function itemAgeBlock(item, ageYears) {
    const min = item?.minAgeYears;
    if (!min) return "";
    if (Number.isFinite(ageYears) && ageYears > 17) return "";
    if (!Number.isFinite(ageYears)) return `${item.label}: umur belum terbaca (hanya untuk umur ≥${ageLabelYears(min)})`;
    return ageYears < min ? `${item.label}: hanya untuk umur ≥${ageLabelYears(min)}` : "";
  }
  // Racikan campuran: bahan di bawah umur minimal dibuang (mis. ISPA tanpa CTM untuk bayi <6 bulan).
  function stripIngredientsForAge(tpl, ageYears) {
    if (!tpl || (Number.isFinite(ageYears) && ageYears > 17)) return { tpl, dropped: [] };
    const ok = (i) => !PEDIATRIC_MIN_AGE[i.item] || (Number.isFinite(ageYears) && ageYears >= PEDIATRIC_MIN_AGE[i.item]);
    const dropped = tpl.ingredients.filter((i) => !ok(i)).map((i) => i.item);
    if (!dropped.length) return { tpl, dropped };
    const names = dropped.map((k) => shortDrugName(ITEMS[k]?.target || k));
    const keep = tpl.ingredients.filter(ok);
    const redo = tpl.dosedItems && keep.length ? buildDosedRacikan(tpl, keep.map((i) => i.item), tpl.band) : null;
    return {
      tpl: { ...(redo || tpl), title: `${tpl.title} (tanpa ${names.join(", ")})`, ingredients: redo ? redo.ingredients : keep },
      dropped,
      names,
    };
  }

  function isMedicationItemAllowedForGroup(item, group) {
    return !!item && (item.population === group || item.population === "all");
  }

  function resolveMedicationItem(item, weightKg, ageYears) {
    if (!item)
      return {
        medicines: [],
        racikans: [],
        note: "Pilihan obat tidak ditemukan.",
      };

    const ageBlock = itemAgeBlock(item, ageYears);
    if (ageBlock) return { medicines: [], racikans: [], note: ageBlock };
    switch (item.type) {
      case "recipe":
        return {
          medicines: getTemplateMedicineList(item.recipeKey).map((m) => ({
            ...m,
          })),
          racikans: [],
        };
      case "recipe-inline":
        return {
          medicines: item.medicine ? [{ ...item.medicine }] : [],
          racikans: [],
        };
      case "racikan-static":
        return item.tpl
          ? { medicines: [], racikans: [{ tpl: item.tpl }] }
          : {
              medicines: [],
              racikans: [],
              note: `${item.label}: template racikan tidak tersedia`,
            };
      case "weight-racikan": {
        const found = getWeightTemplate(item.prefix, weightKg);
        if (found) {
          const st = stripIngredientsForAge(found.tpl, ageYears);
          if (!st.tpl.ingredients.length)
            return { medicines: [], racikans: [], note: `${item.label}: tidak untuk umur ini` };
          const ac = capIngredientsForAge(st.tpl, ageYears);
          return {
            medicines: [],
            racikans: [{ tpl: ac.tpl }],
            ...(st.dropped.length ? { info: `${item.label}: ${st.names.join(", ")} tidak dimasukkan (umur <${ageLabelYears(Math.max(...st.dropped.map((k) => PEDIATRIC_MIN_AGE[k])))})` } : {}),
          };
        }
        return found
          ? { medicines: [], racikans: [{ tpl: found.tpl }] }
          : {
              medicines: [],
              racikans: [],
              note: `${item.label}: BB ${weightKg} kg di luar template`,
            };
      }
      case "weight-syrup": {
        const found = getWeightRecipeTemplate(item.prefix, weightKg);
        return found
          ? { medicines: [...(found.tpl.medicines || [])], racikans: [] }
          : {
              medicines: [],
              racikans: [],
              note: `${item.label}: BB ${weightKg} kg di luar template`,
            };
      }
      case "age-antacid": {
        const recipe = makeNyeriUluHatiAnakRecipe(ageYears);
        return recipe
          ? { medicines: [...(recipe.medicines || [])], racikans: [] }
          : {
              medicines: [],
              racikans: [],
              note: `${item.label}: umur <4 tahun belum memiliki template`,
            };
      }
      case "age-antacid-syrup": {
        const recipe = makeAntasidaSyrupAnakRecipe(ageYears);
        return recipe
          ? { medicines: [...recipe.medicines], racikans: [] }
          : { medicines: [], racikans: [], note: `${item.label}: hanya untuk umur ≥4 tahun` };
      }
      case "age-zinc": {
        const recipe = makeZincChildRecipe(ageYears);
        return recipe
          ? { medicines: [...(recipe.medicines || [])], racikans: [] }
          : {
              medicines: [],
              racikans: [],
              note: `${item.label}: umur belum terbaca`,
            };
      }
      default:
        return {
          medicines: [],
          racikans: [],
          note: `${item.label}: tipe template ${item.type || "(kosong)"} tidak dikenali`,
        };
    }
  }

  const MEDICATION_PACKAGE_RUNTIME_AUDIT =
    auditMedicationPackageRuntimeResolvers();
  if (MEDICATION_PACKAGE_RUNTIME_AUDIT.length) {
    console.groupCollapsed(
      "[AUTO KLINIK] Audit Runtime Resolver Paket Resep Golongan",
    );
    console.error(...MEDICATION_PACKAGE_RUNTIME_AUDIT);
    console.groupEnd();
  }

  function buildMedicationPackagePreview(
    itemKeys,
    weightKg,
    ageYears,
    actionKeys = [],
  ) {
    const group = getMedicationPackageGroup(weightKg, ageYears);
    if (!group) throw new Error("Kategori pasien belum dapat ditentukan.");
    const selected = MEDICATION_ITEMS_FLAT.filter((x) =>
      itemKeys.includes(x.key),
    );
    const preview = { medicines: [], racikans: [], notes: [], selected: [] };
    const seenMedicine = new Set();
    const seenRacikan = new Set();
    const identity = (m, sourceLabel = "") => {
      const item = String(m?.item || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      if (!item) return "";
      const form = String(ITEMS?.[m?.item]?.unit || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      const source = String(sourceLabel || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      return `${source}__${item}__${form}__${String(m?.freq || "")}__${String(m?.dose || "")}__${String(m?.days || "")}__${String(m?.total || "")}__${String(
        m?.instruction || "",
      )
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")}`;
    };
    for (const item of selected) {
      if (!isMedicationItemAllowedForGroup(item, group)) {
        preview.notes.push(
          `${item.label}: tidak tersedia untuk kategori ${group === "adult" ? "DEWASA" : "ANAK"}`,
        );
        continue;
      }
      const r = resolveMedicationItem(item, weightKg, ageYears);
      if (r.note) {
        preview.notes.push(r.note);
        continue;
      }
      if (r.info) preview.notes.push(r.info);
      const meds = [];
      for (const m of r.medicines || []) {
        const id = identity(m, item.label);
        if (id && seenMedicine.has(id)) {
          preview.notes.push(`Duplikat dilewati: ${item.label} → ${m.item}`);
          continue;
        }
        if (id) seenMedicine.add(id);
        meds.push({ ...m, sourceLabel: item.label });
        preview.medicines.push({ ...m, sourceLabel: item.label });
      }
      for (const rc of r.racikans || []) {
        const rid = String(
          rc.tpl?.title || rc.tpl?.name || item.key,
        ).toUpperCase();
        if (seenRacikan.has(rid)) {
          preview.notes.push(`Duplikat racikan dilewati: ${item.label}`);
          continue;
        }
        seenRacikan.add(rid);
        preview.racikans.push({ tpl: rc.tpl, sourceLabel: item.label });
      }
      if (meds.length || (r.racikans || []).length)
        preview.selected.push(item.label);
    }
    for (const actionKey of [...new Set(actionKeys || [])]) {
      const action = PACKAGE_ACTIONS.find((x) => x.key === actionKey);
      const tpl = action ? RECIPE_TEMPLATES[action.key] : null;
      if (!action || !tpl?.medicines?.length) {
        preview.notes.push(`Tindakan ${actionKey}: template belum tersedia`);
        continue;
      }
      let added = false;
      for (const m of tpl.medicines) {
        const id = identity(m, `BHP ${action.label}`);
        if (id && seenMedicine.has(id)) {
          preview.notes.push(
            `Duplikat tindakan dilewati: ${action.label} → ${m.item}`,
          );
          continue;
        }
        if (id) seenMedicine.add(id);
        preview.medicines.push({
          ...m,
          sourceLabel: `BHP ${action.label}`,
        });
        added = true;
      }
      if (added) preview.selected.push(`Tindakan: ${action.label}`);
    }
    return preview;
  }

  async function runMedicationGroupItems(
    itemKeys,
    weightKg,
    ageYears,
    actionKeys = [],
  ) {
    const group = getMedicationPackageGroup(weightKg, ageYears);
    if (!group) throw new Error("Kategori pasien belum dapat ditentukan.");

    const selected = MEDICATION_ITEMS_FLAT.filter((x) =>
      itemKeys.includes(x.key),
    );
    if (!selected.length && !actionKeys.length)
      throw new Error("Pilih minimal satu obat atau tindakan.");

    const seenMedicines = new Set();
    const failedItems = [];
    const seenRacikan = new Set();
    const skipped = [];
    const identity = (m, sourceLabel = "") => {
      // Deduplikasi berbasis entri resep lengkap + sumber pilihan, bukan hanya zat/item.
      // Dengan demikian obat tunggal dan komponen racikan/alternatif yang sengaja dipilih tidak saling menghapus.
      return JSON.stringify({
        source: sourceLabel,
        item: m?.item || "",
        freq: m?.freq || "",
        dose: m?.dose || "",
        days: m?.days || "",
        total: m?.total || "",
        instruction: m?.instruction || "",
      });
    };

    const addUniqueMedicines = async (list, label) => {
      const unique = (list || []).filter((m) => {
        const id = identity(m, label);
        if (!id) return true;
        if (seenMedicines.has(id)) {
          skipped.push(`${label}: ${m.item}`);
          return false;
        }
        seenMedicines.add(id);
        return true;
      });
      if (!unique.length) return;
      // v10.0.5: satu obat gagal tidak menghentikan obat berikutnya.
      try {
        await addRecipeItems(unique);
      } catch (e) {
        if (findRacikanModal()) throw e; // form racikan terbuka: berhenti
        failedItems.push(`${label} (${String(e?.message || e).replace(/\.$/, "")})`);
      }
    };

    // v10.1.0: tindakan (imunisasi, cek gula/kolesterol/asam urat) diisi di bagian BHP,
    // LEBIH DULU, karena dialog BHP tidak bisa dibuka selama dialog Resep terbuka.
    const bhp = collectBhpForActions(actionKeys);
    for (const actionKey of [...new Set(actionKeys || [])]) {
      if (!PACKAGE_ACTIONS.some((x) => x.key === actionKey) || !RECIPE_TEMPLATES[actionKey]?.medicines?.length)
        skipped.push(`Tindakan ${actionKey}: template belum tersedia`);
    }
    if (bhp.items.length) {
      try {
        const notes = await addBhpItems(bhp.items);
        if (notes.length) skipped.push(`BHP: ${notes.join(", ")}`);
      } catch (e) {
        failedItems.push(`BHP ${bhp.labels.join(" + ")} (${String(e?.message || e).replace(/\.$/, "")})`);
      }
    }

    // Dipanggil di dalam runTask (kunci proses + status tombol ditangani di sana).
    for (const item of selected) {
      if (!isMedicationItemAllowedForGroup(item, group)) {
        skipped.push(
          `${item.label}: tidak tersedia untuk kategori ${group === "adult" ? "DEWASA" : "ANAK"}`,
        );
        continue;
      }

      const resolved = resolveMedicationItem(item, weightKg, ageYears);
      if (resolved.note) {
        skipped.push(resolved.note);
        continue;
      }

      await addUniqueMedicines(resolved.medicines, item.label);

      for (const rc of resolved.racikans || []) {
        const rid = String(
          rc.tpl?.title || rc.tpl?.name || item.key,
        ).toUpperCase();
        if (seenRacikan.has(rid)) {
          skipped.push(`${item.label}: duplikat racikan`);
          continue;
        }
        seenRacikan.add(rid);
        await addRacikan(rc.tpl);
      }
    }

    let msg = `PAKET RESEP selesai: kategori ${group === "adult" ? "DEWASA" : "ANAK"}. Review resep, lalu SIMPAN SEMUA (Alt+S).`;
    try {
      if ((await fillEducation()) === true) msg += " Edukasi terisi.";
    } catch (_) {}
    msg += unsavedServiceNote();
    if (failedItems.length) msg += ` GAGAL DIINPUT (tambahkan manual): ${failedItems.join("; ")}.`;
    if (skipped.length) msg += ` Catatan: ${skipped.join(", ")}.`;
    notify(msg, failedItems.length ? "error" : skipped.length ? "warn" : "success", failedItems.length ? 25000 : 12000);
  }

  // options.diagnosis: diagnosis yang baru diisi RESUME + DIAGNOSIS (obatnya ikut dicentang).
  function renderMedicationGroupPackagePicker(options = {}) {
    // Diagnosis yang sudah terinput di halaman (kartu ICD + kolom Diagnosa).
    const pageIcd = selectedIcdEntries();
    const pageDiagnosisText = readFieldText("Diagnosa");
    const icdDiagnosis =
      pageIcd
        .map((e) => DIAGNOSIS_TEMPLATES.find((d) => d.icd.some((c) => icdCodeMatches(c, e.code))))
        .find(Boolean) || null;
    let presetDiagnosis = options.diagnosis || icdDiagnosis;
    const old = document.getElementById("ak-medgroup-picker");
    if (old) old.remove();
    // Baca halaman SEBELUM overlay dipasang, agar kolom milik overlay tidak ikut terbaca.
    const ageInfo = getPatientAgeFromIdentity();
    const weightInfo = getPatientWeightFromLatestVitals();
    const pageComplaint = readChiefComplaintFromPage();
    const pageVitals = readVitalsFromPage();
    const vitalsAssessment = assessVitals(pageVitals, ageInfo?.ageYears ?? null);
    const shade = document.createElement("div");
    shade.id = "ak-medgroup-picker";
    shade.innerHTML = `<div class="ak-rp-card ak-medgroup-card akm">
  <div class="akm-head">
    <div class="akm-head-text"><div class="ak-rp-title">💊 Paket Resep</div><div class="ak-rp-sub">Obat <em class="ak-suggest-badge">saran</em> sudah dicentang · review sebelum input</div></div>
    <button class="ak-rp-x" type="button" aria-label="Tutup">×</button>
  </div>
  <div class="akm-body">
   <div class="akm-col akm-col-left">
    <section class="akm-sec akm-pasien">
      <div class="akm-sec-title">👤 Pasien</div>
      <div class="akm-stats">
        <div class="akm-stat"><span>Umur</span><b id="ak-medgroup-age">…</b></div>
        <label class="akm-stat akm-stat-bb" id="ak-medgroup-bb-step"><span>Berat badan</span><span class="akm-bb"><input id="ak-medgroup-weight" type="number" min="0.1" max="499" step="0.1" inputmode="decimal" placeholder="—"><i>kg</i></span></label>
        <div class="akm-stat"><span>Kategori</span><b id="ak-medgroup-group-status" class="akm-cat">—</b></div>
      </div>
      <div id="ak-medgroup-weight-source" class="akm-hint"></div>
      <div id="ak-medgroup-vitals" class="akm-vitals"></div>
      <div id="ak-medgroup-gizi"></div>
    </section>
    <section class="akm-sec akm-diagnosis">
      <div class="akm-sec-title">🩺 Diagnosis</div>
      <div id="ak-medgroup-dx" class="akm-dx"></div>
      <div id="ak-medgroup-dx-preview"></div>
      <div id="ak-medgroup-dx-choices" class="akm-dxc"></div>
      <div class="akm-dxs">
        <input id="ak-medgroup-dx-search" type="search" autocomplete="off" placeholder="🔍 Cari diagnosis / ICD (mis. gastritis, K29)">
        <div id="ak-medgroup-dx-results" class="akm-dxs-res"></div>
      </div>
    </section>
    <section class="akm-sec akm-anamnesa">
      <div class="akm-sec-title">📝 Keluhan (Anamnesa) <button id="ak-medgroup-resuggest" class="akm-link" type="button">↻ Baca ulang</button></div>
      <textarea id="ak-medgroup-anamnesis" class="ak-package-anamnesis" rows="3" placeholder="Ketik keluhan pasien…"></textarea>
      <div id="ak-medgroup-anamnesis-source" class="akm-hint"></div>
      <div id="ak-medgroup-sync" class="akm-hint akm-sync"></div>
      <div id="ak-medgroup-suggestion" class="ak-package-suggestion"></div>
    </section>
    <section class="akm-sec akm-preview">
      <div id="ak-medgroup-live-preview" class="ak-package-live-preview"></div>
    </section>
   </div>
   <div class="akm-col akm-col-right">
    <section class="akm-sec akm-obat">
      <div class="akm-sec-title">💊 Pilih obat <span id="ak-medgroup-count" class="akm-count"></span></div>
      <div id="ak-medgroup-items" class="akm-items"></div>
    </section>
    <section class="akm-sec akm-tindakan">
      <div class="akm-sec-title">🩹 Tindakan / BHP</div>
      <div class="akm-choices" id="ak-medgroup-actions"></div>
    </section>
   </div>
  </div>
  <div class="akm-foot">
    <div id="ak-medgroup-selected" class="akm-selected">Belum ada obat dipilih</div>
    <div class="akm-actions"><button class="akm-btn-ghost" id="ak-medgroup-close" type="button">Tutup</button><button class="akm-btn-primary" id="ak-medgroup-run" type="button">✓ INPUT RESEP</button></div>
  </div>
</div>`;
    document.body.appendChild(shade);
    const onKey = (ev) => {
      if (ev.key === "Escape") close();
    };
    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      shade.remove();
    };
    document.addEventListener("keydown", onKey, true);
    shade.querySelector(".ak-rp-x")?.addEventListener("click", close);
    shade.querySelector("#ak-medgroup-close")?.addEventListener("click", close);
    // Sorotan pilihan tercentang (pengganti :has() untuk browser HP lama).
    const markChecked = () =>
      shade.querySelectorAll(".ak-package-choice").forEach((l) => {
        l.classList.toggle("akm-on", !!l.querySelector("input:checked"));
      });
    shade.addEventListener("change", markChecked);
    new MutationObserver(markChecked).observe(shade, { childList: true, subtree: true });
    const weight = shade.querySelector("#ak-medgroup-weight"),
      weightSourceEl = shade.querySelector("#ak-medgroup-weight-source"),
      status = shade.querySelector("#ak-medgroup-group-status"),
      ageEl = shade.querySelector("#ak-medgroup-age"),
      anamnesisEl = shade.querySelector("#ak-medgroup-anamnesis"),
      anamnesisSourceEl = shade.querySelector("#ak-medgroup-anamnesis-source"),
      suggestionEl = shade.querySelector("#ak-medgroup-suggestion"),
      items = shade.querySelector("#ak-medgroup-items"),
      countEl = shade.querySelector("#ak-medgroup-count"),
      selectedEl = shade.querySelector("#ak-medgroup-selected");
    let ageYears = ageInfo?.ageYears ?? null;
    if (ageInfo) {
      ageEl.textContent =
        [ageInfo.years ? `${ageInfo.years} th` : "", ageInfo.months ? `${ageInfo.months} bln` : ""]
          .filter(Boolean)
          .join(" ") || `${ageInfo.days || 0} hari`;
    } else {
      ageEl.textContent = "Tidak terbaca";
      ageEl.classList.add("akm-missing");
    }
    const weightHint = weightInfo
      ? `BB dari ${weightInfo.source}.`
      : "BB belum ada, isi manual.";
    if (weightInfo) weight.value = String(weightInfo.kg);
    const setAnamnesisSource = (source) => {
      anamnesisSourceEl.textContent = source
        ? `Dari ${source} · diedit = Keluhan Utama & Anamnesa ikut diganti`
        : "Anamnesa kosong · ketik keluhan";
    };
    {
      const summary = formatVitalsSummary(pageVitals);
      const flagsHtml = vitalsAssessment.flags
        .map((f) => `<span class="akm-vflag ${f.level}">${escapePreviewHtml(f.text)}</span>`)
        .join(" ");
      shade.querySelector("#ak-medgroup-vitals").innerHTML = summary
        ? `<b>TTV:</b> ${escapePreviewHtml(summary)}${flagsHtml ? `<div>${flagsHtml}</div>` : ""}`
        : '<span class="akm-hint">TTV kunjungan ini belum terbaca.</span>';
    }
    // v0.12.0: status gizi anak (hanya info), ikut berubah saat BB diubah.
    const giziRefresh = renderGiziBox(shade.querySelector("#ak-medgroup-gizi"), () => parseWeightKg(weight?.value || ""), ageInfo);
    weight?.addEventListener("input", () => giziRefresh());
    // v0.7.0: obat mengikuti SEMUA diagnosis terisi (+ diagnosis dari keluhan).
    const medDiagnoses = () => [presetDiagnosis, ...pageDiagnosisTemplates()].filter((d, i, a) => d && a.indexOf(d) === i);
    const renderDx = (icdList, diagText) => {
      const savedCodes = savedIcdCodesOnPage();
      const rows = icdList.map(
        (e) =>
          `<div class="akm-dx-row${savedCodes.has(e.code) && dxDeleteMarksForPage().has(e.code) ? " akm-dx-deleting" : ""}"><span><b>${escapePreviewHtml(e.code)}</b> <span class="akm-dx-role">${e.role}</span> ${escapePreviewHtml(e.name)}</span>` +
          (savedCodes.has(e.code) && dxDeleteMarksForPage().has(e.code)
            ? `<button type="button" class="akm-dx-undo" data-dx-del="${escapePreviewHtml(e.code)}" title="Batal hapus">akan dihapus · ↺ batal</button>`
            : savedCodes.has(e.code)
              ? `<span class="akm-dx-saved">tersimpan</span><button type="button" class="akm-dx-del" data-dx-del="${escapePreviewHtml(e.code)}" title="Tandai hapus (dihapus saat SIMPAN SEMUA)" aria-label="Hapus ${escapePreviewHtml(e.code)}">✕</button>`
              : `<button type="button" class="akm-dx-del" data-dx-del="${escapePreviewHtml(e.code)}" title="Hapus diagnosa ini (belum disimpan)" aria-label="Hapus ${escapePreviewHtml(e.code)}">✕</button>`) +
          `</div>`,
      );
      if (diagText) rows.push(`<div class="akm-hint">Diagnosa: ${escapePreviewHtml(diagText)}</div>`);
      const meds = medDiagnoses();
      if (meds.length)
        rows.push(`<div class="akm-hint">Obat ikut: <b>${escapePreviewHtml(meds.map((d) => d.label).join(" + "))}</b></div>`);
      shade.querySelector("#ak-medgroup-dx").innerHTML = rows.length
        ? rows.join("")
        : '<span class="akm-hint akm-missing">Belum ada diagnosa.</span>';
    };
    renderDx(pageIcd, pageDiagnosisText);
    anamnesisEl.value = pageComplaint.text;

    // v10.1.1: preview diagnosis yang akan dipilih di halaman, langsung saat keluhan
    // diketik. Setelah keluhan diubah dokter, saran obat ikut diagnosis preview ini.
    const baseDiagnosis = presetDiagnosis;
    const initialComplaint = String(pageComplaint.text || "").trim();
    const dxLabelOf = (key) => DIAGNOSIS_TEMPLATES.find((d) => d.key === key)?.label || key;
    const renderDxPreview = () => {
      const el = shade.querySelector("#ak-medgroup-dx-preview");
      const t = String(anamnesisEl.value || "").trim();
      const found = t ? detectDiagnosisFromComplaint(t, { vitals: vitalsAssessment }) : null;
      const dx = found && DIAGNOSIS_TEMPLATES.find((d) => d.key === found.key);
      if (t !== initialComplaint) presetDiagnosis = dx || baseDiagnosis;
      if (!el) return;
      if (!t) {
        el.innerHTML = "";
        return;
      }
      if (!dx) {
        el.innerHTML = `<div class="akm-dxp none">🔎 Keluhan tidak dikenali — pilih/cari diagnosis.</div>`;
        return;
      }
      const page = selectedIcdEntries();
      const filled = dx.icd.some((c) => page.some((e) => icdCodeMatches(c, e.code)));
      const others = detectDiagnoses(t, vitalsAssessment).list.slice(1).map((f) => dxLabelOf(f.key));
      el.innerHTML =
        `<div class="akm-dxp"><div class="akm-dxp-head">🔎 Dari keluhan<span class="akm-dxp-tag${filled ? " ok" : ""}">${filled ? "sudah terisi" : "akan dipilih"}</span></div>` +
        `<div><b>${escapePreviewHtml(dx.icd[0])}</b> ${escapePreviewHtml(dx.label)} <small>(dari "${escapePreviewHtml(found.keyword)}")</small></div>` +
        (others.length ? `<small>+ diagnosis tambahan: ${escapePreviewHtml(others.join(", "))}</small>` : "") +
        `</div>`;
    };
    renderDxPreview();
    setAnamnesisSource(pageComplaint.source);

    // Simpan pilihan obat lintas perubahan kategori. Obat yang tidak sesuai kategori
    // hanya disembunyikan, bukan dihapus dari state, sehingga ketika BB diubah kembali
    // ke kategori sebelumnya pilihan pengguna dapat muncul lagi.
    const selectedMedicationKeys = new Set();
    // Saran anamnesa: autoAdded = dicentang oleh saran (dicabut lagi bila saran
    // berubah), dismissed = saran yang centangnya dihapus dokter (tidak dicentang ulang).
    let currentGroup = null;
    let suggestedKeys = new Set();
    const autoAdded = new Set();
    const dismissed = new Set();
    // v9.6: resep tindakan juga bisa disarankan (mis. "imunisasi", "cek gula").
    const selectedActionKeys = new Set();
    let suggestedActions = new Set();
    const autoAddedActions = new Set();
    const dismissedActions = new Set();
    const actionsEl = shade.querySelector("#ak-medgroup-actions");
    const renderActions = () => {
      actionsEl.innerHTML = PACKAGE_ACTIONS.map(
        (a) =>
          `<label class="ak-package-choice${suggestedActions.has(a.key) ? " akm-suggested" : ""}"><input data-med-action="${a.key}" type="checkbox" value="${a.key}" ${selectedActionKeys.has(a.key) ? "checked" : ""}><span class="akm-name">${escapePreviewHtml(a.label)}</span>${suggestedActions.has(a.key) ? '<em class="ak-suggest-badge">saran</em>' : ""}</label>`,
      ).join("");
      actionsEl.querySelectorAll("[data-med-action]").forEach((x) =>
        x.addEventListener("change", () => {
          if (x.checked) {
            selectedActionKeys.add(x.value);
            dismissedActions.delete(x.value);
          } else {
            selectedActionKeys.delete(x.value);
            if (autoAddedActions.delete(x.value)) dismissedActions.add(x.value);
          }
          updateSelected();
        }),
      );
    };
    const actionLabel = (key) => PACKAGE_ACTIONS.find((a) => a.key === key)?.label || key;
    const itemLabel = (key) =>
      MEDICATION_ITEMS_FLAT.find((x) => x.key === key)?.label || key;

    const applySuggestions = (group, { reset = false } = {}) => {
      for (const k of autoAdded) selectedMedicationKeys.delete(k);
      autoAdded.clear();
      if (reset) dismissed.clear();
      const s = suggestMedicationsFromAnamnesis(anamnesisEl.value, group, { diagnoses: medDiagnoses(), vitals: vitalsAssessment, ageYears });
      suggestedKeys = new Set(s.keys);
      // v0.5.0: tanda bahaya / hamil / alergi obat -> obat tidak dicentang otomatis.
      const akFlags = detectRedFlags(anamnesisEl.value, vitalsAssessment);
      const akHold = akFlags.some((f) => f.noAuto);
      for (const k of s.keys) {
        if (akHold || dismissed.has(k) || selectedMedicationKeys.has(k)) continue;
        selectedMedicationKeys.add(k);
        autoAdded.add(k);
      }
      for (const a of autoAddedActions) selectedActionKeys.delete(a);
      autoAddedActions.clear();
      if (reset) dismissedActions.clear();
      suggestedActions = new Set(s.actionKeys);
      for (const a of s.actionKeys) {
        if (dismissedActions.has(a) || selectedActionKeys.has(a)) continue;
        selectedActionKeys.add(a);
        autoAddedActions.add(a);
      }
      renderActions();
      if (!group) {
        suggestionEl.innerHTML = `<div class="ak-preview-empty">Saran obat muncul setelah kategori DEWASA/ANAK diketahui.</div>`;
      } else if (!anamnesisEl.value.trim() && !s.matches.length) {
        suggestionEl.innerHTML = `<div class="ak-preview-empty">Keluhan kosong · pilih obat manual.</div>`;
      } else if (!s.matches.length) {
        suggestionEl.innerHTML = `<div class="ak-preview-empty">Keluhan tidak dikenali. Pilih obat manual atau pilih diagnosis.</div>`;
      } else {
        const rows = s.matches
          .map(
            (m) =>
              `• <b>${escapePreviewHtml(m.label)}</b> <small>("${escapePreviewHtml(m.keyword)}")</small> → ${[...m.keys.map((k) => escapePreviewHtml(itemLabel(k))), ...(m.actions || []).map((a) => "Tindakan " + escapePreviewHtml(actionLabel(a)))].join(", ") || (/^Diagnosis /.test(m.label) ? "tanpa obat otomatis · pilih manual" : "sudah tercakup obat lain (lihat ⓘ)")}`,
          )
          .join("<br>");
        const notes = s.notes
          .map((n) => `<br><small>ⓘ ${escapePreviewHtml(n)}</small>`)
          .join("");
        suggestionEl.innerHTML = `<div class="ak-package-suggestion-box"><div class="ak-live-preview-title">✨ SARAN (${group === "adult" ? "DEWASA" : "ANAK"})</div>${rows}${notes}<div class="ak-package-suggestion-warn">${akHold ? "Belum dicentang (lihat peringatan) · centang manual bila sesuai." : "Sudah dicentang · evaluasi indikasi, kontraindikasi & alergi."}</div></div>`;
      }
      if (akFlags.length) suggestionEl.insertAdjacentHTML("afterbegin", redFlagHtml(akFlags, akHold));
    };

    const renderItemsForGroup = (group) => {
      const choice = (i) => {
        const [name, sub] = String(i.label).split(" — ");
        const blocked = group === "child" && itemAgeBlock(i, ageYears);
        const noStock = !blocked && itemStockBlock(i, stockOpts, stockPenjamin, ageYears);
        if (noStock) {
          selectedMedicationKeys.delete(i.key);
          return `<label class="ak-package-choice akm-age-blocked akm-no-stock" title="${escapePreviewHtml(noStock)}"><input type="checkbox" disabled><span class="akm-name">${escapePreviewHtml(name)}<small>${escapePreviewHtml(noStock)}</small></span></label>`;
        }
        if (blocked) {
          selectedMedicationKeys.delete(i.key);
          return `<label class="ak-package-choice akm-age-blocked" title="${escapePreviewHtml(blocked)}"><input type="checkbox" disabled><span class="akm-name">${escapePreviewHtml(name)}<small>${escapePreviewHtml(Number.isFinite(ageYears) ? `hanya umur ≥${ageLabelYears(i.minAgeYears)}` : "umur belum terbaca")}</small></span></label>`;
        }
        return `<label class="ak-package-choice${suggestedKeys.has(i.key) ? " akm-suggested" : ""}"><input data-med-item="${i.key}" type="checkbox" value="${i.key}" ${selectedMedicationKeys.has(i.key) ? "checked" : ""}><span class="akm-name">${escapePreviewHtml(name)}${sub ? `<small>${escapePreviewHtml(sub)}</small>` : ""}</span>${suggestedKeys.has(i.key) ? '<em class="ak-suggest-badge">saran</em>' : ""}</label>`;
      };
      // Dikelompokkan per golongan supaya mudah dicari; semua pilihan tetap tampil.
      items.innerHTML = MEDICATION_GROUP_PACKAGES.map((g) => {
        const list = g.items.filter(
          (i) => i.population === group || i.population === "all",
        );
        return list.length
          ? `<div class="akm-group"><div class="akm-group-title">${escapePreviewHtml(g.label)}</div><div class="akm-choices">${list.map(choice).join("")}</div></div>`
          : "";
      }).join("");
      items.querySelectorAll("[data-med-item]").forEach((x) =>
        x.addEventListener("change", () => {
          if (x.checked) {
            selectedMedicationKeys.add(x.value);
            dismissed.delete(x.value);
          } else {
            selectedMedicationKeys.delete(x.value);
            if (autoAdded.delete(x.value)) dismissed.add(x.value);
          }
          updateSelected();
        }),
      );
    };
    const updateSelected = () => {
      const visibleLabels = [...shade.querySelectorAll("[data-med-item]")];
      const meds = visibleLabels
        .filter((x) => selectedMedicationKeys.has(x.value))
        .map((x) => itemLabel(x.value));
      const hiddenCount = [...selectedMedicationKeys].filter(
        (key) => !visibleLabels.some((x) => x.value === key),
      ).length;
      const acts = [...shade.querySelectorAll("[data-med-action]:checked")].map((x) =>
        actionLabel(x.value),
      );
      const names = [...meds, ...acts.map((x) => "Tindakan " + x)];
      const total = names.length;
      countEl.textContent = meds.length ? `${meds.length} dipilih` : "";
      selectedEl.innerHTML = total
        ? `<b>${total} dipilih</b> <span>${escapePreviewHtml(names.join(" · "))}</span>${hiddenCount ? ` <small>(+${hiddenCount} di kategori lain, tidak diinput)</small>` : ""}`
        : "Belum ada obat dipilih";
      updateMedicationGroupLivePreview(shade, ageYears);
    };
    // v0.8.3: stok dibaca sekali saat panel dibuka; pilihan stok 0 tidak bisa dicentang.
    let stockOpts = null;
    const stockPenjamin = currentPenjamin();
    loadStockOptions()
      .then((opts) => {
        if (!opts || !shade.isConnected) return;
        stockOpts = opts;
        if (currentGroup) {
          renderItemsForGroup(currentGroup);
          updateSelected();
        }
      })
      .catch((e) => LOG("Stok obat tidak terbaca: " + (e?.message || e)));
    const showGroup = (group) => {
      if (group !== currentGroup) {
        currentGroup = group;
        applySuggestions(group);
      }
      renderItemsForGroup(group);
      updateSelected();
    };
    const setStatus = (group, hint) => {
      status.textContent = group === "adult" ? "DEWASA" : group === "child" ? "ANAK" : "Isi BB";
      status.className = `akm-cat ${group || "akm-missing"}`;
      weightSourceEl.textContent = hint;
    };
    const refreshCategory = () => {
      const needsWeight = getMedicationPackageNeedsWeight(ageYears);
      if (!needsWeight) {
        setStatus("adult", `Umur >17 th → dosis dewasa. ${weightInfo ? weightHint : ""}`.trim());
        showGroup("adult");
        return "adult";
      }
      const kg = parseWeightKg(weight?.value || "");
      if (!kg) {
        setStatus(null, `${ageYears == null ? "Umur tidak terbaca. " : ""}Isi BB untuk dosis. ${weightHint}`);
        currentGroup = null;
        applySuggestions(null);
        items.innerHTML = '<div class="ak-preview-empty">Isi berat badan dulu untuk menampilkan daftar obat.</div>';
        countEl.textContent = "";
        selectedEl.textContent = "Menunggu BB pasien";
        updateMedicationGroupLivePreview(shade, ageYears);
        return null;
      }
      const group = getMedicationPackageGroup(kg, ageYears);
      setStatus(group, `${ageYears == null ? "Umur tidak terbaca; kategori dari BB. " : ""}BB ${String(kg).replace(".", ",")} kg → dosis ${group === "adult" ? "dewasa" : "anak"}. ${weightHint}`);
      showGroup(group);
      return group;
    };
    const resuggest = (options) => {
      if (!currentGroup) return;
      applySuggestions(currentGroup, options);
      renderItemsForGroup(currentGroup);
      updateSelected();
    };
    let anamnesisTimer = null;
    anamnesisEl.addEventListener("input", () => {
      clearTimeout(anamnesisTimer);
      anamnesisTimer = setTimeout(() => {
        renderDxPreview();
        renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
        resuggest();
        syncComplaintText();
      }, 350);
    });

    // v10.1.0: keluhan yang diubah di sini ikut mengubah Keluhan Utama & Anamnesa di
    // halaman (langsung), lalu Diagnosis (saat selesai mengetik / sebelum INPUT RESEP).
    let syncedText = String(anamnesisEl.value || "").trim();
    let dxSyncedText = syncedText;
    let dxSyncPromise = null;
    const syncStatusEl = shade.querySelector("#ak-medgroup-sync");
    const syncComplaintText = () => {
      const t = String(anamnesisEl.value || "").trim();
      if (!t || t === syncedText || !isMedicalRecordCreatePage()) return;
      writeComplaintToPage(t, syncedText);
      syncedText = t;
      setAnamnesisSource("Anamnesa");
      if (syncStatusEl) syncStatusEl.textContent = "✓ Keluhan Utama & Anamnesa diperbarui";
    };
    const syncDiagnosis = () => {
      const t = String(anamnesisEl.value || "").trim();
      if (!t || t === dxSyncedText || !isMedicalRecordCreatePage()) return Promise.resolve();
      if (dxSyncPromise) return dxSyncPromise;
      syncComplaintText();
      dxSyncPromise = runTask("PERBARUI DIAGNOSIS", async () => {
        if (syncStatusEl) syncStatusEl.textContent = "⏳ Memperbarui diagnosis…";
        const r = await updateDiagnosisFromComplaint(t);
        dxSyncedText = t;
        if (r.dx) presetDiagnosis = r.dx;
        if (syncStatusEl) syncStatusEl.textContent = `✓ Diperbarui · Diagnosis: ${r.note}`;
        renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
        renderDxPreview();
        resuggest();
      }).finally(() => {
        dxSyncPromise = null;
      });
      return dxSyncPromise;
    };
    anamnesisEl.addEventListener("change", () => {
      clearTimeout(anamnesisTimer);
      renderDxPreview();
      resuggest();
      syncDiagnosis();
    });

    // v0.4.2: pilihan diagnosis paling mungkin + pencarian diagnosis/ICD.
    const dxChoicesEl = shade.querySelector("#ak-medgroup-dx-choices");
    const dxSearchEl = shade.querySelector("#ak-medgroup-dx-search");
    const dxResultsEl = shade.querySelector("#ak-medgroup-dx-results");
    // v0.8.9 (permintaan dokter): pilihan hijau tua (terpilih) bisa diketuk lagi untuk batal pilih,
    // sama dengan ✕. Diagnosa tersimpan ditandai hapus (dihapus saat SIMPAN SEMUA).
    const dxEntriesFor = (d) => selectedIcdEntries().filter((e) => d.icd.some((c) => icdCodeMatches(c, e.code)));
    const dxBtn = (d) => {
      const marks = dxDeleteMarksForPage();
      const on = dxEntriesFor(d).some((e) => !marks.has(e.code));
      return `<button type="button" class="akm-dxc-btn${on ? " akm-dxc-on" : ""}" data-dx-key="${escapePreviewHtml(d.key)}" title="${on ? "Ketuk untuk batal pilih" : "Ketuk untuk memilih"}"><b>${escapePreviewHtml(d.icd[0])}</b>${escapePreviewHtml(d.label)}${on ? " ✓" : ""}</button>`;
    };
    const renderDxChoices = () => {
      if (!dxChoicesEl) return;
      // v0.7.0: diagnosis dari keluhan + DIAGNOSIS BANDING (ketuk = tambah, ✕ di atas = hapus).
      const det = detectDiagnoses(String(anamnesisEl.value || ""), vitalsAssessment);
      const tpl = (k) => DIAGNOSIS_TEMPLATES.find((d) => d.key === k);
      const main = det.list.map((f) => tpl(f.key)).filter(Boolean);
      const band = det.banding.map(tpl).filter(Boolean);
      dxChoicesEl.innerHTML =
        (main.length ? `<div class="akm-dxc-title">DARI KELUHAN</div><div class="akm-dxc-list">${main.map(dxBtn).join("")}</div>` : "") +
        (band.length
          ? `<div class="akm-dxc-title">DIAGNOSIS BANDING · ketuk untuk menambah</div><div class="akm-dxc-list">${band.map(dxBtn).join("")}</div>`
          : "");
    };
    const chooseDx = (d) =>
      runTask("PILIH DIAGNOSIS", async () => {
        if (syncStatusEl) syncStatusEl.textContent = `⏳ Memilih ${d.label}…`;
        let r;
        try {
          r = await addDiagnosisChoice(d);
        } catch (e) {
          if (syncStatusEl) syncStatusEl.textContent = `✕ ${d.label} belum terisi: ${e?.message || e}. Isi manual di bagian Diagnosa.`;
          throw e;
        }
        if (!presetDiagnosis) presetDiagnosis = d;
        dxSyncedText = String(anamnesisEl.value || "").trim();
        if (syncStatusEl) syncStatusEl.textContent = `✓ Diagnosis: ${r.note}`;
        renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
        renderDxChoices();
        resuggest({ reset: true });
      });
    let icdResults = [];
    let dxSearchTimer = null;
    let dxSearchSeq = 0;
    const renderDxSearch = async () => {
      const q = String(dxSearchEl?.value || "").trim();
      const seq = ++dxSearchSeq;
      if (q.length < 2) {
        dxResultsEl.innerHTML = "";
        return;
      }
      const tpl = searchDiagnosisTemplates(q);
      const tplHtml = tpl.length
        ? `<div class="akm-dxc-title">DENGAN PAKET OBAT</div><div class="akm-dxc-list">${tpl.map(dxBtn).join("")}</div>`
        : "";
      dxResultsEl.innerHTML = tplHtml + (q.length >= 3 ? '<div class="akm-hint">⏳ Mencari ICD…</div>' : "");
      if (q.length < 3) return;
      let opts = [];
      try {
        opts = await searchIcdOptions(q);
      } catch (e) {
        if (seq === dxSearchSeq) dxResultsEl.innerHTML = tplHtml + `<div class="akm-hint akm-missing">Pencarian ICD gagal: ${escapePreviewHtml(e?.message || e)}</div>`;
        return;
      }
      if (seq !== dxSearchSeq) return;
      icdResults = opts;
      dxResultsEl.innerHTML =
        tplHtml +
        (opts.length
          ? `<div class="akm-dxc-title">ICD 10 (DITAMBAHKAN)</div><div class="akm-dxc-list">${opts
              .map((o, i) => `<button type="button" class="akm-dxc-btn akm-dxc-icd" data-icd-i="${i}"><b>${escapePreviewHtml(icdOptionCode(o))}</b>${escapePreviewHtml(o.en || o.label || "")}</button>`)
              .join("")}</div>`
          : '<div class="akm-hint">ICD tidak ditemukan. Coba bahasa Inggris / kode.</div>');
    };
    dxSearchEl?.addEventListener("input", () => {
      clearTimeout(dxSearchTimer);
      dxSearchTimer = setTimeout(renderDxSearch, 500);
    });
    dxSearchEl?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        clearTimeout(dxSearchTimer);
        renderDxSearch();
      }
    });
    shade.querySelector(".akm-diagnosis")?.addEventListener("click", (ev) => {
      const b = ev.target.closest?.("button[data-dx-key],button[data-icd-i],button[data-dx-del]");
      if (!b) return;
      ev.preventDefault();
      let dropCodes = b.dataset.dxDel ? [b.dataset.dxDel] : [];
      if (b.dataset.dxKey) {
        const d = DIAGNOSIS_TEMPLATES.find((x) => x.key === b.dataset.dxKey);
        const marks = dxDeleteMarksForPage();
        const hit = d ? dxEntriesFor(d) : [];
        const live = hit.filter((e) => !marks.has(e.code)).map((e) => e.code);
        // Terpilih -> batal pilih; tersimpan yang ditandai hapus -> batal hapus.
        dropCodes = live.length ? live : hit.filter((e) => marks.has(e.code)).map((e) => e.code);
      }
      for (const code of dropCodes) {
        // v0.7.0: hapus diagnosa yang kurang cocok (hanya yang belum tersimpan).
        let r;
        try {
          r = removeUnsavedDiagnosis(code);
        } catch (e) {
          notify(`Hapus diagnosa gagal: ${e?.message || e}`, "error", 8000);
          return;
        }
        if (presetDiagnosis?.icd.some((c) => icdCodeMatches(c, code))) presetDiagnosis = pageDiagnosisTemplates()[0] || null;
        const marked = r.saved ? toggleSavedDiagnosisDelete(code) : false;
        if (r.saved && marked && presetDiagnosis?.icd.some((c) => icdCodeMatches(c, code))) presetDiagnosis = pageDiagnosisTemplates()[0] || null;
        if (syncStatusEl)
          syncStatusEl.textContent = r.removed
            ? `✓ Diagnosa ${code} dihapus (belum disimpan).`
            : r.saved
              ? marked
                ? `${code} akan dihapus saat SIMPAN SEMUA (ketuk ↺ untuk batal).`
                : `${code} batal dihapus.`
              : `${code} tidak ditemukan di isian Diagnosa.`;
      }
      if (dropCodes.length) {
        renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
        renderDxPreview();
        renderDxChoices();
        resuggest();
        return;
      }
      if (b.dataset.dxKey) {
        const d = DIAGNOSIS_TEMPLATES.find((x) => x.key === b.dataset.dxKey);
        if (d) chooseDx(d).then(() => dxSearchEl?.value && renderDxSearch());
        return;
      }
      const o = icdResults[Number(b.dataset.icdI)];
      if (!o) return;
      runTask("TAMBAH DIAGNOSA", async () => {
        const r = await addIcdOption(o);
        if (syncStatusEl) syncStatusEl.textContent = r.skipped ? `ICD ${r.code} sudah ada.` : `✓ ICD ${r.code} ditambahkan ke Diagnosa (belum disimpan).`;
        renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
        renderDxChoices();
      });
    });
    renderDxChoices();
    // v0.7.1: daftar diagnosis panel = Diagnosa di Medisin (tersimpan / akan ditulis / akan
    // dihapus), diperbarui otomatis bila diubah langsung di halaman.
    const dxSig = () => JSON.stringify([selectedIcdEntries().map((e) => e.code), [...dxDeleteMarksForPage()], [...savedIcdCodesOnPage()]]);
    let lastDxSig = dxSig();
    const dxSyncTimer = setInterval(() => {
      if (!shade.isConnected) return clearInterval(dxSyncTimer);
      if (taskRunning) return;
      const sig = dxSig();
      if (sig === lastDxSig) return;
      lastDxSig = sig;
      renderDx(selectedIcdEntries(), readFieldText("Diagnosa"));
      renderDxPreview();
      renderDxChoices();
      resuggest();
    }, 1500);
    let dxChoiceTimer = null;
    anamnesisEl.addEventListener("input", () => {
      clearTimeout(dxChoiceTimer);
      dxChoiceTimer = setTimeout(renderDxChoices, 400);
    });
    shade
      .querySelector("#ak-medgroup-resuggest")
      ?.addEventListener("click", () => {
        const fresh = readChiefComplaintFromPage();
        if (fresh.text) anamnesisEl.value = fresh.text;
        setAnamnesisSource(fresh.source);
        resuggest({ reset: true });
      });
    weight?.addEventListener("input", () => refreshCategory());
    renderActions();
    refreshCategory();
    shade
      .querySelector("#ak-medgroup-run")
      ?.addEventListener("click", async () => {
        // Jangan panggil refreshCategory() di sini karena fungsi tersebut merender
        // ulang daftar checkbox dan akan menghilangkan centang yang baru dipilih.
        const needsWeight = getMedicationPackageNeedsWeight(ageYears);
        let group = "adult";
        const kg = needsWeight ? parseWeightKg(weight?.value || "") : null;
        if (needsWeight) {
          if (!kg) {
            notify(
              "Kategori pasien belum dapat ditentukan. Isi BB terlebih dahulu untuk pasien usia ≤17 tahun atau umur yang belum terdeteksi.",
              "warn",
              8000,
            );
            return;
          }
          group = getMedicationPackageGroup(kg, ageYears);
          if (!group) {
            notify("Kategori pasien belum dapat ditentukan.", "warn", 8000);
            return;
          }
        }
        // Pastikan state persistent tetap menjadi sumber kebenaran. Item di kategori lain
        // boleh tersimpan tetapi tidak boleh ikut diinput pada kategori saat ini.
        const itemKeys = [...selectedMedicationKeys];
        const actionKeys = [
          ...shade.querySelectorAll("[data-med-action]:checked"),
        ].map((x) => x.value);
        if (!itemKeys.length && !actionKeys.length) {
          notify("Pilih minimal satu obat atau tindakan.", "warn", 7000);
          return;
        }
        // v10.1.0: keluhan yang baru diubah -> perbarui halaman & diagnosis dulu.
        if (isMedicalRecordCreatePage()) {
          clearTimeout(anamnesisTimer);
          await syncDiagnosis().catch(() => {});
        }
        // v10.0.8: picker tetap terbuka (pilihan tidak hilang) bila belum bisa input.
        if (!isMedicalRecordCreatePage()) {
          notify("Buka halaman pelayanan pasien (tab DOKTER) dulu, lalu tekan INPUT RESEP lagi.", "warn", 9000);
          return;
        }
        if (taskRunning) {
          notify("Masih ada proses AUTO KLINIK yang berjalan. Tunggu sampai selesai, lalu tekan INPUT RESEP lagi.", "warn", 8000);
          return;
        }
        close();
        await runTask(`PAKET RESEP ${group === "adult" ? "DEWASA" : "ANAK"}`, () =>
          runMedicationGroupItems(itemKeys, kg, ageYears, actionKeys),
        );
      });
  }

  // ============================================================
  // 7. MENU — RESUME, RESUME + DIAGNOSIS + RESEP
  // ============================================================

  // ---------------- FORM REKAM MEDIS: RESUME ----------------
  // resume : salin Keluhan Utama -> Anamnesa, kesadaran, prognosa (bila ada), layanan, status pulang
  // (mode "ispa" lama tidak lagi ada di menu; diganti RESUME + DIAGNOSIS + RESEP)
  function runTemplate(mode = "ispa") {
    const withDiagnosis = mode === "resume-diagnosis";
    const isResume = mode === "resume" || withDiagnosis;
    const label = withDiagnosis
      ? "RESUME + DIAGNOSIS"
      : isResume
        ? "AUTO KLINIK - RESUME"
        : "AUTO KLINIK - ISPA DEWASA";
    let dxResult = null;
    let dxDetected = null;
    let dxError = null;
    const dxExtra = [];
    const dxExtraFail = [];
    // v10.0.5: tiap langkah RESUME berdiri sendiri. Dulu satu langkah gagal (mis.
    // Layanan) menghentikan semuanya: Status Pulang kosong, Paket Resep tidak terbuka.
    const failed = [];
    const kept = [];
    const step = async (name, fn) => {
      try {
        const r = await fn();
        if (r?.kept) kept.push(`${name} "${r.kept}"`);
      } catch (e) {
        console.warn(`${label}: ${name} gagal`, e);
        failed.push(`${name} (${String(e?.message || e).replace(/\.$/, "")})`);
      }
    };

    return runTask(label, async () => {
      if (!isMedicalRecordCreatePage()) {
        throw new Error(
          "Fungsi ini hanya dapat dijalankan di halaman pelayanan pasien (tab DOKTER). Buka pasien dari antrean poli terlebih dahulu.",
        );
      }

      // Tunggu data pasien halaman ini (bukan pasien sebelumnya) siap.
      await waitPasienReady();

      if (isResume) {
        // v10.0.9: mulai muat daftar layanan lebih dulu (lihat warmServiceList).
        await warmServiceList().catch((e) => LOG("Pemanasan layanan dilewati: " + (e?.message || e)));
        // Jangan menghentikan seluruh Resume bila struktur field berbeda.
        await step("Anamnesa", copyChiefComplaintToAnamnesis);
      }

      if (isResume) await step("Status Kesadaran", setConsciousness);
      else await setConsciousness();

      // RESUME + DIAGNOSIS: Diagnosa + ICD dari Keluhan Utama, SEBELUM layanan
      if (isResume) {
        const vitals = assessVitals(readVitalsFromPage(), getPatientAgeFromIdentity()?.ageYears ?? null);
        dxDetected = detectDiagnosisFromComplaint(readChiefComplaintFromPage().text, { vitals });
        const dx = dxDetected && DIAGNOSIS_TEMPLATES.find((d) => d.key === dxDetected.key);
        // v0.7.0: keluhan lain yang berbeda -> diagnosis tambahan (sekunder).
        const dxMore = detectDiagnoses(readChiefComplaintFromPage().text, vitals)
          .list.slice(1)
          .map((f) => DIAGNOSIS_TEMPLATES.find((d) => d.key === f.key))
          .filter(Boolean);
        // v10.0.5: ICD yang sudah diisi dokter dihormati; tidak ditambah diagnosis lain.
        const existingIcd = selectedIcdEntries();
        if (existingIcd.length) {
          dxDetected = null;
          dxResult = null;
          LOG(`ICD sudah terisi (${existingIcd.map((e) => e.code).join(", ")}) -> diagnosis otomatis dilewati`);
          dxError = { existing: existingIcd };
        } else if (dx) {
          // Gagal memilih diagnosis tidak menghentikan resume; dilaporkan di akhir.
          try {
            dxResult = await fillDiagnosis(dx);
          } catch (e) {
            dxError = e;
            console.warn("RESUME + DIAGNOSIS: diagnosis gagal", e);
          }
          if (dxResult) LOG(`Diagnosis dari Keluhan Utama ("${dxDetected.keyword}") -> ${dx.label} ${dxResult.icdCode}`);
          if (dxResult)
            for (const d2 of dxMore) {
              try {
                dxExtra.push({ dx: d2, icdCode: (await fillDiagnosis(d2)).icdCode });
              } catch (e) {
                dxExtraFail.push(d2.label);
              }
            }
        } else {
          LOG("Diagnosis tidak dikenali dari Keluhan Utama -> dilewati");
        }
      }

      if (!isResume) {
        await setDiagnosisAndIcd();
      } else {
        // Resume: isi Prognosa bila kolomnya ada, selain itu dilewati.
        if (findSelectByModel(/(?:^|\.)pasien\.jenis_prognosa$/)) {
          await step("Prognosa", setPrognosis);
        } else {
          LOG("Prognosa Resume tidak tersedia -> dilewati");
        }
      }

      if (isResume) {
        await step("Status Pulang", setDischarge);
        await step("Layanan", addServiceAndSave);
      } else {
        await addService();
        await addRecipeItems(TEMPLATE.medicines);
        await setDischarge();
        validateAndReport();
      }
      const failNote =
        (kept.length ? ` Tidak diubah (sudah diisi dokter): ${kept.join(", ")}.` : "") +
        (failed.length ? ` BELUM TERISI: ${failed.join("; ")}. Isi manual.` : "") +
        unsavedServiceNote();

      if (withDiagnosis) {
        const dxLabel = (key) => DIAGNOSIS_TEMPLATES.find((d) => d.key === key)?.label || key;
        // Satu tombol lengkap: Paket Resep langsung terbuka dengan obat/tindakan
        // dari diagnosis + Keluhan Utama sudah dicentang. Input tetap menunggu dokter.
        const filledDx = dxResult ? DIAGNOSIS_TEMPLATES.find((d) => d.key === dxDetected.key) : null;
        // Tanpa filledDx, Paket Resep memakai ICD yang terisi di halaman (bila ada).
        setTimeout(() => renderMedicationGroupPackagePicker({ diagnosis: filledDx }), 300);
        if (dxError?.existing) {
          notify(
            `RESUME selesai. ICD sudah terisi (${dxError.existing.map((e) => e.code).join(", ")}), jadi diagnosis otomatis tidak ditambahkan. Paket Resep dibuka.` +
              failNote,
            failed.length ? "warn" : "success",
            failed.length ? 20000 : 12000,
          );
        } else if (dxResult) {
          notify(
            `RESUME + DIAGNOSIS selesai. Diagnosis: ${dxLabel(dxDetected.key)} (ICD ${dxResult.icdCode}), dari kata "${dxDetected.keyword}".` +
              (dxExtra.length ? ` Diagnosis tambahan: ${dxExtra.map((x) => `${x.dx.label} (ICD ${x.icdCode})`).join(", ")}.` : "") +
              (dxExtraFail.length ? ` Gagal diisi: ${dxExtraFail.join(", ")}.` : "") +
              " Di Paket Resep: ✕ untuk menghapus diagnosis yang kurang cocok, atau tambah DIAGNOSIS BANDING." +
              " Paket Resep dibuka: periksa obat lalu INPUT RESEP." +
              failNote,
            failed.length ? "warn" : "success",
            failed.length ? 20000 : 14000,
          );
        } else if (dxError) {
          notify(
            `RESUME selesai, tetapi diagnosis ${dxLabel(dxDetected.key)} gagal diisi: ${dxError.message}` + failNote,
            "warn",
            16000,
          );
        } else {
          notify(
            "RESUME selesai, tetapi diagnosis tidak dikenali dari Keluhan Utama. Isi Diagnosa secara manual." + failNote,
            "warn",
            14000,
          );
        }
        return;
      }

      const dxNote = !isResume
        ? ""
        : dxResult
          ? ` Diagnosa: ${DIAGNOSIS_TEMPLATES.find((d) => d.key === dxDetected.key)?.label || dxDetected.key} (ICD ${dxResult.icdCode}), dari "${dxDetected.keyword}".` +
            (dxExtra.length ? ` Tambahan: ${dxExtra.map((x) => `${x.dx.label} (ICD ${x.icdCode})`).join(", ")}.` : "")
          : dxError?.existing
            ? ` Diagnosa sudah terisi (${dxError.existing.map((e) => e.code).join(", ")}).`
            : dxError
              ? ` Diagnosa gagal diisi: ${dxError.message}`
              : " Diagnosa tidak dikenali dari keluhan; isi manual.";
      notify(
        (isResume
          ? "AUTO KLINIK - RESUME selesai." + dxNote + " Resep tidak diisi. Silakan periksa sebelum SUBMIT."
          : "AUTO KLINIK - ISPA DEWASA selesai. Draft sudah diisi; silakan periksa sebelum SIMPAN/SUBMIT.") + failNote,
        failed.length ? "warn" : "success",
        failed.length ? 20000 : 9000,
      );
    });
  }

  // ============================================================
  // 8. UI & BOOT — notifikasi, kunci proses, launcher, CSS
  // ============================================================

  // Notifikasi ditumpuk (tidak saling menimpa) di kiri bawah.
  function notify(msg, kind = "info", ms = 5000) {
    LOG(`[${kind}]`, msg);
    if (!document.body) return;
    let stack = document.getElementById("ak-notify-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "ak-notify-stack";
      document.body.appendChild(stack);
    }
    const n = document.createElement("div");
    n.className = "ai-notify " + kind;
    n.title = "Ketuk untuk menutup";
    const icon = document.createElement("span");
    icon.className = "ak-ni";
    icon.textContent = { success: "✓", error: "✕", warn: "!", info: "i" }[kind] || "i";
    const body = document.createElement("span");
    body.textContent = msg;
    n.append(icon, body);
    stack.appendChild(n);
    // v10.0.8: notifikasi bisa diketuk untuk ditutup; paling banyak 4 sekaligus.
    while (stack.childElementCount > 4) stack.firstElementChild.remove();
    const dismiss = () => {
      n.remove();
      if (!stack.childElementCount) stack.remove();
    };
    n.addEventListener("click", dismiss);
    setTimeout(dismiss, ms);
  }

  function mainButtonHtml(busyLabel) {
    return busyLabel
      ? `<span>⏳ ${escapePreviewHtml(busyLabel)}…</span>`
      : `<span>⚡ AUTO KLINIK</span><span class="ak-ver">v${escapePreviewHtml(VERSION)}</span>`;
  }

  function setBusy(on, label = "AUTO KLINIK") {
    const b = document.getElementById("auto-klinik-main");
    if (!b) return;
    b.disabled = on;
    b.innerHTML = mainButtonHtml(on ? label : null);
  }

  // Semua automasi dijalankan lewat runTask: hanya SATU proses boleh berjalan
  // (mencegah dua automasi mengisi form yang sama bersamaan), tombol utama
  // menampilkan status, dan error selalu muncul sebagai notifikasi.
  let taskRunning = false;
  async function runTask(label, fn) {
    if (taskRunning) {
      notify("Masih ada proses AUTO KLINIK yang berjalan. Tunggu sampai selesai.", "warn", 6000);
      return false;
    }
    taskRunning = true;
    setBusy(true, label);
    try {
      await fn();
      return true;
    } catch (err) {
      console.error(err);
      notify(`${label} berhenti: ${err?.message || err}`, "error", 12000);
      return false;
    } finally {
      taskRunning = false;
      setBusy(false);
    }
  }

  // Launcher tampil di beranda, pendaftaran, dan semua halaman rekam medis.
  function isTargetPage() {
    return location.hostname === MEDISIN_HOST && PROSES_PATH.test(location.pathname);
  }

  // Halaman pelayanan pasien (tab apa pun); bagian yang tidak ada di tab dilaporkan saat mengisi.
  function isMedicalRecordCreatePage() {
    return isTargetPage();
  }

  // Menu yang membaca data pasien menunggu store memuat pasien halaman ini dulu.
  async function whenPasienReady(fn) {
    await waitPasienReady();
    return fn();
  }

  // ---- CEK VAKSIN: disalin apa adanya dari vaksin/vaksin-rules.js & vaksin/vaksin-engine.js (build) ----
// ============================================================================
// AUTO KLINIK — CEK VAKSIN: SEMUA ATURAN KLINIS ADA DI FILE INI SAJA.
// ----------------------------------------------------------------------------
// Mesin penilai (vaksin-engine.js) tidak boleh berisi angka klinis sendiri.
// Setiap aturan punya:
//   nilai               angka/batas yang dipakai mesin
//   sumber              dokumen + halaman/bagian (lihat SUMBER di bawah)
//   tanggal_verifikasi  tanggal angka dicocokkan dengan dokumen sumber
//   status_verifikasi   "terverifikasi" | "perlu verifikasi"  (⚠️ di layar)
//   catatan             penjelasan singkat / beda sumber
// Bila sumber berbeda: nilai = yang PALING KETAT sampai dokter memutuskan
// (lihat docs/vaksin/perbedaan-sumber.md). Satuan durasi: "N hari|minggu|bulan|tahun".
// Bulan & tahun dihitung menurut kalender (tanggal sama di bulan berikutnya).
// Batas maksimal ditulis { usia, termasuk }: termasuk=true → usia itu masih boleh;
// termasuk=false → harus SEBELUM usia itu.
// ============================================================================
const VAKSIN_RULES = (() => {
  const TGL = "2026-11-25";
  const T = (nilai, sumber, catatan = "") => ({ nilai, sumber, tanggal_verifikasi: TGL, status_verifikasi: "terverifikasi", catatan });
  const P = (nilai, sumber, catatan = "") => ({ nilai, sumber, tanggal_verifikasi: TGL, status_verifikasi: "perlu verifikasi", catatan });

  const SUMBER = {
    IDAI2023: "Jadwal Imunisasi Anak 0–18 Tahun Rekomendasi IDAI 2023 (Sitaresmi dkk, Sari Pediatri 25(1):64–74, Juni 2023)",
    KMK1098: "Kepmenkes HK.01.07/MENKES/1098/2024 tentang Jenis dan Jadwal Imunisasi (lampiran); diubah Kepmenkes 35/2025 hanya untuk HPV",
    CDC2025: "CDC/ACIP Child and Adolescent Immunization Schedule 2025 (Table 2 catch-up + Appendix kontraindikasi)",
    CDC_GBP: "CDC/ACIP General Best Practice Guidelines for Immunization (Timing & Spacing; Altered Immunocompetence)",
    ROTARIX: "Rotarix — Summary of Product Characteristics (EMA), bagian 4.2 dan 4.3",
    ROTATEQ: "RotaTeq — label produk (belum berhasil diunduh, 2026-11-25)",
  };

  return {
    versi: TGL,
    SUMBER,
    cakupan: {
      usiaMaks: T("7 tahun", "Permintaan dokter (versi 1: usia 0–6 tahun)", "Usia ≥7 tahun: di luar cakupan alat, cek manual."),
    },

    umum: {
      graceDays: T(0, "Permintaan dokter (default tanpa masa toleransi)", "CDC_GBP: dosis ≤4 hari sebelum batas masih sah (grace period). Dipakai 0 hari sampai dokter memutuskan."),
      demamAtauSakitSedangBerat: P("tunda", "CDC2025 Appendix (sakit akut sedang–berat ± demam = perhatian, tunda)", "Demam saja tanpa sakit sedang–berat tidak disebut CDC sebagai alasan tunda; dipakai tunda semua sesuai permintaan dokter."),
      steroidDosisTinggi: T({ mgPerKgHari: 2, mgPerHari: 20, mgPerHariBilaBBdiAtasKg: 10, lamaHari: 14, tundaVaksinHidup: "1 bulan" }, "CDC_GBP Altered Immunocompetence (kortikosteroid)", "≥2 mg/kg/hari atau ≥20 mg/hari (BB >10 kg) prednison ≥14 hari → vaksin hidup ditunda ≥1 bulan setelah berhenti."),
      vaksinHidupSuntikBedaHari: T("4 minggu", "CDC_GBP Timing & Spacing", "Dua vaksin hidup suntik yang tidak diberikan di hari yang sama harus berjarak ≥4 minggu; bila kurang, dosis kedua diulang."),
      produkDarahIVIG: T("11 bulan", "CDC2025 Appendix (MMR, varisela: produk berisi antibodi ≤11 bulan)", "Interval 3–11 bulan tergantung produk & dosis; alat ini menandai PERLU CEK bila ≤11 bulan."),
      imunodefisiensiBerat: T("tidak boleh vaksin hidup", "CDC2025 Appendix; IDAI2023 hal. 65 (BCG)", "Termasuk kemoterapi & imunosupresi jangka panjang."),
      anafilaksis: T("tidak boleh vaksin tsb", "CDC2025 Appendix (reaksi alergi berat setelah dosis sebelumnya/komponen)"),
      riwayatDariIngatan: P("perlu cek", "Permintaan dokter (data tidak lengkap → PERLU CEK)", "Dosis yang hanya dari ingatan orang tua tidak dihitung otomatis."),
      prematur: T("usia kronologis", "Permintaan dokter; IDAI2023 hal. 64–65 (HB <2000 g, BCG prematur 32–36 mg)"),
      lokasiSuntik: T("Boleh di daerah sama (jarak 2,5 cm) atau berbeda (paha kanan & kiri, paha & lengan atas).", "IDAI2023 hal. 70 (Penutup, suntikan ganda)"),
      pembagianLokasi: P("bayi <12 bulan: paha; ≥12 bulan: paha/lengan atas", "Saran alat (bukan dari sumber)", "Urutan paha kiri/kanan hanya saran; dokter menentukan."),
      bersamaan: T("boleh hari yang sama di lokasi berbeda", "IDAI2023 hal. 70"),
      tuberkulinBerlaku: P(null, "Belum ditemukan di sumber", "Masa berlaku hasil uji tuberkulin & batas mm tidak ada di sumber yang dibaca; dokter menilai negatif/positif."),
    },

    // Rute pemberian (KMK1098 hal. 7–8 kolom "Dosis dan Cara Pemberian").
    rute: {
      HB0: T("IM 0,5 ml", "KMK1098 hal. 7"),
      BCG: T("intrakutan 0,05 ml", "KMK1098 hal. 7"),
      OPV: T("oral 2 tetes", "KMK1098 hal. 7"),
      DTP: T("IM 0,5 ml", "KMK1098 hal. 7"),
      PCV: T("IM 0,5 ml", "KMK1098 hal. 7"),
      ROTA: T("oral", "KMK1098 hal. 7 (program: 5 tetes)"),
      IPV: T("IM 0,5 ml", "KMK1098 hal. 7"),
      MR: T("SC 0,5 ml", "KMK1098 hal. 7"),
      JE: P("IM 0,5 ml (KMK) / SC (IDAI)", "KMK1098 hal. 7; IDAI2023 hal. 68", "Rute JE berbeda antar sumber (ikuti label produk)."),
      INFLUENZA: T("IM", "IDAI2023 hal. 74 catatan influenza"),
      VARISELA: T("SC", "IDAI2023 hal. 74 catatan varisela"),
      HEPA: T("IM", "IDAI2023 hal. 74 catatan hepatitis A"),
      TIFOID: T("IM", "IDAI2023 hal. 74 catatan tifoid"),
    },

    vaksin: {
      HB0: {
        nama: "Hepatitis B lahir (HB0)",
        hidup: false,
        batasLahir: T("1 hari", "KMK1098 hal. 7; IDAI2023 hal. 64", "HB0 diberikan <24 jam. Alat hanya tahu tanggal: usia 0 hari = boleh; usia 1 hari = cek jam lahir."),
        bilaTerlewat: T("lanjut lewat DTP-HB-Hib", "IDAI2023 hal. 64 (imunisasi selanjutnya bersama DTwP/DTaP)"),
        bblKurang2000: T({ bbGram: 2000, tundaSampai: "1 bulan" }, "IDAI2023 hal. 64 & 73", "BBL <2000 g: tunda sampai usia 1 bulan/saat pulang kecuali ibu HBsAg+; dosis lahir tidak dihitung, total 4 dosis."),
        ibuHBsAg: T("HB0 + HBIg <24 jam (HBIg masih boleh sampai 7 hari)", "IDAI2023 hal. 64 & 73", "Angka 7 hari adalah untuk HBIg, bukan HB0."),
      },
      BCG: {
        nama: "BCG",
        hidup: true,
        ideal: T("1 bulan", "IDAI2023 hal. 64 (sebelum 1 bulan); KMK1098 hal. 7 (usia 1 bulan)"),
        tanpaUjiSampai: T("3 bulan", "IDAI2023 hal. 65 & 74", "Usia ≥3 bulan: BCG bila uji tuberkulin negatif; bila uji tidak tersedia BCG tetap diberikan, pantau reaksi lokal cepat minggu pertama."),
        batasKejarProgram: P("12 bulan", "KMK1098 hal. 11 (kejar: paling lambat usia 11 bulan / <1 tahun)", "IDAI tidak memberi batas atas untuk bayi; usia ≥12 bulan ditandai PERLU CEK."),
        prematur: T({ usiaGestasiMinMinggu: 32 }, "IDAI2023 hal. 65", "Bayi prematur sehat 32–36 minggu boleh BCG; <32 minggu tidak disebut → cek manual."),
        kontakTB: T("tunda sampai terbukti tidak terinfeksi", "IDAI2023 hal. 65 & 74 (bayi dari ibu TB aktif)", "Beri terapi pencegahan TB."),
      },
      OPV: {
        nama: "Polio tetes (bOPV)",
        hidup: true,
        jumlahDosis: T(4, "KMK1098 hal. 7 & 11; IDAI2023 hal. 74"),
        usiaIdealBulan: T([1, 2, 3, 4], "KMK1098 hal. 7 (0–1, 2, 3, 4 bulan)", "Angka = bulan terakhir jadwal; terlambat bila usia ≥ angka + 1 bulan (IDAI2023 hal. 73: kolom 2 = 2 bulan s.d. 2 bulan 29 hari)."),
        minUsiaDosis1: T("0 hari", "KMK1098 hal. 7"),
        interval: T("4 minggu", "KMK1098 hal. 11 (kejar OPV)"),
        imunodefisiensi: T("pakai IPV", "Permintaan dokter; CDC2025 Appendix (vaksin hidup)"),
        boosterUsia18bulan: P(null, "Ringkasan IDAI 2024 (sekunder); tidak ada di IDAI 2023 & KMK1098", "Tidak dijadwalkan otomatis."),
      },
      IPV: {
        nama: "Polio suntik (IPV)",
        hidup: false,
        jumlahDosis: T(2, "KMK1098 hal. 7 & 11; IDAI2023 hal. 74 (minimal 2x IPV)"),
        usiaIdealBulan: T([4, 9], "KMK1098 hal. 7"),
        minUsiaDosis1: P("4 bulan", "KMK1098 hal. 7 (jadwal 4 bulan)", "CDC: usia minimal 6 minggu. Dipakai 4 bulan (lebih ketat)."),
        interval: P("4 bulan", "KMK1098 hal. 11 (kejar IPV interval 4 bulan)", "CDC: 4 minggu. Dipakai 4 bulan."),
        batasKejar: T("5 tahun", "KMK1098 hal. 11 (kejar IPV bayi & balita; anak sekolah: –)"),
      },
      DTP: {
        nama: "DTP-HB-Hib",
        hidup: false,
        minUsiaDosis1: T("6 minggu", "IDAI2023 hal. 74 (DTP mulai 6 minggu); CDC2025"),
        usiaIdealBulan: T([2, 3, 4, 18], "KMK1098 hal. 7–8"),
        intervalBayi: T("4 minggu", "KMK1098 hal. 11–12 (kejar bayi: 3 dosis interval 4 minggu)"),
        boosterMinUsia: T("18 bulan", "KMK1098 hal. 8; IDAI2023 hal. 66"),
        boosterInterval: P("12 bulan", "KMK1098 hal. 12 (dosis 3→4 = 12 bulan)", "IDAI: booster 1 tahun setelah dosis 3 (anak >1 th); CDC: 6 bulan. Dipakai 12 bulan."),
        balitaMulaiUsia: T("12 bulan", "KMK1098 hal. 11–12 (balita 12–59 bulan: 4 dosis)"),
        intervalBalita: T(["1 bulan", "6 bulan", "12 bulan"], "KMK1098 hal. 11–12; IDAI2023 hal. 66", "IDAI: dosis 1→2 ≥4 minggu, 2→3 ≥6 bulan, booster 1 tahun setelah dosis 3."),
        batasKejar: T("5 tahun", "KMK1098 hal. 11–12 (balita s.d. 59 bulan; anak sekolah: –, lanjut DT/Td BIAS)"),
        ensefalopati7hari: T("tidak boleh komponen pertusis", "CDC2025 Appendix (DTaP)", "DT tanpa pertusis: cek manual."),
        neurologiProgresif: T("tunda sampai stabil", "CDC2025 Appendix (DTaP, perhatian)"),
      },
      PCV: {
        nama: "PCV (pneumokokus)",
        hidup: false,
        minUsiaDosis1: T("6 minggu", "IDAI2023 hal. 66 (usia 6 minggu–5 tahun); CDC2025"),
        programJadwal: T([2, 3, 12], "KMK1098 hal. 7–8; IDAI2023 hal. 66"),
        idaiJadwal: T([2, 4, 6, 12], "IDAI2023 hal. 74 (2, 4, 6 + booster 12–15 bulan)"),
        intervalPrimer: T("4 minggu", "KMK1098 hal. 12–13 (kejar bayi dosis 1→2: 4 minggu)"),
        intervalMulai7sd12: P("1 bulan", "IDAI2023 hal. 66 & 74", "KMK: 4 minggu. Dipakai 1 bulan."),
        boosterMinUsia: T("12 bulan", "KMK1098 hal. 8 & 12–13; IDAI2023 hal. 66"),
        boosterInterval: P("2 bulan", "IDAI2023 hal. 66 & 74", "KMK: 8 minggu. Dipakai 2 bulan."),
        mulai12sd24: P({ dosis: 2, interval: "2 bulan" }, "IDAI2023 hal. 66 & 74; KMK1098 hal. 12–13", "KMK: interval 8 minggu, kelompok 12–24 bulan. Dipakai 2 bulan."),
        mulai24sd59: P({ PCV13: 1, PCV15: 1, PCV10: 2, tidakTahu: 2, interval: "2 bulan" }, "IDAI2023 hal. 66 & 74 (PCV10 2 dosis, PCV13 1 dosis); KMK1098 hal. 12–13 (>24–59 bulan: 1 dosis)", "PCV15 tidak disebut IDAI/KMK; dianggap seperti PCV13 hanya bila dokter memilih. Merek tidak dipilih: 2 dosis (ketat)."),
        batasUsia: T("5 tahun", "IDAI2023 hal. 66 & 74", ">5 tahun hanya risiko tinggi: 1 dosis PCV13 (cek manual)."),
      },
      ROTA: {
        nama: "Rotavirus",
        hidup: true,
        merek: {
          ROTARIX: {
            label: "Rotarix (RV1)",
            jumlahDosis: T(2, "IDAI2023 hal. 66–67 & 74; ROTARIX 4.2"),
            minUsiaDosis1: T("6 minggu", "IDAI2023 hal. 74; ROTARIX 4.2"),
            maksUsiaDosis1: T({ usia: "84 hari", termasuk: true }, "IDAI2023 hal. 74 (dosis pertama 6–12 minggu); keputusan dokter 2026-11-25", "Dokter memilih IDAI 12 minggu 0 hari (CDC 14 minggu 6 hari tidak dipakai)."),
            interval: T("4 minggu", "IDAI2023 hal. 74; ROTARIX 4.2"),
            maksUsiaSeri: P({ usia: "168 hari", termasuk: true }, "IDAI2023 hal. 74 (paling lambat 24 minggu); ROTARIX 4.2 (harus selesai sebelum 24 minggu)", "CDC: dosis terakhir maks 8 bulan 0 hari. Dipakai 24 minggu 0 hari."),
          },
          ROTATEQ: {
            label: "RotaTeq (RV5)",
            jumlahDosis: T(3, "IDAI2023 hal. 74"),
            minUsiaDosis1: T("6 minggu", "IDAI2023 hal. 74"),
            maksUsiaDosis1: T({ usia: "84 hari", termasuk: true }, "IDAI2023 hal. 74 (dosis pertama 6–12 minggu); keputusan dokter 2026-11-25", "Dokter memilih IDAI 12 minggu 0 hari (CDC 14 minggu 6 hari tidak dipakai)."),
            interval: T("4 minggu", "IDAI2023 hal. 74 (interval 4–10 minggu)"),
            intervalMaks: P("10 minggu", "IDAI2023 hal. 74", "Bila jarak >10 minggu: cek manual (tidak ada aturan lanjutan di sumber)."),
            maksUsiaSeri: P({ usia: "224 hari", termasuk: true }, "IDAI2023 hal. 74 (dosis ketiga paling lambat 32 minggu)", "CDC: maks 8 bulan 0 hari. Dipakai 32 minggu 0 hari. Label RotaTeq belum dibaca."),
          },
          PROGRAM: {
            label: "RV program (Kemenkes)",
            jumlahDosis: T(3, "KMK1098 hal. 7 & 13"),
            minUsiaDosis1: P("2 bulan", "KMK1098 hal. 7 (jadwal 2, 3, 4 bulan)", "Usia minimal dosis 1 produk program tidak tertulis; dipakai jadwal 2 bulan."),
            maksUsiaDosis1: P(null, "Tidak tertulis di KMK1098/IDAI2023", "Alat hanya memberi BOLEH bila 3 dosis masih bisa selesai sebelum batas seri."),
            interval: T("4 minggu", "KMK1098 hal. 13; IDAI2023 hal. 67"),
            maksUsiaSeri: P({ usia: "6 bulan", termasuk: false }, "IDAI2023 hal. 67 (dosis terakhir usia 6 bulan)", "KMK1098 hal. 13 kejar: sampai sebelum usia 7 bulan. Dipakai sebelum 6 bulan (ketat)."),
          },
        },
        kontraindikasi: T(["intususepsi", "malformasi saluran cerna belum dikoreksi", "SCID"], "ROTARIX 4.3; CDC2025 Appendix"),
        tidakBisaDikejar: T(true, "IDAI2023 hal. 67 (pembatasan usia karena risiko intususepsi)"),
      },
      INFLUENZA: {
        nama: "Influenza",
        hidup: false,
        minUsia: T("6 bulan", "IDAI2023 hal. 67 & 74"),
        duaDosisSampaiUsia: T("9 tahun", "IDAI2023 hal. 67 & 74 (pertama kali usia 6 bulan–8 tahun: 2 dosis)"),
        interval: T("4 minggu", "IDAI2023 hal. 67 & 74"),
        ulangan: T("12 bulan", "IDAI2023 hal. 67 & 74 (setiap tahun pada bulan yang sama)"),
      },
      MR: {
        nama: "MR / MMR",
        hidup: true,
        minUsiaDosis1: T("9 bulan", "KMK1098 hal. 7; IDAI2023 hal. 68 & 74"),
        minUsiaDosis2: P("18 bulan", "KMK1098 hal. 8 (MR 18 bulan)", "IDAI: dosis 2 usia 15–18 bulan. Dipakai 18 bulan."),
        interval: P("6 bulan", "KMK1098 hal. 12 (kejar MR interval 6 bulan)", "CDC: 4 minggu. Dipakai 6 bulan."),
        minUsiaDosis3: P("7 tahun", "KMK1098 hal. 8 (BIAS kelas 1, 7 tahun)", "IDAI: dosis 3 usia 5–7 tahun. Dipakai 7 tahun."),
        mmrMulai: T("12 bulan", "IDAI2023 hal. 68 & 74 (belum MR sampai 12 bulan: boleh MMR)"),
      },
      JE: {
        nama: "Japanese encephalitis (JE)",
        hidup: true,
        minUsia: P("10 bulan", "KMK1098 hal. 7 (10 bulan, daerah tertentu)", "IDAI: mulai 9 bulan. Dipakai 10 bulan."),
        booster: P("1 tahun", "IDAI2023 hal. 68 & 74 (penguat 1–2 tahun kemudian, daerah endemis)", "KMK: 1 dosis saja."),
      },
      VARISELA: {
        nama: "Varisela",
        hidup: true,
        minUsia: T("12 bulan", "IDAI2023 hal. 68 & 74; CDC2025"),
        interval: P("3 bulan", "IDAI2023 hal. 68 & 74 (6 minggu–3 bulan); CDC_GBP (3 bulan, <13 tahun)", "Dipakai 3 bulan (ketat)."),
      },
      HEPA: {
        nama: "Hepatitis A",
        hidup: false,
        minUsia: T("12 bulan", "IDAI2023 hal. 68 & 74"),
        interval: T("6 bulan", "IDAI2023 hal. 68 & 74 (interval 6–18 bulan); CDC_GBP"),
      },
      TIFOID: {
        nama: "Tifoid polisakarida",
        hidup: false,
        minUsia: T("2 tahun", "IDAI2023 hal. 68 & 74"),
        ulangan: T("3 tahun", "IDAI2023 hal. 68 & 74"),
      },
    },

    catatan: {
      RSV: P("Profilaksis RSV hanya catatan; tidak dinilai alat.", "Permintaan dokter"),
      penyakitKronis: T("Penyakit paru/jantung/ginjal kronis: influenza dianjurkan; >5 tahun risiko tinggi pertimbangkan 1 dosis PCV13.", "IDAI2023 hal. 66 & 67"),
    },
  };
})();

if (typeof module === "object" && module && module.exports) module.exports = VAKSIN_RULES;

// ============================================================================
// AUTO KLINIK — CEK VAKSIN: MESIN PENILAI (fungsi murni, tanpa DOM, tanpa API).
// Semua angka klinis dibaca dari VAKSIN_RULES (vaksin-rules.js). File ini hanya
// menghitung tanggal, keabsahan dosis, status, dan jadwal kejar.
// Versi 1 HANYA MENAMPILKAN: tidak mengisi atau menyimpan apa pun.
// ============================================================================
function createVaksinEngine(R) {
  const DAY = 86400000;
  const ST = {
    BOLEH: { ikon: "🟢", label: "BOLEH HARI INI" },
    BELUM: { ikon: "🔵", label: "BELUM WAKTUNYA" },
    KEJAR: { ikon: "🟡", label: "TERLAMBAT, KEJAR" },
    TIDAK: { ikon: "🔴", label: "TIDAK BOLEH" },
    TUNDA: { ikon: "🟠", label: "TUNDA" },
    CEK: { ikon: "⚪", label: "PERLU CEK" },
    SELESAI: { ikon: "✅", label: "SELESAI" },
    NA: { ikon: "➖", label: "TIDAK DIINDIKASIKAN" },
  };
  const URUTAN = ["HB0", "BCG", "OPV", "IPV", "DTP", "PCV", "ROTA", "INFLUENZA", "MR", "JE", "VARISELA", "HEPA", "TIFOID"];
  const V = R.vaksin;

  // ---------------- tanggal (UTC, tanpa jam) ----------------
  function parseTgl(s) {
    const t = String(s ?? "").trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return mk(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(t);
    if (m) return mk(+m[3], +m[2], +m[1]);
    return null;
    function mk(y, mo, d) {
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      const ms = Date.UTC(y, mo - 1, d);
      const back = new Date(ms);
      return back.getUTCDate() === d ? ms : null;
    }
  }
  const iso = (ms) => (ms == null ? "" : new Date(ms).toISOString().slice(0, 10));
  const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const tglTeks = (ms) => {
    if (ms == null) return "";
    const d = new Date(ms);
    return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  const addDays = (ms, n) => ms + n * DAY;
  function addMonths(ms, n) {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(d.getUTCDate(), last));
  }
  function parseDur(v) {
    if (v && typeof v === "object" && v.usia) return parseDur(v.usia);
    const m = /^\s*(\d+)\s*(hari|minggu|bulan|tahun)\s*$/.exec(String(v ?? ""));
    if (!m) throw new Error(`Durasi tidak dikenal di aturan: ${v}`);
    return { n: +m[1], u: m[2] };
  }
  function addDur(ms, v) {
    const { n, u } = parseDur(v);
    if (u === "hari") return addDays(ms, n);
    if (u === "minggu") return addDays(ms, n * 7);
    if (u === "bulan") return addMonths(ms, n);
    return addMonths(ms, n * 12);
  }
  // Batas maksimal { usia, termasuk } → tanggal terakhir yang masih boleh.
  function lastAllowed(birth, maks) {
    const at = addDur(birth, maks.usia);
    return maks.termasuk ? at : addDays(at, -1);
  }
  const diffDays = (a, b) => Math.round((b - a) / DAY);
  const max = (...xs) => xs.filter((x) => x != null).reduce((a, b) => (b > a ? b : a), -Infinity);

  function usia(birth, visit) {
    const hari = diffDays(birth, visit);
    let bulan = 0;
    while (addMonths(birth, bulan + 1) <= visit) bulan++;
    const sisaHari = diffDays(addMonths(birth, bulan), visit);
    const tahun = Math.floor(bulan / 12);
    const minggu = Math.floor(hari / 7);
    const parts = [];
    if (tahun) parts.push(`${tahun} th`);
    if (bulan % 12) parts.push(`${bulan % 12} bl`);
    parts.push(`${sisaHari} hr`);
    return {
      hari,
      minggu,
      sisaHariMinggu: hari - minggu * 7,
      bulan,
      sisaHari,
      tahun,
      teks: `${parts.join(" ")} (${hari} hari = ${minggu} minggu ${hari - minggu * 7} hari = ${bulan} bulan ${sisaHari} hari)`,
      teksPendek: parts.join(" "),
    };
  }
  const durTeks = (v) => {
    const { n, u } = parseDur(v);
    return `${n} ${u}`;
  };

  // ---------------- konteks ----------------
  function makeCtx(inp) {
    const birth = parseTgl(inp.tglLahir);
    const visit = parseTgl(inp.tglKunjungan);
    const k = inp.kondisi || {};
    const doses = (inp.dosis || [])
      .map((d, i) => ({ ...d, idx: i, ms: parseTgl(d.tanggal) }))
      .filter((d) => d.vaksin)
      .sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0));
    return { inp, birth, visit, k, doses, grace: Number(R.umum.graceDays.nilai) || 0 };
  }
  // Dosis untuk satu vaksin (heksavalen dihitung juga sebagai IPV).
  function dosesFor(ctx, kode) {
    return ctx.doses.filter((d) => d.vaksin === kode || (kode === "IPV" && d.vaksin === "DTP" && d.merek === "HEKSA"));
  }

  function rowBase(kode) {
    return { kode, nama: V[kode].nama, status: "CEK", dosisKe: null, alasan: "", tanggal: null, sumber: [], perluVerifikasi: false, catatan: [], tidakSah: [] };
  }
  function use(row, ...rules) {
    for (const r of rules) {
      if (!r) continue;
      if (r.sumber && !row.sumber.includes(r.sumber)) row.sumber.push(r.sumber);
      if (r.status_verifikasi === "perlu verifikasi") row.perluVerifikasi = true;
    }
  }

  // ---------------- seri umum ----------------
  // spec: n(valid) jumlah dosis, minAge(k, valid) tanggal paling awal karena usia,
  // interval(k, valid) jarak dari dosis sebelumnya, ideal(k) bulan jadwal terakhir (terlambat
  // bila usia ≥ ideal+1 bulan) atau null, kejar(valid) true bila skema kejar.
  function series(ctx, row, list, spec, at) {
    const valid = [];
    for (const d of list) {
      if (d.ms == null) {
        row.status = "CEK";
        row.alasan = "Ada dosis tanpa tanggal; lengkapi tanggalnya.";
        return { valid, stop: true };
      }
      if (d.ms > at) continue;
      const k = valid.length + 1;
      if (k > spec.n(valid)) {
        row.catatan.push(`Dosis ${tglTeks(d.ms)} melebihi jumlah dosis yang dibutuhkan.`);
        continue;
      }
      const earliest = max(spec.minAge(k, valid), valid.length ? addDur(valid[valid.length - 1].ms, spec.interval(k, valid)) : null);
      const liveConflict = spec.live ? liveInjectedConflict(ctx, d, d.ms) : null;
      if (d.ms < addDays(earliest, -ctx.grace) || liveConflict) {
        const why = liveConflict
          ? `<4 minggu setelah vaksin hidup suntik lain (${tglTeks(liveConflict)})`
          : `diberikan sebelum ${tglTeks(earliest)} (usia/jarak minimal belum cukup)`;
        row.tidakSah.push(`Dosis ${tglTeks(d.ms)} TIDAK SAH: ${why}. Ulangi.`);
        continue;
      }
      valid.push(d);
    }
    return { valid };
  }

  function nextOf(ctx, row, valid, spec, at) {
    const k = valid.length + 1;
    const n = spec.n(valid);
    if (k > n) return { selesai: true, k };
    const due = max(spec.minAge(k, valid), valid.length ? addDur(valid[valid.length - 1].ms, spec.interval(k, valid)) : null);
    return { k, n, due };
  }

  // Vaksin hidup suntik (MR, JE, varisela): jarak ≥4 minggu bila tidak di hari yang sama.
  const LIVE_INJ = ["MR", "JE", "VARISELA"];
  function liveInjectedConflict(ctx, dose, at) {
    if (!LIVE_INJ.includes(dose.vaksin)) return null;
    const gap = R.umum.vaksinHidupSuntikBedaHari.nilai;
    for (const o of ctx.doses) {
      if (o === dose || o.ms == null || !LIVE_INJ.includes(o.vaksin) || o.vaksin === dose.vaksin) continue;
      if (o.ms < at && at < addDur(o.ms, gap)) return o.ms;
    }
    return null;
  }
  function liveInjectedBlock(ctx, kode, at) {
    if (!LIVE_INJ.includes(kode)) return null;
    const gap = R.umum.vaksinHidupSuntikBedaHari.nilai;
    let until = null;
    for (const o of ctx.doses) {
      if (o.ms == null || !LIVE_INJ.includes(o.vaksin) || o.vaksin === kode || o.ms >= at) continue;
      const u = addDur(o.ms, gap);
      if (u > at && (until == null || u > until)) until = u;
    }
    return until;
  }

  // Ubah hasil seri jadi status.
  function finishSeries(ctx, row, kode, valid, spec, at, opts = {}) {
    const nx = nextOf(ctx, row, valid, spec, at);
    if (nx.selesai) {
      row.status = "SELESAI";
      row.alasan = `${valid.length} dosis sah sudah lengkap.`;
      return nx;
    }
    row.dosisKe = nx.k;
    let due = nx.due;
    const block = liveInjectedBlock(ctx, kode, at);
    if (block && block > due) {
      due = block;
      use(row, R.umum.vaksinHidupSuntikBedaHari);
      row.catatan.push("Menunggu 4 minggu dari vaksin hidup suntik lain.");
    }
    if (opts.lastDay != null && max(due, at) > opts.lastDay) {
      row.status = "TIDAK";
      row.alasan = opts.lastWhy || `Dosis ${nx.k} melewati batas usia (${tglTeks(opts.lastDay)}).`;
      return nx;
    }
    if (due > at) {
      row.status = "BELUM";
      row.tanggal = due;
      row.alasan = `Dosis ${nx.k} paling cepat ${tglTeks(due)}.`;
      return nx;
    }
    const ideal = spec.ideal ? spec.ideal(nx.k, valid) : null;
    const late = (spec.kejar && spec.kejar(valid)) || (ideal != null && at >= addMonths(ctx.birth, ideal + 1));
    row.status = late && !opts.noKejar ? "KEJAR" : "BOLEH";
    row.tanggal = at;
    row.alasan = `Dosis ${nx.k} dari ${nx.n} boleh diberikan${late && !opts.noKejar ? " (sudah lewat jadwal)" : ""}.`;
    return nx;
  }

  // ---------------- per vaksin ----------------
  const E = {};

  E.HB0 = (ctx, row, at) => {
    const r = V.HB0;
    use(row, r.batasLahir);
    if (dosesFor(ctx, "HB0").some((d) => d.ms != null && d.ms <= at)) {
      row.status = "SELESAI";
      row.alasan = "HB0 sudah diberikan.";
      return;
    }
    const bbl = Number(ctx.inp.prematur?.bbLahirGram) || null;
    if (bbl && bbl < r.bblKurang2000.nilai.bbGram) {
      use(row, r.bblKurang2000);
      const until = addDur(ctx.birth, r.bblKurang2000.nilai.tundaSampai);
      if (at < until) {
        row.status = "TUNDA";
        row.tanggal = until;
        row.alasan = `BB lahir <2000 g: tunda sampai usia 1 bulan (${tglTeks(until)}) atau saat pulang, kecuali ibu HBsAg positif.`;
      } else {
        row.status = "CEK";
        row.alasan = "BB lahir <2000 g: perlu 4 dosis HB (dosis lahir tidak dihitung). Cek manual.";
      }
      return;
    }
    const hari = diffDays(ctx.birth, at);
    const batas = parseDur(r.batasLahir.nilai).n;
    if (hari < batas) {
      row.status = "BOLEH";
      row.dosisKe = 1;
      row.tanggal = at;
      row.alasan = "Lahir hari ini: HB0 <24 jam.";
    } else if (hari === batas) {
      row.status = "CEK";
      row.alasan = "Usia 1 hari: cek jam lahir. HB0 hanya bila <24 jam.";
    } else {
      use(row, r.bilaTerlewat);
      row.status = "TIDAK";
      row.alasan = "Lewat 24 jam. Perlindungan HB dilanjutkan lewat DTP-HB-Hib.";
    }
  };

  E.BCG = (ctx, row, at) => {
    const r = V.BCG;
    use(row, r.ideal);
    if (dosesFor(ctx, "BCG").some((d) => d.ms != null && d.ms <= at)) {
      row.status = "SELESAI";
      row.alasan = "BCG sudah diberikan.";
      return;
    }
    row.dosisKe = 1;
    const ga = Number(ctx.inp.prematur?.usiaGestasiMinggu) || null;
    if (ga && ga < r.prematur.nilai.usiaGestasiMinMinggu) {
      use(row, r.prematur);
      row.status = "CEK";
      row.alasan = "Lahir <32 minggu: sumber hanya menyebut prematur sehat 32–36 minggu. Cek manual.";
      return;
    }
    if (ctx.k.kontakTB) {
      use(row, r.kontakTB);
      row.status = "CEK";
      row.alasan = "Kontak TB serumah: singkirkan infeksi TB dulu (beri terapi pencegahan TB).";
      return;
    }
    if (at >= addDur(ctx.birth, r.batasKejarProgram.nilai)) {
      use(row, r.batasKejarProgram);
      row.status = "CEK";
      row.alasan = "Usia ≥12 bulan: di luar batas kejar program. IDAI: boleh bila uji tuberkulin negatif. Keputusan dokter.";
      return;
    }
    const ujiMulai = addDur(ctx.birth, r.tanpaUjiSampai.nilai);
    if (at < ujiMulai) {
      row.status = "BOLEH";
      row.tanggal = at;
      row.alasan = `Usia <3 bulan: BCG langsung tanpa uji tuberkulin${at >= addDur(ctx.birth, r.ideal.nilai) ? " (ideal <1 bulan, sudah lewat)" : ""}.`;
      return;
    }
    use(row, r.tanpaUjiSampai);
    const tb = ctx.inp.tuberkulin || {};
    if (tb.status === "tidak_tersedia") {
      row.status = "BOLEH";
      row.tanggal = at;
      row.alasan = "Usia ≥3 bulan, uji tuberkulin tidak tersedia: BCG tetap boleh. Pantau reaksi lokal cepat di minggu pertama (bila ada: periksa TB).";
      return;
    }
    if (tb.status === "hasil" && tb.interpretasi) {
      use(row, R.umum.tuberkulinBerlaku);
      if (tb.interpretasi === "negatif") {
        row.status = "BOLEH";
        row.tanggal = at;
        row.alasan = `Uji tuberkulin negatif${tb.mm !== "" && tb.mm != null ? ` (${tb.mm} mm)` : ""}: BCG boleh.`;
      } else {
        row.status = "TIDAK";
        row.alasan = "Uji tuberkulin positif: jangan BCG, evaluasi TB.";
      }
      return;
    }
    row.status = "CEK";
    row.alasan = "Usia ≥3 bulan: uji tuberkulin (Mantoux) dulu. Bila tidak tersedia, BCG tetap boleh dengan pemantauan.";
  };

  const specOPV = (ctx) => ({
    n: () => V.OPV.jumlahDosis.nilai,
    minAge: () => addDur(ctx.birth, V.OPV.minUsiaDosis1.nilai),
    interval: () => V.OPV.interval.nilai,
    ideal: (k) => V.OPV.usiaIdealBulan.nilai[k - 1],
  });
  E.OPV = (ctx, row, at) => {
    use(row, V.OPV.jumlahDosis, V.OPV.usiaIdealBulan, V.OPV.interval);
    const spec = specOPV(ctx);
    const s = series(ctx, row, dosesFor(ctx, "OPV"), spec, at);
    if (s.stop) return;
    finishSeries(ctx, row, "OPV", s.valid, spec, at);
  };

  const specIPV = (ctx) => ({
    n: () => V.IPV.jumlahDosis.nilai,
    minAge: () => addDur(ctx.birth, V.IPV.minUsiaDosis1.nilai),
    interval: () => V.IPV.interval.nilai,
    ideal: (k) => V.IPV.usiaIdealBulan.nilai[k - 1],
  });
  E.IPV = (ctx, row, at) => {
    use(row, V.IPV.jumlahDosis, V.IPV.minUsiaDosis1, V.IPV.interval);
    const spec = specIPV(ctx);
    const s = series(ctx, row, dosesFor(ctx, "IPV"), spec, at);
    if (s.stop) return;
    finishSeries(ctx, row, "IPV", s.valid, spec, at);
    if (["BOLEH", "KEJAR", "BELUM"].includes(row.status) && at >= addDur(ctx.birth, V.IPV.batasKejar.nilai)) {
      use(row, V.IPV.batasKejar);
      row.status = "CEK";
      row.tanggal = null;
      row.alasan = "Usia ≥5 tahun: di luar jadwal kejar IPV program. Cek manual.";
    }
  };

  function specDTP(ctx, startMs) {
    const r = V.DTP;
    const balita = startMs >= addDur(ctx.birth, r.balitaMulaiUsia.nilai);
    return {
      balita,
      n: () => 4,
      minAge: (k) => addDur(ctx.birth, k === 4 && !balita ? r.boosterMinUsia.nilai : r.minUsiaDosis1.nilai),
      interval: (k) => (balita ? r.intervalBalita.nilai[k - 2] : k === 4 ? r.boosterInterval.nilai : r.intervalBayi.nilai),
      ideal: (k) => (balita ? null : r.usiaIdealBulan.nilai[k - 1]),
      kejar: () => balita,
    };
  }
  E.DTP = (ctx, row, at) => {
    const r = V.DTP;
    use(row, r.minUsiaDosis1, r.usiaIdealBulan);
    if (ctx.k.ensefalopatiDTP) {
      use(row, r.ensefalopati7hari);
      row.status = "TIDAK";
      row.alasan = "Ensefalopati ≤7 hari setelah DTP: jangan komponen pertusis. DT tanpa pertusis: cek manual.";
      return;
    }
    const list = dosesFor(ctx, "DTP");
    const firstOk = list.find((d) => d.ms != null && d.ms <= at && d.ms >= addDays(addDur(ctx.birth, r.minUsiaDosis1.nilai), -ctx.grace));
    const spec = specDTP(ctx, firstOk ? firstOk.ms : at);
    use(row, spec.balita ? r.intervalBalita : r.intervalBayi);
    const s = series(ctx, row, list, spec, at);
    if (s.stop) return;
    if (s.valid.length >= 3 && !spec.balita) use(row, r.boosterMinUsia, r.boosterInterval);
    finishSeries(ctx, row, "DTP", s.valid, spec, at);
    if (["BOLEH", "KEJAR", "BELUM"].includes(row.status) && at >= addDur(ctx.birth, r.batasKejar.nilai)) {
      use(row, r.batasKejar);
      row.status = "CEK";
      row.tanggal = null;
      row.alasan = "Usia ≥5 tahun: lanjut DT/Td program BIAS. Cek manual.";
    }
    if (ctx.k.neurologiProgresif && ["BOLEH", "KEJAR"].includes(row.status)) {
      use(row, r.neurologiProgresif);
      row.status = "TUNDA";
      row.tanggal = null;
      row.alasan = "Kelainan neurologis progresif: tunda DTP sampai status neurologis jelas dan stabil.";
    }
  };

  function pcvPlan(ctx, row, at) {
    const r = V.PCV;
    const list = dosesFor(ctx, "PCV");
    const min1 = addDur(ctx.birth, r.minUsiaDosis1.nilai);
    const first = list.find((d) => d.ms != null && d.ms <= at && d.ms >= addDays(min1, -ctx.grace));
    const a1 = first ? first.ms : at;
    const merek = ctx.inp.merek?.PCV || "";
    const t = ctx.inp.tersedia || {};
    const jadwal = ctx.inp.jadwalPCV || (t.program && !t.swasta ? "program" : "idai");
    const booster = (k) => addDur(ctx.birth, r.boosterMinUsia.nilai);
    if (a1 < addMonths(ctx.birth, 7)) {
      const prog = jadwal === "program";
      use(row, prog ? r.programJadwal : r.idaiJadwal, r.intervalPrimer, r.boosterMinUsia, r.boosterInterval);
      const n = prog ? 3 : 4;
      return {
        skema: prog ? "program 2+1 (2, 3, 12 bulan)" : "IDAI 3+1 (2, 4, 6, booster 12–15 bulan)",
        primer: n - 1,
        n: () => n,
        minAge: (k) => (k === n ? booster(k) : min1),
        interval: (k) => (k === n ? r.boosterInterval.nilai : r.intervalPrimer.nilai),
        ideal: (k) => (k === n ? (prog ? 12 : 15) : prog ? r.programJadwal.nilai[k - 1] : r.idaiJadwal.nilai[k - 1]),
      };
    }
    if (a1 < addMonths(ctx.birth, 12)) {
      use(row, r.intervalMulai7sd12, r.boosterMinUsia, r.boosterInterval);
      return {
        skema: "mulai 7–12 bulan: 2 dosis + booster ≥12 bulan",
        primer: 2,
        n: () => 3,
        minAge: (k) => (k === 3 ? booster(k) : min1),
        interval: (k) => (k === 3 ? r.boosterInterval.nilai : r.intervalMulai7sd12.nilai),
        ideal: (k) => (k === 3 ? 15 : null),
        kejar: (valid) => valid.length < 2,
      };
    }
    if (a1 <= addMonths(ctx.birth, 24)) {
      use(row, r.mulai12sd24);
      return { skema: "mulai 12–24 bulan: 2 dosis", primer: 2, n: () => r.mulai12sd24.nilai.dosis, minAge: () => min1, interval: () => r.mulai12sd24.nilai.interval, kejar: () => true };
    }
    use(row, r.mulai24sd59);
    const n = merek ? r.mulai24sd59.nilai[merek] || r.mulai24sd59.nilai.tidakTahu : r.mulai24sd59.nilai.tidakTahu;
    if (!merek) row.catatan.push("Merek PCV belum dipilih: dipakai 2 dosis (PCV13/PCV15 cukup 1 dosis).");
    return { skema: `mulai >24 bulan: ${n} dosis${merek ? ` (${merek})` : ""}`, primer: n, n: () => n, minAge: () => min1, interval: () => r.mulai24sd59.nilai.interval, kejar: () => true };
  }
  E.PCV = (ctx, row, at) => {
    const r = V.PCV;
    use(row, r.minUsiaDosis1, r.batasUsia);
    const spec = pcvPlan(ctx, row, at);
    const s = series(ctx, row, dosesFor(ctx, "PCV"), spec, at);
    if (s.stop) return;
    row.skema = spec.skema;
    const nx = nextOf(ctx, row, s.valid, spec, at);
    if (!nx.selesai && at >= addDur(ctx.birth, r.batasUsia.nilai)) {
      row.dosisKe = nx.k;
      if (ctx.k.penyakitKronis) {
        use(row, R.catatan.penyakitKronis);
        row.status = "CEK";
        row.alasan = "Usia ≥5 tahun dengan penyakit kronis: IDAI menganjurkan 1 dosis PCV13. Cek manual.";
      } else {
        row.status = "TIDAK";
        row.alasan = "Usia ≥5 tahun: PCV tidak rutin lagi (hanya risiko tinggi).";
      }
      return;
    }
    if (!nx.selesai && s.valid.length > 0 && s.valid.length < spec.primer && at >= addMonths(ctx.birth, 12) && s.valid[0].ms < addMonths(ctx.birth, 12)) {
      row.dosisKe = nx.k;
      row.status = "CEK";
      row.alasan = "Riwayat PCV tidak teratur (dosis primer belum lengkap dan sekarang ≥12 bulan). Cek manual.";
      return;
    }
    finishSeries(ctx, row, "PCV", s.valid, spec, at);
    if (row.status !== "SELESAI") row.alasan += ` Skema: ${spec.skema}.`;
  };

  function rotaBrand(ctx, b, list, at) {
    const m = V.ROTA.merek[b];
    const row = rowBase("ROTA");
    use(row, m.jumlahDosis, m.minUsiaDosis1, m.maksUsiaDosis1, m.interval, m.maksUsiaSeri, m.intervalMaks);
    const min1 = addDur(ctx.birth, m.minUsiaDosis1.nilai);
    const lastSeri = lastAllowed(ctx.birth, m.maksUsiaSeri.nilai);
    const last1 = m.maksUsiaDosis1.nilai ? lastAllowed(ctx.birth, m.maksUsiaDosis1.nilai) : null;
    const spec = { n: () => m.jumlahDosis.nilai, minAge: () => min1, interval: () => m.interval.nilai };
    const s = series(ctx, row, list, spec, at);
    if (s.stop) return row;
    const valid = s.valid;
    const k = valid.length + 1;
    if (k > m.jumlahDosis.nilai) {
      row.status = "SELESAI";
      row.alasan = `${m.label}: ${valid.length} dosis lengkap.`;
      return row;
    }
    row.dosisKe = k;
    const due = max(min1, valid.length ? addDur(valid[valid.length - 1].ms, m.interval.nilai) : null);
    const remaining = m.jumlahDosis.nilai - k; // dosis setelah dosis ini
    if (k === 1 && last1 != null && max(due, at) > last1) {
      row.status = "TIDAK";
      row.alasan = `${m.label}: dosis 1 paling lambat ${tglTeks(last1)} (usia ${durTeks(m.maksUsiaDosis1.nilai.usia)}). Rotavirus tidak bisa dikejar.`;
      return row;
    }
    // Seri harus bisa selesai sebelum batas usia seri.
    let finish = max(due, at);
    for (let i = 0; i < remaining; i++) finish = addDur(finish, m.interval.nilai);
    if (max(due, at) > lastSeri || finish > lastSeri) {
      row.status = "TIDAK";
      row.alasan = `${m.label}: seri harus selesai paling lambat ${tglTeks(lastSeri)}; ${max(due, at) > lastSeri ? `dosis ${k} sudah lewat batas` : `sisa ${remaining + 1} dosis tidak bisa selesai tepat waktu`}. Tidak bisa dikejar.`;
      return row;
    }
    if (m.intervalMaks && valid.length && at > addDur(valid[valid.length - 1].ms, m.intervalMaks.nilai)) {
      row.status = "CEK";
      row.alasan = `${m.label}: jarak dari dosis sebelumnya >${durTeks(m.intervalMaks.nilai)}. Cek manual.`;
      return row;
    }
    if (due > at) {
      row.status = "BELUM";
      row.tanggal = due;
      row.alasan = `${m.label}: dosis ${k} paling cepat ${tglTeks(due)}.`;
      return row;
    }
    row.status = "BOLEH";
    row.tanggal = at;
    row.alasan = `${m.label}: dosis ${k} dari ${m.jumlahDosis.nilai} boleh (selesai paling lambat ${tglTeks(lastSeri)}).`;
    return row;
  }
  E.ROTA = (ctx, row, at) => {
    const r = V.ROTA;
    use(row, r.tidakBisaDikejar);
    const k = ctx.k;
    if (k.intususepsi || k.malformasiGI) {
      use(row, r.kontraindikasi);
      row.status = "TIDAK";
      row.alasan = k.intususepsi ? "Riwayat intususepsi: kontraindikasi rotavirus." : "Malformasi saluran cerna belum dikoreksi: kontraindikasi rotavirus.";
      return;
    }
    const list = dosesFor(ctx, "ROTA").filter((d) => d.ms == null || d.ms <= at);
    const brands = [...new Set(list.map((d) => d.merek || ""))];
    let chosen = ctx.inp.merek?.ROTA || "";
    if (list.length) {
      if (brands.length !== 1 || !brands[0] || (chosen && chosen !== brands[0])) {
        row.status = "CEK";
        row.dosisKe = list.length + 1;
        row.alasan = "Merek dosis rotavirus sebelumnya tidak diketahui/campur. Cek manual (CDC: anggap seri 3 dosis).";
        row.perluVerifikasi = true;
        return;
      }
      chosen = brands[0];
    }
    const t = ctx.inp.tersedia || {};
    let cands = chosen ? [chosen] : Object.keys(r.merek);
    if (!chosen && (t.program || t.swasta)) cands = cands.filter((b) => (b === "PROGRAM" ? t.program : t.swasta));
    if (!cands.length) cands = Object.keys(r.merek);
    const per = cands.map((b) => ({ merek: b, label: r.merek[b].label, ...rotaBrand(ctx, b, list, at) }));
    for (const p of per) {
      for (const sb of p.sumber) if (!row.sumber.includes(sb)) row.sumber.push(sb);
      if (p.perluVerifikasi) row.perluVerifikasi = true;
      row.tidakSah.push(...p.tidakSah.filter((x) => !row.tidakSah.includes(x)));
    }
    if (per.length === 1) {
      Object.assign(row, { status: per[0].status, dosisKe: per[0].dosisKe, tanggal: per[0].tanggal, alasan: per[0].alasan, merek: per[0].merek });
      return;
    }
    row.perMerek = per.map((p) => ({ merek: p.merek, label: p.label, status: p.status, alasan: p.alasan, tanggal: p.tanggal, dosisKe: p.dosisKe }));
    const sts = [...new Set(per.map((p) => p.status))];
    if (sts.length === 1) {
      row.status = sts[0];
      row.dosisKe = per[0].dosisKe;
      row.tanggal = sts[0] === "BELUM" ? per.reduce((a, p) => max(a, p.tanggal), -Infinity) : per[0].tanggal;
      row.alasan = sts[0] === "TIDAK" ? "Semua jenis vaksin rotavirus sudah lewat batas usia. Tidak bisa dikejar." : per.map((p) => p.alasan).join(" ");
    } else {
      row.status = "CEK";
      row.dosisKe = per[0].dosisKe;
      row.alasan = "Hasil berbeda per merek: pilih merek yang tersedia.";
    }
  };

  E.INFLUENZA = (ctx, row, at) => {
    const r = V.INFLUENZA;
    use(row, r.minUsia, r.duaDosisSampaiUsia, r.interval, r.ulangan);
    const min = addDur(ctx.birth, r.minUsia.nilai);
    const list = dosesFor(ctx, "INFLUENZA").filter((d) => d.ms != null && d.ms <= at);
    const valid = [];
    for (const d of list) {
      if (d.ms < addDays(min, -ctx.grace)) {
        row.tidakSah.push(`Dosis ${tglTeks(d.ms)} TIDAK SAH: sebelum usia 6 bulan. Ulangi.`);
        continue;
      }
      if (valid.length === 1 && d.ms < addDays(addDur(valid[0].ms, r.interval.nilai), -ctx.grace)) {
        row.tidakSah.push(`Dosis ${tglTeks(d.ms)} TIDAK SAH: <4 minggu dari dosis pertama. Ulangi.`);
        continue;
      }
      valid.push(d);
    }
    let due;
    if (!valid.length) {
      due = min;
      row.dosisKe = 1;
    } else {
      const twoNeeded = valid[0].ms < addDur(ctx.birth, r.duaDosisSampaiUsia.nilai);
      if (twoNeeded && valid.length === 1) {
        due = addDur(valid[0].ms, r.interval.nilai);
        row.dosisKe = 2;
      } else {
        due = addDur(valid[valid.length - 1].ms, r.ulangan.nilai);
        row.dosisKe = "ulangan tahunan";
      }
    }
    if (due > at) {
      row.status = "BELUM";
      row.tanggal = due;
      row.alasan = `${row.dosisKe === 1 ? "Mulai usia 6 bulan" : row.dosisKe === 2 ? "Dosis 2 (pertama kali <9 tahun)" : "Ulangan tahunan"}: paling cepat ${tglTeks(due)}.`;
    } else {
      row.status = "BOLEH";
      row.tanggal = at;
      row.alasan = row.dosisKe === 1 ? `Dosis 1 boleh${at < addDur(ctx.birth, r.duaDosisSampaiUsia.nilai) ? "; pertama kali <9 tahun: perlu 2 dosis jarak 4 minggu" : ""}.` : row.dosisKe === 2 ? "Dosis 2 boleh (≥4 minggu dari dosis 1)." : "Ulangan tahunan boleh.";
    }
  };

  const specMR = (ctx) => {
    const r = V.MR;
    return {
      live: true,
      n: () => 3,
      minAge: (k) => addDur(ctx.birth, [r.minUsiaDosis1, r.minUsiaDosis2, r.minUsiaDosis3][k - 1].nilai),
      interval: () => r.interval.nilai,
      ideal: (k) => [9, 18, null][k - 1],
    };
  };
  E.MR = (ctx, row, at) => {
    const r = V.MR;
    use(row, r.minUsiaDosis1, r.minUsiaDosis2, r.interval);
    const spec = specMR(ctx);
    const s = series(ctx, row, dosesFor(ctx, "MR"), spec, at);
    if (s.stop) return;
    if (s.valid.length >= 2) use(row, r.minUsiaDosis3);
    finishSeries(ctx, row, "MR", s.valid, spec, at);
    if (row.status === "BELUM" && row.dosisKe === 3) row.alasan = `Dosis 3 (BIAS kelas 1) paling cepat ${tglTeks(row.tanggal)}.`;
  };

  E.JE = (ctx, row, at) => {
    const r = V.JE;
    if (ctx.inp.endemisJE == null || ctx.inp.endemisJE === "") {
      row.status = "CEK";
      row.alasan = "Isi dulu: apakah daerah endemis JE?";
      return;
    }
    if (!ctx.inp.endemisJE) {
      row.status = "NA";
      row.alasan = "Bukan daerah endemis JE.";
      return;
    }
    use(row, r.minUsia, r.booster);
    const spec = { live: true, n: () => 2, minAge: () => addDur(ctx.birth, r.minUsia.nilai), interval: () => r.booster.nilai };
    const s = series(ctx, row, dosesFor(ctx, "JE"), spec, at);
    if (s.stop) return;
    finishSeries(ctx, row, "JE", s.valid, spec, at, { noKejar: true });
  };

  E.VARISELA = (ctx, row, at) => {
    const r = V.VARISELA;
    use(row, r.minUsia, r.interval);
    const spec = { live: true, n: () => 2, minAge: () => addDur(ctx.birth, r.minUsia.nilai), interval: () => r.interval.nilai };
    const s = series(ctx, row, dosesFor(ctx, "VARISELA"), spec, at);
    if (s.stop) return;
    finishSeries(ctx, row, "VARISELA", s.valid, spec, at, { noKejar: true });
  };

  E.HEPA = (ctx, row, at) => {
    const r = V.HEPA;
    use(row, r.minUsia, r.interval);
    const spec = { n: () => 2, minAge: () => addDur(ctx.birth, r.minUsia.nilai), interval: () => r.interval.nilai };
    const s = series(ctx, row, dosesFor(ctx, "HEPA"), spec, at);
    if (s.stop) return;
    finishSeries(ctx, row, "HEPA", s.valid, spec, at, { noKejar: true });
  };

  E.TIFOID = (ctx, row, at) => {
    const r = V.TIFOID;
    use(row, r.minUsia, r.ulangan);
    const min = addDur(ctx.birth, r.minUsia.nilai);
    const list = dosesFor(ctx, "TIFOID").filter((d) => d.ms != null && d.ms <= at);
    const valid = list.filter((d) => {
      if (d.ms >= addDays(min, -ctx.grace)) return true;
      row.tidakSah.push(`Dosis ${tglTeks(d.ms)} TIDAK SAH: sebelum usia 2 tahun.`);
      return false;
    });
    const due = valid.length ? addDur(valid[valid.length - 1].ms, r.ulangan.nilai) : min;
    row.dosisKe = valid.length ? "ulangan 3 tahunan" : 1;
    if (due > at) {
      row.status = "BELUM";
      row.tanggal = due;
      row.alasan = `${valid.length ? "Ulangan" : "Mulai usia 2 tahun"}: paling cepat ${tglTeks(due)}.`;
    } else {
      row.status = "BOLEH";
      row.tanggal = at;
      row.alasan = valid.length ? "Ulangan 3 tahunan boleh." : "Dosis 1 boleh.";
    }
  };

  // ---------------- kondisi umum ----------------
  const PRI = { TIDAK: 3, TUNDA: 2, CEK: 1 };
  function override(row, status, alasan, rule, tanggal = null) {
    use(row, rule);
    const cur = row.status;
    if (["SELESAI", "NA"].includes(cur)) return;
    if (cur === "TIDAK" && !row._umum) return; // batas usia/kontraindikasi khusus tetap
    if (cur === "BELUM" && status !== "TIDAK" && status !== "CEK") {
      if (status === "TUNDA" && tanggal && tanggal > row.tanggal) {
        row.tanggal = tanggal;
        row.alasan += ` Ditunda sampai ${tglTeks(tanggal)}: ${alasan}`;
      }
      return;
    }
    if (cur === "BELUM" && status === "CEK") {
      row.catatan.push(alasan);
      return;
    }
    if ((PRI[cur] || 0) > PRI[status]) {
      row.catatan.push(alasan);
      return;
    }
    if ((PRI[cur] || 0) === PRI[status]) {
      row.alasan = `${row.alasan} ${alasan}`.trim();
      if (tanggal && (!row.tanggal || tanggal > row.tanggal)) row.tanggal = tanggal;
      return;
    }
    if (["BOLEH", "KEJAR"].includes(cur)) row.catatan.push(`Bila tidak ada halangan: ${row.alasan}`);
    row._umum = true;
    row.status = status;
    row.alasan = alasan;
    row.tanggal = tanggal;
  }

  function steroidInfo(ctx, at) {
    const s = ctx.k.steroid;
    if (!s || !s.ada) return null;
    const r = R.umum.steroidDosisTinggi.nilai;
    const mgkg = Number(s.mgPerKgHari);
    const bb = Number(ctx.inp.bbKg);
    const lama = Number(s.lamaHari);
    if (!(mgkg > 0) || !(lama > 0) || (!s.masihMinum && parseTgl(s.tglBerhenti) == null)) return { kurang: true };
    const mgHari = bb > 0 ? mgkg * bb : null;
    const tinggi = mgkg >= r.mgPerKgHari || (mgHari != null && bb > r.mgPerHariBilaBBdiAtasKg && mgHari >= r.mgPerHari);
    if (!tinggi || lama < r.lamaHari) return { tinggi: false };
    if (s.masihMinum) return { tinggi: true, sampai: null };
    const sampai = addDur(parseTgl(s.tglBerhenti), r.tundaVaksinHidup);
    return { tinggi: true, sampai: sampai > at ? sampai : false };
  }

  function applyUmum(ctx, row, at) {
    const k = ctx.k;
    const hidup = V[row.kode].hidup;
    const U = R.umum;
    if (row.status === "NA") return;
    const ingatan = dosesFor(ctx, row.kode).some((d) => d.sumber === "ingatan");
    if (ingatan) override(row, "CEK", "Ada dosis yang hanya dari ingatan orang tua: pastikan dari buku KIA.", U.riwayatDariIngatan);
    if ((k.anafilaksis || []).includes(row.kode)) override(row, "TIDAK", "Riwayat anafilaksis terhadap vaksin ini/komponennya.", U.anafilaksis);
    if (hidup) {
      if (k.imunodefisiensi === "terbukti" || k.kemoterapi)
        override(row, "TIDAK", `${k.kemoterapi ? "Sedang kemoterapi" : "Imunodefisiensi berat/HIV terbukti"}: vaksin hidup tidak boleh${row.kode === "OPV" ? " (pakai IPV)" : ""}.`, U.imunodefisiensiBerat);
      else if (k.imunodefisiensi === "curiga") override(row, "CEK", "Curiga imunodefisiensi/HIV: pastikan dulu sebelum vaksin hidup.", U.imunodefisiensiBerat);
      const st = steroidInfo(ctx, at);
      if (st?.kurang) override(row, "CEK", "Data steroid belum lengkap (mg/kg/hari, lama, tanggal berhenti).", U.steroidDosisTinggi);
      else if (st?.tinggi && st.sampai !== false)
        override(row, "TUNDA", st.sampai ? `Steroid dosis tinggi: vaksin hidup ditunda sampai ${tglTeks(st.sampai)} (1 bulan setelah berhenti).` : "Steroid dosis tinggi masih diminum: vaksin hidup ditunda sampai 1 bulan setelah berhenti.", U.steroidDosisTinggi, st.sampai || null);
      if (["MR", "VARISELA"].includes(row.kode)) {
        const iv = parseTgl(k.ivig);
        if (iv != null && iv <= at && at <= addDur(iv, U.produkDarahIVIG.nilai))
          override(row, "CEK", "Transfusi/IVIG ≤11 bulan: jarak tergantung produk & dosis (3–11 bulan). Cek manual.", U.produkDarahIVIG);
      }
    } else if (k.kemoterapi) {
      override(row, "CEK", "Sedang kemoterapi: respons vaksin inaktif bisa kurang dan dosis mungkin perlu diulang. Cek manual.", U.imunodefisiensiBerat);
    }
    if (k.sakitAkut) override(row, "TUNDA", "Demam ≥38°C / sakit akut sedang–berat: tunda sampai sembuh.", U.demamAtauSakitSedangBerat);
  }

  function evalAll(inp, atOverride) {
    const ctx = makeCtx(inp);
    const at = atOverride ?? ctx.visit;
    const rows = [];
    for (const kode of URUTAN) {
      const row = rowBase(kode);
      try {
        E[kode](ctx, row, at);
        applyUmum(ctx, row, at);
      } catch (e) {
        row.status = "CEK";
        row.alasan = `Gagal menilai: ${e.message}`;
      }
      delete row._umum;
      rows.push(row);
    }
    return { ctx, rows };
  }

  // ---------------- jadwal kejar (simulasi) ----------------
  function plan(inp, maxVisits = 12) {
    const base = makeCtx(inp);
    const stopAt = Math.min(addDur(base.birth, R.cakupan.usiaMaks.nilai), addMonths(base.visit, 24));
    const sim = { ...inp, dosis: [...(inp.dosis || [])], kondisi: { ...(inp.kondisi || {}), sakitAkut: false } };
    const simToday = evalAll(sim, base.visit).rows;
    const skip = new Set(simToday.filter((r) => ["TIDAK", "CEK", "NA"].includes(r.status) || (r.status === "TUNDA" && !r.tanggal)).map((r) => r.kode));
    const visits = [];
    let at = base.visit;
    for (let i = 0; i < maxVisits && at <= stopAt; i++) {
      const { rows } = evalAll(sim, at);
      const give = rows.filter((r) => !skip.has(r.kode) && ["BOLEH", "KEJAR"].includes(r.status));
      if (give.length) {
        visits.push({ tanggal: at, vaksin: give.map((r) => ({ kode: r.kode, nama: r.nama, dosisKe: r.dosisKe })) });
        for (const r of give) {
          const merek = r.kode === "ROTA" ? r.merek || inp.merek?.ROTA || "" : r.kode === "PCV" ? inp.merek?.PCV || "" : "";
          sim.dosis.push({ vaksin: r.kode, tanggal: iso(at), merek, sumber: "rencana" });
        }
      }
      const after = give.length ? evalAll(sim, at).rows : rows;
      const repeatDone = (kode) => ["INFLUENZA", "TIFOID"].includes(kode) && visits.some((v) => v.vaksin.some((x) => x.kode === kode && typeof x.dosisKe === "string"));
      const next = after
        .filter((r) => !skip.has(r.kode) && ["BELUM", "TUNDA"].includes(r.status) && r.tanggal && r.tanggal > at && !repeatDone(r.kode))
        .map((r) => r.tanggal);
      if (!next.length) break;
      at = Math.min(...next);
    }
    return visits.filter((v) => v.tanggal <= stopAt);
  }

  // ---------------- lokasi suntik (saran) ----------------
  const ORAL = ["OPV", "ROTA"];
  function lokasi(kodes, umurBulan) {
    const sites = umurBulan < 12 ? ["paha kiri", "paha kanan", "paha kiri (jarak 2,5 cm)", "paha kanan (jarak 2,5 cm)"] : ["lengan atas kiri", "lengan atas kanan", "paha kiri", "paha kanan"];
    let i = 0;
    return kodes.map((k) => {
      if (ORAL.includes(k)) return { kode: k, lokasi: "mulut (tetes)", rute: R.rute[k].nilai };
      if (k === "BCG") return { kode: k, lokasi: "intrakutan", rute: R.rute[k].nilai };
      const s = sites[i % sites.length];
      i++;
      return { kode: k, lokasi: s, rute: R.rute[k].nilai };
    });
  }

  // ---------------- API utama ----------------
  function cekVaksin(inp) {
    const out = { versiAturan: R.versi, baris: [], hariIni: [], jadwalKejar: [], catatan: [], diLuarCakupan: false, usia: null };
    const birth = parseTgl(inp.tglLahir);
    const visit = parseTgl(inp.tglKunjungan);
    if (birth == null || visit == null || birth > visit) {
      const why = birth == null ? "Tanggal lahir belum diisi/tidak terbaca." : visit == null ? "Tanggal kunjungan belum diisi." : "Tanggal lahir setelah tanggal kunjungan.";
      out.baris = URUTAN.map((kode) => ({ ...rowBase(kode), status: "CEK", alasan: why }));
      out.ringkasan = ringkasan(out);
      return out;
    }
    out.usia = usia(birth, visit);
    if (visit >= addDur(birth, R.cakupan.usiaMaks.nilai)) {
      out.diLuarCakupan = true;
      out.baris = URUTAN.map((kode) => ({ ...rowBase(kode), status: "CEK", alasan: "Usia ≥7 tahun: di luar cakupan alat, cek manual." }));
      out.ringkasan = ringkasan(out);
      return out;
    }
    const { rows } = evalAll(inp);
    out.baris = rows;
    const today = rows.filter((r) => ["BOLEH", "KEJAR"].includes(r.status));
    out.hariIni = lokasi(today.map((r) => r.kode), out.usia.bulan).map((x) => {
      const r = rows.find((y) => y.kode === x.kode);
      return { ...x, nama: r.nama, dosisKe: r.dosisKe };
    });
    out.jadwalKejar = plan(inp);
    const k = inp.kondisi || {};
    const C = out.catatan;
    if (k.sakitAkut) C.push("Anak sedang demam/sakit akut sedang–berat: semua vaksin yang jatuh tempo ditunda. Jadwal kejar di bawah dihitung bila diberikan setelah sembuh.");
    if (inp.prematur?.usiaGestasiMinggu || inp.prematur?.bbLahirGram) C.push("Prematur: jadwal memakai usia kronologis (tanggal lahir), bukan usia koreksi.");
    if (out.usia.hari <= 7) C.push("Ibu HBsAg positif: HB0 + HBIg <24 jam di paha berbeda (HBIg masih boleh sampai 7 hari).");
    if (k.penyakitKronis) C.push(R.catatan.penyakitKronis.nilai);
    if (k.imunodefisiensi && k.imunodefisiensi !== "tidak") C.push("Imunodefisiensi: polio pakai IPV (bukan tetes). Respons vaksin inaktif bisa kurang.");
    if (k.rawatInap) C.push("Sedang dirawat inap: nilai apakah sakit sedang–berat (bila ya, tunda). Cek manual.");
    if (k.kontakTB) C.push("Kontak TB serumah: evaluasi infeksi TB & terapi pencegahan sebelum BCG.");
    if (out.hariIni.some((x) => !ORAL.includes(x.kode) && x.kode !== "BCG")) C.push(`Lokasi suntik: ${R.umum.lokasiSuntik.nilai} (pembagian paha/lengan hanya saran ⚠️).`);
    if (rows.some((r) => r.kode === "ROTA" && r.perMerek)) C.push("Rotavirus bergantung merek: pilih merek yang tersedia untuk hasil pasti.");
    C.push(R.catatan.RSV.nilai);
    if (!Number(R.umum.graceDays.nilai)) C.push("Dosis sebelum usia/jarak minimal dianggap TIDAK SAH (tanpa toleransi 4 hari CDC).");
    out.ringkasan = ringkasan(out);
    return out;
  }

  function ringkasan(out) {
    const L = [];
    L.push(`CEK VAKSIN (aturan ${out.versiAturan})`);
    if (out.usia) L.push(`Usia: ${out.usia.teks}`);
    for (const r of out.baris) {
      const st = ST[r.status];
      L.push(`${st.ikon} ${r.nama}: ${st.label}${r.dosisKe && typeof r.dosisKe === "number" ? ` (dosis ${r.dosisKe})` : ""}${r.tanggal && r.status !== "BOLEH" && r.status !== "KEJAR" ? ` ${tglTeks(r.tanggal)}` : ""}${r.perluVerifikasi ? " ⚠️" : ""} — ${r.alasan}`);
      for (const t of r.tidakSah) L.push(`   ! ${t}`);
    }
    if (out.hariIni.length) {
      L.push("");
      L.push("Hari ini berikan:");
      for (const h of out.hariIni) L.push(`- ${h.nama}${typeof h.dosisKe === "number" ? ` dosis ${h.dosisKe}` : ""}: ${h.rute}, ${h.lokasi}`);
    }
    if (out.jadwalKejar.length) {
      L.push("");
      L.push("Jadwal kejar:");
      for (const v of out.jadwalKejar) L.push(`- ${tglTeks(v.tanggal)}: ${v.vaksin.map((x) => `${x.nama} ${typeof x.dosisKe === "number" ? x.dosisKe : `(${x.dosisKe})`}`).join(", ")}`);
    }
    if (out.catatan.length) {
      L.push("");
      L.push("Catatan:");
      for (const c of out.catatan) L.push(`- ${c}`);
    }
    L.push("");
    L.push("Hanya bantuan; keputusan tetap pada dokter.");
    return L.join("\n");
  }

  return { cekVaksin, usia, parseTgl, iso, tglTeks, addMonths, addDur, ST, URUTAN, RULES: R };
}

if (typeof module === "object" && module && module.exports) module.exports = { createVaksinEngine };

// Potongan UI panel CEK VAKSIN; disisipkan build ke dalam IIFE userscript (memakai pasienAktif, escapePreviewHtml, notify, parseMedisinAge).
  // ===== CEK VAKSIN (v0.10.0) — HANYA MENAMPILKAN, tidak mengisi/menyimpan rekam medis =====
  const VAKSIN = createVaksinEngine(VAKSIN_RULES);
  const VAKSIN_KLINIK_KEY = "auto-klinik-medisin:vaksin-klinik";
  const vaksinState = {}; // per id kunjungan, hanya di memori halaman

  // Tanggal lahir/kunjungan dari store Medisin (nama kolom dicari, tidak ditebak satu).
  function readVaksinPasien() {
    const p = pasienAktif() || null;
    const out = { tglLahir: "", tglKunjungan: "", bbKg: "", umur: "", sumberLahir: "", sumberKunjungan: "" };
    if (!p) return out;
    const objs = [["", p]];
    for (const k of ["pasien", "users", "user", "data_pasien", "patient", "kunjungan"]) if (p[k] && typeof p[k] === "object") objs.push([k + ".", p[k]]);
    const find = (re) => {
      for (const [pre, o] of objs)
        for (const [k, v] of Object.entries(o)) {
          if (!re.test(k) || v == null || typeof v === "object") continue;
          const ms = VAKSIN.parseTgl(v);
          if (ms != null) return { iso: VAKSIN.iso(ms), key: pre + k };
        }
      return null;
    };
    const lahir = find(/^(tgl|tanggal)_?lahir$|lahir|birth|^dob$/i);
    const kunj = find(/^(tgl|tanggal)_?(kunjungan|daftar|registrasi|periksa|pelayanan)$|kunjungan_entrytime|entrytime|tgl_masuk|tanggal_masuk/i);
    if (lahir) Object.assign(out, { tglLahir: lahir.iso, sumberLahir: lahir.key });
    if (kunj) Object.assign(out, { tglKunjungan: kunj.iso, sumberKunjungan: kunj.key });
    const bb = Number(String(p.berat_badan ?? "").replace(",", "."));
    if (bb > 0) out.bbKg = String(bb);
    out.umur = String(p.umur || "");
    return out;
  }

  function akvTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function vaksinKlinik() {
    try {
      return JSON.parse(localStorage.getItem(VAKSIN_KLINIK_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  }
  function saveVaksinKlinik(v) {
    try {
      localStorage.setItem(VAKSIN_KLINIK_KEY, JSON.stringify(v));
    } catch (_) {}
  }

  const AKV_JENIS = [
    ["HB0", "HB0 (lahir)"],
    ["BCG", "BCG"],
    ["OPV", "Polio tetes (bOPV)"],
    ["IPV", "Polio suntik (IPV)"],
    ["DTP", "DTP-HB-Hib"],
    ["PCV", "PCV"],
    ["ROTA", "Rotavirus"],
    ["INFLUENZA", "Influenza"],
    ["MR", "MR / MMR"],
    ["JE", "JE"],
    ["VARISELA", "Varisela"],
    ["HEPA", "Hepatitis A"],
    ["TIFOID", "Tifoid"],
  ];
  const AKV_MEREK = {
    DTP: [["", "pentavalen"], ["HEKSA", "heksavalen (+IPV)"]],
    ROTA: [["", "merek?"], ["ROTARIX", "Rotarix"], ["ROTATEQ", "RotaTeq"], ["PROGRAM", "RV program"]],
    PCV: [["", "merek?"], ["PCV13", "PCV13"], ["PCV10", "PCV10"], ["PCV15", "PCV15"]],
  };
  const AKV_KONDISI = [
    ["sakitAkut", "Demam ≥38°C / sakit akut sedang–berat"],
    ["kemoterapi", "Kemoterapi"],
    ["intususepsi", "Riwayat intususepsi"],
    ["malformasiGI", "Malformasi saluran cerna belum dikoreksi"],
    ["ensefalopatiDTP", "Ensefalopati ≤7 hari setelah DTP"],
    ["neurologiProgresif", "Kelainan neurologis progresif"],
    ["kontakTB", "Kontak TB serumah"],
    ["penyakitKronis", "Penyakit paru/jantung/ginjal kronis"],
    ["rawatInap", "Sedang rawat inap"],
  ];

  function vaksinDefaultState() {
    const auto = readVaksinPasien();
    const kl = vaksinKlinik();
    return {
      auto,
      tglLahir: auto.tglLahir,
      tglKunjungan: auto.tglKunjungan || akvTodayIso(),
      bbKg: auto.bbKg,
      dosis: [],
      merek: { ROTA: "", PCV: "" },
      jadwalPCV: "",
      prematur: { usiaGestasiMinggu: "", bbLahirGram: "" },
      kondisi: { imunodefisiensi: "tidak", anafilaksis: [], steroid: { ada: false, mgPerKgHari: "", lamaHari: "", tglBerhenti: "", masihMinum: false }, ivig: "" },
      tuberkulin: { status: "belum", tanggal: "", mm: "", interpretasi: "" },
      endemisJE: kl.endemisJE ?? "",
      tersedia: { program: kl.program ?? true, swasta: kl.swasta ?? true },
    };
  }

  function vaksinInput(s) {
    return {
      tglLahir: s.tglLahir,
      tglKunjungan: s.tglKunjungan,
      bbKg: s.bbKg,
      dosis: s.dosis.filter((d) => d.vaksin && d.tanggal),
      merek: s.merek,
      jadwalPCV: s.jadwalPCV,
      prematur: s.prematur,
      kondisi: s.kondisi,
      tuberkulin: s.tuberkulin,
      endemisJE: s.endemisJE === "" ? null : s.endemisJE === "ya",
      tersedia: s.tersedia,
    };
  }

  function openVaksinPanel() {
    const key = urlKunjunganId() || "tanpa-id";
    const s = (vaksinState[key] ||= vaksinDefaultState());
    if (!s.tglLahir && !s.auto.tglLahir) {
      const again = readVaksinPasien();
      if (again.tglLahir) Object.assign(s, { auto: again, tglLahir: again.tglLahir, bbKg: s.bbKg || again.bbKg, tglKunjungan: again.tglKunjungan || s.tglKunjungan });
    }
    document.getElementById("akv-panel")?.remove();
    if (!document.getElementById("akv-style")) {
      const st = document.createElement("style");
      st.id = "akv-style";
      st.textContent = AKV_CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    const shade = document.createElement("div");
    shade.id = "akv-panel";
    shade.setAttribute("data-auto-klinik", "1");
    const e = escapePreviewHtml;
    const opt = (list, val) => list.map(([v, l]) => `<option value="${e(v)}"${String(val) === v ? " selected" : ""}>${e(l)}</option>`).join("");
    const chk = (path, label, on) => `<label class="akv-chk"><input type="checkbox" data-k="${path}"${on ? " checked" : ""}> ${e(label)}</label>`;
    shade.innerHTML = `<div class="akv-card">
  <div class="akv-head"><div><b>💉 CEK VAKSIN</b><small>Hanya menampilkan · tidak mengisi atau menyimpan rekam medis · aturan ${e(VAKSIN_RULES.versi)}</small></div><button type="button" class="akv-x" aria-label="Tutup">×</button></div>
  <div class="akv-body">
   <div class="akv-col">
    <section><h4>👤 Anak</h4>
      <div class="akv-grid">
        <label>Tanggal lahir<input type="date" data-k="tglLahir" value="${e(s.tglLahir)}"></label>
        <label>Tanggal kunjungan<input type="date" data-k="tglKunjungan" value="${e(s.tglKunjungan)}"></label>
        <label>BB (kg)<input type="number" step="0.1" min="0" data-k="bbKg" value="${e(s.bbKg)}"></label>
      </div>
      <div class="akv-hint" id="akv-src"></div>
      <div class="akv-usia" id="akv-usia"></div>
    </section>
    <section><h4>📒 Riwayat dosis</h4>
      <div id="akv-dosis"></div>
      <button type="button" class="akv-btn" id="akv-add">+ Tambah dosis</button>
    </section>
    <section><h4>🏷️ Merek yang akan dipakai</h4>
      <div class="akv-grid">
        <label>Rotavirus<select data-k="merek.ROTA">${opt(AKV_MEREK.ROTA, s.merek.ROTA)}</select></label>
        <label>PCV<select data-k="merek.PCV">${opt(AKV_MEREK.PCV, s.merek.PCV)}</select></label>
        <label>Jadwal PCV &lt;7 bln<select data-k="jadwalPCV">${opt([["", "otomatis"], ["program", "program 2+1"], ["idai", "IDAI 3+1"]], s.jadwalPCV)}</select></label>
      </div>
    </section>
    <section><h4>🩺 Kondisi saat ini</h4>
      <div class="akv-chks">${AKV_KONDISI.map(([k, l]) => chk("kondisi." + k, l, s.kondisi[k])).join("")}</div>
      <div class="akv-grid">
        <label>Imunodefisiensi/HIV<select data-k="kondisi.imunodefisiensi">${opt([["tidak", "tidak"], ["curiga", "curiga"], ["terbukti", "terbukti"]], s.kondisi.imunodefisiensi)}</select></label>
        <label>Transfusi/IVIG (tgl)<input type="date" data-k="kondisi.ivig" value="${e(s.kondisi.ivig)}"></label>
      </div>
      <div class="akv-sub">${chk("kondisi.steroid.ada", "Steroid sistemik", s.kondisi.steroid.ada)}
        <div class="akv-grid akv-steroid">
          <label>mg/kg/hari<input type="number" step="0.1" min="0" data-k="kondisi.steroid.mgPerKgHari" value="${e(s.kondisi.steroid.mgPerKgHari)}"></label>
          <label>lama (hari)<input type="number" min="0" data-k="kondisi.steroid.lamaHari" value="${e(s.kondisi.steroid.lamaHari)}"></label>
          <label>tgl berhenti<input type="date" data-k="kondisi.steroid.tglBerhenti" value="${e(s.kondisi.steroid.tglBerhenti)}"></label>
          ${chk("kondisi.steroid.masihMinum", "masih diminum", s.kondisi.steroid.masihMinum)}
        </div></div>
      <div class="akv-sub"><span>Anafilaksis terhadap vaksin/komponen:</span>
        <div class="akv-chks akv-mini">${AKV_JENIS.map(([k, l]) => `<label class="akv-chk"><input type="checkbox" data-ana="${k}"${s.kondisi.anafilaksis.includes(k) ? " checked" : ""}> ${e(l)}</label>`).join("")}</div></div>
    </section>
    <section><h4>👶 Prematur · uji tuberkulin · klinik</h4>
      <div class="akv-grid">
        <label>Usia gestasi (mg)<input type="number" min="20" max="44" data-k="prematur.usiaGestasiMinggu" value="${e(s.prematur.usiaGestasiMinggu)}"></label>
        <label>BB lahir (g)<input type="number" min="300" max="6000" data-k="prematur.bbLahirGram" value="${e(s.prematur.bbLahirGram)}"></label>
        <label>Uji tuberkulin<select data-k="tuberkulin.status">${opt([["belum", "belum diperiksa"], ["tidak_tersedia", "tidak tersedia"], ["hasil", "ada hasil"]], s.tuberkulin.status)}</select></label>
        <label>tgl uji<input type="date" data-k="tuberkulin.tanggal" value="${e(s.tuberkulin.tanggal)}"></label>
        <label>indurasi (mm)<input type="number" min="0" max="40" data-k="tuberkulin.mm" value="${e(s.tuberkulin.mm)}"></label>
        <label>penilaian dokter<select data-k="tuberkulin.interpretasi">${opt([["", "—"], ["negatif", "negatif"], ["positif", "positif"]], s.tuberkulin.interpretasi)}</select></label>
        <label>Daerah endemis JE<select data-k="endemisJE">${opt([["", "—"], ["ya", "ya"], ["tidak", "tidak"]], s.endemisJE)}</select></label>
      </div>
      <div class="akv-chks">${chk("tersedia.program", "Vaksin program tersedia", s.tersedia.program)}${chk("tersedia.swasta", "Vaksin swasta tersedia", s.tersedia.swasta)}</div>
    </section>
   </div>
   <div class="akv-col akv-res" id="akv-hasil"></div>
  </div>
</div>`;
    (document.body || document.documentElement).appendChild(shade);

    const setPath = (path, val) => {
      const parts = path.split(".");
      let o = s;
      while (parts.length > 1) o = o[parts.shift()];
      o[parts[0]] = val;
    };
    const renderDosis = () => {
      const box = shade.querySelector("#akv-dosis");
      if (!s.dosis.length) {
        box.innerHTML = '<div class="akv-hint">Belum ada dosis. Tambahkan dari buku KIA.</div>';
        return;
      }
      box.innerHTML = s.dosis
        .map(
          (d, i) => `<div class="akv-dose" data-i="${i}">
        <select data-d="vaksin">${opt([["", "jenis…"], ...AKV_JENIS], d.vaksin)}</select>
        <input type="date" data-d="tanggal" value="${e(d.tanggal)}">
        ${AKV_MEREK[d.vaksin] ? `<select data-d="merek">${opt(AKV_MEREK[d.vaksin], d.merek)}</select>` : '<span class="akv-nomerek"></span>'}
        <select data-d="sumber">${opt([["kia", "buku KIA"], ["ingatan", "ingatan ortu"]], d.sumber)}</select>
        <button type="button" class="akv-del" title="Hapus">✕</button></div>`,
        )
        .join("");
    };
    const render = () => {
      const out = VAKSIN.cekVaksin(vaksinInput(s));
      const a = s.auto;
      shade.querySelector("#akv-src").innerHTML = a.tglLahir
        ? `Tanggal lahir dari Medisin${a.umur ? ` (umur Medisin: ${e(a.umur)})` : ""}. Cocokkan dengan buku KIA.`
        : `<b class="akv-warn">Tanggal lahir tidak terbaca dari Medisin — isi manual.</b>${a.umur ? ` Umur di Medisin: ${e(a.umur)}.` : ""}`;
      const med = parseMedisinAge(a.umur);
      let cocok = "";
      if (out.usia && med && s.tglLahir === a.tglLahir) {
        const sama = med.years * 12 + med.months === out.usia.bulan && Math.abs(med.days - out.usia.sisaHari) <= 1;
        if (!sama) cocok = ' <b class="akv-warn">Berbeda dengan umur di Medisin — periksa tanggal.</b>';
      }
      shade.querySelector("#akv-usia").innerHTML = out.usia ? `Usia: <b>${e(out.usia.teks)}</b>${cocok}` : "";
      const H = shade.querySelector("#akv-hasil");
      const ST = VAKSIN.ST;
      const tgl = VAKSIN.tglTeks;
      const rows = out.baris
        .map((r) => {
          const st = ST[r.status];
          const dose = typeof r.dosisKe === "number" ? ` · dosis ${r.dosisKe}` : r.dosisKe ? ` · ${e(r.dosisKe)}` : "";
          const when = r.tanggal && !["BOLEH", "KEJAR"].includes(r.status) ? ` · <b>${tgl(r.tanggal)}</b>` : "";
          const per = r.perMerek ? `<ul class="akv-per">${r.perMerek.map((p) => `<li>${ST[p.status].ikon} ${e(p.alasan)}</li>`).join("")}</ul>` : "";
          const bad = r.tidakSah.length ? `<ul class="akv-bad">${r.tidakSah.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` : "";
          const notes = r.catatan.length ? `<ul class="akv-note">${r.catatan.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` : "";
          const src = r.sumber.length ? `<details><summary>sumber${r.perluVerifikasi ? " ⚠️ ada aturan perlu verifikasi" : ""}</summary><ul>${r.sumber.map((x) => `<li>${e(x)}</li>`).join("")}</ul></details>` : "";
          return `<div class="akv-row akv-${r.status.toLowerCase()}"><div class="akv-rt"><span>${st.ikon} <b>${e(r.nama)}</b></span><span class="akv-st">${e(st.label)}${dose}${when}${r.perluVerifikasi ? " ⚠️" : ""}</span></div><div class="akv-why">${e(r.alasan)}</div>${per}${bad}${notes}${src}</div>`;
        })
        .join("");
      const today = out.hariIni.length
        ? `<ol>${out.hariIni.map((h) => `<li><b>${e(h.nama)}</b>${typeof h.dosisKe === "number" ? ` dosis ${h.dosisKe}` : ""} — ${e(h.rute)}, ${e(h.lokasi)}</li>`).join("")}</ol>`
        : '<div class="akv-hint">Tidak ada.</div>';
      const plan = out.jadwalKejar.length
        ? `<table class="akv-plan"><tr><th>Tanggal</th><th>Vaksin</th></tr>${out.jadwalKejar.map((v) => `<tr><td>${tgl(v.tanggal)}</td><td>${v.vaksin.map((x) => `${e(x.nama)} ${typeof x.dosisKe === "number" ? x.dosisKe : `(${e(x.dosisKe)})`}`).join(", ")}</td></tr>`).join("")}</table><div class="akv-hint">Tanggal = paling cepat (jarak & usia minimal). Kunjungan berdekatan boleh digabung asal tidak lebih awal.</div>`
        : '<div class="akv-hint">Tidak ada.</div>';
      H.innerHTML = `${out.diLuarCakupan ? '<div class="akv-banner">Di luar cakupan alat (≥7 tahun) — cek manual.</div>' : ""}
        <section><h4>Hasil per vaksin</h4>${rows}</section>
        <section><h4>Hari ini berikan</h4>${today}</section>
        <section><h4>Jadwal kejar</h4>${plan}</section>
        <section><h4>Catatan khusus</h4><ul>${out.catatan.map((c) => `<li>${e(c)}</li>`).join("")}</ul></section>
        <button type="button" class="akv-btn akv-copy" id="akv-copy">📋 Salin ringkasan</button>
        <div class="akv-hint">Bantuan saja; keputusan tetap pada dokter. Ringkasan tidak memuat nama/No RM/tanggal lahir.</div>`;
      H.querySelector("#akv-copy").onclick = () => akvCopyText(out.ringkasan);
    };

    shade.addEventListener("input", (ev) => onChange(ev));
    shade.addEventListener("change", (ev) => onChange(ev));
    function onChange(ev) {
      const t = ev.target;
      if (t.dataset.k) {
        const v = t.type === "checkbox" ? t.checked : t.value;
        setPath(t.dataset.k, v);
        if (t.dataset.k === "endemisJE" || t.dataset.k.startsWith("tersedia.")) saveVaksinKlinik({ endemisJE: s.endemisJE, program: s.tersedia.program, swasta: s.tersedia.swasta });
      } else if (t.dataset.ana) {
        const set = new Set(s.kondisi.anafilaksis);
        t.checked ? set.add(t.dataset.ana) : set.delete(t.dataset.ana);
        s.kondisi.anafilaksis = [...set];
      } else if (t.dataset.d) {
        const i = Number(t.closest(".akv-dose").dataset.i);
        s.dosis[i][t.dataset.d] = t.value;
        if (t.dataset.d === "vaksin" && ev.type === "change") {
          s.dosis[i].merek = "";
          renderDosis();
        }
      } else return;
      render();
    }
    shade.addEventListener("click", (ev) => {
      const t = ev.target;
      if (t.classList.contains("akv-x") || t === shade) return shade.remove();
      if (t.id === "akv-add") {
        s.dosis.push({ vaksin: "", tanggal: "", merek: "", sumber: "kia" });
        renderDosis();
        return;
      }
      if (t.classList.contains("akv-del")) {
        s.dosis.splice(Number(t.closest(".akv-dose").dataset.i), 1);
        renderDosis();
        render();
      }
    });
    renderDosis();
    render();
  }

  async function akvCopyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Ringkasan vaksin disalin.", "success", 3000);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("data-auto-klinik", "1");
      ta.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        notify("Ringkasan vaksin disalin.", "success", 3000);
      } catch (__) {
        notify("Gagal menyalin; pilih teks secara manual.", "warn", 5000);
      }
      ta.remove();
    }
  }

  const AKV_CSS = `
  #akv-panel{position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.45);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:16px;font:13px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#0f172a}
  #akv-panel .akv-card{background:#fff;border-radius:12px;width:min(1180px,100%);box-shadow:0 20px 50px rgba(0,0,0,.3);overflow:hidden}
  #akv-panel .akv-head{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#0e7490;color:#fff}
  #akv-panel .akv-head b{font-size:16px}#akv-panel .akv-head small{display:block;opacity:.9}
  #akv-panel .akv-x{background:none;border:0;color:#fff;font-size:24px;cursor:pointer}
  #akv-panel .akv-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:12px;padding:12px}
  @media (max-width:820px){#akv-panel .akv-body{grid-template-columns:1fr}#akv-panel{padding:4px}}
  #akv-panel section{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;margin-bottom:10px}
  #akv-panel h4{margin:0 0 6px;font-size:13px;color:#0e7490}
  #akv-panel .akv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}
  #akv-panel label{display:flex;flex-direction:column;font-size:11px;color:#475569;gap:2px}
  #akv-panel input,#akv-panel select{font:inherit;font-size:12px;padding:3px 5px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#0f172a;min-width:0}
  #akv-panel .akv-chks{display:flex;flex-wrap:wrap;gap:4px 12px;margin:4px 0}
  #akv-panel .akv-chk{flex-direction:row;align-items:center;gap:4px;font-size:12px;color:#0f172a}
  #akv-panel .akv-mini .akv-chk{font-size:11px}
  #akv-panel .akv-sub{margin-top:6px;font-size:12px}
  #akv-panel .akv-dose{display:grid;grid-template-columns:1.3fr 1.2fr 1.1fr 1fr auto;gap:4px;margin-bottom:4px}
  #akv-panel .akv-del{border:0;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer}
  #akv-panel .akv-btn{border:1px solid #0e7490;background:#ecfeff;color:#0e7490;border-radius:8px;padding:5px 10px;cursor:pointer;font-weight:600}
  #akv-panel .akv-copy{width:100%;padding:8px;font-size:14px}
  #akv-panel .akv-hint{font-size:11px;color:#64748b;margin-top:3px}
  #akv-panel .akv-warn{color:#b45309}
  #akv-panel .akv-usia{margin-top:4px}
  #akv-panel .akv-banner{background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:8px;margin-bottom:8px;font-weight:600}
  #akv-panel .akv-row{border-left:6px solid #94a3b8;background:#f8fafc;border-radius:8px;padding:6px 8px;margin-bottom:6px}
  #akv-panel .akv-rt{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
  #akv-panel .akv-st{font-weight:700;font-size:12px}
  #akv-panel .akv-why{font-size:12px;margin-top:2px}
  #akv-panel .akv-row ul{margin:3px 0 0 16px;padding:0;font-size:11px}
  #akv-panel .akv-bad{color:#b91c1c}#akv-panel .akv-note{color:#475569}
  #akv-panel details{font-size:11px;color:#475569;margin-top:2px}#akv-panel summary{cursor:pointer}
  #akv-panel .akv-boleh{border-color:#16a34a;background:#f0fdf4}
  #akv-panel .akv-belum{border-color:#2563eb;background:#eff6ff}
  #akv-panel .akv-kejar{border-color:#ca8a04;background:#fefce8}
  #akv-panel .akv-tidak{border-color:#dc2626;background:#fef2f2}
  #akv-panel .akv-tunda{border-color:#ea580c;background:#fff7ed}
  #akv-panel .akv-cek{border-color:#94a3b8;background:#f8fafc}
  #akv-panel .akv-selesai{border-color:#059669;background:#ecfdf5}
  #akv-panel .akv-na{border-color:#cbd5e1;background:#fff;opacity:.75}
  #akv-panel .akv-plan{width:100%;border-collapse:collapse;font-size:12px}
  #akv-panel .akv-plan td,#akv-panel .akv-plan th{border:1px solid #e2e8f0;padding:3px 5px;text-align:left;vertical-align:top}
  #akv-panel ol,#akv-panel section>ul{margin:0 0 0 18px;padding:0}
  `;

  // ---- STATUS GIZI ANAK: disalin apa adanya dari gizi/gizi-who-data.js, gizi/gizi-rules.js & gizi/gizi-engine.js (build) ----
// ============================================================================
// AUTO KLINIK — DATA TABEL WHO (LMS). DIBUAT OTOMATIS, JANGAN DIUBAH TANGAN.
// Sumber: WHO Child Growth Standards 2006 (0–5 tahun) dari paket R resmi WHO "anthro" 1.1.0
// (growthstandards_weianthro/lenanthro/bmianthro/wflanthro/wfhanthro) dan WHO Growth
// Reference 2007 (5–19 tahun) dari paket R resmi WHO "anthroplus" 1.1.0
// (wfa/hfa/bfa_growth_standards), diunduh dari CRAN 2026-11-30.
// Kunci: L = laki-laki, P = perempuan. start/step = umur (hari untuk *06, bulan untuk *07)
// atau panjang/tinggi badan (cm, wfl/wfh). l,m,s = parameter LMS per baris.
// ============================================================================
const GIZI_WHO_DATA = {"wfa06":{"L":{"start":0.0,"step":1.0,"n":1827,"l":"0.3487,0.3127,0.3029,0.2959,0.2903,0.2855,0.2813,0.2776,0.2742,0.2711,0.2681,0.2654,0.2628,0.2604,0.2581,0.2558,0.2537,0.2517,0.2497,0.2478,0.246,0.2442,0.2425,0.2408,0.2392,0.2376,0.2361,0.2346,0.2331,0.2317,0.2303,0.229,0.2276,0.2263,0.225,0.2237,0.2225,0.2213,0.2201,0.2189,0.2178,0.2166,0.2155,0.2144,0.2133,0.2122,0.2112,0.2101,0.2091,0.2081,0.2071,0.2061,0.2052,0.2042,0.2032,0.2023,0.2014,0.2005,0.1996,0.1987,0.1978,0.1969,0.196,0.1952,0.1943,0.1935,0.1926,0.1918,0.191,0.1902,0.1894,0.1886,0.1878,0.187,0.1863,0.1855,0.1847,0.184,0.1832,0.1825,0.1818,0.181,0.1803,0.1796,0.1789,0.1782,0.1775,0.1768,0.1761,0.1754,0.1747,0.174,0.1734,0.1727,0.172,0.1714,0.1707,0.1701,0.1694,0.1688,0.1682,0.1675,0.1669,0.1663,0.1657,0.1651,0.1644,0.1638,0.1632,0.1626,0.162,0.1614,0.1609,0.1603,0.1597,0.1591,0.1585,0.158,0.1574,0.1568,0.1563,0.1557,0.1551,0.1546,0.154,0.1535,0.1529,0.1524,0.1519,0.1513,0.1508,0.1502,0.1497,0.1492,0.1487,0.1481,0.1476,0.1471,0.1466,0.1461,0.1456,0.1451,0.1446,0.1441,0.1436,0.1431,0.1426,0.1421,0.1416,0.1411,0.1406,0.1401,0.1396,0.1391,0.1387,0.1382,0.1377,0.1372,0.1368,0.1363,0.1358,0.1354,0.1349,0.1344,0.134,0.1335,0.1331,0.1326,0.1322,0.1317,0.1313,0.1308,0.1304,0.1299,0.1295,0.129,0.1286,0.1282,0.1277,0.1273,0.1269,0.1264,0.126,0.1256,0.1251,0.1247,0.1243,0.1239,0.1235,0.123,0.1226,0.1222,0.1218,0.1214,0.121,0.1206,0.1201,0.1197,0.1193,0.1189,0.1185,0.1181,0.1177,0.1173,0.1169,0.1165,0.1161,0.1157,0.1153,0.1149,0.1145,0.1142,0.1138,0.1134,0.113,0.1126,0.1122,0.1118,0.1115,0.1111,0.1107,0.1103,0.1099,0.1096,0.1092,0.1088,0.1084,0.1081,0.1077,0.1073,0.107,0.1066,0.1062,0.1059,0.1055,0.1051,0.1048,0.1044,0.104,0.1037,0.1033,0.103,0.1026,0.1023,0.1019,0.1015,0.1012,0.1008,0.1005,0.1001,0.0998,0.0994,0.0991,0.0987,0.0984,0.0981,0.0977,0.0974,0.097,0.0967,0.0963,0.096,0.0957,0.0953,0.095,0.0947,0.0943,0.094,0.0937,0.0933,0.093,0.0927,0.0923,0.092,0.0917,0.0913,0.091,0.0907,0.0904,0.09,0.0897,0.0894,0.0891,0.0887,0.0884,0.0881,0.0878,0.0875,0.0871,0.0868,0.0865,0.0862,0.0859,0.0856,0.0852,0.0849,0.0846,0.0843,0.084,0.0837,0.0834,0.0831,0.0827,0.0824,0.0821,0.0818,0.0815,0.0812,0.0809,0.0806,0.0803,0.08,0.0797,0.0794,0.0791,0.0788,0.0785,0.0782,0.0779,0.0776,0.0773,0.077,0.0767,0.0764,0.0761,0.0758,0.0755,0.0752,0.0749,0.0746,0.0744,0.0741,0.0738,0.0735,0.0732,0.0729,0.0726,0.0723,0.072,0.0718,0.0715,0.0712,0.0709,0.0706,0.0703,0.0701,0.0698,0.0695,0.0692,0.0689,0.0686,0.0684,0.0681,0.0678,0.0675,0.0672,0.067,0.0667,0.0664,0.0661,0.0659,0.0656,0.0653,0.065,0.0648,0.0645,0.0642,0.064,0.0637,0.0634,0.0631,0.0629,0.0626,0.0623,0.0621,0.0618,0.0615,0.0613,0.061,0.0607,0.0605,0.0602,0.0599,0.0597,0.0594,0.0591,0.0589,0.0586,0.0583,0.0581,0.0578,0.0576,0.0573,0.057,0.0568,0.0565,0.0563,0.056,0.0557,0.0555,0.0552,0.055,0.0547,0.0545,0.0542,0.054,0.0537,0.0534,0.0532,0.0529,0.0527,0.0524,0.0522,0.0519,0.0517,0.0514,0.0512,0.0509,0.0507,0.0504,0.0502,0.0499,0.0497,0.0494,0.0492,0.0489,0.0487,0.0484,0.0482,0.0479,0.0477,0.0475,0.0472,0.047,0.0467,0.0465,0.0462,0.046,0.0458,0.0455,0.0453,0.045,0.0448,0.0445,0.0443,0.0441,0.0438,0.0436,0.0433,0.0431,0.0429,0.0426,0.0424,0.0422,0.0419,0.0417,0.0414,0.0412,0.041,0.0407,0.0405,0.0403,0.04,0.0398,0.0396,0.0393,0.0391,0.0389,0.0386,0.0384,0.0382,0.0379,0.0377,0.0375,0.0373,0.037,0.0368,0.0366,0.0363,0.0361,0.0359,0.0357,0.0354,0.0352,0.035,0.0347,0.0345,0.0343,0.0341,0.0338,0.0336,0.0334,0.0332,0.0329,0.0327,0.0325,0.0323,0.032,0.0318,0.0316,0.0314,0.0312,0.0309,0.0307,0.0305,0.0303,0.03,0.0298,0.0296,0.0294,0.0292,0.0289,0.0287,0.0285,0.0283,0.0281,0.0279,0.0276,0.0274,0.0272,0.027,0.0268,0.0266,0.0263,0.0261,0.0259,0.0257,0.0255,0.0253,0.025,0.0248,0.0246,0.0244,0.0242,0.024,0.0238,0.0236,0.0233,0.0231,0.0229,0.0227,0.0225,0.0223,0.0221,0.0219,0.0217,0.0214,0.0212,0.021,0.0208,0.0206,0.0204,0.0202,0.02,0.0198,0.0196,0.0194,0.0192,0.0189,0.0187,0.0185,0.0183,0.0181,0.0179,0.0177,0.0175,0.0173,0.0171,0.0169,0.0167,0.0165,0.0163,0.0161,0.0159,0.0157,0.0155,0.0153,0.0151,0.0149,0.0147,0.0144,0.0142,0.014,0.0138,0.0136,0.0134,0.0132,0.013,0.0128,0.0126,0.0124,0.0122,0.012,0.0118,0.0116,0.0114,0.0112,0.0111,0.0109,0.0107,0.0105,0.0103,0.0101,0.0099,0.0097,0.0095,0.0093,0.0091,0.0089,0.0087,0.0085,0.0083,0.0081,0.0079,0.0077,0.0075,0.0073,0.0071,0.0069,0.0067,0.0066,0.0064,0.0062,0.006,0.0058,0.0056,0.0054,0.0052,0.005,0.0048,0.0046,0.0044,0.0043,0.0041,0.0039,0.0037,0.0035,0.0033,0.0031,0.0029,0.0027,0.0025,0.0024,0.0022,0.002,0.0018,0.0016,0.0014,0.0012,0.001,0.0008,0.0007,0.0005,0.0003,0.0001,-0.0001,-0.0003,-0.0005,-0.0006,-0.0008,-0.001,-0.0012,-0.0014,-0.0016,-0.0018,-0.0019,-0.0021,-0.0023,-0.0025,-0.0027,-0.0029,-0.003,-0.0032,-0.0034,-0.0036,-0.0038,-0.004,-0.0041,-0.0043,-0.0045,-0.0047,-0.0049,-0.0051,-0.0052,-0.0054,-0.0056,-0.0058,-0.006,-0.0061,-0.0063,-0.0065,-0.0067,-0.0069,-0.007,-0.0072,-0.0074,-0.0076,-0.0078,-0.0079,-0.0081,-0.0083,-0.0085,-0.0087,-0.0088,-0.009,-0.0092,-0.0094,-0.0095,-0.0097,-0.0099,-0.0101,-0.0102,-0.0104,-0.0106,-0.0108,-0.011,-0.0111,-0.0113,-0.0115,-0.0117,-0.0118,-0.012,-0.0122,-0.0124,-0.0125,-0.0127,-0.0129,-0.0131,-0.0132,-0.0134,-0.0136,-0.0137,-0.0139,-0.0141,-0.0143,-0.0144,-0.0146,-0.0148,-0.015,-0.0151,-0.0153,-0.0155,-0.0156,-0.0158,-0.016,-0.0162,-0.0163,-0.0165,-0.0167,-0.0168,-0.017,-0.0172,-0.0174,-0.0175,-0.0177,-0.0179,-0.018,-0.0182,-0.0184,-0.0185,-0.0187,-0.0189,-0.0191,-0.0192,-0.0194,-0.0196,-0.0197,-0.0199,-0.0201,-0.0202,-0.0204,-0.0206,-0.0207,-0.0209,-0.0211,-0.0212,-0.0214,-0.0216,-0.0217,-0.0219,-0.0221,-0.0222,-0.0224,-0.0226,-0.0227,-0.0229,-0.0231,-0.0232,-0.0234,-0.0236,-0.0237,-0.0239,-0.0241,-0.0242,-0.0244,-0.0246,-0.0247,-0.0249,-0.025,-0.0252,-0.0254,-0.0255,-0.0257,-0.0259,-0.026,-0.0262,-0.0264,-0.0265,-0.0267,-0.0268,-0.027,-0.0272,-0.0273,-0.0275,-0.0277,-0.0278,-0.028,-0.0281,-0.0283,-0.0285,-0.0286,-0.0288,-0.0289,-0.0291,-0.0293,-0.0294,-0.0296,-0.0297,-0.0299,-0.0301,-0.0302,-0.0304,-0.0305,-0.0307,-0.0309,-0.031,-0.0312,-0.0313,-0.0315,-0.0317,-0.0318,-0.032,-0.0321,-0.0323,-0.0324,-0.0326,-0.0328,-0.0329,-0.0331,-0.0332,-0.0334,-0.0336,-0.0337,-0.0339,-0.034,-0.0342,-0.0343,-0.0345,-0.0346,-0.0348,-0.035,-0.0351,-0.0353,-0.0354,-0.0356,-0.0357,-0.0359,-0.0361,-0.0362,-0.0364,-0.0365,-0.0367,-0.0368,-0.037,-0.0371,-0.0373,-0.0374,-0.0376,-0.0378,-0.0379,-0.0381,-0.0382,-0.0384,-0.0385,-0.0387,-0.0388,-0.039,-0.0391,-0.0393,-0.0394,-0.0396,-0.0397,-0.0399,-0.0401,-0.0402,-0.0404,-0.0405,-0.0407,-0.0408,-0.041,-0.0411,-0.0413,-0.0414,-0.0416,-0.0417,-0.0419,-0.042,-0.0422,-0.0423,-0.0425,-0.0426,-0.0428,-0.0429,-0.0431,-0.0432,-0.0434,-0.0435,-0.0437,-0.0438,-0.044,-0.0441,-0.0443,-0.0444,-0.0446,-0.0447,-0.0449,-0.045,-0.0452,-0.0453,-0.0455,-0.0456,-0.0458,-0.0459,-0.0461,-0.0462,-0.0464,-0.0465,-0.0466,-0.0468,-0.0469,-0.0471,-0.0472,-0.0474,-0.0475,-0.0477,-0.0478,-0.048,-0.0481,-0.0483,-0.0484,-0.0486,-0.0487,-0.0489,-0.049,-0.0491,-0.0493,-0.0494,-0.0496,-0.0497,-0.0499,-0.05,-0.0502,-0.0503,-0.0505,-0.0506,-0.0507,-0.0509,-0.051,-0.0512,-0.0513,-0.0515,-0.0516,-0.0518,-0.0519,-0.052,-0.0522,-0.0523,-0.0525,-0.0526,-0.0528,-0.0529,-0.053,-0.0532,-0.0533,-0.0535,-0.0536,-0.0538,-0.0539,-0.054,-0.0542,-0.0543,-0.0545,-0.0546,-0.0548,-0.0549,-0.055,-0.0552,-0.0553,-0.0555,-0.0556,-0.0558,-0.0559,-0.056,-0.0562,-0.0563,-0.0565,-0.0566,-0.0567,-0.0569,-0.057,-0.0572,-0.0573,-0.0574,-0.0576,-0.0577,-0.0579,-0.058,-0.0581,-0.0583,-0.0584,-0.0586,-0.0587,-0.0588,-0.059,-0.0591,-0.0593,-0.0594,-0.0595,-0.0597,-0.0598,-0.06,-0.0601,-0.0602,-0.0604,-0.0605,-0.0607,-0.0608,-0.0609,-0.0611,-0.0612,-0.0613,-0.0615,-0.0616,-0.0618,-0.0619,-0.062,-0.0622,-0.0623,-0.0624,-0.0626,-0.0627,-0.0629,-0.063,-0.0631,-0.0633,-0.0634,-0.0635,-0.0637,-0.0638,-0.0639,-0.0641,-0.0642,-0.0644,-0.0645,-0.0646,-0.0648,-0.0649,-0.065,-0.0652,-0.0653,-0.0654,-0.0656,-0.0657,-0.0658,-0.066,-0.0661,-0.0663,-0.0664,-0.0665,-0.0667,-0.0668,-0.0669,-0.0671,-0.0672,-0.0673,-0.0675,-0.0676,-0.0677,-0.0679,-0.068,-0.0681,-0.0683,-0.0684,-0.0685,-0.0687,-0.0688,-0.0689,-0.0691,-0.0692,-0.0693,-0.0695,-0.0696,-0.0697,-0.0699,-0.07,-0.0701,-0.0703,-0.0704,-0.0705,-0.0707,-0.0708,-0.0709,-0.0711,-0.0712,-0.0713,-0.0715,-0.0716,-0.0717,-0.0718,-0.072,-0.0721,-0.0722,-0.0724,-0.0725,-0.0726,-0.0728,-0.0729,-0.073,-0.0732,-0.0733,-0.0734,-0.0736,-0.0737,-0.0738,-0.0739,-0.0741,-0.0742,-0.0743,-0.0745,-0.0746,-0.0747,-0.0749,-0.075,-0.0751,-0.0752,-0.0754,-0.0755,-0.0756,-0.0758,-0.0759,-0.076,-0.0762,-0.0763,-0.0764,-0.0765,-0.0767,-0.0768,-0.0769,-0.0771,-0.0772,-0.0773,-0.0774,-0.0776,-0.0777,-0.0778,-0.078,-0.0781,-0.0782,-0.0783,-0.0785,-0.0786,-0.0787,-0.0788,-0.079,-0.0791,-0.0792,-0.0794,-0.0795,-0.0796,-0.0797,-0.0799,-0.08,-0.0801,-0.0802,-0.0804,-0.0805,-0.0806,-0.0808,-0.0809,-0.081,-0.0811,-0.0813,-0.0814,-0.0815,-0.0816,-0.0818,-0.0819,-0.082,-0.0821,-0.0823,-0.0824,-0.0825,-0.0826,-0.0828,-0.0829,-0.083,-0.0831,-0.0833,-0.0834,-0.0835,-0.0836,-0.0838,-0.0839,-0.084,-0.0841,-0.0843,-0.0844,-0.0845,-0.0846,-0.0848,-0.0849,-0.085,-0.0851,-0.0853,-0.0854,-0.0855,-0.0856,-0.0858,-0.0859,-0.086,-0.0861,-0.0863,-0.0864,-0.0865,-0.0866,-0.0868,-0.0869,-0.087,-0.0871,-0.0872,-0.0874,-0.0875,-0.0876,-0.0877,-0.0879,-0.088,-0.0881,-0.0882,-0.0883,-0.0885,-0.0886,-0.0887,-0.0888,-0.089,-0.0891,-0.0892,-0.0893,-0.0894,-0.0896,-0.0897,-0.0898,-0.0899,-0.0901,-0.0902,-0.0903,-0.0904,-0.0905,-0.0907,-0.0908,-0.0909,-0.091,-0.0912,-0.0913,-0.0914,-0.0915,-0.0916,-0.0918,-0.0919,-0.092,-0.0921,-0.0922,-0.0924,-0.0925,-0.0926,-0.0927,-0.0928,-0.093,-0.0931,-0.0932,-0.0933,-0.0934,-0.0936,-0.0937,-0.0938,-0.0939,-0.094,-0.0942,-0.0943,-0.0944,-0.0945,-0.0946,-0.0948,-0.0949,-0.095,-0.0951,-0.0952,-0.0954,-0.0955,-0.0956,-0.0957,-0.0958,-0.0959,-0.0961,-0.0962,-0.0963,-0.0964,-0.0965,-0.0967,-0.0968,-0.0969,-0.097,-0.0971,-0.0972,-0.0974,-0.0975,-0.0976,-0.0977,-0.0978,-0.098,-0.0981,-0.0982,-0.0983,-0.0984,-0.0985,-0.0987,-0.0988,-0.0989,-0.099,-0.0991,-0.0992,-0.0994,-0.0995,-0.0996,-0.0997,-0.0998,-0.0999,-0.1001,-0.1002,-0.1003,-0.1004,-0.1005,-0.1006,-0.1008,-0.1009,-0.101,-0.1011,-0.1012,-0.1013,-0.1015,-0.1016,-0.1017,-0.1018,-0.1019,-0.102,-0.1022,-0.1023,-0.1024,-0.1025,-0.1026,-0.1027,-0.1028,-0.103,-0.1031,-0.1032,-0.1033,-0.1034,-0.1035,-0.1037,-0.1038,-0.1039,-0.104,-0.1041,-0.1042,-0.1043,-0.1045,-0.1046,-0.1047,-0.1048,-0.1049,-0.105,-0.1051,-0.1053,-0.1054,-0.1055,-0.1056,-0.1057,-0.1058,-0.1059,-0.1061,-0.1062,-0.1063,-0.1064,-0.1065,-0.1066,-0.1067,-0.1068,-0.107,-0.1071,-0.1072,-0.1073,-0.1074,-0.1075,-0.1076,-0.1078,-0.1079,-0.108,-0.1081,-0.1082,-0.1083,-0.1084,-0.1085,-0.1087,-0.1088,-0.1089,-0.109,-0.1091,-0.1092,-0.1093,-0.1094,-0.1096,-0.1097,-0.1098,-0.1099,-0.11,-0.1101,-0.1102,-0.1103,-0.1105,-0.1106,-0.1107,-0.1108,-0.1109,-0.111,-0.1111,-0.1112,-0.1113,-0.1115,-0.1116,-0.1117,-0.1118,-0.1119,-0.112,-0.1121,-0.1122,-0.1123,-0.1125,-0.1126,-0.1127,-0.1128,-0.1129,-0.113,-0.1131,-0.1132,-0.1133,-0.1134,-0.1136,-0.1137,-0.1138,-0.1139,-0.114,-0.1141,-0.1142,-0.1143,-0.1144,-0.1146,-0.1147,-0.1148,-0.1149,-0.115,-0.1151,-0.1152,-0.1153,-0.1154,-0.1155,-0.1156,-0.1158,-0.1159,-0.116,-0.1161,-0.1162,-0.1163,-0.1164,-0.1165,-0.1166,-0.1167,-0.1168,-0.117,-0.1171,-0.1172,-0.1173,-0.1174,-0.1175,-0.1176,-0.1177,-0.1178,-0.1179,-0.118,-0.1182,-0.1183,-0.1184,-0.1185,-0.1186,-0.1187,-0.1188,-0.1189,-0.119,-0.1191,-0.1192,-0.1193,-0.1195,-0.1196,-0.1197,-0.1198,-0.1199,-0.12,-0.1201,-0.1202,-0.1203,-0.1204,-0.1205,-0.1206,-0.1207,-0.1208,-0.121,-0.1211,-0.1212,-0.1213,-0.1214,-0.1215,-0.1216,-0.1217,-0.1218,-0.1219,-0.122,-0.1221,-0.1222,-0.1223,-0.1225,-0.1226,-0.1227,-0.1228,-0.1229,-0.123,-0.1231,-0.1232,-0.1233,-0.1234,-0.1235,-0.1236,-0.1237,-0.1238,-0.1239,-0.124,-0.1242,-0.1243,-0.1244,-0.1245,-0.1246,-0.1247,-0.1248,-0.1249,-0.125,-0.1251,-0.1252,-0.1253,-0.1254,-0.1255,-0.1256,-0.1257,-0.1258,-0.1259,-0.126,-0.1262,-0.1263,-0.1264,-0.1265,-0.1266,-0.1267,-0.1268,-0.1269,-0.127,-0.1271,-0.1272,-0.1273,-0.1274,-0.1275,-0.1276,-0.1277,-0.1278,-0.1279,-0.128,-0.1281,-0.1282,-0.1283,-0.1285,-0.1286,-0.1287,-0.1288,-0.1289,-0.129,-0.1291,-0.1292,-0.1293,-0.1294,-0.1295,-0.1296,-0.1297,-0.1298,-0.1299,-0.13,-0.1301,-0.1302,-0.1303,-0.1304,-0.1305,-0.1306,-0.1307,-0.1308,-0.1309,-0.131,-0.1311,-0.1312,-0.1314,-0.1315,-0.1316,-0.1317,-0.1318,-0.1319,-0.132,-0.1321,-0.1322,-0.1323,-0.1324,-0.1325,-0.1326,-0.1327,-0.1328,-0.1329,-0.133,-0.1331,-0.1332,-0.1333,-0.1334,-0.1335,-0.1336,-0.1337,-0.1338,-0.1339,-0.134,-0.1341,-0.1342,-0.1343,-0.1344,-0.1345,-0.1346,-0.1347,-0.1348,-0.1349,-0.135,-0.1351,-0.1352,-0.1353,-0.1354,-0.1355,-0.1356,-0.1357,-0.1358,-0.1359,-0.136,-0.1361,-0.1362,-0.1363,-0.1364,-0.1365,-0.1366,-0.1367,-0.1368,-0.1369,-0.137,-0.1371,-0.1373,-0.1374,-0.1375,-0.1376,-0.1377,-0.1378,-0.1379,-0.138,-0.1381,-0.1382,-0.1383,-0.1384,-0.1385,-0.1386,-0.1387,-0.1388,-0.1389,-0.139,-0.1391,-0.1392,-0.1393,-0.1394,-0.1395,-0.1396,-0.1397,-0.1398,-0.1399,-0.14,-0.1401,-0.1402,-0.1403,-0.1404,-0.1404,-0.1405,-0.1406,-0.1407,-0.1408,-0.1409,-0.141,-0.1411,-0.1412,-0.1413,-0.1414,-0.1415,-0.1416,-0.1417,-0.1418,-0.1419,-0.142,-0.1421,-0.1422,-0.1423,-0.1424,-0.1425,-0.1426,-0.1427,-0.1428,-0.1429,-0.143,-0.1431,-0.1432,-0.1433,-0.1434,-0.1435,-0.1436,-0.1437,-0.1438,-0.1439,-0.144,-0.1441,-0.1442,-0.1443,-0.1444,-0.1445,-0.1446,-0.1447,-0.1448,-0.1449,-0.145,-0.1451,-0.1452,-0.1453,-0.1454,-0.1455,-0.1456,-0.1457,-0.1458,-0.1459,-0.146,-0.1461,-0.1462,-0.1462,-0.1463,-0.1464,-0.1465,-0.1466,-0.1467,-0.1468,-0.1469,-0.147,-0.1471,-0.1472,-0.1473,-0.1474,-0.1475,-0.1476,-0.1477,-0.1478,-0.1479,-0.148,-0.1481,-0.1482,-0.1483,-0.1484,-0.1485,-0.1486,-0.1487,-0.1488,-0.1489,-0.149,-0.1491,-0.1491,-0.1492,-0.1493,-0.1494,-0.1495,-0.1496,-0.1497,-0.1498,-0.1499,-0.15,-0.1501,-0.1502,-0.1503,-0.1504,-0.1505,-0.1506","m":"3.3464,3.3174,3.337,3.3627,3.3915,3.4223,3.4545,3.4879,3.5222,3.5576,3.5941,3.6319,3.671,3.7113,3.7529,3.7956,3.8389,3.8828,3.927,3.9714,4.0158,4.0603,4.1046,4.1489,4.193,4.2369,4.2806,4.324,4.3671,4.41,4.4525,4.4946,4.5363,4.5776,4.6185,4.659,4.699,4.7386,4.7778,4.8166,4.8549,4.8928,4.9303,4.9674,5.0041,5.0404,5.0763,5.1118,5.1469,5.1817,5.2161,5.2501,5.2837,5.3171,5.35,5.3826,5.4149,5.4468,5.4784,5.5097,5.5407,5.5714,5.6018,5.6319,5.6617,5.6912,5.7205,5.7494,5.7781,5.8065,5.8346,5.8625,5.8901,5.9174,5.9445,5.9713,5.9979,6.0242,6.0503,6.0762,6.1018,6.1272,6.1523,6.1772,6.2019,6.2264,6.2507,6.2748,6.2986,6.3223,6.3457,6.369,6.3921,6.4149,6.4376,6.4601,6.4824,6.5046,6.5265,6.5483,6.5699,6.5914,6.6126,6.6338,6.6547,6.6755,6.6962,6.7166,6.737,6.7572,6.7772,6.7971,6.8168,6.8365,6.8559,6.8753,6.8945,6.9135,6.9325,6.9513,6.9699,6.9885,7.0069,7.0252,7.0434,7.0615,7.0794,7.0972,7.1149,7.1325,7.15,7.1674,7.1846,7.2018,7.2188,7.2357,7.2525,7.2692,7.2858,7.3023,7.3187,7.335,7.3512,7.3673,7.3833,7.3992,7.415,7.4307,7.4463,7.4618,7.4772,7.4925,7.5077,7.5228,7.5379,7.5528,7.5677,7.5824,7.5971,7.6117,7.6262,7.6406,7.655,7.6692,7.6834,7.6975,7.7115,7.7255,7.7394,7.7532,7.7669,7.7805,7.7941,7.8076,7.821,7.8344,7.8477,7.8609,7.8741,7.8871,7.9002,7.9131,7.926,7.9389,7.9516,7.9643,7.977,7.9895,8.0021,8.0145,8.0269,8.0392,8.0515,8.0637,8.0759,8.0879,8.1,8.112,8.1239,8.1357,8.1475,8.1593,8.171,8.1826,8.1942,8.2058,8.2173,8.2287,8.2401,8.2514,8.2627,8.2739,8.2851,8.2963,8.3074,8.3184,8.3294,8.3404,8.3513,8.3621,8.3729,8.3837,8.3944,8.4051,8.4157,8.4263,8.4369,8.4474,8.4578,8.4683,8.4787,8.489,8.4993,8.5096,8.5198,8.53,8.5401,8.5502,8.5603,8.5704,8.5804,8.5903,8.6003,8.6102,8.62,8.6299,8.6397,8.6494,8.6592,8.6689,8.6785,8.6882,8.6978,8.7073,8.7169,8.7264,8.7359,8.7453,8.7548,8.7642,8.7735,8.7829,8.7922,8.8015,8.8107,8.82,8.8292,8.8384,8.8475,8.8567,8.8658,8.8748,8.8839,8.8929,8.9019,8.9109,8.9199,8.9288,8.9377,8.9466,8.9555,8.9643,8.9731,8.9819,8.9907,8.9995,9.0082,9.0169,9.0256,9.0342,9.0429,9.0515,9.0601,9.0687,9.0772,9.0858,9.0943,9.1028,9.1113,9.1198,9.1282,9.1366,9.145,9.1534,9.1618,9.1701,9.1785,9.1868,9.1951,9.2034,9.2117,9.2199,9.2282,9.2364,9.2446,9.2528,9.261,9.2691,9.2773,9.2854,9.2935,9.3016,9.3097,9.3178,9.3258,9.3339,9.3419,9.3499,9.3579,9.3659,9.3739,9.3819,9.3898,9.3978,9.4057,9.4136,9.4215,9.4294,9.4373,9.4452,9.453,9.4609,9.4687,9.4765,9.4844,9.4922,9.4999,9.5077,9.5155,9.5232,9.531,9.5387,9.5464,9.5542,9.5619,9.5696,9.5772,9.5849,9.5926,9.6002,9.6079,9.6155,9.6231,9.6308,9.6384,9.646,9.6535,9.6611,9.6687,9.6763,9.6838,9.6914,9.6989,9.7064,9.7139,9.7214,9.7289,9.7364,9.7439,9.7514,9.7588,9.7663,9.7738,9.7812,9.7886,9.796,9.8035,9.8109,9.8183,9.8257,9.833,9.8404,9.8478,9.8551,9.8625,9.8699,9.8772,9.8845,9.8918,9.8992,9.9065,9.9138,9.9211,9.9284,9.9357,9.9429,9.9502,9.9575,9.9647,9.972,9.9792,9.9865,9.9937,10.0009,10.0082,10.0154,10.0226,10.0298,10.037,10.0442,10.0514,10.0586,10.0657,10.0729,10.0801,10.0872,10.0944,10.1015,10.1087,10.1158,10.123,10.1301,10.1372,10.1443,10.1515,10.1586,10.1657,10.1728,10.1799,10.187,10.1941,10.2011,10.2082,10.2153,10.2224,10.2294,10.2365,10.2435,10.2506,10.2576,10.2647,10.2717,10.2788,10.2858,10.2928,10.2998,10.3069,10.3139,10.3209,10.3279,10.3349,10.3419,10.3489,10.3559,10.3629,10.3699,10.3769,10.3839,10.3908,10.3978,10.4048,10.4118,10.4187,10.4257,10.4326,10.4396,10.4465,10.4535,10.4604,10.4674,10.4743,10.4813,10.4882,10.4951,10.502,10.509,10.5159,10.5228,10.5297,10.5366,10.5435,10.5505,10.5574,10.5643,10.5712,10.578,10.5849,10.5918,10.5987,10.6056,10.6125,10.6193,10.6262,10.6331,10.6399,10.6468,10.6537,10.6605,10.6674,10.6742,10.6811,10.6879,10.6948,10.7016,10.7084,10.7153,10.7221,10.7289,10.7357,10.7426,10.7494,10.7562,10.763,10.7698,10.7766,10.7835,10.7903,10.7971,10.8039,10.8107,10.8174,10.8242,10.831,10.8378,10.8446,10.8514,10.8582,10.8649,10.8717,10.8785,10.8852,10.892,10.8988,10.9055,10.9123,10.9191,10.9258,10.9326,10.9393,10.9461,10.9528,10.9596,10.9663,10.973,10.9798,10.9865,10.9932,11,11.0067,11.0134,11.0202,11.0269,11.0336,11.0403,11.047,11.0537,11.0605,11.0672,11.0739,11.0806,11.0873,11.094,11.1007,11.1074,11.1141,11.1208,11.1275,11.1342,11.1409,11.1476,11.1543,11.161,11.1676,11.1743,11.181,11.1877,11.1944,11.2011,11.2077,11.2144,11.2211,11.2278,11.2345,11.2411,11.2478,11.2545,11.2612,11.2678,11.2745,11.2812,11.2878,11.2945,11.3012,11.3078,11.3145,11.3212,11.3278,11.3345,11.3412,11.3478,11.3545,11.3612,11.3678,11.3745,11.3811,11.3878,11.3945,11.4011,11.4078,11.4144,11.4211,11.4277,11.4344,11.441,11.4477,11.4543,11.461,11.4676,11.4743,11.4809,11.4876,11.4942,11.5009,11.5075,11.5142,11.5208,11.5274,11.5341,11.5407,11.5474,11.554,11.5606,11.5673,11.5739,11.5806,11.5872,11.5938,11.6005,11.6071,11.6137,11.6204,11.627,11.6336,11.6403,11.6469,11.6535,11.6601,11.6668,11.6734,11.68,11.6866,11.6933,11.6999,11.7065,11.7131,11.7198,11.7264,11.733,11.7396,11.7462,11.7528,11.7595,11.7661,11.7727,11.7793,11.7859,11.7925,11.7991,11.8057,11.8124,11.819,11.8256,11.8322,11.8388,11.8454,11.852,11.8586,11.8652,11.8718,11.8784,11.885,11.8916,11.8982,11.9048,11.9114,11.918,11.9246,11.9312,11.9378,11.9444,11.951,11.9576,11.9642,11.9707,11.9773,11.9839,11.9905,11.9971,12.0037,12.0103,12.0168,12.0234,12.03,12.0366,12.0431,12.0497,12.0563,12.0629,12.0694,12.076,12.0826,12.0891,12.0957,12.1023,12.1088,12.1154,12.122,12.1285,12.1351,12.1416,12.1482,12.1548,12.1613,12.1679,12.1744,12.181,12.1875,12.1941,12.2006,12.2072,12.2137,12.2202,12.2268,12.2333,12.2398,12.2464,12.2529,12.2594,12.266,12.2725,12.279,12.2855,12.292,12.2986,12.3051,12.3116,12.3181,12.3246,12.3311,12.3376,12.3441,12.3506,12.3571,12.3636,12.3701,12.3766,12.383,12.3895,12.396,12.4025,12.409,12.4154,12.4219,12.4284,12.4348,12.4413,12.4477,12.4542,12.4606,12.4671,12.4735,12.48,12.4864,12.4929,12.4993,12.5057,12.5121,12.5186,12.525,12.5314,12.5378,12.5442,12.5506,12.557,12.5634,12.5698,12.5762,12.5826,12.589,12.5954,12.6018,12.6082,12.6145,12.6209,12.6273,12.6336,12.64,12.6464,12.6527,12.6591,12.6654,12.6718,12.6781,12.6844,12.6908,12.6971,12.7034,12.7098,12.7161,12.7224,12.7287,12.735,12.7413,12.7476,12.7539,12.7602,12.7665,12.7728,12.7791,12.7854,12.7916,12.7979,12.8042,12.8104,12.8167,12.823,12.8292,12.8355,12.8417,12.848,12.8542,12.8604,12.8667,12.8729,12.8791,12.8853,12.8915,12.8978,12.904,12.9102,12.9164,12.9226,12.9288,12.935,12.9411,12.9473,12.9535,12.9597,12.9658,12.972,12.9782,12.9843,12.9905,12.9966,13.0028,13.0089,13.0151,13.0212,13.0273,13.0334,13.0396,13.0457,13.0518,13.0579,13.064,13.0701,13.0762,13.0823,13.0884,13.0945,13.1006,13.1067,13.1127,13.1188,13.1249,13.131,13.137,13.1431,13.1491,13.1552,13.1612,13.1673,13.1733,13.1793,13.1854,13.1914,13.1974,13.2034,13.2095,13.2155,13.2215,13.2275,13.2335,13.2395,13.2455,13.2515,13.2575,13.2634,13.2694,13.2754,13.2814,13.2873,13.2933,13.2993,13.3052,13.3112,13.3171,13.3231,13.329,13.335,13.3409,13.3468,13.3528,13.3587,13.3646,13.3705,13.3765,13.3824,13.3883,13.3942,13.4001,13.406,13.4119,13.4178,13.4237,13.4296,13.4354,13.4413,13.4472,13.4531,13.4589,13.4648,13.4707,13.4765,13.4824,13.4883,13.4941,13.5,13.5058,13.5116,13.5175,13.5233,13.5291,13.535,13.5408,13.5466,13.5524,13.5583,13.5641,13.5699,13.5757,13.5815,13.5873,13.5931,13.5989,13.6047,13.6105,13.6163,13.622,13.6278,13.6336,13.6394,13.6452,13.6509,13.6567,13.6625,13.6682,13.674,13.6797,13.6855,13.6912,13.697,13.7027,13.7085,13.7142,13.7199,13.7257,13.7314,13.7371,13.7429,13.7486,13.7543,13.76,13.7657,13.7715,13.7772,13.7829,13.7886,13.7943,13.8,13.8057,13.8114,13.8171,13.8228,13.8285,13.8341,13.8398,13.8455,13.8512,13.8569,13.8625,13.8682,13.8739,13.8796,13.8852,13.8909,13.8966,13.9022,13.9079,13.9135,13.9192,13.9248,13.9305,13.9361,13.9418,13.9474,13.9531,13.9587,13.9644,13.97,13.9756,13.9813,13.9869,13.9925,13.9982,14.0038,14.0094,14.015,14.0207,14.0263,14.0319,14.0375,14.0431,14.0488,14.0544,14.06,14.0656,14.0712,14.0768,14.0824,14.088,14.0936,14.0992,14.1048,14.1104,14.116,14.1216,14.1272,14.1328,14.1384,14.144,14.1495,14.1551,14.1607,14.1663,14.1719,14.1775,14.183,14.1886,14.1942,14.1998,14.2053,14.2109,14.2165,14.2221,14.2276,14.2332,14.2388,14.2443,14.2499,14.2554,14.261,14.2666,14.2721,14.2777,14.2832,14.2888,14.2944,14.2999,14.3055,14.311,14.3166,14.3221,14.3277,14.3332,14.3387,14.3443,14.3498,14.3554,14.3609,14.3665,14.372,14.3775,14.3831,14.3886,14.3942,14.3997,14.4052,14.4108,14.4163,14.4218,14.4274,14.4329,14.4384,14.4439,14.4495,14.455,14.4605,14.4661,14.4716,14.4771,14.4826,14.4881,14.4937,14.4992,14.5047,14.5102,14.5158,14.5213,14.5268,14.5323,14.5378,14.5433,14.5489,14.5544,14.5599,14.5654,14.5709,14.5764,14.5819,14.5875,14.593,14.5985,14.604,14.6095,14.615,14.6205,14.626,14.6315,14.6371,14.6426,14.6481,14.6536,14.6591,14.6646,14.6701,14.6756,14.6811,14.6866,14.6921,14.6976,14.7032,14.7087,14.7142,14.7197,14.7252,14.7307,14.7362,14.7417,14.7472,14.7527,14.7582,14.7637,14.7692,14.7747,14.7802,14.7857,14.7912,14.7967,14.8022,14.8077,14.8132,14.8187,14.8242,14.8297,14.8352,14.8407,14.8462,14.8517,14.8572,14.8627,14.8682,14.8737,14.8792,14.8847,14.8902,14.8957,14.9012,14.9067,14.9122,14.9177,14.9232,14.9287,14.9342,14.9397,14.9452,14.9507,14.9562,14.9617,14.9672,14.9727,14.9782,14.9837,14.9892,14.9947,15.0002,15.0057,15.0112,15.0167,15.0222,15.0277,15.0332,15.0387,15.0442,15.0497,15.0552,15.0607,15.0662,15.0717,15.0772,15.0827,15.0882,15.0937,15.0992,15.1047,15.1102,15.1157,15.1212,15.1267,15.1322,15.1377,15.1432,15.1487,15.1542,15.1596,15.1651,15.1706,15.1761,15.1816,15.1871,15.1926,15.1981,15.2036,15.2091,15.2146,15.2201,15.2256,15.2311,15.2366,15.2421,15.2476,15.2531,15.2586,15.2641,15.2696,15.2751,15.2806,15.2861,15.2916,15.2971,15.3026,15.3081,15.3135,15.319,15.3245,15.33,15.3355,15.341,15.3465,15.352,15.3575,15.363,15.3685,15.374,15.3795,15.385,15.3905,15.396,15.4015,15.407,15.4125,15.4179,15.4234,15.4289,15.4344,15.4399,15.4454,15.4509,15.4564,15.4619,15.4674,15.4729,15.4784,15.4839,15.4894,15.4948,15.5003,15.5058,15.5113,15.5168,15.5223,15.5278,15.5333,15.5388,15.5443,15.5498,15.5552,15.5607,15.5662,15.5717,15.5772,15.5827,15.5882,15.5937,15.5992,15.6047,15.6101,15.6156,15.6211,15.6266,15.6321,15.6376,15.6431,15.6486,15.654,15.6595,15.665,15.6705,15.676,15.6815,15.687,15.6924,15.6979,15.7034,15.7089,15.7144,15.7199,15.7253,15.7308,15.7363,15.7418,15.7473,15.7528,15.7582,15.7637,15.7692,15.7747,15.7802,15.7856,15.7911,15.7966,15.8021,15.8076,15.813,15.8185,15.824,15.8295,15.835,15.8404,15.8459,15.8514,15.8569,15.8623,15.8678,15.8733,15.8788,15.8842,15.8897,15.8952,15.9007,15.9061,15.9116,15.9171,15.9226,15.928,15.9335,15.939,15.9445,15.9499,15.9554,15.9609,15.9664,15.9718,15.9773,15.9828,15.9882,15.9937,15.9992,16.0047,16.0101,16.0156,16.0211,16.0265,16.032,16.0375,16.043,16.0484,16.0539,16.0594,16.0648,16.0703,16.0758,16.0812,16.0867,16.0922,16.0976,16.1031,16.1086,16.114,16.1195,16.125,16.1304,16.1359,16.1414,16.1468,16.1523,16.1578,16.1632,16.1687,16.1742,16.1796,16.1851,16.1906,16.196,16.2015,16.2069,16.2124,16.2179,16.2233,16.2288,16.2343,16.2397,16.2452,16.2506,16.2561,16.2616,16.267,16.2725,16.2779,16.2834,16.2889,16.2943,16.2998,16.3053,16.3107,16.3162,16.3216,16.3271,16.3325,16.338,16.3435,16.3489,16.3544,16.3598,16.3653,16.3708,16.3762,16.3817,16.3871,16.3926,16.3981,16.4035,16.409,16.4144,16.4199,16.4253,16.4308,16.4363,16.4417,16.4472,16.4526,16.4581,16.4635,16.469,16.4745,16.4799,16.4854,16.4908,16.4963,16.5017,16.5072,16.5126,16.5181,16.5236,16.529,16.5345,16.5399,16.5454,16.5508,16.5563,16.5618,16.5672,16.5727,16.5781,16.5836,16.589,16.5945,16.5999,16.6054,16.6109,16.6163,16.6218,16.6272,16.6327,16.6381,16.6436,16.649,16.6545,16.6599,16.6654,16.6709,16.6763,16.6818,16.6872,16.6927,16.6981,16.7036,16.709,16.7145,16.72,16.7254,16.7309,16.7363,16.7418,16.7472,16.7527,16.7581,16.7636,16.769,16.7745,16.78,16.7854,16.7909,16.7963,16.8018,16.8072,16.8127,16.8181,16.8236,16.829,16.8345,16.84,16.8454,16.8509,16.8563,16.8618,16.8672,16.8727,16.8781,16.8836,16.8891,16.8945,16.9,16.9054,16.9109,16.9163,16.9218,16.9272,16.9327,16.9382,16.9436,16.9491,16.9545,16.96,16.9654,16.9709,16.9763,16.9818,16.9873,16.9927,16.9982,17.0036,17.0091,17.0145,17.02,17.0255,17.0309,17.0364,17.0418,17.0473,17.0527,17.0582,17.0636,17.0691,17.0746,17.08,17.0855,17.0909,17.0964,17.1018,17.1073,17.1127,17.1182,17.1237,17.1291,17.1346,17.14,17.1455,17.1509,17.1564,17.1618,17.1673,17.1728,17.1782,17.1837,17.1891,17.1946,17.2,17.2055,17.2109,17.2164,17.2218,17.2273,17.2328,17.2382,17.2437,17.2491,17.2546,17.26,17.2655,17.2709,17.2764,17.2818,17.2873,17.2927,17.2982,17.3037,17.3091,17.3146,17.32,17.3255,17.3309,17.3364,17.3418,17.3473,17.3527,17.3582,17.3636,17.3691,17.3745,17.38,17.3854,17.3909,17.3963,17.4018,17.4072,17.4127,17.4181,17.4236,17.429,17.4345,17.4399,17.4454,17.4508,17.4563,17.4617,17.4672,17.4726,17.4781,17.4835,17.489,17.4944,17.4999,17.5053,17.5107,17.5162,17.5216,17.5271,17.5325,17.538,17.5434,17.5489,17.5543,17.5598,17.5652,17.5706,17.5761,17.5815,17.587,17.5924,17.5979,17.6033,17.6087,17.6142,17.6196,17.6251,17.6305,17.636,17.6414,17.6468,17.6523,17.6577,17.6632,17.6686,17.674,17.6795,17.6849,17.6904,17.6958,17.7012,17.7067,17.7121,17.7175,17.723,17.7284,17.7339,17.7393,17.7447,17.7502,17.7556,17.761,17.7665,17.7719,17.7773,17.7828,17.7882,17.7936,17.7991,17.8045,17.8099,17.8154,17.8208,17.8262,17.8317,17.8371,17.8425,17.848,17.8534,17.8588,17.8642,17.8697,17.8751,17.8805,17.886,17.8914,17.8968,17.9022,17.9077,17.9131,17.9185,17.924,17.9294,17.9348,17.9402,17.9457,17.9511,17.9565,17.9619,17.9674,17.9728,17.9782,17.9836,17.989,17.9945,17.9999,18.0053,18.0107,18.0162,18.0216,18.027,18.0324,18.0378,18.0432,18.0487,18.0541,18.0595,18.0649,18.0703,18.0758,18.0812,18.0866,18.092,18.0974,18.1028,18.1082,18.1137,18.1191,18.1245,18.1299,18.1353,18.1407,18.1461,18.1515,18.157,18.1624,18.1678,18.1732,18.1786,18.184,18.1894,18.1948,18.2002,18.2056,18.211,18.2164,18.2218,18.2272,18.2327,18.2381,18.2435,18.2489,18.2543,18.2597,18.2651,18.2705,18.2759,18.2813,18.2867,18.2921,18.2975,18.3029,18.3083,18.3137,18.319,18.3244,18.3298,18.3352","s":"0.14602,0.14693,0.14676,0.14647,0.14611,0.14571,0.14528,0.14483,0.14436,0.14388,0.14339,0.1429,0.14241,0.14192,0.14142,0.14093,0.14044,0.13996,0.13948,0.139,0.13853,0.13807,0.13761,0.13715,0.1367,0.13626,0.13582,0.13539,0.13497,0.13455,0.13413,0.13372,0.13332,0.13292,0.13253,0.13215,0.13177,0.13139,0.13102,0.13066,0.1303,0.12994,0.1296,0.12925,0.12891,0.12858,0.12825,0.12792,0.1276,0.12729,0.12698,0.12667,0.12637,0.12607,0.12577,0.12548,0.1252,0.12491,0.12463,0.12436,0.12409,0.12382,0.12356,0.1233,0.12304,0.12279,0.12254,0.12229,0.12205,0.12181,0.12157,0.12134,0.12111,0.12088,0.12066,0.12044,0.12022,0.12001,0.1198,0.11959,0.11939,0.11918,0.11899,0.11879,0.1186,0.11841,0.11822,0.11803,0.11785,0.11767,0.1175,0.11732,0.11715,0.11698,0.11682,0.11666,0.11649,0.11634,0.11618,0.11603,0.11588,0.11573,0.11558,0.11544,0.1153,0.11516,0.11502,0.11489,0.11476,0.11463,0.1145,0.11438,0.11425,0.11413,0.11401,0.1139,0.11378,0.11367,0.11356,0.11345,0.11334,0.11324,0.11313,0.11303,0.11293,0.11283,0.11274,0.11265,0.11255,0.11246,0.11237,0.11229,0.1122,0.11212,0.11204,0.11196,0.11188,0.1118,0.11172,0.11165,0.11158,0.1115,0.11143,0.11137,0.1113,0.11123,0.11117,0.11111,0.11104,0.11098,0.11092,0.11087,0.11081,0.11075,0.1107,0.11065,0.11059,0.11054,0.11049,0.11044,0.1104,0.11035,0.11031,0.11026,0.11022,0.11018,0.11013,0.11009,0.11005,0.11002,0.10998,0.10994,0.10991,0.10987,0.10984,0.1098,0.10977,0.10974,0.10971,0.10968,0.10965,0.10962,0.10959,0.10957,0.10954,0.10951,0.10949,0.10946,0.10944,0.10942,0.1094,0.10937,0.10935,0.10933,0.10931,0.10929,0.10927,0.10925,0.10924,0.10922,0.1092,0.10919,0.10917,0.10915,0.10914,0.10913,0.10911,0.1091,0.10908,0.10907,0.10906,0.10905,0.10903,0.10902,0.10901,0.109,0.10899,0.10898,0.10897,0.10896,0.10895,0.10894,0.10894,0.10893,0.10892,0.10891,0.10891,0.1089,0.10889,0.10889,0.10888,0.10887,0.10887,0.10886,0.10886,0.10885,0.10885,0.10884,0.10884,0.10884,0.10883,0.10883,0.10882,0.10882,0.10882,0.10882,0.10881,0.10881,0.10881,0.10881,0.10881,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.1088,0.10881,0.10881,0.10881,0.10881,0.10881,0.10882,0.10882,0.10882,0.10882,0.10882,0.10883,0.10883,0.10883,0.10884,0.10884,0.10884,0.10884,0.10885,0.10885,0.10885,0.10886,0.10886,0.10887,0.10887,0.10887,0.10888,0.10888,0.10888,0.10889,0.10889,0.1089,0.1089,0.1089,0.10891,0.10891,0.10892,0.10892,0.10893,0.10893,0.10894,0.10894,0.10894,0.10895,0.10895,0.10896,0.10896,0.10897,0.10897,0.10898,0.10898,0.10899,0.10899,0.109,0.10901,0.10901,0.10902,0.10902,0.10903,0.10903,0.10904,0.10904,0.10905,0.10905,0.10906,0.10907,0.10907,0.10908,0.10908,0.10909,0.1091,0.1091,0.10911,0.10911,0.10912,0.10913,0.10913,0.10914,0.10915,0.10915,0.10916,0.10916,0.10917,0.10918,0.10918,0.10919,0.1092,0.1092,0.10921,0.10922,0.10922,0.10923,0.10924,0.10925,0.10925,0.10926,0.10927,0.10927,0.10928,0.10929,0.1093,0.1093,0.10931,0.10932,0.10933,0.10933,0.10934,0.10935,0.10936,0.10936,0.10937,0.10938,0.10939,0.10939,0.1094,0.10941,0.10942,0.10943,0.10943,0.10944,0.10945,0.10946,0.10947,0.10948,0.10948,0.10949,0.1095,0.10951,0.10952,0.10953,0.10954,0.10954,0.10955,0.10956,0.10957,0.10958,0.10959,0.1096,0.10961,0.10961,0.10962,0.10963,0.10964,0.10965,0.10966,0.10967,0.10968,0.10969,0.1097,0.10971,0.10971,0.10972,0.10973,0.10974,0.10975,0.10976,0.10977,0.10978,0.10979,0.1098,0.10981,0.10982,0.10983,0.10984,0.10985,0.10986,0.10987,0.10988,0.10989,0.1099,0.10991,0.10992,0.10993,0.10994,0.10995,0.10996,0.10997,0.10998,0.10999,0.11,0.11001,0.11002,0.11003,0.11005,0.11006,0.11007,0.11008,0.11009,0.1101,0.11011,0.11012,0.11013,0.11014,0.11015,0.11016,0.11017,0.11019,0.1102,0.11021,0.11022,0.11023,0.11024,0.11025,0.11026,0.11027,0.11029,0.1103,0.11031,0.11032,0.11033,0.11034,0.11035,0.11037,0.11038,0.11039,0.1104,0.11041,0.11042,0.11044,0.11045,0.11046,0.11047,0.11048,0.1105,0.11051,0.11052,0.11053,0.11054,0.11056,0.11057,0.11058,0.11059,0.1106,0.11062,0.11063,0.11064,0.11065,0.11067,0.11068,0.11069,0.1107,0.11072,0.11073,0.11074,0.11075,0.11077,0.11078,0.11079,0.11081,0.11082,0.11083,0.11084,0.11086,0.11087,0.11088,0.1109,0.11091,0.11092,0.11094,0.11095,0.11096,0.11098,0.11099,0.111,0.11102,0.11103,0.11104,0.11106,0.11107,0.11108,0.1111,0.11111,0.11113,0.11114,0.11115,0.11117,0.11118,0.1112,0.11121,0.11122,0.11124,0.11125,0.11127,0.11128,0.11129,0.11131,0.11132,0.11134,0.11135,0.11137,0.11138,0.11139,0.11141,0.11142,0.11144,0.11145,0.11147,0.11148,0.1115,0.11151,0.11153,0.11154,0.11156,0.11157,0.11159,0.1116,0.11162,0.11163,0.11165,0.11166,0.11168,0.11169,0.11171,0.11172,0.11174,0.11175,0.11177,0.11178,0.1118,0.11182,0.11183,0.11185,0.11186,0.11188,0.11189,0.11191,0.11192,0.11194,0.11196,0.11197,0.11199,0.112,0.11202,0.11204,0.11205,0.11207,0.11208,0.1121,0.11212,0.11213,0.11215,0.11216,0.11218,0.1122,0.11221,0.11223,0.11224,0.11226,0.11228,0.11229,0.11231,0.11233,0.11234,0.11236,0.11238,0.11239,0.11241,0.11243,0.11244,0.11246,0.11248,0.11249,0.11251,0.11253,0.11254,0.11256,0.11258,0.11259,0.11261,0.11263,0.11265,0.11266,0.11268,0.1127,0.11271,0.11273,0.11275,0.11276,0.11278,0.1128,0.11282,0.11283,0.11285,0.11287,0.11289,0.1129,0.11292,0.11294,0.11296,0.11297,0.11299,0.11301,0.11303,0.11304,0.11306,0.11308,0.1131,0.11311,0.11313,0.11315,0.11317,0.11318,0.1132,0.11322,0.11324,0.11326,0.11327,0.11329,0.11331,0.11333,0.11335,0.11336,0.11338,0.1134,0.11342,0.11344,0.11345,0.11347,0.11349,0.11351,0.11353,0.11354,0.11356,0.11358,0.1136,0.11362,0.11364,0.11365,0.11367,0.11369,0.11371,0.11373,0.11375,0.11376,0.11378,0.1138,0.11382,0.11384,0.11386,0.11388,0.11389,0.11391,0.11393,0.11395,0.11397,0.11399,0.11401,0.11403,0.11404,0.11406,0.11408,0.1141,0.11412,0.11414,0.11416,0.11418,0.1142,0.11421,0.11423,0.11425,0.11427,0.11429,0.11431,0.11433,0.11435,0.11437,0.11439,0.1144,0.11442,0.11444,0.11446,0.11448,0.1145,0.11452,0.11454,0.11456,0.11458,0.1146,0.11462,0.11464,0.11465,0.11467,0.11469,0.11471,0.11473,0.11475,0.11477,0.11479,0.11481,0.11483,0.11485,0.11487,0.11489,0.11491,0.11493,0.11495,0.11497,0.11498,0.115,0.11502,0.11504,0.11506,0.11508,0.1151,0.11512,0.11514,0.11516,0.11518,0.1152,0.11522,0.11524,0.11526,0.11528,0.1153,0.11532,0.11534,0.11536,0.11538,0.1154,0.11542,0.11544,0.11545,0.11547,0.11549,0.11551,0.11553,0.11555,0.11557,0.11559,0.11561,0.11563,0.11565,0.11567,0.11569,0.11571,0.11573,0.11575,0.11577,0.11579,0.11581,0.11583,0.11585,0.11587,0.11589,0.11591,0.11593,0.11595,0.11597,0.11599,0.11601,0.11602,0.11604,0.11606,0.11608,0.1161,0.11612,0.11614,0.11616,0.11618,0.1162,0.11622,0.11624,0.11626,0.11628,0.1163,0.11632,0.11634,0.11636,0.11638,0.1164,0.11642,0.11644,0.11646,0.11647,0.11649,0.11651,0.11653,0.11655,0.11657,0.11659,0.11661,0.11663,0.11665,0.11667,0.11669,0.11671,0.11673,0.11675,0.11677,0.11679,0.11681,0.11683,0.11684,0.11686,0.11688,0.1169,0.11692,0.11694,0.11696,0.11698,0.117,0.11702,0.11704,0.11706,0.11708,0.1171,0.11712,0.11713,0.11715,0.11717,0.11719,0.11721,0.11723,0.11725,0.11727,0.11729,0.11731,0.11733,0.11735,0.11737,0.11739,0.1174,0.11742,0.11744,0.11746,0.11748,0.1175,0.11752,0.11754,0.11756,0.11758,0.1176,0.11762,0.11763,0.11765,0.11767,0.11769,0.11771,0.11773,0.11775,0.11777,0.11779,0.11781,0.11783,0.11785,0.11786,0.11788,0.1179,0.11792,0.11794,0.11796,0.11798,0.118,0.11802,0.11804,0.11805,0.11807,0.11809,0.11811,0.11813,0.11815,0.11817,0.11819,0.11821,0.11823,0.11825,0.11826,0.11828,0.1183,0.11832,0.11834,0.11836,0.11838,0.1184,0.11842,0.11843,0.11845,0.11847,0.11849,0.11851,0.11853,0.11855,0.11857,0.11859,0.1186,0.11862,0.11864,0.11866,0.11868,0.1187,0.11872,0.11874,0.11876,0.11877,0.11879,0.11881,0.11883,0.11885,0.11887,0.11889,0.11891,0.11892,0.11894,0.11896,0.11898,0.119,0.11902,0.11904,0.11906,0.11907,0.11909,0.11911,0.11913,0.11915,0.11917,0.11919,0.1192,0.11922,0.11924,0.11926,0.11928,0.1193,0.11932,0.11933,0.11935,0.11937,0.11939,0.11941,0.11943,0.11945,0.11946,0.11948,0.1195,0.11952,0.11954,0.11956,0.11957,0.11959,0.11961,0.11963,0.11965,0.11967,0.11968,0.1197,0.11972,0.11974,0.11976,0.11978,0.11979,0.11981,0.11983,0.11985,0.11987,0.11988,0.1199,0.11992,0.11994,0.11996,0.11998,0.11999,0.12001,0.12003,0.12005,0.12007,0.12008,0.1201,0.12012,0.12014,0.12016,0.12017,0.12019,0.12021,0.12023,0.12025,0.12026,0.12028,0.1203,0.12032,0.12033,0.12035,0.12037,0.12039,0.12041,0.12042,0.12044,0.12046,0.12048,0.1205,0.12051,0.12053,0.12055,0.12057,0.12058,0.1206,0.12062,0.12064,0.12065,0.12067,0.12069,0.12071,0.12073,0.12074,0.12076,0.12078,0.1208,0.12081,0.12083,0.12085,0.12087,0.12088,0.1209,0.12092,0.12094,0.12095,0.12097,0.12099,0.12101,0.12102,0.12104,0.12106,0.12108,0.12109,0.12111,0.12113,0.12115,0.12116,0.12118,0.1212,0.12121,0.12123,0.12125,0.12127,0.12128,0.1213,0.12132,0.12134,0.12135,0.12137,0.12139,0.12141,0.12142,0.12144,0.12146,0.12147,0.12149,0.12151,0.12153,0.12154,0.12156,0.12158,0.12159,0.12161,0.12163,0.12165,0.12166,0.12168,0.1217,0.12171,0.12173,0.12175,0.12177,0.12178,0.1218,0.12182,0.12183,0.12185,0.12187,0.12189,0.1219,0.12192,0.12194,0.12195,0.12197,0.12199,0.122,0.12202,0.12204,0.12206,0.12207,0.12209,0.12211,0.12212,0.12214,0.12216,0.12217,0.12219,0.12221,0.12222,0.12224,0.12226,0.12228,0.12229,0.12231,0.12233,0.12234,0.12236,0.12238,0.12239,0.12241,0.12243,0.12244,0.12246,0.12248,0.12249,0.12251,0.12253,0.12254,0.12256,0.12258,0.12259,0.12261,0.12263,0.12265,0.12266,0.12268,0.1227,0.12271,0.12273,0.12275,0.12276,0.12278,0.1228,0.12281,0.12283,0.12285,0.12286,0.12288,0.1229,0.12291,0.12293,0.12295,0.12296,0.12298,0.123,0.12301,0.12303,0.12305,0.12306,0.12308,0.1231,0.12311,0.12313,0.12315,0.12316,0.12318,0.1232,0.12321,0.12323,0.12325,0.12326,0.12328,0.1233,0.12331,0.12333,0.12335,0.12336,0.12338,0.1234,0.12342,0.12343,0.12345,0.12347,0.12348,0.1235,0.12352,0.12353,0.12355,0.12357,0.12358,0.1236,0.12362,0.12363,0.12365,0.12367,0.12368,0.1237,0.12372,0.12373,0.12375,0.12377,0.12379,0.1238,0.12382,0.12384,0.12385,0.12387,0.12389,0.1239,0.12392,0.12394,0.12395,0.12397,0.12399,0.12401,0.12402,0.12404,0.12406,0.12407,0.12409,0.12411,0.12412,0.12414,0.12416,0.12418,0.12419,0.12421,0.12423,0.12424,0.12426,0.12428,0.1243,0.12431,0.12433,0.12435,0.12436,0.12438,0.1244,0.12442,0.12443,0.12445,0.12447,0.12448,0.1245,0.12452,0.12454,0.12455,0.12457,0.12459,0.12461,0.12462,0.12464,0.12466,0.12467,0.12469,0.12471,0.12473,0.12474,0.12476,0.12478,0.1248,0.12481,0.12483,0.12485,0.12487,0.12488,0.1249,0.12492,0.12494,0.12495,0.12497,0.12499,0.12501,0.12502,0.12504,0.12506,0.12508,0.1251,0.12511,0.12513,0.12515,0.12517,0.12518,0.1252,0.12522,0.12524,0.12526,0.12527,0.12529,0.12531,0.12533,0.12534,0.12536,0.12538,0.1254,0.12542,0.12543,0.12545,0.12547,0.12549,0.12551,0.12552,0.12554,0.12556,0.12558,0.1256,0.12561,0.12563,0.12565,0.12567,0.12569,0.1257,0.12572,0.12574,0.12576,0.12578,0.1258,0.12581,0.12583,0.12585,0.12587,0.12589,0.12591,0.12592,0.12594,0.12596,0.12598,0.126,0.12602,0.12603,0.12605,0.12607,0.12609,0.12611,0.12613,0.12615,0.12616,0.12618,0.1262,0.12622,0.12624,0.12626,0.12627,0.12629,0.12631,0.12633,0.12635,0.12637,0.12639,0.12641,0.12642,0.12644,0.12646,0.12648,0.1265,0.12652,0.12654,0.12656,0.12657,0.12659,0.12661,0.12663,0.12665,0.12667,0.12669,0.12671,0.12673,0.12674,0.12676,0.12678,0.1268,0.12682,0.12684,0.12686,0.12688,0.1269,0.12692,0.12693,0.12695,0.12697,0.12699,0.12701,0.12703,0.12705,0.12707,0.12709,0.12711,0.12713,0.12715,0.12717,0.12718,0.1272,0.12722,0.12724,0.12726,0.12728,0.1273,0.12732,0.12734,0.12736,0.12738,0.1274,0.12742,0.12744,0.12746,0.12747,0.12749,0.12751,0.12753,0.12755,0.12757,0.12759,0.12761,0.12763,0.12765,0.12767,0.12769,0.12771,0.12773,0.12775,0.12777,0.12779,0.12781,0.12783,0.12785,0.12787,0.12789,0.12791,0.12793,0.12795,0.12797,0.12799,0.12801,0.12803,0.12804,0.12806,0.12808,0.1281,0.12812,0.12814,0.12816,0.12818,0.1282,0.12822,0.12824,0.12826,0.12828,0.1283,0.12832,0.12834,0.12836,0.12838,0.1284,0.12842,0.12844,0.12846,0.12848,0.1285,0.12852,0.12854,0.12856,0.12858,0.1286,0.12863,0.12865,0.12867,0.12869,0.12871,0.12873,0.12875,0.12877,0.12879,0.12881,0.12883,0.12885,0.12887,0.12889,0.12891,0.12893,0.12895,0.12897,0.12899,0.12901,0.12903,0.12905,0.12907,0.12909,0.12911,0.12913,0.12915,0.12917,0.12919,0.12921,0.12923,0.12925,0.12928,0.1293,0.12932,0.12934,0.12936,0.12938,0.1294,0.12942,0.12944,0.12946,0.12948,0.1295,0.12952,0.12954,0.12956,0.12958,0.1296,0.12962,0.12965,0.12967,0.12969,0.12971,0.12973,0.12975,0.12977,0.12979,0.12981,0.12983,0.12985,0.12987,0.12989,0.12991,0.12993,0.12996,0.12998,0.13,0.13002,0.13004,0.13006,0.13008,0.1301,0.13012,0.13014,0.13016,0.13018,0.1302,0.13023,0.13025,0.13027,0.13029,0.13031,0.13033,0.13035,0.13037,0.13039,0.13041,0.13043,0.13045,0.13047,0.1305,0.13052,0.13054,0.13056,0.13058,0.1306,0.13062,0.13064,0.13066,0.13068,0.1307,0.13073,0.13075,0.13077,0.13079,0.13081,0.13083,0.13085,0.13087,0.13089,0.13091,0.13093,0.13096,0.13098,0.131,0.13102,0.13104,0.13106,0.13108,0.1311,0.13112,0.13114,0.13117,0.13119,0.13121,0.13123,0.13125,0.13127,0.13129,0.13131,0.13133,0.13135,0.13137,0.1314,0.13142,0.13144,0.13146,0.13148,0.1315,0.13152,0.13154,0.13156,0.13159,0.13161,0.13163,0.13165,0.13167,0.13169,0.13171,0.13173,0.13175,0.13177,0.1318,0.13182,0.13184,0.13186,0.13188,0.1319,0.13192,0.13194,0.13196,0.13199,0.13201,0.13203,0.13205,0.13207,0.13209,0.13211,0.13213,0.13215,0.13218,0.1322,0.13222,0.13224,0.13226,0.13228,0.1323,0.13232,0.13234,0.13237,0.13239,0.13241,0.13243,0.13245,0.13247,0.13249,0.13251,0.13253,0.13256,0.13258,0.1326,0.13262,0.13264,0.13266,0.13268,0.1327,0.13272,0.13275,0.13277,0.13279,0.13281,0.13283,0.13285,0.13287,0.13289,0.13291,0.13294,0.13296,0.13298,0.133,0.13302,0.13304,0.13306,0.13308,0.1331,0.13313,0.13315,0.13317,0.13319,0.13321,0.13323,0.13325,0.13327,0.13329,0.13332,0.13334,0.13336,0.13338,0.1334,0.13342,0.13344,0.13346,0.13348,0.13351,0.13353,0.13355,0.13357,0.13359,0.13361,0.13363,0.13365,0.13367,0.1337,0.13372,0.13374,0.13376,0.13378,0.1338,0.13382,0.13384,0.13386,0.13389,0.13391,0.13393,0.13395,0.13397,0.13399,0.13401,0.13403,0.13405,0.13408,0.1341,0.13412,0.13414,0.13416,0.13418,0.1342,0.13422,0.13424,0.13426,0.13429,0.13431,0.13433,0.13435,0.13437,0.13439,0.13441,0.13443,0.13445,0.13448,0.1345,0.13452,0.13454,0.13456,0.13458,0.1346,0.13462,0.13464,0.13466,0.13469,0.13471,0.13473,0.13475,0.13477,0.13479,0.13481,0.13483,0.13485,0.13487,0.1349,0.13492,0.13494,0.13496,0.13498,0.135,0.13502,0.13504,0.13506,0.13508,0.13511,0.13513,0.13515,0.13517"},"P":{"start":0.0,"step":1.0,"n":1827,"l":"0.3809,0.3259,0.3101,0.2986,0.2891,0.281,0.2737,0.2671,0.2609,0.2551,0.2497,0.2446,0.2397,0.2349,0.2304,0.226,0.2218,0.2177,0.2137,0.2099,0.2061,0.2024,0.1989,0.1954,0.1919,0.1886,0.1853,0.1821,0.1789,0.1758,0.1727,0.1697,0.1668,0.1638,0.161,0.1582,0.1554,0.1526,0.1499,0.1473,0.1446,0.142,0.1395,0.1369,0.1344,0.132,0.1295,0.1271,0.1247,0.1224,0.12,0.1177,0.1154,0.1132,0.1109,0.1087,0.1065,0.1044,0.1022,0.1001,0.098,0.0959,0.0938,0.0918,0.0897,0.0877,0.0857,0.0838,0.0818,0.0798,0.0779,0.076,0.0741,0.0722,0.0704,0.0685,0.0667,0.0648,0.063,0.0612,0.0595,0.0577,0.0559,0.0542,0.0525,0.0508,0.049,0.0474,0.0457,0.044,0.0424,0.0407,0.0391,0.0375,0.0358,0.0342,0.0327,0.0311,0.0295,0.0279,0.0264,0.0249,0.0233,0.0218,0.0203,0.0188,0.0173,0.0158,0.0144,0.0129,0.0114,0.01,0.0086,0.0071,0.0057,0.0043,0.0029,0.0015,0.0001,-0.0013,-0.0026,-0.004,-0.0053,-0.0067,-0.008,-0.0094,-0.0107,-0.012,-0.0133,-0.0146,-0.0159,-0.0172,-0.0185,-0.0198,-0.021,-0.0223,-0.0235,-0.0248,-0.026,-0.0273,-0.0285,-0.0297,-0.0309,-0.0321,-0.0333,-0.0345,-0.0357,-0.0369,-0.0381,-0.0393,-0.0404,-0.0416,-0.0428,-0.0439,-0.045,-0.0462,-0.0473,-0.0484,-0.0496,-0.0507,-0.0518,-0.0529,-0.054,-0.0551,-0.0562,-0.0573,-0.0583,-0.0594,-0.0605,-0.0615,-0.0626,-0.0637,-0.0647,-0.0658,-0.0668,-0.0678,-0.0689,-0.0699,-0.0709,-0.0719,-0.0729,-0.0739,-0.0749,-0.0759,-0.0769,-0.0779,-0.0789,-0.0799,-0.0808,-0.0818,-0.0828,-0.0837,-0.0847,-0.0857,-0.0866,-0.0875,-0.0885,-0.0894,-0.0904,-0.0913,-0.0922,-0.0931,-0.094,-0.095,-0.0959,-0.0968,-0.0977,-0.0986,-0.0995,-0.1003,-0.1012,-0.1021,-0.103,-0.1039,-0.1047,-0.1056,-0.1065,-0.1073,-0.1082,-0.109,-0.1099,-0.1107,-0.1116,-0.1124,-0.1132,-0.1141,-0.1149,-0.1157,-0.1165,-0.1173,-0.1181,-0.119,-0.1198,-0.1206,-0.1214,-0.1222,-0.1229,-0.1237,-0.1245,-0.1253,-0.1261,-0.1269,-0.1276,-0.1284,-0.1292,-0.1299,-0.1307,-0.1314,-0.1322,-0.1329,-0.1337,-0.1344,-0.1352,-0.1359,-0.1367,-0.1374,-0.1381,-0.1388,-0.1396,-0.1403,-0.141,-0.1417,-0.1424,-0.1431,-0.1438,-0.1445,-0.1452,-0.1459,-0.1466,-0.1473,-0.148,-0.1487,-0.1494,-0.1501,-0.1507,-0.1514,-0.1521,-0.1528,-0.1534,-0.1541,-0.1547,-0.1554,-0.1561,-0.1567,-0.1574,-0.158,-0.1587,-0.1593,-0.1599,-0.1606,-0.1612,-0.1618,-0.1625,-0.1631,-0.1637,-0.1643,-0.165,-0.1656,-0.1662,-0.1668,-0.1674,-0.168,-0.1686,-0.1692,-0.1698,-0.1704,-0.171,-0.1716,-0.1722,-0.1728,-0.1734,-0.174,-0.1745,-0.1751,-0.1757,-0.1763,-0.1768,-0.1774,-0.178,-0.1785,-0.1791,-0.1797,-0.1802,-0.1808,-0.1813,-0.1819,-0.1824,-0.183,-0.1835,-0.1841,-0.1846,-0.1851,-0.1857,-0.1862,-0.1867,-0.1873,-0.1878,-0.1883,-0.1889,-0.1894,-0.1899,-0.1904,-0.1909,-0.1914,-0.192,-0.1925,-0.193,-0.1935,-0.194,-0.1945,-0.195,-0.1955,-0.196,-0.1965,-0.197,-0.1974,-0.1979,-0.1984,-0.1989,-0.1994,-0.1999,-0.2003,-0.2008,-0.2013,-0.2018,-0.2022,-0.2027,-0.2032,-0.2036,-0.2041,-0.2046,-0.205,-0.2055,-0.2059,-0.2064,-0.2068,-0.2073,-0.2077,-0.2082,-0.2086,-0.2091,-0.2095,-0.21,-0.2104,-0.2108,-0.2113,-0.2117,-0.2121,-0.2126,-0.213,-0.2134,-0.2139,-0.2143,-0.2147,-0.2151,-0.2155,-0.216,-0.2164,-0.2168,-0.2172,-0.2176,-0.218,-0.2184,-0.2188,-0.2192,-0.2196,-0.22,-0.2204,-0.2208,-0.2212,-0.2216,-0.222,-0.2224,-0.2228,-0.2232,-0.2236,-0.224,-0.2243,-0.2247,-0.2251,-0.2255,-0.2259,-0.2262,-0.2266,-0.227,-0.2274,-0.2277,-0.2281,-0.2285,-0.2288,-0.2292,-0.2296,-0.2299,-0.2303,-0.2307,-0.231,-0.2314,-0.2317,-0.2321,-0.2324,-0.2328,-0.2331,-0.2335,-0.2338,-0.2342,-0.2345,-0.2349,-0.2352,-0.2355,-0.2359,-0.2362,-0.2366,-0.2369,-0.2372,-0.2376,-0.2379,-0.2382,-0.2385,-0.2389,-0.2392,-0.2395,-0.2398,-0.2402,-0.2405,-0.2408,-0.2411,-0.2414,-0.2418,-0.2421,-0.2424,-0.2427,-0.243,-0.2433,-0.2436,-0.2439,-0.2442,-0.2446,-0.2449,-0.2452,-0.2455,-0.2458,-0.2461,-0.2464,-0.2467,-0.247,-0.2472,-0.2475,-0.2478,-0.2481,-0.2484,-0.2487,-0.249,-0.2493,-0.2496,-0.2499,-0.2501,-0.2504,-0.2507,-0.251,-0.2513,-0.2515,-0.2518,-0.2521,-0.2524,-0.2526,-0.2529,-0.2532,-0.2535,-0.2537,-0.254,-0.2543,-0.2545,-0.2548,-0.2551,-0.2553,-0.2556,-0.2558,-0.2561,-0.2564,-0.2566,-0.2569,-0.2571,-0.2574,-0.2577,-0.2579,-0.2582,-0.2584,-0.2587,-0.2589,-0.2592,-0.2594,-0.2597,-0.2599,-0.2601,-0.2604,-0.2606,-0.2609,-0.2611,-0.2614,-0.2616,-0.2618,-0.2621,-0.2623,-0.2625,-0.2628,-0.263,-0.2632,-0.2635,-0.2637,-0.2639,-0.2642,-0.2644,-0.2646,-0.2649,-0.2651,-0.2653,-0.2655,-0.2658,-0.266,-0.2662,-0.2664,-0.2666,-0.2669,-0.2671,-0.2673,-0.2675,-0.2677,-0.2679,-0.2682,-0.2684,-0.2686,-0.2688,-0.269,-0.2692,-0.2694,-0.2696,-0.2698,-0.27,-0.2702,-0.2705,-0.2707,-0.2709,-0.2711,-0.2713,-0.2715,-0.2717,-0.2719,-0.2721,-0.2723,-0.2725,-0.2727,-0.2729,-0.273,-0.2732,-0.2734,-0.2736,-0.2738,-0.274,-0.2742,-0.2744,-0.2746,-0.2748,-0.275,-0.2751,-0.2753,-0.2755,-0.2757,-0.2759,-0.2761,-0.2763,-0.2764,-0.2766,-0.2768,-0.277,-0.2772,-0.2773,-0.2775,-0.2777,-0.2779,-0.278,-0.2782,-0.2784,-0.2786,-0.2787,-0.2789,-0.2791,-0.2793,-0.2794,-0.2796,-0.2798,-0.2799,-0.2801,-0.2803,-0.2804,-0.2806,-0.2808,-0.2809,-0.2811,-0.2813,-0.2814,-0.2816,-0.2818,-0.2819,-0.2821,-0.2822,-0.2824,-0.2826,-0.2827,-0.2829,-0.283,-0.2832,-0.2834,-0.2835,-0.2837,-0.2838,-0.284,-0.2841,-0.2843,-0.2844,-0.2846,-0.2847,-0.2849,-0.285,-0.2852,-0.2853,-0.2855,-0.2856,-0.2858,-0.2859,-0.2861,-0.2862,-0.2864,-0.2865,-0.2866,-0.2868,-0.2869,-0.2871,-0.2872,-0.2874,-0.2875,-0.2876,-0.2878,-0.2879,-0.2881,-0.2882,-0.2883,-0.2885,-0.2886,-0.2887,-0.2889,-0.289,-0.2891,-0.2893,-0.2894,-0.2895,-0.2897,-0.2898,-0.2899,-0.2901,-0.2902,-0.2903,-0.2905,-0.2906,-0.2907,-0.2909,-0.291,-0.2911,-0.2912,-0.2914,-0.2915,-0.2916,-0.2917,-0.2919,-0.292,-0.2921,-0.2922,-0.2924,-0.2925,-0.2926,-0.2927,-0.2928,-0.293,-0.2931,-0.2932,-0.2933,-0.2934,-0.2936,-0.2937,-0.2938,-0.2939,-0.294,-0.2942,-0.2943,-0.2944,-0.2945,-0.2946,-0.2947,-0.2948,-0.295,-0.2951,-0.2952,-0.2953,-0.2954,-0.2955,-0.2956,-0.2957,-0.2959,-0.296,-0.2961,-0.2962,-0.2963,-0.2964,-0.2965,-0.2966,-0.2967,-0.2968,-0.2969,-0.297,-0.2972,-0.2973,-0.2974,-0.2975,-0.2976,-0.2977,-0.2978,-0.2979,-0.298,-0.2981,-0.2982,-0.2983,-0.2984,-0.2985,-0.2986,-0.2987,-0.2988,-0.2989,-0.299,-0.2991,-0.2992,-0.2993,-0.2994,-0.2995,-0.2996,-0.2997,-0.2998,-0.2999,-0.3,-0.3001,-0.3002,-0.3003,-0.3004,-0.3005,-0.3006,-0.3007,-0.3007,-0.3008,-0.3009,-0.301,-0.3011,-0.3012,-0.3013,-0.3014,-0.3015,-0.3016,-0.3017,-0.3018,-0.3019,-0.3019,-0.302,-0.3021,-0.3022,-0.3023,-0.3024,-0.3025,-0.3026,-0.3027,-0.3027,-0.3028,-0.3029,-0.303,-0.3031,-0.3032,-0.3033,-0.3033,-0.3034,-0.3035,-0.3036,-0.3037,-0.3038,-0.3039,-0.3039,-0.304,-0.3041,-0.3042,-0.3043,-0.3044,-0.3044,-0.3045,-0.3046,-0.3047,-0.3048,-0.3048,-0.3049,-0.305,-0.3051,-0.3052,-0.3052,-0.3053,-0.3054,-0.3055,-0.3056,-0.3056,-0.3057,-0.3058,-0.3059,-0.3059,-0.306,-0.3061,-0.3062,-0.3063,-0.3063,-0.3064,-0.3065,-0.3066,-0.3066,-0.3067,-0.3068,-0.3069,-0.3069,-0.307,-0.3071,-0.3072,-0.3072,-0.3073,-0.3074,-0.3074,-0.3075,-0.3076,-0.3077,-0.3077,-0.3078,-0.3079,-0.308,-0.308,-0.3081,-0.3082,-0.3082,-0.3083,-0.3084,-0.3085,-0.3085,-0.3086,-0.3087,-0.3087,-0.3088,-0.3089,-0.3089,-0.309,-0.3091,-0.3091,-0.3092,-0.3093,-0.3093,-0.3094,-0.3095,-0.3095,-0.3096,-0.3097,-0.3097,-0.3098,-0.3099,-0.3099,-0.31,-0.3101,-0.3101,-0.3102,-0.3103,-0.3103,-0.3104,-0.3105,-0.3105,-0.3106,-0.3107,-0.3107,-0.3108,-0.3109,-0.3109,-0.311,-0.311,-0.3111,-0.3112,-0.3112,-0.3113,-0.3114,-0.3114,-0.3115,-0.3116,-0.3116,-0.3117,-0.3117,-0.3118,-0.3119,-0.3119,-0.312,-0.312,-0.3121,-0.3122,-0.3122,-0.3123,-0.3123,-0.3124,-0.3125,-0.3125,-0.3126,-0.3126,-0.3127,-0.3128,-0.3128,-0.3129,-0.3129,-0.313,-0.3131,-0.3131,-0.3132,-0.3132,-0.3133,-0.3134,-0.3134,-0.3135,-0.3135,-0.3136,-0.3136,-0.3137,-0.3138,-0.3138,-0.3139,-0.3139,-0.314,-0.314,-0.3141,-0.3142,-0.3142,-0.3143,-0.3143,-0.3144,-0.3144,-0.3145,-0.3145,-0.3146,-0.3147,-0.3147,-0.3148,-0.3148,-0.3149,-0.3149,-0.315,-0.315,-0.3151,-0.3152,-0.3152,-0.3153,-0.3153,-0.3154,-0.3154,-0.3155,-0.3155,-0.3156,-0.3156,-0.3157,-0.3158,-0.3158,-0.3159,-0.3159,-0.316,-0.316,-0.3161,-0.3161,-0.3162,-0.3162,-0.3163,-0.3163,-0.3164,-0.3164,-0.3165,-0.3165,-0.3166,-0.3167,-0.3167,-0.3168,-0.3168,-0.3169,-0.3169,-0.317,-0.317,-0.3171,-0.3171,-0.3172,-0.3172,-0.3173,-0.3173,-0.3174,-0.3174,-0.3175,-0.3175,-0.3176,-0.3176,-0.3177,-0.3177,-0.3178,-0.3178,-0.3179,-0.3179,-0.318,-0.318,-0.3181,-0.3181,-0.3182,-0.3182,-0.3183,-0.3183,-0.3184,-0.3184,-0.3185,-0.3185,-0.3186,-0.3186,-0.3187,-0.3187,-0.3188,-0.3188,-0.3189,-0.3189,-0.319,-0.319,-0.3191,-0.3191,-0.3192,-0.3192,-0.3193,-0.3193,-0.3194,-0.3194,-0.3195,-0.3195,-0.3196,-0.3196,-0.3197,-0.3197,-0.3198,-0.3198,-0.3198,-0.3199,-0.3199,-0.32,-0.32,-0.3201,-0.3201,-0.3202,-0.3202,-0.3203,-0.3203,-0.3204,-0.3204,-0.3205,-0.3205,-0.3206,-0.3206,-0.3207,-0.3207,-0.3208,-0.3208,-0.3208,-0.3209,-0.3209,-0.321,-0.321,-0.3211,-0.3211,-0.3212,-0.3212,-0.3213,-0.3213,-0.3214,-0.3214,-0.3215,-0.3215,-0.3216,-0.3216,-0.3216,-0.3217,-0.3217,-0.3218,-0.3218,-0.3219,-0.3219,-0.322,-0.322,-0.3221,-0.3221,-0.3222,-0.3222,-0.3222,-0.3223,-0.3223,-0.3224,-0.3224,-0.3225,-0.3225,-0.3226,-0.3226,-0.3227,-0.3227,-0.3227,-0.3228,-0.3228,-0.3229,-0.3229,-0.323,-0.323,-0.3231,-0.3231,-0.3232,-0.3232,-0.3232,-0.3233,-0.3233,-0.3234,-0.3234,-0.3235,-0.3235,-0.3236,-0.3236,-0.3237,-0.3237,-0.3237,-0.3238,-0.3238,-0.3239,-0.3239,-0.324,-0.324,-0.3241,-0.3241,-0.3241,-0.3242,-0.3242,-0.3243,-0.3243,-0.3244,-0.3244,-0.3245,-0.3245,-0.3245,-0.3246,-0.3246,-0.3247,-0.3247,-0.3248,-0.3248,-0.3249,-0.3249,-0.3249,-0.325,-0.325,-0.3251,-0.3251,-0.3252,-0.3252,-0.3253,-0.3253,-0.3253,-0.3254,-0.3254,-0.3255,-0.3255,-0.3256,-0.3256,-0.3257,-0.3257,-0.3257,-0.3258,-0.3258,-0.3259,-0.3259,-0.326,-0.326,-0.3261,-0.3261,-0.3261,-0.3262,-0.3262,-0.3263,-0.3263,-0.3264,-0.3264,-0.3264,-0.3265,-0.3265,-0.3266,-0.3266,-0.3267,-0.3267,-0.3268,-0.3268,-0.3268,-0.3269,-0.3269,-0.327,-0.327,-0.3271,-0.3271,-0.3271,-0.3272,-0.3272,-0.3273,-0.3273,-0.3274,-0.3274,-0.3274,-0.3275,-0.3275,-0.3276,-0.3276,-0.3277,-0.3277,-0.3278,-0.3278,-0.3278,-0.3279,-0.3279,-0.328,-0.328,-0.3281,-0.3281,-0.3281,-0.3282,-0.3282,-0.3283,-0.3283,-0.3284,-0.3284,-0.3284,-0.3285,-0.3285,-0.3286,-0.3286,-0.3287,-0.3287,-0.3287,-0.3288,-0.3288,-0.3289,-0.3289,-0.329,-0.329,-0.329,-0.3291,-0.3291,-0.3292,-0.3292,-0.3293,-0.3293,-0.3293,-0.3294,-0.3294,-0.3295,-0.3295,-0.3296,-0.3296,-0.3296,-0.3297,-0.3297,-0.3298,-0.3298,-0.3299,-0.3299,-0.3299,-0.33,-0.33,-0.3301,-0.3301,-0.3302,-0.3302,-0.3302,-0.3303,-0.3303,-0.3304,-0.3304,-0.3305,-0.3305,-0.3305,-0.3306,-0.3306,-0.3307,-0.3307,-0.3308,-0.3308,-0.3308,-0.3309,-0.3309,-0.331,-0.331,-0.3311,-0.3311,-0.3311,-0.3312,-0.3312,-0.3313,-0.3313,-0.3314,-0.3314,-0.3314,-0.3315,-0.3315,-0.3316,-0.3316,-0.3317,-0.3317,-0.3317,-0.3318,-0.3318,-0.3319,-0.3319,-0.332,-0.332,-0.332,-0.3321,-0.3321,-0.3322,-0.3322,-0.3322,-0.3323,-0.3323,-0.3324,-0.3324,-0.3325,-0.3325,-0.3325,-0.3326,-0.3326,-0.3327,-0.3327,-0.3328,-0.3328,-0.3328,-0.3329,-0.3329,-0.333,-0.333,-0.3331,-0.3331,-0.3331,-0.3332,-0.3332,-0.3333,-0.3333,-0.3334,-0.3334,-0.3334,-0.3335,-0.3335,-0.3336,-0.3336,-0.3337,-0.3337,-0.3337,-0.3338,-0.3338,-0.3339,-0.3339,-0.3339,-0.334,-0.334,-0.3341,-0.3341,-0.3342,-0.3342,-0.3342,-0.3343,-0.3343,-0.3344,-0.3344,-0.3345,-0.3345,-0.3345,-0.3346,-0.3346,-0.3347,-0.3347,-0.3348,-0.3348,-0.3348,-0.3349,-0.3349,-0.335,-0.335,-0.3351,-0.3351,-0.3351,-0.3352,-0.3352,-0.3353,-0.3353,-0.3354,-0.3354,-0.3354,-0.3355,-0.3355,-0.3356,-0.3356,-0.3357,-0.3357,-0.3357,-0.3358,-0.3358,-0.3359,-0.3359,-0.3359,-0.336,-0.336,-0.3361,-0.3361,-0.3362,-0.3362,-0.3362,-0.3363,-0.3363,-0.3364,-0.3364,-0.3365,-0.3365,-0.3365,-0.3366,-0.3366,-0.3367,-0.3367,-0.3368,-0.3368,-0.3368,-0.3369,-0.3369,-0.337,-0.337,-0.3371,-0.3371,-0.3371,-0.3372,-0.3372,-0.3373,-0.3373,-0.3374,-0.3374,-0.3374,-0.3375,-0.3375,-0.3376,-0.3376,-0.3377,-0.3377,-0.3377,-0.3378,-0.3378,-0.3379,-0.3379,-0.338,-0.338,-0.338,-0.3381,-0.3381,-0.3382,-0.3382,-0.3383,-0.3383,-0.3383,-0.3384,-0.3384,-0.3385,-0.3385,-0.3386,-0.3386,-0.3386,-0.3387,-0.3387,-0.3388,-0.3388,-0.3389,-0.3389,-0.3389,-0.339,-0.339,-0.3391,-0.3391,-0.3392,-0.3392,-0.3392,-0.3393,-0.3393,-0.3394,-0.3394,-0.3395,-0.3395,-0.3396,-0.3396,-0.3396,-0.3397,-0.3397,-0.3398,-0.3398,-0.3399,-0.3399,-0.3399,-0.34,-0.34,-0.3401,-0.3401,-0.3402,-0.3402,-0.3402,-0.3403,-0.3403,-0.3404,-0.3404,-0.3405,-0.3405,-0.3405,-0.3406,-0.3406,-0.3407,-0.3407,-0.3408,-0.3408,-0.3408,-0.3409,-0.3409,-0.341,-0.341,-0.3411,-0.3411,-0.3412,-0.3412,-0.3412,-0.3413,-0.3413,-0.3414,-0.3414,-0.3415,-0.3415,-0.3415,-0.3416,-0.3416,-0.3417,-0.3417,-0.3418,-0.3418,-0.3418,-0.3419,-0.3419,-0.342,-0.342,-0.3421,-0.3421,-0.3421,-0.3422,-0.3422,-0.3423,-0.3423,-0.3424,-0.3424,-0.3425,-0.3425,-0.3425,-0.3426,-0.3426,-0.3427,-0.3427,-0.3428,-0.3428,-0.3428,-0.3429,-0.3429,-0.343,-0.343,-0.3431,-0.3431,-0.3431,-0.3432,-0.3432,-0.3433,-0.3433,-0.3434,-0.3434,-0.3434,-0.3435,-0.3435,-0.3436,-0.3436,-0.3437,-0.3437,-0.3438,-0.3438,-0.3438,-0.3439,-0.3439,-0.344,-0.344,-0.3441,-0.3441,-0.3441,-0.3442,-0.3442,-0.3443,-0.3443,-0.3444,-0.3444,-0.3444,-0.3445,-0.3445,-0.3446,-0.3446,-0.3447,-0.3447,-0.3448,-0.3448,-0.3448,-0.3449,-0.3449,-0.345,-0.345,-0.3451,-0.3451,-0.3451,-0.3452,-0.3452,-0.3453,-0.3453,-0.3454,-0.3454,-0.3454,-0.3455,-0.3455,-0.3456,-0.3456,-0.3457,-0.3457,-0.3457,-0.3458,-0.3458,-0.3459,-0.3459,-0.346,-0.346,-0.346,-0.3461,-0.3461,-0.3462,-0.3462,-0.3463,-0.3463,-0.3463,-0.3464,-0.3464,-0.3465,-0.3465,-0.3466,-0.3466,-0.3467,-0.3467,-0.3467,-0.3468,-0.3468,-0.3469,-0.3469,-0.347,-0.347,-0.347,-0.3471,-0.3471,-0.3472,-0.3472,-0.3473,-0.3473,-0.3473,-0.3474,-0.3474,-0.3475,-0.3475,-0.3476,-0.3476,-0.3476,-0.3477,-0.3477,-0.3478,-0.3478,-0.3479,-0.3479,-0.3479,-0.348,-0.348,-0.3481,-0.3481,-0.3482,-0.3482,-0.3482,-0.3483,-0.3483,-0.3484,-0.3484,-0.3485,-0.3485,-0.3485,-0.3486,-0.3486,-0.3487,-0.3487,-0.3488,-0.3488,-0.3488,-0.3489,-0.3489,-0.349,-0.349,-0.3491,-0.3491,-0.3491,-0.3492,-0.3492,-0.3493,-0.3493,-0.3493,-0.3494,-0.3494,-0.3495,-0.3495,-0.3496,-0.3496,-0.3496,-0.3497,-0.3497,-0.3498,-0.3498,-0.3499,-0.3499,-0.3499,-0.35,-0.35,-0.3501,-0.3501,-0.3502,-0.3502,-0.3502,-0.3503,-0.3503,-0.3504,-0.3504,-0.3505,-0.3505,-0.3505,-0.3506,-0.3506,-0.3507,-0.3507,-0.3507,-0.3508,-0.3508,-0.3509,-0.3509,-0.351,-0.351,-0.351,-0.3511,-0.3511,-0.3512,-0.3512,-0.3513,-0.3513,-0.3513,-0.3514,-0.3514,-0.3515,-0.3515,-0.3515,-0.3516,-0.3516,-0.3517,-0.3517,-0.3518,-0.3518","m":"3.2322,3.1957,3.2104,3.2315,3.2558,3.2821,3.3099,3.3388,3.3687,3.3995,3.4314,3.4643,3.4983,3.5333,3.5693,3.6063,3.6438,3.6818,3.7201,3.7584,3.7968,3.8352,3.8735,3.9116,3.9495,3.9872,4.0247,4.0618,4.0987,4.1353,4.1716,4.2075,4.2431,4.2783,4.3131,4.3476,4.3818,4.4155,4.449,4.482,4.5148,4.5472,4.5793,4.611,4.6425,4.6736,4.7044,4.7349,4.7651,4.795,4.8245,4.8538,4.8828,4.9115,4.9399,4.968,4.9959,5.0235,5.0509,5.078,5.1049,5.1315,5.158,5.1842,5.2102,5.236,5.2616,5.287,5.3121,5.337,5.3618,5.3863,5.4107,5.4348,5.4587,5.4825,5.5061,5.5295,5.5527,5.5757,5.5986,5.6213,5.6438,5.6662,5.6883,5.7104,5.7322,5.7539,5.7755,5.7969,5.8181,5.8393,5.8602,5.881,5.9017,5.9223,5.9427,5.9629,5.9831,6.0031,6.0229,6.0426,6.0622,6.0817,6.101,6.1202,6.1393,6.1582,6.1771,6.1958,6.2143,6.2328,6.2511,6.2693,6.2874,6.3054,6.3232,6.341,6.3586,6.3761,6.3935,6.4108,6.428,6.445,6.462,6.4788,6.4956,6.5122,6.5288,6.5452,6.5615,6.5777,6.5939,6.6099,6.6258,6.6416,6.6573,6.6729,6.6884,6.7039,6.7192,6.7344,6.7495,6.7646,6.7795,6.7944,6.8091,6.8238,6.8384,6.8529,6.8673,6.8816,6.8959,6.91,6.9241,6.9381,6.952,6.9659,6.9797,6.9934,7.007,7.0205,7.034,7.0474,7.0607,7.074,7.0872,7.1003,7.1133,7.1263,7.1393,7.1521,7.1649,7.1776,7.1903,7.2029,7.2154,7.2279,7.2403,7.2527,7.265,7.2772,7.2894,7.3016,7.3136,7.3256,7.3376,7.3495,7.3614,7.3732,7.3849,7.3966,7.4082,7.4198,7.4314,7.4429,7.4543,7.4657,7.477,7.4883,7.4995,7.5107,7.5219,7.533,7.544,7.5551,7.566,7.5769,7.5878,7.5986,7.6094,7.6202,7.6309,7.6416,7.6522,7.6628,7.6733,7.6838,7.6943,7.7047,7.7151,7.7254,7.7357,7.746,7.7562,7.7664,7.7766,7.7867,7.7968,7.8068,7.8169,7.8268,7.8368,7.8467,7.8566,7.8664,7.8762,7.886,7.8957,7.9054,7.9151,7.9247,7.9343,7.9439,7.9534,7.9629,7.9724,7.9819,7.9913,8.0007,8.01,8.0193,8.0286,8.0379,8.0471,8.0563,8.0655,8.0746,8.0837,8.0928,8.1019,8.1109,8.1199,8.1289,8.1378,8.1468,8.1557,8.1645,8.1734,8.1822,8.191,8.1998,8.2085,8.2172,8.2259,8.2346,8.2432,8.2519,8.2605,8.269,8.2776,8.2861,8.2946,8.3031,8.3116,8.3201,8.3285,8.3369,8.3453,8.3536,8.362,8.3703,8.3786,8.3869,8.3952,8.4035,8.4117,8.4199,8.4281,8.4363,8.4445,8.4526,8.4607,8.4688,8.4769,8.485,8.4931,8.5011,8.5092,8.5172,8.5252,8.5332,8.5411,8.5491,8.557,8.565,8.5729,8.5808,8.5887,8.5965,8.6044,8.6122,8.6201,8.6279,8.6357,8.6435,8.6512,8.659,8.6667,8.6745,8.6822,8.6899,8.6976,8.7053,8.713,8.7207,8.7283,8.736,8.7436,8.7512,8.7588,8.7664,8.774,8.7816,8.7892,8.7968,8.8043,8.8119,8.8194,8.8269,8.8344,8.842,8.8495,8.8569,8.8644,8.8719,8.8794,8.8868,8.8943,8.9017,8.9092,8.9166,8.924,8.9314,8.9388,8.9462,8.9536,8.961,8.9684,8.9757,8.9831,8.9904,8.9978,9.0051,9.0125,9.0198,9.0271,9.0344,9.0417,9.049,9.0563,9.0636,9.0709,9.0782,9.0854,9.0927,9.0999,9.1072,9.1144,9.1217,9.1289,9.1361,9.1434,9.1506,9.1578,9.165,9.1722,9.1794,9.1866,9.1938,9.2009,9.2081,9.2153,9.2225,9.2296,9.2368,9.2439,9.2511,9.2582,9.2654,9.2725,9.2796,9.2867,9.2939,9.301,9.3081,9.3152,9.3223,9.3294,9.3365,9.3436,9.3507,9.3578,9.3649,9.372,9.379,9.3861,9.3932,9.4002,9.4073,9.4144,9.4214,9.4285,9.4355,9.4426,9.4496,9.4567,9.4637,9.4707,9.4778,9.4848,9.4918,9.4988,9.5058,9.5129,9.5199,9.5269,9.5339,9.5409,9.5479,9.5549,9.5619,9.5689,9.5759,9.5829,9.5898,9.5968,9.6038,9.6108,9.6178,9.6247,9.6317,9.6387,9.6457,9.6526,9.6596,9.6665,9.6735,9.6805,9.6874,9.6944,9.7013,9.7083,9.7152,9.7222,9.7291,9.7361,9.743,9.75,9.7569,9.7638,9.7708,9.7777,9.7846,9.7916,9.7985,9.8054,9.8124,9.8193,9.8262,9.8331,9.8401,9.847,9.8539,9.8608,9.8677,9.8746,9.8816,9.8885,9.8954,9.9023,9.9092,9.9161,9.923,9.9299,9.9368,9.9437,9.9506,9.9575,9.9644,9.9713,9.9782,9.9851,9.992,9.9989,10.0058,10.0127,10.0196,10.0265,10.0334,10.0402,10.0471,10.054,10.0609,10.0678,10.0746,10.0815,10.0884,10.0953,10.1021,10.109,10.1159,10.1227,10.1296,10.1365,10.1433,10.1502,10.157,10.1639,10.1707,10.1776,10.1845,10.1913,10.1982,10.205,10.2119,10.2187,10.2255,10.2324,10.2392,10.2461,10.2529,10.2597,10.2666,10.2734,10.2803,10.2871,10.2939,10.3008,10.3076,10.3144,10.3213,10.3281,10.3349,10.3417,10.3486,10.3554,10.3622,10.369,10.3759,10.3827,10.3895,10.3963,10.4031,10.41,10.4168,10.4236,10.4304,10.4372,10.444,10.4508,10.4577,10.4645,10.4713,10.4781,10.4849,10.4917,10.4985,10.5053,10.5121,10.5189,10.5257,10.5325,10.5393,10.5461,10.5529,10.5597,10.5665,10.5733,10.5801,10.5869,10.5937,10.6005,10.6073,10.6141,10.6209,10.6277,10.6345,10.6413,10.6481,10.6549,10.6617,10.6685,10.6753,10.6821,10.6889,10.6957,10.7025,10.7093,10.7161,10.7229,10.7297,10.7365,10.7433,10.7501,10.7569,10.7637,10.7705,10.7773,10.7841,10.7909,10.7977,10.8045,10.8113,10.8181,10.8249,10.8317,10.8385,10.8453,10.8521,10.8589,10.8657,10.8725,10.8793,10.8861,10.8929,10.8997,10.9065,10.9133,10.9202,10.927,10.9338,10.9406,10.9474,10.9542,10.961,10.9679,10.9747,10.9815,10.9883,10.9951,11.0019,11.0088,11.0156,11.0224,11.0292,11.036,11.0429,11.0497,11.0565,11.0633,11.0702,11.077,11.0838,11.0906,11.0975,11.1043,11.1111,11.118,11.1248,11.1316,11.1384,11.1453,11.1521,11.1589,11.1658,11.1726,11.1795,11.1863,11.1931,11.2,11.2068,11.2137,11.2205,11.2273,11.2342,11.241,11.2479,11.2547,11.2616,11.2684,11.2753,11.2821,11.2889,11.2958,11.3026,11.3095,11.3163,11.3232,11.33,11.3369,11.3438,11.3506,11.3575,11.3643,11.3712,11.378,11.3849,11.3917,11.3986,11.4055,11.4123,11.4192,11.426,11.4329,11.4397,11.4466,11.4535,11.4603,11.4672,11.4741,11.4809,11.4878,11.4946,11.5015,11.5084,11.5152,11.5221,11.529,11.5358,11.5427,11.5496,11.5564,11.5633,11.5702,11.577,11.5839,11.5907,11.5976,11.6045,11.6113,11.6182,11.6251,11.6319,11.6388,11.6456,11.6525,11.6594,11.6662,11.6731,11.6799,11.6868,11.6937,11.7005,11.7074,11.7142,11.7211,11.7279,11.7348,11.7416,11.7485,11.7553,11.7622,11.769,11.7759,11.7827,11.7896,11.7964,11.8033,11.8101,11.817,11.8238,11.8307,11.8375,11.8443,11.8512,11.858,11.8648,11.8717,11.8785,11.8853,11.8922,11.899,11.9058,11.9126,11.9194,11.9263,11.9331,11.9399,11.9467,11.9535,11.9603,11.9671,11.9739,11.9808,11.9876,11.9944,12.0011,12.0079,12.0147,12.0215,12.0283,12.0351,12.0419,12.0487,12.0554,12.0622,12.069,12.0758,12.0825,12.0893,12.0961,12.1028,12.1096,12.1163,12.1231,12.1298,12.1366,12.1433,12.15,12.1568,12.1635,12.1702,12.177,12.1837,12.1904,12.1971,12.2039,12.2106,12.2173,12.224,12.2307,12.2374,12.2441,12.2508,12.2575,12.2642,12.2709,12.2775,12.2842,12.2909,12.2976,12.3042,12.3109,12.3176,12.3242,12.3309,12.3375,12.3442,12.3508,12.3575,12.3641,12.3707,12.3774,12.384,12.3906,12.3973,12.4039,12.4105,12.4171,12.4237,12.4303,12.4369,12.4435,12.4501,12.4567,12.4633,12.4699,12.4765,12.4831,12.4896,12.4962,12.5028,12.5093,12.5159,12.5225,12.529,12.5356,12.5421,12.5487,12.5552,12.5617,12.5683,12.5748,12.5813,12.5879,12.5944,12.6009,12.6074,12.6139,12.6204,12.6269,12.6334,12.6399,12.6464,12.6529,12.6594,12.6659,12.6723,12.6788,12.6853,12.6918,12.6982,12.7047,12.7111,12.7176,12.724,12.7305,12.7369,12.7434,12.7498,12.7563,12.7627,12.7691,12.7755,12.782,12.7884,12.7948,12.8012,12.8076,12.814,12.8204,12.8268,12.8332,12.8396,12.846,12.8524,12.8588,12.8651,12.8715,12.8779,12.8843,12.8906,12.897,12.9033,12.9097,12.9161,12.9224,12.9288,12.9351,12.9415,12.9478,12.9541,12.9605,12.9668,12.9732,12.9795,12.9858,12.9921,12.9985,13.0048,13.0111,13.0174,13.0237,13.03,13.0363,13.0427,13.049,13.0553,13.0616,13.0679,13.0742,13.0804,13.0867,13.093,13.0993,13.1056,13.1119,13.1182,13.1245,13.1307,13.137,13.1433,13.1496,13.1558,13.1621,13.1684,13.1746,13.1809,13.1872,13.1934,13.1997,13.2059,13.2122,13.2185,13.2247,13.231,13.2372,13.2435,13.2497,13.256,13.2622,13.2684,13.2747,13.2809,13.2872,13.2934,13.2996,13.3059,13.3121,13.3183,13.3246,13.3308,13.337,13.3433,13.3495,13.3557,13.3619,13.3682,13.3744,13.3806,13.3868,13.3931,13.3993,13.4055,13.4117,13.4179,13.4242,13.4304,13.4366,13.4428,13.449,13.4552,13.4614,13.4677,13.4739,13.4801,13.4863,13.4925,13.4987,13.5049,13.5111,13.5173,13.5235,13.5297,13.5359,13.5421,13.5483,13.5545,13.5607,13.5669,13.5731,13.5793,13.5855,13.5917,13.5979,13.6041,13.6103,13.6165,13.6227,13.6289,13.6351,13.6413,13.6475,13.6537,13.6599,13.6661,13.6723,13.6785,13.6847,13.6909,13.6971,13.7033,13.7095,13.7157,13.7218,13.728,13.7342,13.7404,13.7466,13.7528,13.759,13.7652,13.7714,13.7776,13.7838,13.7899,13.7961,13.8023,13.8085,13.8147,13.8209,13.8271,13.8333,13.8395,13.8456,13.8518,13.858,13.8642,13.8704,13.8766,13.8828,13.8889,13.8951,13.9013,13.9075,13.9137,13.9199,13.9261,13.9322,13.9384,13.9446,13.9508,13.957,13.9632,13.9693,13.9755,13.9817,13.9879,13.9941,14.0003,14.0064,14.0126,14.0188,14.025,14.0312,14.0373,14.0435,14.0497,14.0559,14.0621,14.0682,14.0744,14.0806,14.0868,14.093,14.0991,14.1053,14.1115,14.1177,14.1238,14.13,14.1362,14.1424,14.1485,14.1547,14.1609,14.1671,14.1732,14.1794,14.1856,14.1917,14.1979,14.2041,14.2103,14.2164,14.2226,14.2288,14.2349,14.2411,14.2473,14.2534,14.2596,14.2658,14.2719,14.2781,14.2843,14.2904,14.2966,14.3028,14.3089,14.3151,14.3213,14.3274,14.3336,14.3397,14.3459,14.3521,14.3582,14.3644,14.3705,14.3767,14.3829,14.389,14.3952,14.4013,14.4075,14.4136,14.4198,14.4259,14.4321,14.4382,14.4444,14.4505,14.4567,14.4628,14.469,14.4751,14.4813,14.4874,14.4936,14.4997,14.5059,14.512,14.5181,14.5243,14.5304,14.5366,14.5427,14.5488,14.555,14.5611,14.5673,14.5734,14.5795,14.5857,14.5918,14.5979,14.6041,14.6102,14.6163,14.6225,14.6286,14.6347,14.6408,14.647,14.6531,14.6592,14.6653,14.6715,14.6776,14.6837,14.6898,14.696,14.7021,14.7082,14.7143,14.7204,14.7265,14.7327,14.7388,14.7449,14.751,14.7571,14.7632,14.7693,14.7754,14.7816,14.7877,14.7938,14.7999,14.806,14.8121,14.8182,14.8243,14.8304,14.8365,14.8426,14.8487,14.8548,14.8609,14.867,14.8731,14.8792,14.8853,14.8913,14.8974,14.9035,14.9096,14.9157,14.9218,14.9279,14.934,14.94,14.9461,14.9522,14.9583,14.9644,14.9704,14.9765,14.9826,14.9887,14.9948,15.0008,15.0069,15.013,15.019,15.0251,15.0312,15.0373,15.0433,15.0494,15.0555,15.0615,15.0676,15.0736,15.0797,15.0858,15.0918,15.0979,15.1039,15.11,15.1161,15.1221,15.1282,15.1342,15.1403,15.1463,15.1524,15.1584,15.1645,15.1705,15.1766,15.1826,15.1887,15.1947,15.2008,15.2068,15.2128,15.2189,15.2249,15.231,15.237,15.243,15.2491,15.2551,15.2611,15.2672,15.2732,15.2792,15.2853,15.2913,15.2973,15.3034,15.3094,15.3154,15.3214,15.3275,15.3335,15.3395,15.3455,15.3516,15.3576,15.3636,15.3696,15.3756,15.3817,15.3877,15.3937,15.3997,15.4057,15.4117,15.4178,15.4238,15.4298,15.4358,15.4418,15.4478,15.4538,15.4598,15.4658,15.4719,15.4779,15.4839,15.4899,15.4959,15.5019,15.5079,15.5139,15.5199,15.5259,15.5319,15.5379,15.5439,15.5499,15.5559,15.5619,15.5679,15.5739,15.5799,15.5859,15.5918,15.5978,15.6038,15.6098,15.6158,15.6218,15.6278,15.6338,15.6398,15.6458,15.6517,15.6577,15.6637,15.6697,15.6757,15.6817,15.6877,15.6936,15.6996,15.7056,15.7116,15.7176,15.7236,15.7295,15.7355,15.7415,15.7475,15.7534,15.7594,15.7654,15.7714,15.7774,15.7833,15.7893,15.7953,15.8013,15.8072,15.8132,15.8192,15.8252,15.8311,15.8371,15.8431,15.849,15.855,15.861,15.8669,15.8729,15.8789,15.8849,15.8908,15.8968,15.9028,15.9087,15.9147,15.9207,15.9266,15.9326,15.9386,15.9445,15.9505,15.9565,15.9624,15.9684,15.9744,15.9803,15.9863,15.9922,15.9982,16.0042,16.0101,16.0161,16.0221,16.028,16.034,16.0399,16.0459,16.0519,16.0578,16.0638,16.0697,16.0757,16.0817,16.0876,16.0936,16.0995,16.1055,16.1115,16.1174,16.1234,16.1293,16.1353,16.1413,16.1472,16.1532,16.1591,16.1651,16.171,16.177,16.1829,16.1889,16.1949,16.2008,16.2068,16.2127,16.2187,16.2246,16.2306,16.2365,16.2425,16.2485,16.2544,16.2604,16.2663,16.2723,16.2782,16.2842,16.2901,16.2961,16.302,16.308,16.314,16.3199,16.3259,16.3318,16.3378,16.3437,16.3497,16.3556,16.3616,16.3675,16.3735,16.3794,16.3854,16.3913,16.3973,16.4032,16.4092,16.4151,16.4211,16.427,16.433,16.4389,16.4449,16.4508,16.4568,16.4627,16.4687,16.4746,16.4806,16.4865,16.4925,16.4984,16.5044,16.5103,16.5163,16.5222,16.5282,16.5341,16.5401,16.546,16.552,16.5579,16.5639,16.5698,16.5758,16.5817,16.5876,16.5936,16.5995,16.6055,16.6114,16.6174,16.6233,16.6293,16.6352,16.6412,16.6471,16.653,16.659,16.6649,16.6709,16.6768,16.6828,16.6887,16.6947,16.7006,16.7065,16.7125,16.7184,16.7244,16.7303,16.7363,16.7422,16.7481,16.7541,16.76,16.766,16.7719,16.7778,16.7838,16.7897,16.7957,16.8016,16.8075,16.8135,16.8194,16.8254,16.8313,16.8372,16.8432,16.8491,16.855,16.861,16.8669,16.8729,16.8788,16.8847,16.8907,16.8966,16.9025,16.9085,16.9144,16.9203,16.9263,16.9322,16.9381,16.9441,16.95,16.9559,16.9619,16.9678,16.9737,16.9796,16.9856,16.9915,16.9974,17.0034,17.0093,17.0152,17.0211,17.0271,17.033,17.0389,17.0448,17.0508,17.0567,17.0626,17.0685,17.0744,17.0804,17.0863,17.0922,17.0981,17.104,17.11,17.1159,17.1218,17.1277,17.1336,17.1395,17.1455,17.1514,17.1573,17.1632,17.1691,17.175,17.1809,17.1868,17.1927,17.1987,17.2046,17.2105,17.2164,17.2223,17.2282,17.2341,17.24,17.2459,17.2518,17.2577,17.2636,17.2695,17.2754,17.2813,17.2872,17.2931,17.299,17.3049,17.3108,17.3167,17.3226,17.3285,17.3344,17.3402,17.3461,17.352,17.3579,17.3638,17.3697,17.3756,17.3815,17.3873,17.3932,17.3991,17.405,17.4109,17.4167,17.4226,17.4285,17.4344,17.4403,17.4461,17.452,17.4579,17.4637,17.4696,17.4755,17.4814,17.4872,17.4931,17.499,17.5048,17.5107,17.5166,17.5224,17.5283,17.5341,17.54,17.5459,17.5517,17.5576,17.5634,17.5693,17.5751,17.581,17.5868,17.5927,17.5985,17.6044,17.6102,17.6161,17.6219,17.6278,17.6336,17.6394,17.6453,17.6511,17.657,17.6628,17.6686,17.6745,17.6803,17.6861,17.692,17.6978,17.7036,17.7095,17.7153,17.7211,17.7269,17.7328,17.7386,17.7444,17.7502,17.7561,17.7619,17.7677,17.7735,17.7793,17.7851,17.791,17.7968,17.8026,17.8084,17.8142,17.82,17.8258,17.8316,17.8374,17.8432,17.849,17.8548,17.8606,17.8664,17.8722,17.878,17.8838,17.8896,17.8954,17.9012,17.907,17.9128,17.9186,17.9243,17.9301,17.9359,17.9417,17.9475,17.9533,17.959,17.9648,17.9706,17.9764,17.9821,17.9879,17.9937,17.9995,18.0052,18.011,18.0168,18.0225,18.0283,18.0341,18.0398,18.0456,18.0513,18.0571,18.0629,18.0686,18.0744,18.0801,18.0859,18.0916,18.0974,18.1031,18.1089,18.1146,18.1204,18.1261,18.1319,18.1376,18.1434,18.1491,18.1548,18.1606,18.1663,18.172,18.1778,18.1835,18.1892,18.195,18.2007,18.2064,18.2122,18.2179","s":"0.14171,0.14578,0.14637,0.14657,0.14658,0.14646,0.14626,0.146,0.14569,0.14534,0.14498,0.14459,0.1442,0.1438,0.14339,0.14299,0.14258,0.14218,0.14177,0.14138,0.14098,0.1406,0.14021,0.13984,0.13947,0.1391,0.13875,0.1384,0.13805,0.13771,0.13738,0.13706,0.13674,0.13643,0.13613,0.13583,0.13554,0.13526,0.13498,0.1347,0.13444,0.13418,0.13392,0.13367,0.13342,0.13318,0.13295,0.13272,0.1325,0.13228,0.13206,0.13185,0.13165,0.13145,0.13125,0.13106,0.13087,0.13068,0.1305,0.13033,0.13015,0.12998,0.12982,0.12966,0.1295,0.12934,0.12919,0.12904,0.12889,0.12875,0.12861,0.12847,0.12834,0.12821,0.12808,0.12795,0.12783,0.1277,0.12758,0.12747,0.12735,0.12724,0.12713,0.12702,0.12691,0.12681,0.12671,0.1266,0.12651,0.12641,0.12631,0.12622,0.12613,0.12604,0.12595,0.12586,0.12577,0.12569,0.12561,0.12553,0.12545,0.12537,0.12529,0.12522,0.12514,0.12507,0.125,0.12493,0.12486,0.12479,0.12472,0.12466,0.12459,0.12453,0.12447,0.12441,0.12435,0.12429,0.12423,0.12417,0.12412,0.12406,0.12401,0.12395,0.1239,0.12385,0.1238,0.12375,0.1237,0.12365,0.1236,0.12355,0.12351,0.12346,0.12342,0.12337,0.12333,0.12329,0.12325,0.12321,0.12317,0.12313,0.12309,0.12305,0.12301,0.12298,0.12294,0.12291,0.12287,0.12284,0.12281,0.12277,0.12274,0.12271,0.12268,0.12265,0.12262,0.12259,0.12256,0.12254,0.12251,0.12248,0.12246,0.12243,0.12241,0.12238,0.12236,0.12234,0.12231,0.12229,0.12227,0.12225,0.12223,0.12221,0.12219,0.12217,0.12215,0.12214,0.12212,0.1221,0.12208,0.12207,0.12205,0.12204,0.12202,0.12201,0.122,0.12198,0.12197,0.12196,0.12195,0.12194,0.12192,0.12191,0.1219,0.12189,0.12188,0.12188,0.12187,0.12186,0.12185,0.12184,0.12184,0.12183,0.12182,0.12182,0.12181,0.12181,0.1218,0.1218,0.12179,0.12179,0.12179,0.12178,0.12178,0.12178,0.12177,0.12177,0.12177,0.12177,0.12177,0.12177,0.12177,0.12176,0.12176,0.12176,0.12176,0.12177,0.12177,0.12177,0.12177,0.12177,0.12177,0.12177,0.12178,0.12178,0.12178,0.12178,0.12179,0.12179,0.12179,0.1218,0.1218,0.1218,0.12181,0.12181,0.12182,0.12182,0.12182,0.12183,0.12183,0.12184,0.12185,0.12185,0.12186,0.12186,0.12187,0.12187,0.12188,0.12189,0.12189,0.1219,0.1219,0.12191,0.12192,0.12192,0.12193,0.12194,0.12194,0.12195,0.12196,0.12197,0.12197,0.12198,0.12199,0.12199,0.122,0.12201,0.12202,0.12202,0.12203,0.12204,0.12205,0.12206,0.12206,0.12207,0.12208,0.12209,0.12209,0.1221,0.12211,0.12212,0.12213,0.12213,0.12214,0.12215,0.12216,0.12217,0.12218,0.12218,0.12219,0.1222,0.12221,0.12222,0.12222,0.12223,0.12224,0.12225,0.12226,0.12227,0.12227,0.12228,0.12229,0.1223,0.12231,0.12231,0.12232,0.12233,0.12234,0.12235,0.12235,0.12236,0.12237,0.12238,0.12239,0.12239,0.1224,0.12241,0.12242,0.12243,0.12243,0.12244,0.12245,0.12246,0.12246,0.12247,0.12248,0.12249,0.12249,0.1225,0.12251,0.12252,0.12252,0.12253,0.12254,0.12254,0.12255,0.12256,0.12256,0.12257,0.12258,0.12259,0.12259,0.1226,0.12261,0.12261,0.12262,0.12262,0.12263,0.12264,0.12264,0.12265,0.12266,0.12266,0.12267,0.12267,0.12268,0.12269,0.12269,0.1227,0.1227,0.12271,0.12272,0.12272,0.12273,0.12273,0.12274,0.12274,0.12275,0.12275,0.12276,0.12276,0.12277,0.12277,0.12278,0.12278,0.12279,0.12279,0.1228,0.1228,0.12281,0.12281,0.12282,0.12282,0.12282,0.12283,0.12283,0.12284,0.12284,0.12285,0.12285,0.12285,0.12286,0.12286,0.12287,0.12287,0.12287,0.12288,0.12288,0.12288,0.12289,0.12289,0.12289,0.1229,0.1229,0.1229,0.12291,0.12291,0.12291,0.12292,0.12292,0.12292,0.12292,0.12293,0.12293,0.12293,0.12294,0.12294,0.12294,0.12294,0.12295,0.12295,0.12295,0.12295,0.12295,0.12296,0.12296,0.12296,0.12296,0.12296,0.12297,0.12297,0.12297,0.12297,0.12297,0.12298,0.12298,0.12298,0.12298,0.12298,0.12298,0.12299,0.12299,0.12299,0.12299,0.12299,0.12299,0.12299,0.123,0.123,0.123,0.123,0.123,0.123,0.123,0.123,0.12301,0.12301,0.12301,0.12301,0.12301,0.12301,0.12301,0.12301,0.12301,0.12302,0.12302,0.12302,0.12302,0.12302,0.12302,0.12302,0.12302,0.12302,0.12302,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12303,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12304,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12305,0.12306,0.12306,0.12306,0.12306,0.12306,0.12306,0.12306,0.12306,0.12306,0.12307,0.12307,0.12307,0.12307,0.12307,0.12307,0.12307,0.12307,0.12308,0.12308,0.12308,0.12308,0.12308,0.12308,0.12308,0.12309,0.12309,0.12309,0.12309,0.12309,0.12309,0.12309,0.1231,0.1231,0.1231,0.1231,0.1231,0.1231,0.12311,0.12311,0.12311,0.12311,0.12311,0.12311,0.12312,0.12312,0.12312,0.12312,0.12312,0.12313,0.12313,0.12313,0.12313,0.12313,0.12314,0.12314,0.12314,0.12314,0.12314,0.12315,0.12315,0.12315,0.12315,0.12316,0.12316,0.12316,0.12316,0.12316,0.12317,0.12317,0.12317,0.12317,0.12318,0.12318,0.12318,0.12319,0.12319,0.12319,0.12319,0.1232,0.1232,0.1232,0.1232,0.12321,0.12321,0.12321,0.12322,0.12322,0.12322,0.12323,0.12323,0.12323,0.12324,0.12324,0.12324,0.12325,0.12325,0.12325,0.12326,0.12326,0.12326,0.12327,0.12327,0.12327,0.12328,0.12328,0.12328,0.12329,0.12329,0.1233,0.1233,0.1233,0.12331,0.12331,0.12332,0.12332,0.12332,0.12333,0.12333,0.12334,0.12334,0.12335,0.12335,0.12336,0.12336,0.12336,0.12337,0.12337,0.12338,0.12338,0.12339,0.12339,0.1234,0.1234,0.12341,0.12341,0.12342,0.12342,0.12343,0.12343,0.12344,0.12344,0.12345,0.12345,0.12346,0.12346,0.12347,0.12347,0.12348,0.12348,0.12349,0.1235,0.1235,0.12351,0.12351,0.12352,0.12352,0.12353,0.12353,0.12354,0.12355,0.12355,0.12356,0.12356,0.12357,0.12358,0.12358,0.12359,0.12359,0.1236,0.12361,0.12361,0.12362,0.12362,0.12363,0.12364,0.12364,0.12365,0.12366,0.12366,0.12367,0.12367,0.12368,0.12369,0.12369,0.1237,0.12371,0.12371,0.12372,0.12373,0.12373,0.12374,0.12375,0.12375,0.12376,0.12377,0.12377,0.12378,0.12379,0.12379,0.1238,0.12381,0.12382,0.12382,0.12383,0.12384,0.12384,0.12385,0.12386,0.12387,0.12387,0.12388,0.12389,0.12389,0.1239,0.12391,0.12392,0.12392,0.12393,0.12394,0.12395,0.12395,0.12396,0.12397,0.12398,0.12399,0.12399,0.124,0.12401,0.12402,0.12402,0.12403,0.12404,0.12405,0.12406,0.12406,0.12407,0.12408,0.12409,0.1241,0.1241,0.12411,0.12412,0.12413,0.12414,0.12415,0.12415,0.12416,0.12417,0.12418,0.12419,0.1242,0.12421,0.12421,0.12422,0.12423,0.12424,0.12425,0.12426,0.12427,0.12428,0.12429,0.12429,0.1243,0.12431,0.12432,0.12433,0.12434,0.12435,0.12436,0.12437,0.12438,0.12439,0.1244,0.12441,0.12441,0.12442,0.12443,0.12444,0.12445,0.12446,0.12447,0.12448,0.12449,0.1245,0.12451,0.12452,0.12453,0.12454,0.12455,0.12456,0.12457,0.12458,0.12459,0.1246,0.12461,0.12462,0.12463,0.12465,0.12466,0.12467,0.12468,0.12469,0.1247,0.12471,0.12472,0.12473,0.12474,0.12475,0.12476,0.12477,0.12479,0.1248,0.12481,0.12482,0.12483,0.12484,0.12485,0.12486,0.12487,0.12489,0.1249,0.12491,0.12492,0.12493,0.12494,0.12495,0.12497,0.12498,0.12499,0.125,0.12501,0.12503,0.12504,0.12505,0.12506,0.12507,0.12509,0.1251,0.12511,0.12512,0.12513,0.12515,0.12516,0.12517,0.12518,0.1252,0.12521,0.12522,0.12523,0.12525,0.12526,0.12527,0.12528,0.1253,0.12531,0.12532,0.12533,0.12535,0.12536,0.12537,0.12539,0.1254,0.12541,0.12543,0.12544,0.12545,0.12547,0.12548,0.12549,0.12551,0.12552,0.12553,0.12555,0.12556,0.12557,0.12559,0.1256,0.12561,0.12563,0.12564,0.12566,0.12567,0.12568,0.1257,0.12571,0.12573,0.12574,0.12575,0.12577,0.12578,0.1258,0.12581,0.12583,0.12584,0.12585,0.12587,0.12588,0.1259,0.12591,0.12593,0.12594,0.12596,0.12597,0.12599,0.126,0.12602,0.12603,0.12605,0.12606,0.12608,0.12609,0.12611,0.12612,0.12614,0.12615,0.12617,0.12618,0.1262,0.12621,0.12623,0.12625,0.12626,0.12628,0.12629,0.12631,0.12632,0.12634,0.12636,0.12637,0.12639,0.1264,0.12642,0.12644,0.12645,0.12647,0.12648,0.1265,0.12652,0.12653,0.12655,0.12656,0.12658,0.1266,0.12661,0.12663,0.12665,0.12666,0.12668,0.1267,0.12671,0.12673,0.12675,0.12676,0.12678,0.1268,0.12681,0.12683,0.12685,0.12687,0.12688,0.1269,0.12692,0.12693,0.12695,0.12697,0.12699,0.127,0.12702,0.12704,0.12706,0.12707,0.12709,0.12711,0.12713,0.12714,0.12716,0.12718,0.1272,0.12721,0.12723,0.12725,0.12727,0.12729,0.1273,0.12732,0.12734,0.12736,0.12738,0.12739,0.12741,0.12743,0.12745,0.12747,0.12749,0.1275,0.12752,0.12754,0.12756,0.12758,0.1276,0.12762,0.12763,0.12765,0.12767,0.12769,0.12771,0.12773,0.12775,0.12777,0.12779,0.12781,0.12782,0.12784,0.12786,0.12788,0.1279,0.12792,0.12794,0.12796,0.12798,0.128,0.12802,0.12804,0.12806,0.12808,0.1281,0.12812,0.12814,0.12816,0.12818,0.12819,0.12821,0.12823,0.12825,0.12827,0.12829,0.12832,0.12834,0.12836,0.12838,0.1284,0.12842,0.12844,0.12846,0.12848,0.1285,0.12852,0.12854,0.12856,0.12858,0.1286,0.12862,0.12864,0.12866,0.12868,0.12871,0.12873,0.12875,0.12877,0.12879,0.12881,0.12883,0.12885,0.12887,0.1289,0.12892,0.12894,0.12896,0.12898,0.129,0.12902,0.12905,0.12907,0.12909,0.12911,0.12913,0.12915,0.12918,0.1292,0.12922,0.12924,0.12926,0.12929,0.12931,0.12933,0.12935,0.12937,0.1294,0.12942,0.12944,0.12946,0.12948,0.12951,0.12953,0.12955,0.12957,0.1296,0.12962,0.12964,0.12967,0.12969,0.12971,0.12973,0.12976,0.12978,0.1298,0.12982,0.12985,0.12987,0.12989,0.12992,0.12994,0.12996,0.12999,0.13001,0.13003,0.13006,0.13008,0.1301,0.13013,0.13015,0.13017,0.1302,0.13022,0.13024,0.13027,0.13029,0.13032,0.13034,0.13036,0.13039,0.13041,0.13043,0.13046,0.13048,0.13051,0.13053,0.13055,0.13058,0.1306,0.13063,0.13065,0.13068,0.1307,0.13072,0.13075,0.13077,0.1308,0.13082,0.13085,0.13087,0.1309,0.13092,0.13095,0.13097,0.13099,0.13102,0.13104,0.13107,0.13109,0.13112,0.13114,0.13117,0.13119,0.13122,0.13124,0.13127,0.13129,0.13132,0.13134,0.13137,0.1314,0.13142,0.13145,0.13147,0.1315,0.13152,0.13155,0.13157,0.1316,0.13162,0.13165,0.13167,0.1317,0.13173,0.13175,0.13178,0.1318,0.13183,0.13185,0.13188,0.13191,0.13193,0.13196,0.13198,0.13201,0.13204,0.13206,0.13209,0.13211,0.13214,0.13217,0.13219,0.13222,0.13225,0.13227,0.1323,0.13232,0.13235,0.13238,0.1324,0.13243,0.13246,0.13248,0.13251,0.13254,0.13256,0.13259,0.13262,0.13264,0.13267,0.13269,0.13272,0.13275,0.13278,0.1328,0.13283,0.13286,0.13288,0.13291,0.13294,0.13296,0.13299,0.13302,0.13304,0.13307,0.1331,0.13312,0.13315,0.13318,0.13321,0.13323,0.13326,0.13329,0.13331,0.13334,0.13337,0.13339,0.13342,0.13345,0.13348,0.1335,0.13353,0.13356,0.13359,0.13361,0.13364,0.13367,0.13369,0.13372,0.13375,0.13378,0.1338,0.13383,0.13386,0.13389,0.13391,0.13394,0.13397,0.134,0.13402,0.13405,0.13408,0.13411,0.13413,0.13416,0.13419,0.13422,0.13425,0.13427,0.1343,0.13433,0.13436,0.13438,0.13441,0.13444,0.13447,0.13449,0.13452,0.13455,0.13458,0.13461,0.13463,0.13466,0.13469,0.13472,0.13474,0.13477,0.1348,0.13483,0.13486,0.13488,0.13491,0.13494,0.13497,0.135,0.13502,0.13505,0.13508,0.13511,0.13514,0.13516,0.13519,0.13522,0.13525,0.13527,0.1353,0.13533,0.13536,0.13539,0.13541,0.13544,0.13547,0.1355,0.13553,0.13555,0.13558,0.13561,0.13564,0.13567,0.13569,0.13572,0.13575,0.13578,0.13581,0.13584,0.13586,0.13589,0.13592,0.13595,0.13598,0.136,0.13603,0.13606,0.13609,0.13612,0.13614,0.13617,0.1362,0.13623,0.13626,0.13628,0.13631,0.13634,0.13637,0.1364,0.13642,0.13645,0.13648,0.13651,0.13654,0.13656,0.13659,0.13662,0.13665,0.13668,0.1367,0.13673,0.13676,0.13679,0.13682,0.13684,0.13687,0.1369,0.13693,0.13696,0.13698,0.13701,0.13704,0.13707,0.1371,0.13712,0.13715,0.13718,0.13721,0.13724,0.13726,0.13729,0.13732,0.13735,0.13737,0.1374,0.13743,0.13746,0.13749,0.13751,0.13754,0.13757,0.1376,0.13763,0.13765,0.13768,0.13771,0.13774,0.13776,0.13779,0.13782,0.13785,0.13788,0.1379,0.13793,0.13796,0.13799,0.13801,0.13804,0.13807,0.1381,0.13813,0.13815,0.13818,0.13821,0.13824,0.13826,0.13829,0.13832,0.13835,0.13838,0.1384,0.13843,0.13846,0.13849,0.13851,0.13854,0.13857,0.1386,0.13862,0.13865,0.13868,0.13871,0.13873,0.13876,0.13879,0.13882,0.13884,0.13887,0.1389,0.13893,0.13895,0.13898,0.13901,0.13904,0.13907,0.13909,0.13912,0.13915,0.13918,0.1392,0.13923,0.13926,0.13928,0.13931,0.13934,0.13937,0.13939,0.13942,0.13945,0.13948,0.1395,0.13953,0.13956,0.13959,0.13961,0.13964,0.13967,0.1397,0.13972,0.13975,0.13978,0.1398,0.13983,0.13986,0.13989,0.13991,0.13994,0.13997,0.14,0.14002,0.14005,0.14008,0.1401,0.14013,0.14016,0.14019,0.14021,0.14024,0.14027,0.14029,0.14032,0.14035,0.14038,0.1404,0.14043,0.14046,0.14048,0.14051,0.14054,0.14056,0.14059,0.14062,0.14065,0.14067,0.1407,0.14073,0.14075,0.14078,0.14081,0.14083,0.14086,0.14089,0.14091,0.14094,0.14097,0.141,0.14102,0.14105,0.14108,0.1411,0.14113,0.14116,0.14118,0.14121,0.14124,0.14126,0.14129,0.14132,0.14134,0.14137,0.1414,0.14142,0.14145,0.14148,0.1415,0.14153,0.14156,0.14158,0.14161,0.14164,0.14166,0.14169,0.14172,0.14174,0.14177,0.14179,0.14182,0.14185,0.14187,0.1419,0.14193,0.14195,0.14198,0.14201,0.14203,0.14206,0.14209,0.14211,0.14214,0.14216,0.14219,0.14222,0.14224,0.14227,0.1423,0.14232,0.14235,0.14237,0.1424,0.14243,0.14245,0.14248,0.14251,0.14253,0.14256,0.14258,0.14261,0.14264,0.14266,0.14269,0.14271,0.14274,0.14277,0.14279,0.14282,0.14284,0.14287,0.1429,0.14292,0.14295,0.14297,0.143,0.14303,0.14305,0.14308,0.1431,0.14313,0.14315,0.14318,0.14321,0.14323,0.14326,0.14328,0.14331,0.14334,0.14336,0.14339,0.14341,0.14344,0.14346,0.14349,0.14352,0.14354,0.14357,0.14359,0.14362,0.14364,0.14367,0.14369,0.14372,0.14375,0.14377,0.1438,0.14382,0.14385,0.14387,0.1439,0.14392,0.14395,0.14398,0.144,0.14403,0.14405,0.14408,0.1441,0.14413,0.14415,0.14418,0.1442,0.14423,0.14426,0.14428,0.14431,0.14433,0.14436,0.14438,0.14441,0.14443,0.14446,0.14448,0.14451,0.14453,0.14456,0.14458,0.14461,0.14463,0.14466,0.14468,0.14471,0.14473,0.14476,0.14479,0.14481,0.14484,0.14486,0.14489,0.14491,0.14494,0.14496,0.14499,0.14501,0.14504,0.14506,0.14509,0.14511,0.14514,0.14516,0.14519,0.14521,0.14524,0.14526,0.14529,0.14531,0.14534,0.14536,0.14539,0.14541,0.14544,0.14546,0.14549,0.14551,0.14553,0.14556,0.14558,0.14561,0.14563,0.14566,0.14568,0.14571,0.14573,0.14576,0.14578,0.14581,0.14583,0.14586,0.14588,0.14591,0.14593,0.14596,0.14598,0.146,0.14603,0.14605,0.14608,0.1461,0.14613,0.14615,0.14618,0.1462,0.14623,0.14625,0.14628,0.1463,0.14632,0.14635,0.14637,0.1464,0.14642,0.14645,0.14647,0.1465,0.14652,0.14654,0.14657,0.14659,0.14662,0.14664,0.14667,0.14669,0.14672,0.14674,0.14676,0.14679,0.14681,0.14684,0.14686,0.14689,0.14691,0.14693,0.14696,0.14698,0.14701,0.14703,0.14706,0.14708,0.1471,0.14713,0.14715,0.14718,0.1472,0.14722,0.14725,0.14727,0.1473,0.14732,0.14735,0.14737,0.14739,0.14742,0.14744,0.14747,0.14749,0.14751,0.14754,0.14756,0.14759,0.14761,0.14763,0.14766,0.14768,0.14771,0.14773,0.14775,0.14778,0.1478,0.14783,0.14785,0.14787,0.1479,0.14792,0.14794,0.14797,0.14799,0.14802,0.14804,0.14806,0.14809,0.14811,0.14814,0.14816,0.14818,0.14821"}},"lhfa06":{"L":{"start":0.0,"step":1.0,"n":1827,"l":"1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1","m":"49.8842,50.0601,50.2359,50.4118,50.5876,50.7635,50.9393,51.1152,51.291,51.4669,51.6427,51.8186,51.9944,52.1702,52.3461,52.4978,52.6488,52.799,52.9483,53.0967,53.2441,53.3905,53.536,53.6805,53.8239,53.9664,54.1079,54.2485,54.3881,54.5268,54.6645,54.8012,54.9368,55.0714,55.2049,55.3374,55.4688,55.5992,55.7285,55.8568,55.9841,56.1104,56.2357,56.3599,56.4833,56.6056,56.7269,56.8472,56.9666,57.0851,57.2026,57.3192,57.4349,57.5497,57.6637,57.7767,57.8889,58.0003,58.1109,58.2207,58.3299,58.4384,58.5463,58.6536,58.7603,58.8664,58.9718,59.0766,59.1808,59.2843,59.3872,59.4894,59.591,59.692,59.7923,59.892,59.991,60.0894,60.1872,60.2843,60.3808,60.4767,60.5719,60.6665,60.7605,60.8539,60.9466,61.0388,61.1303,61.2212,61.3115,61.4013,61.4904,61.579,61.667,61.7543,61.8411,61.9274,62.013,62.0981,62.1826,62.2665,62.3499,62.4327,62.5149,62.5966,62.6778,62.7584,62.8384,62.918,62.9969,63.0754,63.1533,63.2307,63.3076,63.3839,63.4598,63.5351,63.6099,63.6842,63.758,63.8313,63.9041,63.9765,64.0483,64.1197,64.1906,64.261,64.331,64.4006,64.4697,64.5383,64.6066,64.6744,64.7418,64.8088,64.8755,64.9417,65.0075,65.073,65.138,65.2027,65.2671,65.331,65.3946,65.4579,65.5208,65.5834,65.6456,65.7075,65.769,65.8303,65.8912,65.9518,66.0121,66.0721,66.1317,66.1911,66.2502,66.3089,66.3674,66.4256,66.4835,66.5412,66.5985,66.6556,66.7125,66.7691,66.8254,66.8815,66.9373,66.993,67.0483,67.1035,67.1584,67.2132,67.2677,67.3219,67.376,67.4299,67.4836,67.5371,67.5904,67.6435,67.6964,67.7491,67.8017,67.8541,67.9062,67.9583,68.0101,68.0618,68.1133,68.1647,68.2158,68.2669,68.3177,68.3685,68.419,68.4695,68.5198,68.5699,68.6199,68.6698,68.7195,68.7691,68.8186,68.8679,68.9171,68.9662,69.0152,69.0641,69.1128,69.1615,69.21,69.2584,69.3067,69.3549,69.4031,69.4511,69.499,69.5468,69.5945,69.6421,69.6896,69.737,69.7844,69.8316,69.8787,69.9258,69.9728,70.0197,70.0665,70.1132,70.1599,70.2064,70.2529,70.2994,70.3457,70.392,70.4382,70.4843,70.5304,70.5764,70.6224,70.6683,70.7141,70.7598,70.8055,70.8511,70.8967,70.9422,70.9876,71.033,71.0783,71.1235,71.1687,71.2138,71.2589,71.3039,71.3488,71.3937,71.4385,71.4832,71.5279,71.5725,71.6171,71.6616,71.706,71.7504,71.7947,71.839,71.8832,71.9273,71.9714,72.0154,72.0594,72.1033,72.1472,72.1909,72.2347,72.2783,72.3219,72.3655,72.4089,72.4523,72.4957,72.539,72.5822,72.6253,72.6684,72.7115,72.7544,72.7974,72.8402,72.883,72.9257,72.9684,73.011,73.0535,73.096,73.1384,73.1808,73.2231,73.2653,73.3075,73.3497,73.3917,73.4337,73.4757,73.5176,73.5594,73.6012,73.6429,73.6845,73.7261,73.7677,73.8091,73.8506,73.8919,73.9333,73.9745,74.0157,74.0569,74.0979,74.139,74.18,74.2209,74.2618,74.3026,74.3433,74.3841,74.4247,74.4653,74.5059,74.5464,74.5868,74.6272,74.6676,74.7079,74.7481,74.7883,74.8285,74.8686,74.9086,74.9486,74.9886,75.0285,75.0683,75.1081,75.1479,75.1876,75.2273,75.2669,75.3065,75.346,75.3855,75.425,75.4644,75.5037,75.5431,75.5824,75.6216,75.6608,75.6999,75.7391,75.7781,75.8172,75.8562,75.8951,75.934,75.9729,76.0117,76.0505,76.0892,76.1279,76.1665,76.2051,76.2437,76.2822,76.3207,76.3591,76.3975,76.4358,76.4741,76.5124,76.5506,76.5888,76.6269,76.665,76.703,76.741,76.779,76.8169,76.8548,76.8926,76.9304,76.9682,77.0059,77.0435,77.0812,77.1187,77.1563,77.1938,77.2313,77.2687,77.306,77.3434,77.3807,77.4179,77.4551,77.4923,77.5295,77.5665,77.6036,77.6406,77.6776,77.7145,77.7514,77.7883,77.8251,77.8618,77.8986,77.9353,77.9719,78.0085,78.0451,78.0817,78.1182,78.1546,78.1911,78.2275,78.2638,78.3001,78.3364,78.3727,78.4089,78.4451,78.4812,78.5173,78.5534,78.5894,78.6254,78.6614,78.6973,78.7332,78.7691,78.8049,78.8407,78.8764,78.9122,78.9479,78.9835,79.0191,79.0547,79.0903,79.1258,79.1613,79.1968,79.2322,79.2676,79.303,79.3383,79.3736,79.4089,79.4441,79.4793,79.5145,79.5496,79.5847,79.6198,79.6548,79.6898,79.7248,79.7598,79.7947,79.8296,79.8644,79.8993,79.9341,79.9688,80.0036,80.0383,80.0729,80.1076,80.1422,80.1768,80.2113,80.2459,80.2804,80.3148,80.3493,80.3837,80.4181,80.4524,80.4867,80.521,80.5553,80.5895,80.6237,80.6578,80.692,80.7261,80.7602,80.7942,80.8282,80.8622,80.8961,80.9301,80.964,80.9978,81.0317,81.0655,81.0992,81.133,81.1667,81.2004,81.234,81.2677,81.3013,81.3348,81.3684,81.4019,81.4353,81.4688,81.5022,81.5356,81.569,81.6023,81.6356,81.6689,81.7021,81.7353,81.7685,81.8017,81.8348,81.8679,81.9009,81.934,81.967,82,82.0329,82.0659,82.0987,82.1316,82.1644,82.1973,82.23,82.2628,82.2955,82.3282,82.3609,82.3935,82.4261,82.4587,82.4912,82.5237,82.5562,82.5887,82.6211,82.6535,82.6859,82.7182,82.7505,82.7828,82.8151,82.8473,82.8795,82.9117,82.9438,82.9759,83.008,83.04,83.0721,83.1041,83.136,83.168,83.1999,83.2318,83.2637,83.2955,83.3273,83.3591,83.3908,83.4226,83.4543,83.4859,83.5176,83.5492,83.5808,83.6124,83.6439,83.6754,83.7069,83.7384,83.7698,83.8012,83.8326,83.864,83.8953,83.9267,83.9579,83.9892,84.0205,84.0517,84.0829,84.114,84.1452,84.1763,84.2074,84.2385,84.2695,84.3006,84.3316,84.3626,84.3935,84.4245,84.4554,84.4862,84.5171,84.5479,84.5787,84.6095,84.6403,84.671,84.7017,84.7324,84.7631,84.7937,84.8243,84.8549,84.8855,84.916,84.9465,84.977,85.0075,85.0379,85.0683,85.0987,85.1291,85.1594,85.1897,85.22,85.2503,85.2805,85.3108,85.341,85.3711,85.4013,85.4314,85.4615,85.4916,85.5217,85.5517,85.5817,85.6117,85.6417,85.6716,85.7015,85.7314,85.7613,85.7912,85.821,85.8508,85.8806,85.9104,85.9401,85.9698,85.9995,86.0292,86.0589,86.0885,86.1181,86.1477,86.1773,86.2068,86.2363,86.2659,86.2954,86.3248,86.3543,86.3837,86.4131,86.4425,86.4719,86.5012,86.5306,86.5599,86.5892,86.6184,86.6477,86.6769,86.7061,86.7353,86.7645,86.7937,86.8228,86.8519,86.881,86.9101,86.9392,86.9682,86.9972,87.0262,87.0552,87.0842,87.1131,87.142,87.1709,87.1998,87.2287,87.2575,87.2863,87.3151,87.3439,87.3727,87.4014,87.4302,87.4589,87.4876,87.5162,87.5449,87.5735,87.6021,87.6307,87.6593,87.6878,87.7164,87.7449,87.7734,87.8018,87.1303,87.1587,87.1871,87.2155,87.2439,87.2722,87.3006,87.3289,87.3571,87.3854,87.4136,87.4419,87.4701,87.4982,87.5264,87.5545,87.5826,87.6107,87.6388,87.6668,87.6948,87.7228,87.7508,87.7788,87.8067,87.8346,87.8625,87.8903,87.9181,87.946,87.9737,88.0015,88.0292,88.057,88.0846,88.1123,88.14,88.1676,88.1952,88.2228,88.2503,88.2778,88.3053,88.3328,88.3603,88.3877,88.4151,88.4425,88.4699,88.4972,88.5245,88.5518,88.5791,88.6063,88.6335,88.6607,88.6879,88.715,88.7422,88.7693,88.7964,88.8234,88.8504,88.8775,88.9044,88.9314,88.9584,88.9853,89.0122,89.0391,89.0659,89.0927,89.1195,89.1463,89.1731,89.1998,89.2266,89.2533,89.2799,89.3066,89.3332,89.3598,89.3864,89.413,89.4395,89.466,89.4925,89.519,89.5455,89.5719,89.5983,89.6247,89.651,89.6774,89.7037,89.73,89.7563,89.7825,89.8087,89.8349,89.8611,89.8873,89.9134,89.9395,89.9656,89.9917,90.0177,90.0437,90.0697,90.0957,90.1216,90.1476,90.1735,90.1994,90.2252,90.251,90.2769,90.3026,90.3284,90.3541,90.3799,90.4056,90.4312,90.4569,90.4825,90.5081,90.5337,90.5592,90.5848,90.6103,90.6358,90.6612,90.6867,90.7121,90.7375,90.7628,90.7882,90.8135,90.8388,90.8641,90.8893,90.9146,90.9398,90.965,90.9901,91.0153,91.0404,91.0655,91.0905,91.1156,91.1406,91.1656,91.1906,91.2155,91.2405,91.2654,91.2903,91.3151,91.34,91.3648,91.3896,91.4144,91.4391,91.4639,91.4886,91.5133,91.5379,91.5626,91.5872,91.6118,91.6364,91.6609,91.6855,91.71,91.7345,91.759,91.7834,91.8078,91.8323,91.8566,91.881,91.9053,91.9297,91.954,91.9783,92.0025,92.0268,92.051,92.0752,92.0993,92.1235,92.1476,92.1717,92.1958,92.2199,92.244,92.268,92.292,92.316,92.34,92.3639,92.3879,92.4118,92.4357,92.4595,92.4834,92.5072,92.531,92.5548,92.5786,92.6023,92.6261,92.6498,92.6735,92.6971,92.7208,92.7444,92.768,92.7916,92.8152,92.8388,92.8623,92.8858,92.9093,92.9328,92.9562,92.9797,93.0031,93.0265,93.0499,93.0732,93.0966,93.1199,93.1432,93.1665,93.1898,93.213,93.2363,93.2595,93.2827,93.3059,93.329,93.3522,93.3753,93.3984,93.4215,93.4446,93.4676,93.4906,93.5137,93.5367,93.5596,93.5826,93.6056,93.6285,93.6514,93.6743,93.6972,93.7201,93.7429,93.7658,93.7886,93.8114,93.8342,93.8569,93.8797,93.9024,93.9252,93.9479,93.9706,93.9932,94.0159,94.0385,94.0612,94.0838,94.1064,94.129,94.1516,94.1741,94.1967,94.2192,94.2417,94.2642,94.2867,94.3092,94.3317,94.3541,94.3765,94.399,94.4214,94.4438,94.4662,94.4885,94.5109,94.5332,94.5556,94.5779,94.6002,94.6225,94.6447,94.667,94.6893,94.7115,94.7337,94.7559,94.7782,94.8003,94.8225,94.8447,94.8668,94.889,94.9111,94.9332,94.9553,94.9774,94.9995,95.0216,95.0436,95.0657,95.0877,95.1097,95.1317,95.1537,95.1757,95.1977,95.2197,95.2416,95.2636,95.2855,95.3074,95.3293,95.3512,95.3731,95.3949,95.4168,95.4386,95.4605,95.4823,95.5041,95.5259,95.5477,95.5695,95.5913,95.613,95.6348,95.6565,95.6782,95.6999,95.7216,95.7433,95.765,95.7867,95.8083,95.83,95.8516,95.8732,95.8948,95.9165,95.938,95.9596,95.9812,96.0028,96.0243,96.0459,96.0674,96.0889,96.1104,96.1319,96.1534,96.1749,96.1964,96.2178,96.2393,96.2607,96.2821,96.3035,96.325,96.3464,96.3677,96.3891,96.4105,96.4318,96.4532,96.4745,96.4958,96.5172,96.5385,96.5598,96.581,96.6023,96.6236,96.6448,96.6661,96.6873,96.7085,96.7298,96.751,96.7722,96.7933,96.8145,96.8357,96.8568,96.878,96.8991,96.9203,96.9414,96.9625,96.9836,97.0047,97.0258,97.0468,97.0679,97.0889,97.11,97.131,97.1521,97.1731,97.1941,97.2151,97.2361,97.257,97.278,97.299,97.3199,97.3409,97.3618,97.3827,97.4036,97.4245,97.4454,97.4663,97.4872,97.5081,97.5289,97.5498,97.5706,97.5914,97.6123,97.6331,97.6539,97.6747,97.6954,97.7162,97.737,97.7577,97.7785,97.7992,97.8199,97.8406,97.8614,97.8821,97.9027,97.9234,97.9441,97.9647,97.9854,98.006,98.0267,98.0473,98.0679,98.0885,98.1091,98.1297,98.1503,98.1708,98.1914,98.2119,98.2325,98.253,98.2735,98.294,98.3145,98.335,98.3555,98.3759,98.3964,98.4169,98.4373,98.4577,98.4782,98.4986,98.519,98.5394,98.5598,98.5801,98.6005,98.6209,98.6412,98.6615,98.6819,98.7022,98.7225,98.7428,98.7631,98.7834,98.8036,98.8239,98.8442,98.8644,98.8846,98.9049,98.9251,98.9453,98.9655,98.9857,99.0058,99.026,99.0461,99.0663,99.0864,99.1065,99.1267,99.1468,99.1669,99.1869,99.207,99.2271,99.2471,99.2672,99.2872,99.3072,99.3272,99.3472,99.3672,99.3872,99.4072,99.4272,99.4471,99.4671,99.487,99.5069,99.5268,99.5467,99.5666,99.5865,99.6064,99.6262,99.6461,99.666,99.6858,99.7056,99.7254,99.7452,99.765,99.7848,99.8046,99.8244,99.8441,99.8639,99.8836,99.9034,99.9231,99.9428,99.9625,99.9822,100.002,100.022,100.041,100.061,100.081,100.1,100.12,100.139,100.159,100.179,100.198,100.218,100.237,100.257,100.276,100.296,100.316,100.335,100.355,100.374,100.394,100.413,100.433,100.452,100.472,100.491,100.511,100.53,100.549,100.569,100.588,100.608,100.627,100.647,100.666,100.685,100.705,100.724,100.743,100.763,100.782,100.801,100.821,100.84,100.859,100.879,100.898,100.917,100.936,100.956,100.975,100.994,101.013,101.033,101.052,101.071,101.09,101.109,101.129,101.148,101.167,101.186,101.205,101.224,101.243,101.263,101.282,101.301,101.32,101.339,101.358,101.377,101.396,101.415,101.434,101.454,101.472,101.492,101.511,101.53,101.549,101.568,101.587,101.606,101.625,101.644,101.662,101.681,101.7,101.719,101.738,101.757,101.776,101.795,101.814,101.833,101.852,101.871,101.89,101.909,101.927,101.946,101.965,101.984,102.003,102.022,102.04,102.059,102.078,102.097,102.116,102.135,102.153,102.172,102.191,102.21,102.228,102.247,102.266,102.285,102.304,102.322,102.341,102.36,102.379,102.397,102.416,102.435,102.453,102.472,102.491,102.51,102.528,102.547,102.566,102.584,102.603,102.621,102.64,102.659,102.677,102.696,102.715,102.733,102.752,102.771,102.789,102.808,102.826,102.845,102.864,102.882,102.901,102.919,102.938,102.957,102.975,102.994,103.012,103.031,103.049,103.068,103.087,103.105,103.124,103.142,103.161,103.179,103.198,103.216,103.235,103.253,103.272,103.29,103.309,103.327,103.346,103.364,103.383,103.401,103.42,103.438,103.457,103.475,103.494,103.512,103.531,103.549,103.567,103.586,103.604,103.623,103.641,103.66,103.678,103.697,103.715,103.733,103.752,103.77,103.788,103.807,103.825,103.844,103.862,103.881,103.899,103.917,103.936,103.954,103.972,103.991,104.009,104.028,104.046,104.064,104.083,104.101,104.12,104.138,104.156,104.175,104.193,104.211,104.23,104.248,104.266,104.285,104.303,104.321,104.34,104.358,104.376,104.395,104.413,104.431,104.45,104.468,104.486,104.505,104.523,104.541,104.559,104.578,104.596,104.614,104.633,104.651,104.669,104.688,104.706,104.724,104.743,104.761,104.779,104.797,104.816,104.834,104.852,104.871,104.889,104.907,104.925,104.944,104.962,104.98,104.998,105.017,105.035,105.053,105.072,105.09,105.108,105.126,105.144,105.163,105.181,105.199,105.218,105.236,105.254,105.272,105.291,105.309,105.327,105.345,105.364,105.382,105.4,105.418,105.436,105.455,105.473,105.491,105.509,105.528,105.546,105.564,105.582,105.601,105.619,105.637,105.655,105.674,105.692,105.71,105.728,105.746,105.765,105.783,105.801,105.819,105.837,105.856,105.874,105.892,105.91,105.928,105.947,105.965,105.983,106.001,106.019,106.038,106.056,106.074,106.092,106.11,106.129,106.147,106.165,106.183,106.201,106.219,106.238,106.256,106.274,106.292,106.31,106.329,106.347,106.365,106.383,106.401,106.419,106.438,106.456,106.474,106.492,106.51,106.528,106.546,106.565,106.583,106.601,106.619,106.637,106.656,106.674,106.692,106.71,106.728,106.746,106.764,106.782,106.801,106.819,106.837,106.855,106.873,106.891,106.909,106.928,106.946,106.964,106.982,107,107.018,107.036,107.055,107.073,107.091,107.109,107.127,107.145,107.163,107.181,107.2,107.218,107.236,107.254,107.272,107.29,107.308,107.326,107.344,107.362,107.381,107.399,107.417,107.435,107.453,107.471,107.489,107.507,107.525,107.544,107.562,107.58,107.598,107.616,107.634,107.652,107.67,107.688,107.706,107.725,107.743,107.761,107.779,107.797,107.815,107.833,107.851,107.869,107.887,107.905,107.923,107.942,107.96,107.978,107.996,108.014,108.032,108.05,108.068,108.086,108.104,108.122,108.14,108.158,108.176,108.195,108.213,108.231,108.249,108.267,108.285,108.303,108.321,108.339,108.357,108.375,108.393,108.411,108.429,108.447,108.465,108.483,108.501,108.519,108.537,108.555,108.574,108.592,108.61,108.628,108.646,108.664,108.682,108.7,108.718,108.736,108.754,108.772,108.79,108.808,108.826,108.844,108.862,108.88,108.898,108.916,108.934,108.952,108.97,108.988,109.006,109.024,109.042,109.06,109.078,109.096,109.114,109.132,109.15,109.168,109.186,109.204,109.222,109.24,109.258,109.276,109.294,109.312,109.33,109.348,109.366,109.384,109.402,109.42,109.438,109.456,109.474,109.492,109.51,109.528,109.546,109.564,109.582,109.6,109.618,109.636,109.654,109.672,109.69,109.708,109.726,109.744,109.762,109.78,109.798,109.816,109.834,109.852,109.87,109.888,109.906,109.923,109.941,109.959","s":"0.03795,0.03785,0.03775,0.03764,0.03754,0.03744,0.03734,0.03723,0.03713,0.03703,0.03693,0.03682,0.03672,0.03662,0.03652,0.03645,0.03639,0.03633,0.03627,0.03621,0.03615,0.03609,0.03603,0.03597,0.03592,0.03586,0.03581,0.03575,0.0357,0.03565,0.03559,0.03554,0.03549,0.03544,0.03539,0.03534,0.03529,0.03524,0.0352,0.03515,0.0351,0.03506,0.03501,0.03496,0.03492,0.03488,0.03483,0.03479,0.03475,0.0347,0.03466,0.03462,0.03458,0.03454,0.0345,0.03446,0.03442,0.03438,0.03434,0.03431,0.03427,0.03423,0.0342,0.03416,0.03412,0.03409,0.03405,0.03402,0.03398,0.03395,0.03392,0.03388,0.03385,0.03382,0.03379,0.03375,0.03372,0.03369,0.03366,0.03363,0.0336,0.03357,0.03354,0.03351,0.03348,0.03345,0.03342,0.0334,0.03337,0.03334,0.03331,0.03329,0.03326,0.03323,0.03321,0.03318,0.03316,0.03313,0.03311,0.03308,0.03306,0.03303,0.03301,0.03298,0.03296,0.03294,0.03291,0.03289,0.03287,0.03284,0.03282,0.0328,0.03278,0.03276,0.03273,0.03271,0.03269,0.03267,0.03265,0.03263,0.03261,0.03259,0.03257,0.03255,0.03253,0.03251,0.03249,0.03247,0.03245,0.03243,0.03241,0.03239,0.03238,0.03236,0.03234,0.03232,0.0323,0.03229,0.03227,0.03225,0.03223,0.03222,0.0322,0.03218,0.03217,0.03215,0.03214,0.03212,0.0321,0.03209,0.03207,0.03206,0.03204,0.03203,0.03201,0.032,0.03198,0.03197,0.03196,0.03194,0.03193,0.03191,0.0319,0.03189,0.03187,0.03186,0.03185,0.03183,0.03182,0.03181,0.0318,0.03179,0.03177,0.03176,0.03175,0.03174,0.03173,0.03171,0.0317,0.03169,0.03168,0.03167,0.03166,0.03165,0.03164,0.03163,0.03162,0.03161,0.0316,0.03159,0.03158,0.03157,0.03156,0.03155,0.03154,0.03153,0.03152,0.03152,0.03151,0.0315,0.03149,0.03148,0.03147,0.03147,0.03146,0.03145,0.03144,0.03144,0.03143,0.03142,0.03141,0.03141,0.0314,0.03139,0.03139,0.03138,0.03137,0.03137,0.03136,0.03136,0.03135,0.03134,0.03134,0.03133,0.03133,0.03132,0.03132,0.03131,0.03131,0.0313,0.0313,0.03129,0.03129,0.03128,0.03128,0.03127,0.03127,0.03126,0.03126,0.03126,0.03125,0.03125,0.03125,0.03124,0.03124,0.03123,0.03123,0.03123,0.03122,0.03122,0.03122,0.03122,0.03121,0.03121,0.03121,0.03121,0.0312,0.0312,0.0312,0.0312,0.03119,0.03119,0.03119,0.03119,0.03119,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03117,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03118,0.03119,0.03119,0.03119,0.03119,0.03119,0.03119,0.0312,0.0312,0.0312,0.0312,0.0312,0.03121,0.03121,0.03121,0.03121,0.03122,0.03122,0.03122,0.03122,0.03123,0.03123,0.03123,0.03124,0.03124,0.03124,0.03124,0.03125,0.03125,0.03125,0.03126,0.03126,0.03126,0.03127,0.03127,0.03127,0.03128,0.03128,0.03128,0.03129,0.03129,0.0313,0.0313,0.0313,0.03131,0.03131,0.03132,0.03132,0.03132,0.03133,0.03133,0.03134,0.03134,0.03135,0.03135,0.03136,0.03136,0.03136,0.03137,0.03137,0.03138,0.03138,0.03139,0.03139,0.0314,0.0314,0.03141,0.03141,0.03142,0.03142,0.03143,0.03143,0.03144,0.03144,0.03145,0.03146,0.03146,0.03147,0.03147,0.03148,0.03148,0.03149,0.03149,0.0315,0.03151,0.03151,0.03152,0.03152,0.03153,0.03154,0.03154,0.03155,0.03155,0.03156,0.03157,0.03157,0.03158,0.03159,0.03159,0.0316,0.0316,0.03161,0.03162,0.03162,0.03163,0.03164,0.03164,0.03165,0.03166,0.03166,0.03167,0.03168,0.03168,0.03169,0.0317,0.0317,0.03171,0.03172,0.03172,0.03173,0.03174,0.03175,0.03175,0.03176,0.03177,0.03177,0.03178,0.03179,0.0318,0.0318,0.03181,0.03182,0.03183,0.03183,0.03184,0.03185,0.03186,0.03186,0.03187,0.03188,0.03189,0.03189,0.0319,0.03191,0.03192,0.03192,0.03193,0.03194,0.03195,0.03196,0.03196,0.03197,0.03198,0.03199,0.032,0.032,0.03201,0.03202,0.03203,0.03204,0.03204,0.03205,0.03206,0.03207,0.03208,0.03209,0.03209,0.0321,0.03211,0.03212,0.03213,0.03214,0.03214,0.03215,0.03216,0.03217,0.03218,0.03219,0.0322,0.0322,0.03221,0.03222,0.03223,0.03224,0.03225,0.03226,0.03226,0.03227,0.03228,0.03229,0.0323,0.03231,0.03232,0.03233,0.03234,0.03234,0.03235,0.03236,0.03237,0.03238,0.03239,0.0324,0.03241,0.03242,0.03243,0.03244,0.03245,0.03245,0.03246,0.03247,0.03248,0.03249,0.0325,0.03251,0.03252,0.03253,0.03254,0.03255,0.03256,0.03257,0.03258,0.03259,0.0326,0.03261,0.03261,0.03262,0.03263,0.03264,0.03265,0.03266,0.03267,0.03268,0.03269,0.0327,0.03271,0.03272,0.03273,0.03274,0.03275,0.03276,0.03277,0.03278,0.03279,0.0328,0.03281,0.03282,0.03283,0.03284,0.03285,0.03286,0.03287,0.03288,0.03289,0.0329,0.03291,0.03292,0.03293,0.03294,0.03295,0.03296,0.03297,0.03298,0.03299,0.033,0.03301,0.03302,0.03303,0.03304,0.03305,0.03306,0.03308,0.03309,0.0331,0.03311,0.03312,0.03313,0.03314,0.03315,0.03316,0.03317,0.03318,0.03319,0.0332,0.03321,0.03322,0.03323,0.03324,0.03325,0.03326,0.03327,0.03329,0.0333,0.03331,0.03332,0.03333,0.03334,0.03335,0.03336,0.03337,0.03338,0.03339,0.0334,0.03341,0.03342,0.03344,0.03345,0.03346,0.03347,0.03348,0.03349,0.0335,0.03351,0.03352,0.03353,0.03354,0.03356,0.03357,0.03358,0.03359,0.0336,0.03361,0.03362,0.03363,0.03364,0.03365,0.03367,0.03368,0.03369,0.0337,0.03371,0.03372,0.03373,0.03374,0.03375,0.03377,0.03378,0.03379,0.0338,0.03381,0.03382,0.03383,0.03384,0.03385,0.03387,0.03388,0.03389,0.0339,0.03391,0.03392,0.03393,0.03394,0.03396,0.03397,0.03398,0.03399,0.034,0.03401,0.03402,0.03404,0.03405,0.03406,0.03407,0.03408,0.03409,0.0341,0.03411,0.03413,0.03414,0.03415,0.03416,0.03417,0.03418,0.03419,0.03421,0.03422,0.03423,0.03424,0.03425,0.03426,0.03427,0.03429,0.0343,0.03431,0.03432,0.03433,0.03434,0.03435,0.03437,0.03438,0.03439,0.0344,0.03441,0.03442,0.03443,0.03445,0.03446,0.03447,0.03448,0.03449,0.0345,0.03451,0.03453,0.03454,0.03455,0.03456,0.03457,0.03458,0.03459,0.03461,0.03462,0.03463,0.03464,0.03465,0.03466,0.03467,0.03469,0.0347,0.03471,0.03472,0.03473,0.03474,0.03475,0.03477,0.03478,0.03479,0.03508,0.03509,0.0351,0.03511,0.03513,0.03514,0.03515,0.03516,0.03517,0.03518,0.03519,0.03521,0.03522,0.03523,0.03524,0.03525,0.03526,0.03527,0.03528,0.0353,0.03531,0.03532,0.03533,0.03534,0.03535,0.03536,0.03538,0.03539,0.0354,0.03541,0.03542,0.03543,0.03544,0.03545,0.03547,0.03548,0.03549,0.0355,0.03551,0.03552,0.03553,0.03555,0.03556,0.03557,0.03558,0.03559,0.0356,0.03561,0.03562,0.03564,0.03565,0.03566,0.03567,0.03568,0.03569,0.0357,0.03571,0.03572,0.03574,0.03575,0.03576,0.03577,0.03578,0.03579,0.0358,0.03581,0.03582,0.03584,0.03585,0.03586,0.03587,0.03588,0.03589,0.0359,0.03591,0.03592,0.03593,0.03595,0.03596,0.03597,0.03598,0.03599,0.036,0.03601,0.03602,0.03603,0.03604,0.03605,0.03607,0.03608,0.03609,0.0361,0.03611,0.03612,0.03613,0.03614,0.03615,0.03616,0.03617,0.03618,0.0362,0.03621,0.03622,0.03623,0.03624,0.03625,0.03626,0.03627,0.03628,0.03629,0.0363,0.03631,0.03632,0.03633,0.03634,0.03636,0.03637,0.03638,0.03639,0.0364,0.03641,0.03642,0.03643,0.03644,0.03645,0.03646,0.03647,0.03648,0.03649,0.0365,0.03651,0.03652,0.03653,0.03654,0.03655,0.03656,0.03657,0.03659,0.0366,0.03661,0.03662,0.03663,0.03664,0.03665,0.03666,0.03667,0.03668,0.03669,0.0367,0.03671,0.03672,0.03673,0.03674,0.03675,0.03676,0.03677,0.03678,0.03679,0.0368,0.03681,0.03682,0.03683,0.03684,0.03685,0.03686,0.03687,0.03688,0.03689,0.0369,0.03691,0.03692,0.03693,0.03694,0.03695,0.03696,0.03697,0.03698,0.03699,0.037,0.03701,0.03702,0.03703,0.03704,0.03705,0.03706,0.03707,0.03708,0.03709,0.0371,0.03711,0.03711,0.03712,0.03713,0.03714,0.03715,0.03716,0.03717,0.03718,0.03719,0.0372,0.03721,0.03722,0.03723,0.03724,0.03725,0.03726,0.03727,0.03728,0.03729,0.0373,0.0373,0.03731,0.03732,0.03733,0.03734,0.03735,0.03736,0.03737,0.03738,0.03739,0.0374,0.03741,0.03742,0.03743,0.03743,0.03744,0.03745,0.03746,0.03747,0.03748,0.03749,0.0375,0.03751,0.03752,0.03753,0.03753,0.03754,0.03755,0.03756,0.03757,0.03758,0.03759,0.0376,0.03761,0.03762,0.03762,0.03763,0.03764,0.03765,0.03766,0.03767,0.03768,0.03769,0.03769,0.0377,0.03771,0.03772,0.03773,0.03774,0.03775,0.03776,0.03776,0.03777,0.03778,0.03779,0.0378,0.03781,0.03782,0.03782,0.03783,0.03784,0.03785,0.03786,0.03787,0.03788,0.03788,0.03789,0.0379,0.03791,0.03792,0.03793,0.03793,0.03794,0.03795,0.03796,0.03797,0.03798,0.03798,0.03799,0.038,0.03801,0.03802,0.03802,0.03803,0.03804,0.03805,0.03806,0.03807,0.03807,0.03808,0.03809,0.0381,0.03811,0.03811,0.03812,0.03813,0.03814,0.03815,0.03815,0.03816,0.03817,0.03818,0.03819,0.03819,0.0382,0.03821,0.03822,0.03822,0.03823,0.03824,0.03825,0.03826,0.03826,0.03827,0.03828,0.03829,0.03829,0.0383,0.03831,0.03832,0.03833,0.03833,0.03834,0.03835,0.03836,0.03836,0.03837,0.03838,0.03839,0.03839,0.0384,0.03841,0.03842,0.03842,0.03843,0.03844,0.03845,0.03845,0.03846,0.03847,0.03848,0.03848,0.03849,0.0385,0.0385,0.03851,0.03852,0.03853,0.03853,0.03854,0.03855,0.03856,0.03856,0.03857,0.03858,0.03858,0.03859,0.0386,0.03861,0.03861,0.03862,0.03863,0.03863,0.03864,0.03865,0.03866,0.03866,0.03867,0.03868,0.03868,0.03869,0.0387,0.0387,0.03871,0.03872,0.03873,0.03873,0.03874,0.03875,0.03875,0.03876,0.03877,0.03877,0.03878,0.03879,0.03879,0.0388,0.03881,0.03881,0.03882,0.03883,0.03883,0.03884,0.03885,0.03885,0.03886,0.03887,0.03887,0.03888,0.03889,0.03889,0.0389,0.03891,0.03891,0.03892,0.03893,0.03893,0.03894,0.03895,0.03895,0.03896,0.03897,0.03897,0.03898,0.03899,0.03899,0.039,0.03901,0.03901,0.03902,0.03902,0.03903,0.03904,0.03904,0.03905,0.03906,0.03906,0.03907,0.03908,0.03908,0.03909,0.03909,0.0391,0.03911,0.03911,0.03912,0.03913,0.03913,0.03914,0.03914,0.03915,0.03916,0.03916,0.03917,0.03917,0.03918,0.03919,0.03919,0.0392,0.0392,0.03921,0.03922,0.03922,0.03923,0.03924,0.03924,0.03925,0.03925,0.03926,0.03927,0.03927,0.03928,0.03928,0.03929,0.03929,0.0393,0.03931,0.03931,0.03932,0.03932,0.03933,0.03934,0.03934,0.03935,0.03935,0.03936,0.03937,0.03937,0.03938,0.03938,0.03939,0.03939,0.0394,0.03941,0.03941,0.03942,0.03942,0.03943,0.03943,0.03944,0.03945,0.03945,0.03946,0.03946,0.03947,0.03947,0.03948,0.03949,0.03949,0.0395,0.0395,0.03951,0.03951,0.03952,0.03952,0.03953,0.03954,0.03954,0.03955,0.03955,0.03956,0.03956,0.03957,0.03957,0.03958,0.03958,0.03959,0.0396,0.0396,0.03961,0.03961,0.03962,0.03962,0.03963,0.03963,0.03964,0.03964,0.03965,0.03966,0.03966,0.03967,0.03967,0.03968,0.03968,0.03969,0.03969,0.0397,0.0397,0.03971,0.03971,0.03972,0.03972,0.03973,0.03973,0.03974,0.03975,0.03975,0.03976,0.03976,0.03977,0.03977,0.03978,0.03978,0.03979,0.03979,0.0398,0.0398,0.03981,0.03981,0.03982,0.03982,0.03983,0.03983,0.03984,0.03984,0.03985,0.03985,0.03986,0.03986,0.03987,0.03987,0.03988,0.03988,0.03989,0.0399,0.0399,0.03991,0.03991,0.03992,0.03992,0.03993,0.03993,0.03994,0.03994,0.03995,0.03995,0.03996,0.03996,0.03997,0.03997,0.03998,0.03998,0.03999,0.03999,0.04,0.04,0.04001,0.04001,0.04002,0.04002,0.04003,0.04003,0.04004,0.04004,0.04004,0.04005,0.04005,0.04006,0.04006,0.04007,0.04007,0.04008,0.04008,0.04009,0.04009,0.0401,0.0401,0.04011,0.04011,0.04012,0.04012,0.04013,0.04013,0.04014,0.04014,0.04015,0.04015,0.04016,0.04016,0.04017,0.04017,0.04018,0.04018,0.04019,0.04019,0.0402,0.0402,0.0402,0.04021,0.04021,0.04022,0.04022,0.04023,0.04023,0.04024,0.04024,0.04025,0.04025,0.04026,0.04026,0.04027,0.04027,0.04028,0.04028,0.04029,0.04029,0.0403,0.0403,0.0403,0.04031,0.04031,0.04032,0.04032,0.04033,0.04033,0.04034,0.04034,0.04035,0.04035,0.04036,0.04036,0.04037,0.04037,0.04037,0.04038,0.04038,0.04039,0.04039,0.0404,0.0404,0.04041,0.04041,0.04042,0.04042,0.04043,0.04043,0.04044,0.04044,0.04044,0.04045,0.04045,0.04046,0.04046,0.04047,0.04047,0.04048,0.04048,0.04049,0.04049,0.0405,0.0405,0.0405,0.04051,0.04051,0.04052,0.04052,0.04053,0.04053,0.04054,0.04054,0.04055,0.04055,0.04055,0.04056,0.04056,0.04057,0.04057,0.04058,0.04058,0.04059,0.04059,0.0406,0.0406,0.0406,0.04061,0.04061,0.04062,0.04062,0.04063,0.04063,0.04064,0.04064,0.04065,0.04065,0.04065,0.04066,0.04066,0.04067,0.04067,0.04068,0.04068,0.04069,0.04069,0.04069,0.0407,0.0407,0.04071,0.04071,0.04072,0.04072,0.04073,0.04073,0.04073,0.04074,0.04074,0.04075,0.04075,0.04076,0.04076,0.04077,0.04077,0.04078,0.04078,0.04078,0.04079,0.04079,0.0408,0.0408,0.04081,0.04081,0.04082,0.04082,0.04082,0.04083,0.04083,0.04084,0.04084,0.04085,0.04085,0.04086,0.04086,0.04086,0.04087,0.04087,0.04088,0.04088,0.04089,0.04089,0.04089,0.0409,0.0409,0.04091,0.04091,0.04092,0.04092,0.04093,0.04093,0.04093,0.04094,0.04094,0.04095,0.04095,0.04096,0.04096,0.04097,0.04097,0.04097,0.04098,0.04098,0.04099,0.04099,0.041,0.041,0.041,0.04101,0.04101,0.04102,0.04102,0.04103,0.04103,0.04104,0.04104,0.04104,0.04105,0.04105,0.04106,0.04106,0.04107,0.04107,0.04107,0.04108,0.04108,0.04109,0.04109,0.0411,0.0411,0.04111,0.04111,0.04111,0.04112,0.04112,0.04113,0.04113,0.04114,0.04114,0.04114,0.04115,0.04115,0.04116,0.04116,0.04117,0.04117,0.04117,0.04118,0.04118,0.04119,0.04119,0.0412,0.0412,0.0412,0.04121,0.04121,0.04122,0.04122,0.04123,0.04123,0.04123,0.04124,0.04124,0.04125,0.04125,0.04126,0.04126,0.04127,0.04127,0.04127,0.04128,0.04128,0.04129,0.04129,0.0413,0.0413,0.0413,0.04131,0.04131,0.04132,0.04132,0.04132,0.04133,0.04133,0.04134,0.04134,0.04135,0.04135,0.04135,0.04136,0.04136,0.04137,0.04137,0.04138,0.04138,0.04138,0.04139,0.04139,0.0414,0.0414,0.04141,0.04141,0.04141,0.04142,0.04142,0.04143,0.04143,0.04144,0.04144,0.04144,0.04145,0.04145,0.04146,0.04146,0.04147,0.04147,0.04147,0.04148,0.04148,0.04149,0.04149,0.04149,0.0415,0.0415,0.04151,0.04151,0.04152,0.04152,0.04152,0.04153,0.04153,0.04154,0.04154,0.04154,0.04155,0.04155,0.04156,0.04156,0.04157,0.04157,0.04157,0.04158,0.04158,0.04159,0.04159,0.0416,0.0416,0.0416,0.04161,0.04161,0.04162,0.04162,0.04162,0.04163,0.04163,0.04164,0.04164,0.04165,0.04165,0.04165,0.04166,0.04166,0.04167,0.04167,0.04167,0.04168,0.04168,0.04169,0.04169,0.04169,0.0417,0.0417,0.04171,0.04171,0.04172,0.04172,0.04172,0.04173,0.04173,0.04174,0.04174,0.04174,0.04175,0.04175,0.04176,0.04176,0.04176,0.04177,0.04177,0.04178,0.04178,0.04179,0.04179,0.04179,0.0418,0.0418,0.04181,0.04181,0.04181,0.04182,0.04182,0.04183,0.04183,0.04183,0.04184,0.04184,0.04185,0.04185,0.04185,0.04186,0.04186,0.04187,0.04187,0.04188,0.04188,0.04188,0.04189,0.04189,0.0419,0.0419,0.0419,0.04191,0.04191,0.04192,0.04192,0.04192,0.04193,0.04193,0.04194,0.04194,0.04194,0.04195,0.04195,0.04196,0.04196,0.04196,0.04197,0.04197,0.04198,0.04198,0.04198,0.04199,0.04199,0.042,0.042,0.042,0.04201,0.04201,0.04202,0.04202,0.04202,0.04203,0.04203,0.04204,0.04204,0.04204,0.04205,0.04205,0.04206,0.04206,0.04206,0.04207,0.04207,0.04208,0.04208,0.04208,0.04209,0.04209,0.0421,0.0421,0.0421,0.04211,0.04211,0.04212,0.04212,0.04212,0.04213,0.04213,0.04214,0.04214"},"P":{"start":0.0,"step":1.0,"n":1827,"l":"1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1","m":"49.1477,49.3166,49.4854,49.6543,49.8232,49.9921,50.1609,50.3298,50.4987,50.6676,50.8365,51.0053,51.1742,51.3431,51.512,51.651,51.7895,51.9272,52.0641,52.2002,52.3353,52.4695,52.6027,52.7349,52.8661,52.9963,53.1255,53.2537,53.3809,53.5072,53.6326,53.7571,53.8806,54.0031,54.1247,54.2454,54.3651,54.4839,54.6018,54.7187,54.8348,54.9499,55.0642,55.1777,55.2903,55.4021,55.513,55.623,55.7322,55.8406,55.9482,56.0549,56.1609,56.266,56.3704,56.4739,56.5767,56.6788,56.78,56.8806,56.9805,57.0796,57.1782,57.2761,57.3733,57.4699,57.5659,57.6613,57.756,57.8501,57.9436,58.0365,58.1288,58.2206,58.3117,58.4022,58.4922,58.5816,58.6705,58.7588,58.8465,58.9337,59.0204,59.1066,59.1922,59.2773,59.3619,59.4459,59.5295,59.6126,59.6952,59.7773,59.8589,59.9401,60.0209,60.1011,60.181,60.2603,60.3393,60.4178,60.4958,60.5734,60.6506,60.7273,60.8036,60.8795,60.955,61.0301,61.1047,61.1789,61.2527,61.3261,61.3991,61.4717,61.5439,61.6156,61.687,61.758,61.8286,61.8988,61.9686,62.0381,62.1071,62.1758,62.2441,62.312,62.3795,62.4467,62.5135,62.58,62.6461,62.7118,62.7772,62.8423,62.907,62.9714,63.0354,63.0991,63.1626,63.2257,63.2884,63.3509,63.4131,63.475,63.5365,63.5978,63.6588,63.7196,63.78,63.8402,63.9,63.9597,64.019,64.0781,64.137,64.1956,64.2539,64.312,64.3699,64.4276,64.485,64.5422,64.5991,64.6559,64.7124,64.7688,64.8249,64.8808,64.9366,64.9921,65.0474,65.1026,65.1576,65.2123,65.267,65.3214,65.3757,65.4298,65.4837,65.5375,65.5911,65.6445,65.6978,65.751,65.804,65.8568,65.9095,65.9621,66.0145,66.0668,66.1189,66.1709,66.2228,66.2745,66.3261,66.3776,66.429,66.4802,66.5313,66.5823,66.6331,66.6839,66.7345,66.785,66.8354,66.8857,66.9359,66.9859,67.0359,67.0858,67.1355,67.1852,67.2347,67.2842,67.3335,67.3828,67.432,67.481,67.53,67.5789,67.6277,67.6764,67.725,67.7735,67.8219,67.8703,67.9185,67.9667,68.0148,68.0628,68.1107,68.1585,68.2063,68.254,68.3016,68.3491,68.3965,68.4439,68.4911,68.5383,68.5855,68.6325,68.6795,68.7264,68.7732,68.82,68.8666,68.9133,68.9598,69.0063,69.0527,69.099,69.1452,69.1914,69.2376,69.2836,69.3296,69.3755,69.4214,69.4672,69.5129,69.5585,69.6041,69.6496,69.6951,69.7405,69.7858,69.8311,69.8763,69.9215,69.9666,70.0116,70.0566,70.1015,70.1463,70.1911,70.2358,70.2805,70.3251,70.3697,70.4142,70.4586,70.503,70.5474,70.5917,70.6359,70.68,70.7241,70.7682,70.8122,70.8561,70.9,70.9439,70.9876,71.0314,71.075,71.1187,71.1622,71.2057,71.2492,71.2926,71.3359,71.3792,71.4224,71.4656,71.5088,71.5518,71.5949,71.6378,71.6808,71.7236,71.7664,71.8092,71.8519,71.8946,71.9372,71.9798,72.0223,72.0647,72.1071,72.1495,72.1918,72.234,72.2762,72.3184,72.3605,72.4025,72.4445,72.4865,72.5284,72.5702,72.612,72.6538,72.6955,72.7372,72.7788,72.8203,72.8618,72.9033,72.9447,72.9861,73.0274,73.0686,73.1099,73.151,73.1922,73.2332,73.2743,73.3152,73.3562,73.3971,73.4379,73.4787,73.5195,73.5602,73.6008,73.6414,73.682,73.7225,73.763,73.8034,73.8438,73.8842,73.9245,73.9647,74.0049,74.0451,74.0852,74.1253,74.1653,74.2053,74.2452,74.2851,74.325,74.3648,74.4045,74.4443,74.4839,74.5236,74.5632,74.6027,74.6422,74.6817,74.7211,74.7605,74.7998,74.8391,74.8784,74.9176,74.9567,74.9959,75.0349,75.074,75.113,75.1519,75.1908,75.2297,75.2686,75.3073,75.3461,75.3848,75.4235,75.4621,75.5007,75.5392,75.5777,75.6162,75.6546,75.693,75.7313,75.7696,75.8079,75.8461,75.8843,75.9224,75.9605,75.9986,76.0366,76.0746,76.1125,76.1504,76.1883,76.2261,76.2639,76.3016,76.3393,76.377,76.4146,76.4522,76.4897,76.5272,76.5647,76.6021,76.6395,76.6769,76.7142,76.7515,76.7887,76.8259,76.8631,76.9002,76.9373,76.9744,77.0114,77.0484,77.0853,77.1222,77.1591,77.1959,77.2327,77.2695,77.3062,77.3429,77.3796,77.4162,77.4528,77.4893,77.5258,77.5623,77.5988,77.6352,77.6716,77.7079,77.7442,77.7805,77.8167,77.8529,77.8891,77.9252,77.9613,77.9974,78.0334,78.0694,78.1054,78.1413,78.1772,78.2131,78.249,78.2848,78.3205,78.3563,78.392,78.4276,78.4633,78.4989,78.5345,78.57,78.6055,78.641,78.6764,78.7118,78.7472,78.7826,78.8179,78.8532,78.8884,78.9236,78.9588,78.994,79.0291,79.0642,79.0993,79.1343,79.1693,79.2042,79.2392,79.2741,79.3089,79.3438,79.3786,79.4134,79.4481,79.4828,79.5175,79.5521,79.5868,79.6213,79.6559,79.6904,79.7249,79.7594,79.7938,79.8282,79.8626,79.8969,79.9312,79.9655,79.9998,80.034,80.0682,80.1023,80.1365,80.1706,80.2046,80.2387,80.2727,80.3067,80.3406,80.3745,80.4084,80.4423,80.4761,80.5099,80.5437,80.5774,80.6112,80.6448,80.6785,80.7121,80.7457,80.7793,80.8128,80.8464,80.8798,80.9133,80.9467,80.9801,81.0135,81.0468,81.0802,81.1134,81.1467,81.1799,81.2131,81.2463,81.2795,81.3126,81.3457,81.3788,81.4118,81.4448,81.4778,81.5108,81.5437,81.5766,81.6095,81.6423,81.6752,81.708,81.7407,81.7735,81.8062,81.8389,81.8715,81.9042,81.9368,81.9694,82.0019,82.0345,82.067,82.0994,82.1319,82.1643,82.1967,82.2291,82.2614,82.2938,82.3261,82.3583,82.3906,82.4228,82.455,82.4872,82.5193,82.5514,82.5835,82.6156,82.6476,82.6796,82.7116,82.7436,82.7755,82.8074,82.8393,82.8712,82.903,82.9348,82.9666,82.9984,83.0301,83.0618,83.0935,83.1251,83.1568,83.1884,83.22,83.2515,83.2831,83.3146,83.3461,83.3775,83.4089,83.4403,83.4717,83.5031,83.5344,83.5657,83.597,83.6283,83.6595,83.6907,83.7219,83.753,83.7842,83.8153,83.8464,83.8774,83.9085,83.9395,83.9705,84.0014,84.0324,84.0633,84.0941,84.125,84.1558,84.1867,84.2174,84.2482,84.2789,84.3096,84.3403,84.371,84.4016,84.4323,84.4628,84.4934,84.5239,84.5545,84.585,84.6154,84.6459,84.6763,84.7067,84.737,84.7674,84.7977,84.828,84.8583,84.8885,84.9188,84.949,84.9791,85.0093,85.0394,85.0695,85.0996,85.1297,85.1597,85.1897,85.2197,85.2497,85.2796,85.3096,85.3395,85.3693,85.3992,85.429,85.4588,85.4886,85.5184,85.5481,85.5778,85.6075,85.6372,85.6668,85.6964,85.726,85.7556,85.7852,85.8147,85.8442,85.8737,85.9032,85.9326,85.9621,85.9915,86.0208,86.0502,86.0795,86.1089,86.1381,86.1674,86.1967,86.2259,86.2551,86.2843,86.3134,86.3426,86.3717,86.4008,85.7299,85.7589,85.788,85.817,85.846,85.8749,85.9039,85.9328,85.9617,85.9906,86.0194,86.0483,86.0771,86.1059,86.1347,86.1634,86.1921,86.2209,86.2495,86.2782,86.3069,86.3355,86.3641,86.3927,86.4212,86.4498,86.4783,86.5068,86.5353,86.5638,86.5922,86.6206,86.649,86.6774,86.7057,86.7341,86.7624,86.7907,86.819,86.8472,86.8754,86.9037,86.9319,86.96,86.9882,87.0163,87.0444,87.0725,87.1006,87.1286,87.1567,87.1847,87.2126,87.2406,87.2686,87.2965,87.3244,87.3523,87.3801,87.408,87.4358,87.4636,87.4914,87.5192,87.5469,87.5746,87.6023,87.63,87.6577,87.6853,87.7129,87.7405,87.7681,87.7956,87.8232,87.8507,87.8782,87.9056,87.9331,87.9605,87.9879,88.0153,88.0427,88.07,88.0974,88.1247,88.1519,88.1792,88.2065,88.2337,88.2609,88.2881,88.3152,88.3423,88.3695,88.3966,88.4236,88.4507,88.4777,88.5047,88.5317,88.5587,88.5856,88.6126,88.6395,88.6664,88.6932,88.7201,88.7469,88.7737,88.8005,88.8273,88.854,88.8807,88.9074,88.9341,88.9608,88.9874,89.014,89.0406,89.0672,89.0938,89.1203,89.1468,89.1733,89.1998,89.2263,89.2527,89.2791,89.3055,89.3319,89.3583,89.3846,89.4109,89.4372,89.4635,89.4898,89.516,89.5422,89.5684,89.5946,89.6208,89.6469,89.673,89.6991,89.7252,89.7513,89.7773,89.8033,89.8293,89.8553,89.8813,89.9072,89.9331,89.9591,89.9849,90.0108,90.0366,90.0625,90.0883,90.1141,90.1398,90.1656,90.1913,90.217,90.2427,90.2684,90.294,90.3197,90.3453,90.3709,90.3965,90.422,90.4476,90.4731,90.4986,90.524,90.5495,90.575,90.6004,90.6258,90.6512,90.6765,90.7019,90.7272,90.7525,90.7778,90.8031,90.8283,90.8536,90.8788,90.904,90.9292,90.9544,90.9795,91.0046,91.0297,91.0548,91.0799,91.105,91.13,91.155,91.18,91.205,91.23,91.2549,91.2799,91.3048,91.3297,91.3545,91.3794,91.4043,91.4291,91.4539,91.4787,91.5035,91.5282,91.553,91.5777,91.6024,91.6271,91.6518,91.6764,91.7011,91.7257,91.7503,91.7749,91.7995,91.8241,91.8486,91.8731,91.8976,91.9221,91.9466,91.9711,91.9955,92.02,92.0444,92.0688,92.0932,92.1175,92.1419,92.1662,92.1906,92.2149,92.2392,92.2635,92.2877,92.312,92.3362,92.3604,92.3846,92.4088,92.433,92.4572,92.4813,92.5054,92.5295,92.5536,92.5777,92.6018,92.6259,92.6499,92.6739,92.698,92.722,92.7459,92.7699,92.7939,92.8178,92.8418,92.8657,92.8896,92.9135,92.9373,92.9612,92.985,93.0089,93.0327,93.0565,93.0803,93.1041,93.1278,93.1516,93.1753,93.1991,93.2228,93.2465,93.2702,93.2938,93.3175,93.3411,93.3648,93.3884,93.412,93.4356,93.4592,93.4827,93.5063,93.5298,93.5534,93.5769,93.6004,93.6239,93.6473,93.6708,93.6943,93.7177,93.7411,93.7646,93.788,93.8113,93.8347,93.8581,93.8814,93.9048,93.9281,93.9514,93.9747,93.998,94.0213,94.0446,94.0678,94.0911,94.1143,94.1376,94.1608,94.184,94.2071,94.2303,94.2535,94.2766,94.2998,94.3229,94.346,94.3691,94.3922,94.4153,94.4384,94.4615,94.4845,94.5075,94.5306,94.5536,94.5766,94.5996,94.6226,94.6455,94.6685,94.6914,94.7144,94.7373,94.7602,94.7831,94.806,94.8289,94.8518,94.8747,94.8975,94.9203,94.9432,94.966,94.9888,95.0116,95.0344,95.0572,95.0799,95.1027,95.1254,95.1482,95.1709,95.1936,95.2163,95.239,95.2617,95.2844,95.307,95.3297,95.3523,95.375,95.3976,95.4202,95.4428,95.4654,95.488,95.5105,95.5331,95.5556,95.5782,95.6007,95.6232,95.6457,95.6682,95.6907,95.7132,95.7356,95.7581,95.7805,95.803,95.8254,95.8478,95.8702,95.8926,95.915,95.9374,95.9597,95.9821,96.0044,96.0268,96.0491,96.0714,96.0937,96.116,96.1383,96.1606,96.1828,96.2051,96.2273,96.2495,96.2718,96.294,96.3162,96.3384,96.3606,96.3827,96.4049,96.427,96.4492,96.4713,96.4934,96.5156,96.5377,96.5598,96.5818,96.6039,96.626,96.648,96.6701,96.6921,96.7141,96.7362,96.7582,96.7802,96.8021,96.8241,96.8461,96.868,96.89,96.9119,96.9339,96.9558,96.9777,96.9996,97.0215,97.0434,97.0652,97.0871,97.1089,97.1308,97.1526,97.1744,97.1963,97.2181,97.2399,97.2616,97.2834,97.3052,97.3269,97.3487,97.3704,97.3922,97.4139,97.4356,97.4573,97.479,97.5007,97.5223,97.544,97.5657,97.5873,97.6089,97.6306,97.6522,97.6738,97.6954,97.717,97.7385,97.7601,97.7817,97.8032,97.8248,97.8463,97.8678,97.8893,97.9108,97.9323,97.9538,97.9753,97.9968,98.0182,98.0397,98.0611,98.0825,98.1039,98.1253,98.1467,98.1681,98.1895,98.2109,98.2322,98.2536,98.2749,98.2963,98.3176,98.3389,98.3602,98.3815,98.4028,98.4241,98.4453,98.4666,98.4878,98.5091,98.5303,98.5515,98.5727,98.5939,98.6151,98.6363,98.6575,98.6786,98.6998,98.7209,98.7421,98.7632,98.7843,98.8054,98.8265,98.8476,98.8687,98.8897,98.9108,98.9318,98.9529,98.9739,98.9949,99.0159,99.0369,99.0579,99.0789,99.0999,99.1208,99.1418,99.1628,99.1837,99.2046,99.2255,99.2464,99.2673,99.2882,99.3091,99.33,99.3509,99.3717,99.3926,99.4134,99.4342,99.455,99.4758,99.4966,99.5174,99.5382,99.559,99.5798,99.6005,99.6212,99.642,99.6627,99.6834,99.7041,99.7248,99.7455,99.7662,99.7869,99.8075,99.8282,99.8488,99.8695,99.8901,99.9107,99.9313,99.9519,99.9725,99.9931,100.014,100.034,100.055,100.075,100.096,100.116,100.137,100.157,100.178,100.198,100.219,100.239,100.26,100.28,100.301,100.321,100.342,100.362,100.382,100.403,100.423,100.444,100.464,100.484,100.505,100.525,100.545,100.566,100.586,100.606,100.627,100.647,100.667,100.688,100.708,100.728,100.748,100.769,100.789,100.809,100.829,100.849,100.87,100.89,100.91,100.93,100.95,100.97,100.99,101.011,101.031,101.051,101.071,101.091,101.111,101.131,101.151,101.171,101.192,101.212,101.232,101.252,101.272,101.292,101.312,101.332,101.352,101.372,101.392,101.412,101.431,101.451,101.471,101.491,101.511,101.531,101.551,101.571,101.591,101.611,101.631,101.65,101.67,101.69,101.71,101.73,101.75,101.769,101.789,101.809,101.829,101.849,101.868,101.888,101.908,101.928,101.948,101.967,101.987,102.007,102.026,102.046,102.066,102.085,102.105,102.125,102.145,102.164,102.184,102.204,102.223,102.243,102.262,102.282,102.302,102.321,102.341,102.36,102.38,102.4,102.419,102.439,102.458,102.478,102.497,102.517,102.536,102.556,102.575,102.595,102.614,102.634,102.653,102.673,102.692,102.712,102.731,102.751,102.77,102.79,102.809,102.828,102.848,102.867,102.886,102.906,102.925,102.945,102.964,102.983,103.003,103.022,103.041,103.061,103.08,103.099,103.119,103.138,103.157,103.177,103.196,103.215,103.234,103.254,103.273,103.292,103.311,103.331,103.35,103.369,103.388,103.407,103.427,103.446,103.465,103.484,103.503,103.522,103.542,103.561,103.58,103.599,103.618,103.637,103.656,103.676,103.695,103.714,103.733,103.752,103.771,103.79,103.809,103.828,103.847,103.866,103.885,103.904,103.924,103.942,103.962,103.981,104,104.019,104.038,104.056,104.076,104.094,104.114,104.132,104.151,104.17,104.189,104.208,104.227,104.246,104.265,104.284,104.303,104.322,104.341,104.359,104.378,104.397,104.416,104.435,104.454,104.473,104.492,104.51,104.529,104.548,104.567,104.586,104.605,104.623,104.642,104.661,104.68,104.698,104.717,104.736,104.755,104.773,104.792,104.811,104.83,104.848,104.867,104.886,104.905,104.923,104.942,104.961,104.979,104.998,105.017,105.035,105.054,105.073,105.091,105.11,105.129,105.147,105.166,105.185,105.203,105.222,105.24,105.259,105.278,105.296,105.315,105.333,105.352,105.371,105.389,105.408,105.426,105.445,105.463,105.482,105.5,105.519,105.537,105.556,105.574,105.593,105.611,105.63,105.648,105.667,105.685,105.704,105.722,105.741,105.759,105.778,105.796,105.814,105.833,105.851,105.87,105.888,105.906,105.925,105.943,105.962,105.98,105.998,106.017,106.035,106.053,106.072,106.09,106.108,106.127,106.145,106.163,106.182,106.2,106.218,106.237,106.255,106.273,106.291,106.31,106.328,106.346,106.365,106.383,106.401,106.419,106.438,106.456,106.474,106.492,106.51,106.528,106.547,106.565,106.583,106.601,106.62,106.638,106.656,106.674,106.692,106.71,106.728,106.746,106.765,106.783,106.801,106.819,106.837,106.855,106.873,106.891,106.909,106.927,106.946,106.964,106.982,107,107.018,107.036,107.054,107.072,107.09,107.108,107.126,107.144,107.162,107.18,107.198,107.216,107.234,107.252,107.27,107.288,107.306,107.324,107.342,107.36,107.377,107.395,107.413,107.431,107.449,107.467,107.485,107.503,107.521,107.539,107.556,107.574,107.592,107.61,107.628,107.646,107.664,107.681,107.699,107.717,107.735,107.753,107.77,107.788,107.806,107.824,107.842,107.859,107.877,107.895,107.913,107.93,107.948,107.966,107.984,108.001,108.019,108.037,108.055,108.072,108.09,108.108,108.125,108.143,108.161,108.178,108.196,108.214,108.231,108.249,108.267,108.284,108.302,108.32,108.337,108.355,108.372,108.39,108.407,108.425,108.443,108.46,108.478,108.495,108.513,108.531,108.548,108.566,108.583,108.601,108.618,108.636,108.653,108.671,108.688,108.706,108.723,108.741,108.758,108.776,108.793,108.811,108.828,108.846,108.863,108.881,108.898,108.915,108.933,108.95,108.968,108.985,109.003,109.02,109.037,109.055,109.072,109.09,109.107,109.124,109.142,109.159,109.176,109.194,109.211,109.228,109.246,109.263,109.281,109.298,109.315,109.332,109.35,109.367,109.384,109.402,109.419","s":"0.0379,0.03783,0.03776,0.0377,0.03763,0.03756,0.03749,0.03742,0.03735,0.03728,0.03722,0.03715,0.03708,0.03701,0.03694,0.0369,0.03687,0.03683,0.0368,0.03676,0.03673,0.03669,0.03666,0.03663,0.0366,0.03656,0.03653,0.0365,0.03647,0.03644,0.03641,0.03638,0.03636,0.03633,0.0363,0.03627,0.03625,0.03622,0.03619,0.03617,0.03614,0.03612,0.03609,0.03607,0.03604,0.03602,0.036,0.03597,0.03595,0.03593,0.03591,0.03588,0.03586,0.03584,0.03582,0.0358,0.03578,0.03576,0.03574,0.03572,0.0357,0.03568,0.03566,0.03564,0.03562,0.03561,0.03559,0.03557,0.03555,0.03553,0.03552,0.0355,0.03548,0.03547,0.03545,0.03543,0.03542,0.0354,0.03539,0.03537,0.03536,0.03534,0.03533,0.03531,0.0353,0.03528,0.03527,0.03526,0.03524,0.03523,0.03521,0.0352,0.03519,0.03517,0.03516,0.03515,0.03514,0.03512,0.03511,0.0351,0.03509,0.03508,0.03506,0.03505,0.03504,0.03503,0.03502,0.03501,0.035,0.03499,0.03497,0.03496,0.03495,0.03494,0.03493,0.03492,0.03491,0.0349,0.03489,0.03488,0.03487,0.03487,0.03486,0.03485,0.03484,0.03483,0.03482,0.03481,0.0348,0.03479,0.03479,0.03478,0.03477,0.03476,0.03475,0.03475,0.03474,0.03473,0.03472,0.03471,0.03471,0.0347,0.03469,0.03469,0.03468,0.03467,0.03467,0.03466,0.03465,0.03465,0.03464,0.03463,0.03463,0.03462,0.03461,0.03461,0.0346,0.0346,0.03459,0.03459,0.03458,0.03457,0.03457,0.03456,0.03456,0.03455,0.03455,0.03454,0.03454,0.03453,0.03453,0.03453,0.03452,0.03452,0.03451,0.03451,0.0345,0.0345,0.0345,0.03449,0.03449,0.03449,0.03448,0.03448,0.03447,0.03447,0.03447,0.03447,0.03446,0.03446,0.03446,0.03445,0.03445,0.03445,0.03444,0.03444,0.03444,0.03444,0.03444,0.03443,0.03443,0.03443,0.03443,0.03442,0.03442,0.03442,0.03442,0.03442,0.03442,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.0344,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03441,0.03442,0.03442,0.03442,0.03442,0.03442,0.03442,0.03443,0.03443,0.03443,0.03443,0.03443,0.03444,0.03444,0.03444,0.03444,0.03444,0.03445,0.03445,0.03445,0.03445,0.03445,0.03446,0.03446,0.03446,0.03446,0.03447,0.03447,0.03447,0.03448,0.03448,0.03448,0.03448,0.03449,0.03449,0.03449,0.0345,0.0345,0.0345,0.0345,0.03451,0.03451,0.03451,0.03452,0.03452,0.03452,0.03453,0.03453,0.03453,0.03454,0.03454,0.03454,0.03455,0.03455,0.03456,0.03456,0.03456,0.03457,0.03457,0.03457,0.03458,0.03458,0.03459,0.03459,0.03459,0.0346,0.0346,0.03461,0.03461,0.03461,0.03462,0.03462,0.03463,0.03463,0.03464,0.03464,0.03464,0.03465,0.03465,0.03466,0.03466,0.03467,0.03467,0.03468,0.03468,0.03469,0.03469,0.03469,0.0347,0.0347,0.03471,0.03471,0.03472,0.03472,0.03473,0.03473,0.03474,0.03474,0.03475,0.03475,0.03476,0.03476,0.03477,0.03477,0.03478,0.03478,0.03479,0.03479,0.0348,0.0348,0.03481,0.03482,0.03482,0.03483,0.03483,0.03484,0.03484,0.03485,0.03485,0.03486,0.03486,0.03487,0.03488,0.03488,0.03489,0.03489,0.0349,0.0349,0.03491,0.03491,0.03492,0.03493,0.03493,0.03494,0.03494,0.03495,0.03495,0.03496,0.03497,0.03497,0.03498,0.03498,0.03499,0.035,0.035,0.03501,0.03501,0.03502,0.03503,0.03503,0.03504,0.03504,0.03505,0.03506,0.03506,0.03507,0.03507,0.03508,0.03509,0.03509,0.0351,0.03511,0.03511,0.03512,0.03512,0.03513,0.03514,0.03514,0.03515,0.03516,0.03516,0.03517,0.03518,0.03518,0.03519,0.03519,0.0352,0.03521,0.03521,0.03522,0.03523,0.03523,0.03524,0.03525,0.03525,0.03526,0.03527,0.03527,0.03528,0.03529,0.03529,0.0353,0.0353,0.03531,0.03532,0.03532,0.03533,0.03534,0.03534,0.03535,0.03536,0.03536,0.03537,0.03538,0.03538,0.03539,0.0354,0.0354,0.03541,0.03542,0.03543,0.03543,0.03544,0.03545,0.03545,0.03546,0.03547,0.03547,0.03548,0.03549,0.03549,0.0355,0.03551,0.03551,0.03552,0.03553,0.03553,0.03554,0.03555,0.03556,0.03556,0.03557,0.03558,0.03558,0.03559,0.0356,0.0356,0.03561,0.03562,0.03562,0.03563,0.03564,0.03565,0.03565,0.03566,0.03567,0.03567,0.03568,0.03569,0.03569,0.0357,0.03571,0.03572,0.03572,0.03573,0.03574,0.03574,0.03575,0.03576,0.03577,0.03577,0.03578,0.03579,0.03579,0.0358,0.03581,0.03582,0.03582,0.03583,0.03584,0.03584,0.03585,0.03586,0.03587,0.03587,0.03588,0.03589,0.03589,0.0359,0.03591,0.03592,0.03592,0.03593,0.03594,0.03594,0.03595,0.03596,0.03597,0.03597,0.03598,0.03599,0.036,0.036,0.03601,0.03602,0.03602,0.03603,0.03604,0.03605,0.03605,0.03606,0.03607,0.03608,0.03608,0.03609,0.0361,0.03611,0.03611,0.03612,0.03613,0.03613,0.03614,0.03615,0.03616,0.03616,0.03617,0.03618,0.03619,0.03619,0.0362,0.03621,0.03622,0.03622,0.03623,0.03624,0.03624,0.03625,0.03626,0.03627,0.03627,0.03628,0.03629,0.0363,0.0363,0.03631,0.03632,0.03633,0.03633,0.03634,0.03635,0.03636,0.03636,0.03637,0.03638,0.03639,0.03639,0.0364,0.03641,0.03642,0.03642,0.03643,0.03644,0.03645,0.03645,0.03646,0.03647,0.03648,0.03648,0.03649,0.0365,0.0365,0.03651,0.03652,0.03653,0.03653,0.03654,0.03655,0.03656,0.03656,0.03657,0.03658,0.03659,0.03659,0.0366,0.03661,0.03662,0.03662,0.03663,0.03664,0.03665,0.03665,0.03666,0.03667,0.03668,0.03668,0.03669,0.0367,0.03671,0.03671,0.03672,0.03673,0.03674,0.03674,0.03675,0.03676,0.03677,0.03677,0.03678,0.03679,0.0368,0.0368,0.03681,0.03682,0.03683,0.03683,0.03684,0.03685,0.03686,0.03686,0.03687,0.03688,0.03689,0.03689,0.0369,0.03691,0.03692,0.03692,0.03693,0.03694,0.03695,0.03695,0.03696,0.03697,0.03698,0.03698,0.03699,0.037,0.03701,0.03701,0.03702,0.03703,0.03704,0.03704,0.03705,0.03706,0.03706,0.03707,0.03708,0.03709,0.03709,0.0371,0.03711,0.03712,0.03712,0.03713,0.03714,0.03715,0.03715,0.03716,0.03717,0.03718,0.03718,0.03719,0.0372,0.03721,0.03721,0.03722,0.03723,0.03724,0.03724,0.03725,0.03726,0.03727,0.03727,0.03728,0.03729,0.03729,0.0373,0.03731,0.03732,0.03732,0.03733,0.03764,0.03765,0.03766,0.03767,0.03767,0.03768,0.03769,0.0377,0.0377,0.03771,0.03772,0.03772,0.03773,0.03774,0.03775,0.03775,0.03776,0.03777,0.03778,0.03778,0.03779,0.0378,0.0378,0.03781,0.03782,0.03783,0.03783,0.03784,0.03785,0.03786,0.03786,0.03787,0.03788,0.03788,0.03789,0.0379,0.03791,0.03791,0.03792,0.03793,0.03794,0.03794,0.03795,0.03796,0.03796,0.03797,0.03798,0.03799,0.03799,0.038,0.03801,0.03801,0.03802,0.03803,0.03804,0.03804,0.03805,0.03806,0.03806,0.03807,0.03808,0.03809,0.03809,0.0381,0.03811,0.03812,0.03812,0.03813,0.03814,0.03814,0.03815,0.03816,0.03817,0.03817,0.03818,0.03819,0.03819,0.0382,0.03821,0.03821,0.03822,0.03823,0.03824,0.03824,0.03825,0.03826,0.03826,0.03827,0.03828,0.03829,0.03829,0.0383,0.03831,0.03831,0.03832,0.03833,0.03834,0.03834,0.03835,0.03836,0.03836,0.03837,0.03838,0.03838,0.03839,0.0384,0.03841,0.03841,0.03842,0.03843,0.03843,0.03844,0.03845,0.03845,0.03846,0.03847,0.03848,0.03848,0.03849,0.0385,0.0385,0.03851,0.03852,0.03852,0.03853,0.03854,0.03855,0.03855,0.03856,0.03857,0.03857,0.03858,0.03859,0.03859,0.0386,0.03861,0.03861,0.03862,0.03863,0.03864,0.03864,0.03865,0.03866,0.03866,0.03867,0.03868,0.03868,0.03869,0.0387,0.0387,0.03871,0.03872,0.03872,0.03873,0.03874,0.03874,0.03875,0.03876,0.03877,0.03877,0.03878,0.03879,0.03879,0.0388,0.03881,0.03881,0.03882,0.03883,0.03883,0.03884,0.03885,0.03885,0.03886,0.03887,0.03887,0.03888,0.03889,0.03889,0.0389,0.03891,0.03891,0.03892,0.03893,0.03893,0.03894,0.03895,0.03895,0.03896,0.03897,0.03897,0.03898,0.03899,0.03899,0.039,0.03901,0.03901,0.03902,0.03903,0.03903,0.03904,0.03905,0.03905,0.03906,0.03907,0.03907,0.03908,0.03909,0.03909,0.0391,0.03911,0.03911,0.03912,0.03913,0.03913,0.03914,0.03915,0.03915,0.03916,0.03917,0.03917,0.03918,0.03918,0.03919,0.0392,0.0392,0.03921,0.03922,0.03922,0.03923,0.03924,0.03924,0.03925,0.03926,0.03926,0.03927,0.03928,0.03928,0.03929,0.03929,0.0393,0.03931,0.03931,0.03932,0.03933,0.03933,0.03934,0.03935,0.03935,0.03936,0.03936,0.03937,0.03938,0.03938,0.03939,0.0394,0.0394,0.03941,0.03942,0.03942,0.03943,0.03943,0.03944,0.03945,0.03945,0.03946,0.03947,0.03947,0.03948,0.03948,0.03949,0.0395,0.0395,0.03951,0.03952,0.03952,0.03953,0.03953,0.03954,0.03955,0.03955,0.03956,0.03957,0.03957,0.03958,0.03958,0.03959,0.0396,0.0396,0.03961,0.03961,0.03962,0.03963,0.03963,0.03964,0.03964,0.03965,0.03966,0.03966,0.03967,0.03968,0.03968,0.03969,0.03969,0.0397,0.03971,0.03971,0.03972,0.03972,0.03973,0.03974,0.03974,0.03975,0.03975,0.03976,0.03977,0.03977,0.03978,0.03978,0.03979,0.0398,0.0398,0.03981,0.03981,0.03982,0.03983,0.03983,0.03984,0.03984,0.03985,0.03986,0.03986,0.03987,0.03987,0.03988,0.03989,0.03989,0.0399,0.0399,0.03991,0.03991,0.03992,0.03993,0.03993,0.03994,0.03994,0.03995,0.03996,0.03996,0.03997,0.03997,0.03998,0.03999,0.03999,0.04,0.04,0.04001,0.04001,0.04002,0.04003,0.04003,0.04004,0.04004,0.04005,0.04005,0.04006,0.04007,0.04007,0.04008,0.04008,0.04009,0.04009,0.0401,0.04011,0.04011,0.04012,0.04012,0.04013,0.04013,0.04014,0.04015,0.04015,0.04016,0.04016,0.04017,0.04017,0.04018,0.04019,0.04019,0.0402,0.0402,0.04021,0.04021,0.04022,0.04023,0.04023,0.04024,0.04024,0.04025,0.04025,0.04026,0.04026,0.04027,0.04028,0.04028,0.04029,0.04029,0.0403,0.0403,0.04031,0.04032,0.04032,0.04033,0.04033,0.04034,0.04034,0.04035,0.04035,0.04036,0.04036,0.04037,0.04038,0.04038,0.04039,0.04039,0.0404,0.0404,0.04041,0.04041,0.04042,0.04043,0.04043,0.04044,0.04044,0.04045,0.04045,0.04046,0.04046,0.04047,0.04047,0.04048,0.04049,0.04049,0.0405,0.0405,0.04051,0.04051,0.04052,0.04052,0.04053,0.04053,0.04054,0.04054,0.04055,0.04056,0.04056,0.04057,0.04057,0.04058,0.04058,0.04059,0.04059,0.0406,0.0406,0.04061,0.04061,0.04062,0.04063,0.04063,0.04064,0.04064,0.04065,0.04065,0.04066,0.04066,0.04067,0.04067,0.04068,0.04068,0.04069,0.04069,0.0407,0.0407,0.04071,0.04072,0.04072,0.04073,0.04073,0.04074,0.04074,0.04075,0.04075,0.04076,0.04076,0.04077,0.04077,0.04078,0.04078,0.04079,0.04079,0.0408,0.0408,0.04081,0.04081,0.04082,0.04082,0.04083,0.04084,0.04084,0.04085,0.04085,0.04086,0.04086,0.04087,0.04087,0.04088,0.04088,0.04089,0.04089,0.0409,0.0409,0.04091,0.04091,0.04092,0.04092,0.04093,0.04093,0.04094,0.04094,0.04095,0.04095,0.04096,0.04096,0.04097,0.04097,0.04098,0.04098,0.04099,0.04099,0.041,0.041,0.04101,0.04101,0.04102,0.04103,0.04103,0.04104,0.04104,0.04105,0.04105,0.04106,0.04106,0.04107,0.04107,0.04108,0.04108,0.04109,0.04109,0.0411,0.0411,0.04111,0.04111,0.04112,0.04112,0.04113,0.04113,0.04114,0.04114,0.04115,0.04115,0.04116,0.04116,0.04117,0.04117,0.04118,0.04118,0.04119,0.04119,0.0412,0.0412,0.04121,0.04121,0.04122,0.04122,0.04123,0.04123,0.04124,0.04124,0.04125,0.04125,0.04126,0.04126,0.04126,0.04127,0.04127,0.04128,0.04128,0.04129,0.04129,0.0413,0.0413,0.04131,0.04131,0.04132,0.04132,0.04133,0.04133,0.04134,0.04134,0.04135,0.04135,0.04136,0.04136,0.04137,0.04137,0.04138,0.04138,0.04139,0.04139,0.0414,0.0414,0.04141,0.04141,0.04142,0.04142,0.04143,0.04143,0.04144,0.04144,0.04145,0.04145,0.04146,0.04146,0.04146,0.04147,0.04147,0.04148,0.04148,0.04149,0.04149,0.0415,0.0415,0.04151,0.04151,0.04152,0.04152,0.04153,0.04153,0.04154,0.04154,0.04155,0.04155,0.04156,0.04156,0.04157,0.04157,0.04158,0.04158,0.04158,0.04159,0.04159,0.0416,0.0416,0.04161,0.04161,0.04162,0.04162,0.04163,0.04163,0.04164,0.04164,0.04165,0.04165,0.04166,0.04166,0.04167,0.04167,0.04167,0.04168,0.04168,0.04169,0.04169,0.0417,0.0417,0.04171,0.04171,0.04172,0.04172,0.04173,0.04173,0.04174,0.04174,0.04175,0.04175,0.04175,0.04176,0.04176,0.04177,0.04177,0.04178,0.04178,0.04179,0.04179,0.0418,0.0418,0.04181,0.04181,0.04181,0.04182,0.04182,0.04183,0.04183,0.04184,0.04184,0.04185,0.04185,0.04186,0.04186,0.04187,0.04187,0.04187,0.04188,0.04188,0.04189,0.04189,0.0419,0.0419,0.04191,0.04191,0.04192,0.04192,0.04193,0.04193,0.04193,0.04194,0.04194,0.04195,0.04195,0.04196,0.04196,0.04197,0.04197,0.04198,0.04198,0.04198,0.04199,0.04199,0.042,0.042,0.04201,0.04201,0.04202,0.04202,0.04203,0.04203,0.04203,0.04204,0.04204,0.04205,0.04205,0.04206,0.04206,0.04207,0.04207,0.04208,0.04208,0.04208,0.04209,0.04209,0.0421,0.0421,0.04211,0.04211,0.04212,0.04212,0.04212,0.04213,0.04213,0.04214,0.04214,0.04215,0.04215,0.04216,0.04216,0.04216,0.04217,0.04217,0.04218,0.04218,0.04219,0.04219,0.0422,0.0422,0.0422,0.04221,0.04221,0.04222,0.04222,0.04223,0.04223,0.04224,0.04224,0.04224,0.04225,0.04225,0.04226,0.04226,0.04227,0.04227,0.04227,0.04228,0.04228,0.04229,0.04229,0.0423,0.0423,0.04231,0.04231,0.04231,0.04232,0.04232,0.04233,0.04233,0.04234,0.04234,0.04234,0.04235,0.04235,0.04236,0.04236,0.04237,0.04237,0.04238,0.04238,0.04238,0.04239,0.04239,0.0424,0.0424,0.04241,0.04241,0.04241,0.04242,0.04242,0.04243,0.04243,0.04244,0.04244,0.04244,0.04245,0.04245,0.04246,0.04246,0.04247,0.04247,0.04247,0.04248,0.04248,0.04249,0.04249,0.0425,0.0425,0.0425,0.04251,0.04251,0.04252,0.04252,0.04253,0.04253,0.04253,0.04254,0.04254,0.04255,0.04255,0.04256,0.04256,0.04256,0.04257,0.04257,0.04258,0.04258,0.04259,0.04259,0.04259,0.0426,0.0426,0.04261,0.04261,0.04262,0.04262,0.04262,0.04263,0.04263,0.04264,0.04264,0.04264,0.04265,0.04265,0.04266,0.04266,0.04267,0.04267,0.04267,0.04268,0.04268,0.04269,0.04269,0.0427,0.0427,0.0427,0.04271,0.04271,0.04272,0.04272,0.04272,0.04273,0.04273,0.04274,0.04274,0.04275,0.04275,0.04275,0.04276,0.04276,0.04277,0.04277,0.04277,0.04278,0.04278,0.04279,0.04279,0.0428,0.0428,0.0428,0.04281,0.04281,0.04282,0.04282,0.04282,0.04283,0.04283,0.04284,0.04284,0.04285,0.04285,0.04285,0.04286,0.04286,0.04287,0.04287,0.04287,0.04288,0.04288,0.04289,0.04289,0.04289,0.0429,0.0429,0.04291,0.04291,0.04292,0.04292,0.04292,0.04293,0.04293,0.04294,0.04294,0.04294,0.04295,0.04295,0.04296,0.04296,0.04296,0.04297,0.04297,0.04298,0.04298,0.04299,0.04299,0.04299,0.043,0.043,0.04301,0.04301,0.04301,0.04302,0.04302,0.04303,0.04303,0.04303,0.04304,0.04304,0.04305,0.04305,0.04305,0.04306,0.04306,0.04307,0.04307,0.04308,0.04308,0.04308,0.04309,0.04309,0.0431,0.0431,0.0431,0.04311,0.04311,0.04312,0.04312,0.04312,0.04313,0.04313,0.04314,0.04314,0.04314,0.04315,0.04315,0.04316,0.04316,0.04316,0.04317,0.04317,0.04318,0.04318,0.04318,0.04319,0.04319,0.0432,0.0432,0.04321,0.04321,0.04321,0.04322,0.04322,0.04323,0.04323,0.04323,0.04324,0.04324,0.04325,0.04325,0.04325,0.04326,0.04326,0.04327,0.04327,0.04327,0.04328,0.04328,0.04329,0.04329,0.04329,0.0433,0.0433,0.04331,0.04331,0.04331,0.04332,0.04332,0.04333,0.04333,0.04333,0.04334,0.04334,0.04335,0.04335,0.04335,0.04336,0.04336,0.04337,0.04337,0.04337,0.04338,0.04338,0.04339,0.04339,0.04339,0.0434,0.0434,0.04341,0.04341,0.04341,0.04342,0.04342,0.04343,0.04343,0.04343,0.04344,0.04344,0.04345,0.04345,0.04345,0.04346,0.04346,0.04346"}},"bfa06":{"L":{"start":0.0,"step":1.0,"n":1827,"l":"-0.3053,-0.1867,-0.0681,0.0505,0.169,0.2876,0.4062,0.5247,0.5094,0.4941,0.4789,0.4636,0.4483,0.433,0.4177,0.4059,0.3946,0.3839,0.3735,0.3636,0.3541,0.3449,0.336,0.3274,0.3191,0.311,0.3032,0.2955,0.2881,0.2809,0.2738,0.2669,0.2602,0.2536,0.2472,0.2409,0.2348,0.2287,0.2228,0.217,0.2113,0.2058,0.2003,0.1949,0.1896,0.1844,0.1793,0.1743,0.1693,0.1645,0.1597,0.155,0.1503,0.1457,0.1412,0.1368,0.1324,0.128,0.1238,0.1196,0.1154,0.1113,0.1072,0.1032,0.0993,0.0954,0.0915,0.0877,0.084,0.0803,0.0766,0.0729,0.0693,0.0658,0.0623,0.0588,0.0554,0.052,0.0486,0.0452,0.0419,0.0387,0.0354,0.0322,0.0291,0.0259,0.0228,0.0197,0.0167,0.0137,0.0107,0.0077,0.0048,0.0018,-0.0011,-0.0039,-0.0068,-0.0096,-0.0124,-0.0151,-0.0179,-0.0206,-0.0233,-0.026,-0.0287,-0.0313,-0.0339,-0.0365,-0.0391,-0.0416,-0.0442,-0.0467,-0.0492,-0.0517,-0.0541,-0.0566,-0.059,-0.0614,-0.0638,-0.0662,-0.0686,-0.0709,-0.0732,-0.0756,-0.0779,-0.0801,-0.0824,-0.0847,-0.0869,-0.0891,-0.0913,-0.0935,-0.0957,-0.0979,-0.1,-0.1022,-0.1043,-0.1064,-0.1085,-0.1106,-0.1127,-0.1147,-0.1168,-0.1188,-0.1208,-0.1229,-0.1249,-0.1269,-0.1288,-0.1308,-0.1328,-0.1347,-0.1366,-0.1386,-0.1405,-0.1424,-0.1443,-0.1462,-0.148,-0.1499,-0.1518,-0.1536,-0.1554,-0.1573,-0.1591,-0.1609,-0.1627,-0.1645,-0.1663,-0.168,-0.1698,-0.1715,-0.1733,-0.175,-0.1768,-0.1785,-0.1802,-0.1819,-0.1836,-0.1853,-0.187,-0.1886,-0.1903,-0.1919,-0.1936,-0.1952,-0.1969,-0.1985,-0.2001,-0.2017,-0.2033,-0.2049,-0.2065,-0.2081,-0.2097,-0.2112,-0.2128,-0.2144,-0.2159,-0.2174,-0.219,-0.2205,-0.222,-0.2235,-0.2251,-0.2266,-0.2281,-0.2295,-0.231,-0.2325,-0.234,-0.2354,-0.2369,-0.2384,-0.2398,-0.2413,-0.2427,-0.2441,-0.2456,-0.247,-0.2484,-0.2498,-0.2512,-0.2526,-0.254,-0.2554,-0.2568,-0.2581,-0.2595,-0.2609,-0.2622,-0.2636,-0.265,-0.2663,-0.2676,-0.269,-0.2703,-0.2716,-0.273,-0.2743,-0.2756,-0.2769,-0.2782,-0.2795,-0.2808,-0.2821,-0.2834,-0.2847,-0.2859,-0.2872,-0.2885,-0.2898,-0.291,-0.2923,-0.2935,-0.2948,-0.296,-0.2972,-0.2985,-0.2997,-0.3009,-0.3022,-0.3034,-0.3046,-0.3058,-0.307,-0.3082,-0.3094,-0.3106,-0.3118,-0.313,-0.3142,-0.3153,-0.3165,-0.3177,-0.3189,-0.32,-0.3212,-0.3223,-0.3235,-0.3246,-0.3258,-0.3269,-0.3281,-0.3292,-0.3303,-0.3315,-0.3326,-0.3337,-0.3348,-0.3359,-0.3371,-0.3382,-0.3393,-0.3404,-0.3415,-0.3426,-0.3437,-0.3448,-0.3458,-0.3469,-0.348,-0.3491,-0.3502,-0.3512,-0.3523,-0.3534,-0.3544,-0.3555,-0.3565,-0.3576,-0.3586,-0.3597,-0.3607,-0.3618,-0.3628,-0.3638,-0.3649,-0.3659,-0.3669,-0.3679,-0.369,-0.37,-0.371,-0.372,-0.373,-0.374,-0.375,-0.376,-0.377,-0.378,-0.379,-0.38,-0.381,-0.382,-0.383,-0.3839,-0.3849,-0.3859,-0.3869,-0.3878,-0.3888,-0.3898,-0.3907,-0.3917,-0.3926,-0.3936,-0.3945,-0.3955,-0.3964,-0.3974,-0.3983,-0.3993,-0.4002,-0.4011,-0.4021,-0.403,-0.4039,-0.4049,-0.4058,-0.4067,-0.4076,-0.4085,-0.4095,-0.4104,-0.4113,-0.4122,-0.4131,-0.414,-0.4149,-0.4158,-0.4167,-0.4176,-0.4185,-0.4194,-0.4203,-0.4211,-0.422,-0.4229,-0.4238,-0.4247,-0.4255,-0.4264,-0.4273,-0.4282,-0.429,-0.4299,-0.4308,-0.4316,-0.4325,-0.4333,-0.4342,-0.435,-0.4359,-0.4367,-0.4376,-0.4384,-0.4393,-0.4401,-0.441,-0.4418,-0.4426,-0.4435,-0.4443,-0.4451,-0.446,-0.4468,-0.4476,-0.4484,-0.4493,-0.4501,-0.4509,-0.4517,-0.4525,-0.4533,-0.4541,-0.455,-0.4558,-0.4566,-0.4574,-0.4582,-0.459,-0.4598,-0.4606,-0.4614,-0.4621,-0.4629,-0.4637,-0.4645,-0.4653,-0.4661,-0.4669,-0.4677,-0.4684,-0.4692,-0.47,-0.4708,-0.4715,-0.4723,-0.4731,-0.4738,-0.4746,-0.4754,-0.4761,-0.4769,-0.4777,-0.4784,-0.4792,-0.4799,-0.4807,-0.4814,-0.4822,-0.4829,-0.4837,-0.4844,-0.4852,-0.4859,-0.4867,-0.4874,-0.4881,-0.4889,-0.4896,-0.4903,-0.4911,-0.4918,-0.4925,-0.4933,-0.494,-0.4947,-0.4954,-0.4962,-0.4969,-0.4976,-0.4983,-0.499,-0.4997,-0.5005,-0.5012,-0.5019,-0.5026,-0.5033,-0.504,-0.5047,-0.5054,-0.5061,-0.5068,-0.5075,-0.5082,-0.5089,-0.5096,-0.5103,-0.511,-0.5117,-0.5124,-0.5131,-0.5138,-0.5144,-0.5151,-0.5158,-0.5165,-0.5172,-0.5179,-0.5185,-0.5192,-0.5199,-0.5206,-0.5212,-0.5219,-0.5226,-0.5233,-0.5239,-0.5246,-0.5253,-0.5259,-0.5266,-0.5273,-0.5279,-0.5286,-0.5292,-0.5299,-0.5306,-0.5312,-0.5319,-0.5325,-0.5332,-0.5338,-0.5345,-0.5351,-0.5358,-0.5364,-0.5371,-0.5377,-0.5383,-0.539,-0.5396,-0.5403,-0.5409,-0.5415,-0.5422,-0.5428,-0.5434,-0.5441,-0.5447,-0.5453,-0.546,-0.5466,-0.5472,-0.5479,-0.5485,-0.5491,-0.5497,-0.5503,-0.551,-0.5516,-0.5522,-0.5528,-0.5534,-0.5541,-0.5547,-0.5553,-0.5559,-0.5565,-0.5571,-0.5577,-0.5583,-0.5589,-0.5595,-0.5602,-0.5608,-0.5614,-0.562,-0.5626,-0.5632,-0.5638,-0.5644,-0.565,-0.5656,-0.5662,-0.5667,-0.5673,-0.5679,-0.5685,-0.5691,-0.5697,-0.5703,-0.5709,-0.5715,-0.5721,-0.5726,-0.5732,-0.5738,-0.5744,-0.575,-0.5755,-0.5761,-0.5767,-0.5773,-0.5779,-0.5784,-0.579,-0.5796,-0.5802,-0.5807,-0.5813,-0.5819,-0.5824,-0.583,-0.5836,-0.5841,-0.5847,-0.5853,-0.5858,-0.5864,-0.587,-0.5875,-0.5881,-0.5886,-0.5892,-0.5898,-0.5903,-0.5909,-0.5914,-0.592,-0.5925,-0.5931,-0.5936,-0.5942,-0.5947,-0.5953,-0.5958,-0.5964,-0.5969,-0.5975,-0.598,-0.5986,-0.5991,-0.5996,-0.6002,-0.6007,-0.6013,-0.6018,-0.6023,-0.6029,-0.6034,-0.604,-0.6045,-0.605,-0.6056,-0.6061,-0.6066,-0.6072,-0.6077,-0.6082,-0.6087,-0.6093,-0.6098,-0.6103,-0.6109,-0.6114,-0.6119,-0.6124,-0.613,-0.6135,-0.614,-0.6145,-0.615,-0.6156,-0.6161,-0.6166,-0.6171,-0.6176,-0.6181,-0.6187,-0.6192,-0.6197,-0.6202,-0.6207,-0.6212,-0.6217,-0.6222,-0.6227,-0.6233,-0.6238,-0.6243,-0.6248,-0.6253,-0.6258,-0.6263,-0.6268,-0.6273,-0.6278,-0.6283,-0.6288,-0.6293,-0.6298,-0.6303,-0.6308,-0.6313,-0.6318,-0.6323,-0.6328,-0.6333,-0.6338,-0.6343,-0.6348,-0.6352,-0.6357,-0.6362,-0.6367,-0.6372,-0.6377,-0.6382,-0.6387,-0.6392,-0.6396,-0.6401,-0.6406,-0.6411,-0.6416,-0.6421,-0.6425,-0.643,-0.6435,-0.644,-0.6445,-0.6449,-0.6454,-0.6459,-0.6464,-0.6469,-0.6473,-0.6187,-0.6175,-0.6164,-0.6152,-0.614,-0.6129,-0.6117,-0.6105,-0.6094,-0.6082,-0.607,-0.6059,-0.6047,-0.6036,-0.6024,-0.6012,-0.6001,-0.5989,-0.5978,-0.5966,-0.5955,-0.5943,-0.5932,-0.592,-0.5909,-0.5897,-0.5886,-0.5874,-0.5863,-0.5851,-0.584,-0.5828,-0.5817,-0.5805,-0.5794,-0.5783,-0.5771,-0.576,-0.5748,-0.5737,-0.5726,-0.5714,-0.5703,-0.5692,-0.568,-0.5669,-0.5658,-0.5647,-0.5635,-0.5624,-0.5613,-0.5602,-0.559,-0.5579,-0.5568,-0.5557,-0.5546,-0.5535,-0.5523,-0.5512,-0.5501,-0.549,-0.5479,-0.5468,-0.5457,-0.5446,-0.5435,-0.5424,-0.5413,-0.5402,-0.5391,-0.538,-0.5369,-0.5358,-0.5347,-0.5336,-0.5325,-0.5315,-0.5304,-0.5293,-0.5282,-0.5271,-0.526,-0.525,-0.5239,-0.5228,-0.5217,-0.5207,-0.5196,-0.5185,-0.5175,-0.5164,-0.5153,-0.5143,-0.5132,-0.5122,-0.5111,-0.5101,-0.509,-0.508,-0.5069,-0.5059,-0.5048,-0.5038,-0.5027,-0.5017,-0.5006,-0.4996,-0.4986,-0.4975,-0.4965,-0.4955,-0.4944,-0.4934,-0.4924,-0.4914,-0.4904,-0.4893,-0.4883,-0.4873,-0.4863,-0.4853,-0.4843,-0.4833,-0.4823,-0.4813,-0.4803,-0.4793,-0.4783,-0.4773,-0.4763,-0.4753,-0.4743,-0.4733,-0.4723,-0.4713,-0.4704,-0.4694,-0.4684,-0.4674,-0.4665,-0.4655,-0.4645,-0.4636,-0.4626,-0.4616,-0.4607,-0.4597,-0.4587,-0.4578,-0.4568,-0.4559,-0.4549,-0.454,-0.4531,-0.4521,-0.4512,-0.4502,-0.4493,-0.4484,-0.4474,-0.4465,-0.4456,-0.4446,-0.4437,-0.4428,-0.4419,-0.441,-0.4401,-0.4391,-0.4382,-0.4373,-0.4364,-0.4355,-0.4346,-0.4337,-0.4328,-0.4319,-0.431,-0.4301,-0.4293,-0.4284,-0.4275,-0.4266,-0.4257,-0.4249,-0.424,-0.4231,-0.4222,-0.4214,-0.4205,-0.4196,-0.4188,-0.4179,-0.4171,-0.4162,-0.4154,-0.4145,-0.4137,-0.4128,-0.412,-0.4111,-0.4103,-0.4095,-0.4086,-0.4078,-0.407,-0.4062,-0.4053,-0.4045,-0.4037,-0.4029,-0.4021,-0.4013,-0.4005,-0.3997,-0.3988,-0.398,-0.3973,-0.3965,-0.3957,-0.3949,-0.3941,-0.3933,-0.3925,-0.3917,-0.391,-0.3902,-0.3894,-0.3886,-0.3879,-0.3871,-0.3864,-0.3856,-0.3848,-0.3841,-0.3833,-0.3826,-0.3818,-0.3811,-0.3804,-0.3796,-0.3789,-0.3782,-0.3774,-0.3767,-0.376,-0.3753,-0.3745,-0.3738,-0.3731,-0.3724,-0.3717,-0.371,-0.3703,-0.3696,-0.3689,-0.3682,-0.3675,-0.3668,-0.3661,-0.3655,-0.3648,-0.3641,-0.3634,-0.3628,-0.3621,-0.3614,-0.3608,-0.3601,-0.3594,-0.3588,-0.3581,-0.3575,-0.3568,-0.3562,-0.3556,-0.3549,-0.3543,-0.3536,-0.353,-0.3524,-0.3518,-0.3511,-0.3505,-0.3499,-0.3493,-0.3487,-0.3481,-0.3475,-0.3469,-0.3463,-0.3457,-0.3451,-0.3445,-0.3439,-0.3433,-0.3427,-0.3422,-0.3416,-0.341,-0.3404,-0.3399,-0.3393,-0.3388,-0.3382,-0.3376,-0.3371,-0.3365,-0.336,-0.3354,-0.3349,-0.3344,-0.3338,-0.3333,-0.3328,-0.3322,-0.3317,-0.3312,-0.3307,-0.3302,-0.3296,-0.3291,-0.3286,-0.3281,-0.3276,-0.3271,-0.3266,-0.3261,-0.3257,-0.3252,-0.3247,-0.3242,-0.3237,-0.3233,-0.3228,-0.3223,-0.3218,-0.3214,-0.3209,-0.3205,-0.32,-0.3196,-0.3191,-0.3187,-0.3182,-0.3178,-0.3174,-0.3169,-0.3165,-0.3161,-0.3156,-0.3152,-0.3148,-0.3144,-0.314,-0.3136,-0.3132,-0.3128,-0.3124,-0.312,-0.3116,-0.3112,-0.3108,-0.3104,-0.31,-0.3097,-0.3093,-0.3089,-0.3085,-0.3082,-0.3078,-0.3074,-0.3071,-0.3067,-0.3064,-0.306,-0.3057,-0.3054,-0.305,-0.3047,-0.3043,-0.304,-0.3037,-0.3034,-0.3031,-0.3027,-0.3024,-0.3021,-0.3018,-0.3015,-0.3012,-0.3009,-0.3006,-0.3003,-0.3,-0.2997,-0.2995,-0.2992,-0.2989,-0.2986,-0.2984,-0.2981,-0.2978,-0.2976,-0.2973,-0.2971,-0.2968,-0.2966,-0.2963,-0.2961,-0.2959,-0.2956,-0.2954,-0.2952,-0.2949,-0.2947,-0.2945,-0.2943,-0.2941,-0.2939,-0.2937,-0.2934,-0.2932,-0.2931,-0.2929,-0.2927,-0.2925,-0.2923,-0.2921,-0.2919,-0.2918,-0.2916,-0.2914,-0.2913,-0.2911,-0.2909,-0.2908,-0.2906,-0.2905,-0.2903,-0.2902,-0.2901,-0.2899,-0.2898,-0.2897,-0.2895,-0.2894,-0.2893,-0.2892,-0.289,-0.2889,-0.2888,-0.2887,-0.2886,-0.2885,-0.2884,-0.2883,-0.2882,-0.2881,-0.2881,-0.288,-0.2879,-0.2878,-0.2877,-0.2877,-0.2876,-0.2875,-0.2875,-0.2874,-0.2874,-0.2873,-0.2873,-0.2872,-0.2872,-0.2871,-0.2871,-0.2871,-0.287,-0.287,-0.287,-0.287,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.2869,-0.287,-0.287,-0.287,-0.287,-0.2871,-0.2871,-0.2871,-0.2872,-0.2872,-0.2873,-0.2873,-0.2874,-0.2874,-0.2875,-0.2875,-0.2876,-0.2877,-0.2877,-0.2878,-0.2879,-0.288,-0.288,-0.2881,-0.2882,-0.2883,-0.2884,-0.2885,-0.2886,-0.2887,-0.2888,-0.2889,-0.289,-0.2891,-0.2892,-0.2893,-0.2894,-0.2896,-0.2897,-0.2898,-0.2899,-0.2901,-0.2902,-0.2903,-0.2905,-0.2906,-0.2908,-0.2909,-0.2911,-0.2912,-0.2914,-0.2915,-0.2917,-0.2918,-0.292,-0.2922,-0.2924,-0.2925,-0.2927,-0.2929,-0.2931,-0.2933,-0.2934,-0.2936,-0.2938,-0.294,-0.2942,-0.2944,-0.2946,-0.2948,-0.295,-0.2952,-0.2954,-0.2957,-0.2959,-0.2961,-0.2963,-0.2965,-0.2968,-0.297,-0.2972,-0.2975,-0.2977,-0.2979,-0.2982,-0.2984,-0.2987,-0.2989,-0.2992,-0.2994,-0.2997,-0.3,-0.3002,-0.3005,-0.3008,-0.301,-0.3013,-0.3016,-0.3018,-0.3021,-0.3024,-0.3027,-0.303,-0.3033,-0.3036,-0.3038,-0.3041,-0.3044,-0.3047,-0.305,-0.3054,-0.3057,-0.306,-0.3063,-0.3066,-0.3069,-0.3072,-0.3076,-0.3079,-0.3082,-0.3085,-0.3089,-0.3092,-0.3095,-0.3099,-0.3102,-0.3106,-0.3109,-0.3113,-0.3116,-0.312,-0.3123,-0.3127,-0.313,-0.3134,-0.3138,-0.3141,-0.3145,-0.3149,-0.3152,-0.3156,-0.316,-0.3164,-0.3168,-0.3171,-0.3175,-0.3179,-0.3183,-0.3187,-0.3191,-0.3195,-0.3199,-0.3203,-0.3207,-0.3211,-0.3215,-0.322,-0.3224,-0.3228,-0.3232,-0.3236,-0.3241,-0.3245,-0.3249,-0.3253,-0.3258,-0.3262,-0.3266,-0.3271,-0.3275,-0.328,-0.3284,-0.3289,-0.3293,-0.3298,-0.3302,-0.3307,-0.3312,-0.3316,-0.3321,-0.3325,-0.333,-0.3335,-0.334,-0.3344,-0.3349,-0.3354,-0.3359,-0.3364,-0.3369,-0.3373,-0.3378,-0.3383,-0.3388,-0.3393,-0.3398,-0.3403,-0.3408,-0.3413,-0.3418,-0.3424,-0.3429,-0.3434,-0.3439,-0.3444,-0.3449,-0.3455,-0.346,-0.3465,-0.3471,-0.3476,-0.3481,-0.3487,-0.3492,-0.3497,-0.3503,-0.3508,-0.3514,-0.3519,-0.3525,-0.353,-0.3536,-0.3541,-0.3547,-0.3553,-0.3558,-0.3564,-0.357,-0.3575,-0.3581,-0.3587,-0.3593,-0.3598,-0.3604,-0.361,-0.3616,-0.3622,-0.3628,-0.3634,-0.364,-0.3646,-0.3652,-0.3658,-0.3664,-0.367,-0.3676,-0.3682,-0.3688,-0.3694,-0.37,-0.3706,-0.3713,-0.3719,-0.3725,-0.3731,-0.3738,-0.3744,-0.375,-0.3756,-0.3763,-0.3769,-0.3776,-0.3782,-0.3789,-0.3795,-0.3801,-0.3808,-0.3815,-0.3821,-0.3828,-0.3834,-0.3841,-0.3847,-0.3854,-0.3861,-0.3867,-0.3874,-0.3881,-0.3888,-0.3894,-0.3901,-0.3908,-0.3915,-0.3922,-0.3929,-0.3936,-0.3942,-0.3949,-0.3956,-0.3963,-0.397,-0.3977,-0.3984,-0.3991,-0.3998,-0.4006,-0.4013,-0.402,-0.4027,-0.4034,-0.4041,-0.4049,-0.4056,-0.4063,-0.407,-0.4078,-0.4085,-0.4092,-0.41,-0.4107,-0.4114,-0.4122,-0.4129,-0.4137,-0.4144,-0.4151,-0.4159,-0.4166,-0.4174,-0.4182,-0.4189,-0.4197,-0.4204,-0.4212,-0.422,-0.4227,-0.4235,-0.4243,-0.425,-0.4258,-0.4266,-0.4274,-0.4281,-0.4289,-0.4297,-0.4305,-0.4313,-0.4321,-0.4328,-0.4336,-0.4344,-0.4352,-0.436,-0.4368,-0.4376,-0.4384,-0.4392,-0.44,-0.4408,-0.4417,-0.4425,-0.4433,-0.4441,-0.4449,-0.4457,-0.4465,-0.4474,-0.4482,-0.449,-0.4498,-0.4507,-0.4515,-0.4523,-0.4532,-0.454,-0.4548,-0.4557,-0.4565,-0.4574,-0.4582,-0.459,-0.4599,-0.4607,-0.4616,-0.4624,-0.4633,-0.4641,-0.465,-0.4659,-0.4667,-0.4676,-0.4684,-0.4693,-0.4702,-0.471,-0.4719,-0.4728,-0.4736,-0.4745,-0.4754,-0.4762,-0.4771,-0.478,-0.4789,-0.4798,-0.4806,-0.4815,-0.4824,-0.4833,-0.4842,-0.4851,-0.486,-0.4869,-0.4877,-0.4886,-0.4895,-0.4904,-0.4913,-0.4922,-0.4931,-0.494,-0.4949,-0.4958,-0.4968,-0.4977,-0.4986,-0.4995,-0.5004,-0.5013,-0.5022,-0.5031,-0.504,-0.505,-0.5059,-0.5068,-0.5077,-0.5087,-0.5096,-0.5105,-0.5114,-0.5124,-0.5133,-0.5142,-0.5151,-0.5161,-0.517,-0.518,-0.5189,-0.5198,-0.5208,-0.5217,-0.5227,-0.5236,-0.5245,-0.5255,-0.5264,-0.5274,-0.5283,-0.5293,-0.5302,-0.5312,-0.5321,-0.5331,-0.5341,-0.535,-0.536,-0.5369,-0.5379,-0.5389,-0.5398,-0.5408,-0.5418,-0.5427,-0.5437,-0.5447,-0.5456,-0.5466,-0.5476,-0.5486,-0.5495,-0.5505,-0.5515,-0.5525,-0.5535,-0.5544,-0.5554,-0.5564,-0.5574,-0.5584,-0.5594,-0.5604,-0.5614,-0.5623,-0.5633,-0.5643,-0.5653,-0.5663,-0.5673,-0.5683,-0.5693,-0.5703,-0.5713,-0.5723,-0.5733,-0.5743,-0.5754,-0.5764,-0.5774,-0.5784,-0.5794,-0.5804,-0.5814,-0.5824,-0.5835,-0.5845,-0.5855,-0.5865,-0.5875,-0.5886,-0.5896,-0.5906,-0.5916,-0.5927,-0.5937,-0.5947,-0.5958,-0.5968,-0.5978,-0.5989,-0.5999,-0.6009,-0.602,-0.603,-0.604,-0.6051,-0.6061,-0.6072,-0.6082,-0.6093,-0.6103,-0.6114,-0.6124,-0.6135,-0.6145,-0.6156,-0.6166,-0.6177,-0.6187,-0.6198,-0.6209,-0.6219,-0.623,-0.6241,-0.6251,-0.6262,-0.6273,-0.6283,-0.6294,-0.6305,-0.6315,-0.6326,-0.6337,-0.6348,-0.6358,-0.6369,-0.638,-0.6391,-0.6402,-0.6412,-0.6423,-0.6434,-0.6445,-0.6456,-0.6467,-0.6478,-0.6488,-0.6499,-0.651,-0.6521,-0.6532,-0.6543,-0.6554,-0.6565,-0.6576,-0.6587,-0.6598,-0.6609,-0.662,-0.6631,-0.6642,-0.6653,-0.6665,-0.6676,-0.6687,-0.6698,-0.6709,-0.672,-0.6731,-0.6743,-0.6754,-0.6765,-0.6776,-0.6787,-0.6799,-0.681,-0.6821,-0.6833,-0.6844,-0.6855,-0.6866,-0.6878,-0.6889","m":"13.4069,13.3976,13.3883,13.3791,13.3698,13.3606,13.3513,13.3421,13.3843,13.4265,13.4687,13.511,13.5532,13.5954,13.6377,13.7174,13.8006,13.8854,13.9707,14.0558,14.1404,14.2241,14.3065,14.3877,14.4675,14.5457,14.6225,14.6977,14.7714,14.8436,14.914,14.9822,15.0485,15.1127,15.175,15.2355,15.2942,15.3511,15.4062,15.4597,15.5115,15.5618,15.6107,15.6582,15.7043,15.7492,15.7929,15.8353,15.8767,15.9169,15.956,15.9941,16.0311,16.0672,16.1023,16.1365,16.1698,16.2021,16.2336,16.2642,16.2941,16.3231,16.3513,16.3787,16.4053,16.4312,16.4562,16.4806,16.5042,16.5271,16.5494,16.571,16.592,16.6124,16.6321,16.6514,16.67,16.6882,16.7058,16.7229,16.7396,16.7557,16.7715,16.7867,16.8016,16.8161,16.8301,16.8438,16.8571,16.8701,16.8827,16.895,16.9069,16.9186,16.9299,16.941,16.9518,16.9623,16.9725,16.9825,16.9923,17.0018,17.0111,17.0201,17.029,17.0376,17.0461,17.0544,17.0624,17.0704,17.0781,17.0857,17.0931,17.1003,17.1074,17.1144,17.1212,17.1279,17.1344,17.1409,17.1472,17.1533,17.1594,17.1653,17.1712,17.1769,17.1825,17.188,17.1934,17.1987,17.2038,17.2089,17.2138,17.2187,17.2234,17.2281,17.2326,17.237,17.2414,17.2456,17.2497,17.2537,17.2576,17.2615,17.2652,17.2688,17.2723,17.2757,17.2791,17.2823,17.2854,17.2885,17.2914,17.2943,17.297,17.2997,17.3023,17.3048,17.3072,17.3095,17.3117,17.3139,17.316,17.318,17.3199,17.3218,17.3235,17.3252,17.3268,17.3284,17.3299,17.3313,17.3326,17.3338,17.335,17.3361,17.3371,17.3381,17.339,17.3398,17.3406,17.3412,17.3419,17.3424,17.3429,17.3433,17.3437,17.3439,17.3441,17.3443,17.3444,17.3444,17.3443,17.3442,17.344,17.3438,17.3434,17.3431,17.3426,17.3421,17.3416,17.3409,17.3402,17.3395,17.3387,17.3378,17.3369,17.3359,17.3349,17.3338,17.3326,17.3314,17.3302,17.3289,17.3275,17.3261,17.3246,17.323,17.3215,17.3198,17.3181,17.3164,17.3146,17.3127,17.3108,17.3089,17.3069,17.3048,17.3027,17.3006,17.2984,17.2962,17.2939,17.2916,17.2892,17.2868,17.2844,17.2819,17.2794,17.2768,17.2742,17.2715,17.2688,17.2661,17.2633,17.2605,17.2577,17.2548,17.2519,17.249,17.246,17.243,17.2399,17.2368,17.2337,17.2306,17.2274,17.2242,17.221,17.2177,17.2144,17.2111,17.2078,17.2044,17.2011,17.1976,17.1942,17.1908,17.1873,17.1838,17.1803,17.1767,17.1731,17.1696,17.1659,17.1623,17.1587,17.155,17.1513,17.1476,17.1439,17.1402,17.1364,17.1326,17.1288,17.125,17.1212,17.1174,17.1135,17.1097,17.1058,17.1019,17.098,17.0941,17.0901,17.0862,17.0823,17.0783,17.0743,17.0703,17.0663,17.0623,17.0583,17.0543,17.0503,17.0463,17.0422,17.0382,17.0341,17.0301,17.026,17.0219,17.0178,17.0138,17.0097,17.0056,17.0015,16.9974,16.9933,16.9892,16.985,16.9809,16.9768,16.9727,16.9686,16.9644,16.9603,16.9562,16.9521,16.9479,16.9438,16.9397,16.9355,16.9314,16.9273,16.9231,16.919,16.9148,16.9107,16.9066,16.9024,16.8983,16.8942,16.89,16.8859,16.8817,16.8776,16.8735,16.8693,16.8652,16.861,16.8569,16.8528,16.8486,16.8445,16.8404,16.8363,16.8321,16.828,16.8239,16.8198,16.8156,16.8115,16.8074,16.8033,16.7992,16.7951,16.7909,16.7868,16.7827,16.7786,16.7745,16.7704,16.7663,16.7622,16.7582,16.7541,16.75,16.7459,16.7418,16.7377,16.7337,16.7296,16.7255,16.7215,16.7174,16.7134,16.7093,16.7053,16.7012,16.6972,16.6932,16.6891,16.6851,16.6811,16.6771,16.6731,16.6691,16.6651,16.6611,16.6571,16.6531,16.6491,16.6451,16.6412,16.6372,16.6332,16.6293,16.6253,16.6214,16.6175,16.6135,16.6096,16.6057,16.6018,16.5979,16.594,16.5901,16.5862,16.5823,16.5784,16.5745,16.5707,16.5668,16.5629,16.5591,16.5553,16.5514,16.5476,16.5438,16.5399,16.5361,16.5323,16.5285,16.5247,16.5209,16.5172,16.5134,16.5096,16.5059,16.5021,16.4984,16.4946,16.4909,16.4871,16.4834,16.4797,16.476,16.4723,16.4686,16.4649,16.4612,16.4576,16.4539,16.4502,16.4466,16.4429,16.4393,16.4357,16.432,16.4284,16.4248,16.4212,16.4176,16.414,16.4104,16.4069,16.4033,16.3997,16.3962,16.3926,16.3891,16.3856,16.3821,16.3785,16.375,16.3715,16.368,16.3646,16.3611,16.3576,16.3541,16.3507,16.3472,16.3438,16.3404,16.3369,16.3335,16.3301,16.3267,16.3233,16.3199,16.3165,16.3131,16.3098,16.3064,16.3031,16.2997,16.2964,16.293,16.2897,16.2864,16.2831,16.2798,16.2765,16.2732,16.2699,16.2666,16.2634,16.2601,16.2568,16.2536,16.2504,16.2471,16.2439,16.2407,16.2375,16.2343,16.2311,16.2279,16.2247,16.2215,16.2184,16.2152,16.2121,16.2089,16.2058,16.2027,16.1996,16.1964,16.1933,16.1902,16.1872,16.1841,16.181,16.1779,16.1749,16.1718,16.1688,16.1658,16.1627,16.1597,16.1567,16.1537,16.1507,16.1477,16.1447,16.1418,16.1388,16.1359,16.1329,16.13,16.127,16.1241,16.1212,16.1183,16.1154,16.1125,16.1096,16.1067,16.1039,16.101,16.0981,16.0953,16.0925,16.0896,16.0868,16.084,16.0812,16.0784,16.0756,16.0728,16.0701,16.0673,16.0646,16.0618,16.0591,16.0564,16.0536,16.0509,16.0482,16.0455,16.0429,16.0402,16.0375,16.0349,16.0322,16.0296,16.0269,16.0243,16.0217,16.0191,16.0165,16.0139,16.0113,16.0088,16.0062,16.0036,16.0011,15.9986,15.996,15.9935,15.991,15.9885,15.986,15.9835,15.9811,15.9786,15.9761,15.9737,15.9713,15.9688,15.9664,15.964,15.9616,15.9592,15.9568,15.9544,15.9521,15.9497,15.9473,15.945,15.9427,15.9403,15.938,15.9357,15.9334,15.9311,15.9288,15.9266,15.9243,15.922,15.9198,15.9176,15.9153,15.9131,15.9109,15.9087,15.9065,15.9043,15.9021,15.9,15.8978,15.8956,15.8935,15.8913,15.8892,15.8871,15.885,15.8829,15.8808,15.8787,15.8766,15.8745,15.8725,15.8704,15.8684,15.8663,15.8643,15.8623,15.8602,15.8582,15.8562,15.8542,15.8522,15.8503,15.8483,15.8463,15.8444,15.8424,15.8405,15.8385,15.8366,15.8347,15.8328,15.8309,15.829,15.8271,15.8252,15.8233,15.8214,15.8196,15.8177,15.8158,15.814,15.8122,15.8103,15.8085,15.8067,15.8049,15.8031,15.8013,15.7995,15.7977,15.7959,15.7941,15.7924,15.7906,15.7888,15.7871,15.7853,15.7836,15.7819,15.7802,15.7784,15.7767,15.775,15.7733,15.7716,15.7699,15.7682,15.7665,15.7649,15.7632,15.7615,15.7599,15.7582,15.7566,15.7549,15.7533,15.7517,15.75,15.7484,15.7468,15.7452,15.7436,15.742,15.7404,15.7388,15.7372,15.7356,16.0189,16.0176,16.0163,16.015,16.0136,16.0123,16.011,16.0097,16.0084,16.0071,16.0058,16.0045,16.0032,16.0019,16.0006,15.9993,15.998,15.9967,15.9954,15.9941,15.9928,15.9915,15.9902,15.9889,15.9876,15.9863,15.985,15.9838,15.9825,15.9812,15.9799,15.9786,15.9773,15.976,15.9748,15.9735,15.9722,15.9709,15.9697,15.9684,15.9671,15.9658,15.9646,15.9633,15.962,15.9607,15.9595,15.9582,15.9569,15.9557,15.9544,15.9532,15.9519,15.9506,15.9494,15.9481,15.9468,15.9456,15.9443,15.9431,15.9418,15.9406,15.9393,15.9381,15.9368,15.9356,15.9343,15.9331,15.9318,15.9306,15.9293,15.9281,15.9268,15.9256,15.9244,15.9231,15.9219,15.9206,15.9194,15.9182,15.9169,15.9157,15.9145,15.9132,15.912,15.9108,15.9095,15.9083,15.9071,15.9058,15.9046,15.9034,15.9022,15.9009,15.8997,15.8985,15.8973,15.8961,15.8948,15.8936,15.8924,15.8912,15.89,15.8888,15.8875,15.8863,15.8851,15.8839,15.8827,15.8815,15.8803,15.8791,15.8779,15.8767,15.8755,15.8742,15.873,15.8718,15.8706,15.8694,15.8682,15.867,15.8658,15.8646,15.8634,15.8622,15.8611,15.8599,15.8587,15.8575,15.8563,15.8551,15.8539,15.8527,15.8515,15.8503,15.8491,15.848,15.8468,15.8456,15.8444,15.8432,15.842,15.8409,15.8397,15.8385,15.8373,15.8361,15.835,15.8338,15.8326,15.8314,15.8303,15.8291,15.8279,15.8267,15.8256,15.8244,15.8232,15.8221,15.8209,15.8197,15.8186,15.8174,15.8162,15.8151,15.8139,15.8127,15.8116,15.8104,15.8093,15.8081,15.8069,15.8058,15.8046,15.8035,15.8023,15.8012,15.8,15.7989,15.7977,15.7966,15.7954,15.7943,15.7931,15.792,15.7908,15.7897,15.7885,15.7874,15.7862,15.7851,15.7839,15.7828,15.7817,15.7805,15.7794,15.7782,15.7771,15.776,15.7748,15.7737,15.7726,15.7714,15.7703,15.7692,15.768,15.7669,15.7658,15.7646,15.7635,15.7624,15.7612,15.7601,15.759,15.7579,15.7567,15.7556,15.7545,15.7534,15.7522,15.7511,15.75,15.7489,15.7478,15.7466,15.7455,15.7444,15.7433,15.7422,15.7411,15.74,15.7388,15.7377,15.7366,15.7355,15.7344,15.7333,15.7322,15.7311,15.73,15.7289,15.7278,15.7267,15.7256,15.7245,15.7234,15.7222,15.7211,15.72,15.719,15.7179,15.7168,15.7157,15.7146,15.7135,15.7124,15.7113,15.7102,15.7091,15.708,15.7069,15.7058,15.7047,15.7037,15.7026,15.7015,15.7004,15.6993,15.6982,15.6971,15.6961,15.695,15.6939,15.6928,15.6917,15.6907,15.6896,15.6885,15.6874,15.6864,15.6853,15.6842,15.6832,15.6821,15.681,15.6799,15.6789,15.6778,15.6767,15.6757,15.6746,15.6735,15.6725,15.6714,15.6704,15.6693,15.6682,15.6672,15.6661,15.6651,15.664,15.663,15.6619,15.6609,15.6598,15.6588,15.6577,15.6567,15.6556,15.6546,15.6535,15.6525,15.6514,15.6504,15.6493,15.6483,15.6473,15.6462,15.6452,15.6441,15.6431,15.6421,15.641,15.64,15.639,15.6379,15.6369,15.6359,15.6349,15.6338,15.6328,15.6318,15.6308,15.6297,15.6287,15.6277,15.6267,15.6256,15.6246,15.6236,15.6226,15.6216,15.6206,15.6196,15.6185,15.6175,15.6165,15.6155,15.6145,15.6135,15.6125,15.6115,15.6105,15.6095,15.6085,15.6075,15.6065,15.6055,15.6045,15.6035,15.6025,15.6015,15.6005,15.5995,15.5986,15.5976,15.5966,15.5956,15.5946,15.5936,15.5926,15.5917,15.5907,15.5897,15.5887,15.5878,15.5868,15.5858,15.5848,15.5839,15.5829,15.5819,15.581,15.58,15.579,15.5781,15.5771,15.5761,15.5752,15.5742,15.5733,15.5723,15.5714,15.5704,15.5695,15.5685,15.5676,15.5666,15.5657,15.5647,15.5638,15.5628,15.5619,15.5609,15.56,15.5591,15.5581,15.5572,15.5563,15.5553,15.5544,15.5535,15.5525,15.5516,15.5507,15.5498,15.5489,15.5479,15.547,15.5461,15.5452,15.5443,15.5434,15.5424,15.5415,15.5406,15.5397,15.5388,15.5379,15.537,15.5361,15.5352,15.5343,15.5334,15.5325,15.5316,15.5307,15.5298,15.5289,15.5281,15.5272,15.5263,15.5254,15.5245,15.5236,15.5228,15.5219,15.521,15.5201,15.5193,15.5184,15.5175,15.5167,15.5158,15.5149,15.5141,15.5132,15.5123,15.5115,15.5106,15.5098,15.5089,15.5081,15.5072,15.5064,15.5055,15.5047,15.5038,15.503,15.5021,15.5013,15.5005,15.4996,15.4988,15.498,15.4971,15.4963,15.4955,15.4946,15.4938,15.493,15.4922,15.4914,15.4905,15.4897,15.4889,15.4881,15.4873,15.4865,15.4857,15.4848,15.484,15.4832,15.4824,15.4816,15.4808,15.48,15.4792,15.4785,15.4777,15.4769,15.4761,15.4753,15.4745,15.4737,15.4729,15.4722,15.4714,15.4706,15.4698,15.4691,15.4683,15.4675,15.4667,15.466,15.4652,15.4645,15.4637,15.4629,15.4622,15.4614,15.4607,15.4599,15.4592,15.4584,15.4577,15.4569,15.4562,15.4554,15.4547,15.4539,15.4532,15.4525,15.4517,15.451,15.4503,15.4495,15.4488,15.4481,15.4473,15.4466,15.4459,15.4452,15.4445,15.4437,15.443,15.4423,15.4416,15.4409,15.4402,15.4395,15.4388,15.438,15.4373,15.4366,15.4359,15.4352,15.4345,15.4338,15.4332,15.4325,15.4318,15.4311,15.4304,15.4297,15.429,15.4283,15.4276,15.427,15.4263,15.4256,15.4249,15.4243,15.4236,15.4229,15.4222,15.4216,15.4209,15.4202,15.4196,15.4189,15.4182,15.4176,15.4169,15.4162,15.4156,15.4149,15.4143,15.4136,15.413,15.4123,15.4117,15.411,15.4104,15.4097,15.4091,15.4084,15.4078,15.4072,15.4065,15.4059,15.4052,15.4046,15.404,15.4033,15.4027,15.4021,15.4015,15.4008,15.4002,15.3996,15.399,15.3983,15.3977,15.3971,15.3965,15.3958,15.3952,15.3946,15.394,15.3934,15.3928,15.3922,15.3916,15.3909,15.3903,15.3897,15.3891,15.3885,15.3879,15.3873,15.3867,15.3861,15.3855,15.3849,15.3843,15.3837,15.3831,15.3825,15.382,15.3814,15.3808,15.3802,15.3796,15.379,15.3784,15.3778,15.3773,15.3767,15.3761,15.3755,15.3749,15.3744,15.3738,15.3732,15.3726,15.3721,15.3715,15.3709,15.3703,15.3698,15.3692,15.3686,15.3681,15.3675,15.3669,15.3664,15.3658,15.3652,15.3647,15.3641,15.3636,15.363,15.3624,15.3619,15.3613,15.3608,15.3602,15.3597,15.3591,15.3586,15.358,15.3575,15.3569,15.3564,15.3558,15.3553,15.3547,15.3542,15.3537,15.3531,15.3526,15.352,15.3515,15.351,15.3504,15.3499,15.3493,15.3488,15.3483,15.3477,15.3472,15.3467,15.3461,15.3456,15.3451,15.3445,15.344,15.3435,15.343,15.3424,15.3419,15.3414,15.3409,15.3403,15.3398,15.3393,15.3388,15.3383,15.3377,15.3372,15.3367,15.3362,15.3357,15.3352,15.3346,15.3341,15.3336,15.3331,15.3326,15.3321,15.3316,15.3311,15.3306,15.3301,15.3295,15.329,15.3285,15.328,15.3275,15.327,15.3265,15.326,15.3255,15.325,15.3245,15.324,15.3235,15.323,15.3225,15.322,15.3215,15.3211,15.3206,15.3201,15.3196,15.3191,15.3186,15.3181,15.3176,15.3171,15.3166,15.3162,15.3157,15.3152,15.3147,15.3142,15.3137,15.3133,15.3128,15.3123,15.3118,15.3113,15.3109,15.3104,15.3099,15.3094,15.309,15.3085,15.308,15.3075,15.3071,15.3066,15.3061,15.3057,15.3052,15.3047,15.3043,15.3038,15.3033,15.3029,15.3024,15.3019,15.3015,15.301,15.3005,15.3001,15.2996,15.2992,15.2987,15.2982,15.2978,15.2973,15.2969,15.2964,15.2959,15.2955,15.295,15.2946,15.2941,15.2937,15.2932,15.2928,15.2923,15.2919,15.2914,15.291,15.2905,15.2901,15.2896,15.2892,15.2888,15.2883,15.2879,15.2874,15.287,15.2865,15.2861,15.2857,15.2852,15.2848,15.2844,15.2839,15.2835,15.283,15.2826,15.2822,15.2817,15.2813,15.2809,15.2805,15.28,15.2796,15.2792,15.2787,15.2783,15.2779,15.2775,15.277,15.2766,15.2762,15.2758,15.2753,15.2749,15.2745,15.2741,15.2737,15.2732,15.2728,15.2724,15.272,15.2716,15.2712,15.2708,15.2703,15.2699,15.2695,15.2691,15.2687,15.2683,15.2679,15.2675,15.2671,15.2667,15.2662,15.2658,15.2654,15.265,15.2646,15.2642,15.2638,15.2634,15.263,15.2626,15.2622,15.2618,15.2614,15.261,15.2606,15.2602,15.2598,15.2594,15.259,15.2586,15.2582,15.2579,15.2575,15.2571,15.2567,15.2563,15.2559,15.2555,15.2551,15.2547,15.2543,15.254,15.2536,15.2532,15.2528,15.2524,15.252,15.2516,15.2513,15.2509,15.2505,15.2501,15.2497,15.2494,15.249,15.2486,15.2482,15.2478,15.2475,15.2471,15.2467,15.2463,15.246,15.2456,15.2452,15.2448,15.2445,15.2441,15.2437,15.2433,15.243,15.2426,15.2422,15.2419,15.2415,15.2411,15.2408,15.2404,15.24,15.2397,15.2393,15.2389,15.2386,15.2382,15.2378,15.2375,15.2371,15.2368,15.2364,15.236,15.2357,15.2353,15.235,15.2346,15.2342,15.2339,15.2335,15.2332,15.2328,15.2325,15.2321,15.2318,15.2314,15.2311,15.2307,15.2304,15.23,15.2297,15.2293,15.229,15.2286,15.2283,15.2279,15.2276,15.2272,15.2269,15.2265,15.2262,15.2258,15.2255,15.2252,15.2248,15.2245,15.2241,15.2238,15.2235,15.2231,15.2228,15.2224,15.2221,15.2218,15.2214,15.2211,15.2208,15.2204,15.2201,15.2198,15.2194,15.2191,15.2188,15.2184,15.2181,15.2178,15.2175,15.2171,15.2168,15.2165,15.2162,15.2158,15.2155,15.2152,15.2149,15.2145,15.2142,15.2139,15.2136,15.2133,15.213,15.2126,15.2123,15.212,15.2117,15.2114,15.2111,15.2108,15.2104,15.2101,15.2098,15.2095,15.2092,15.2089,15.2086,15.2083,15.208,15.2077,15.2074,15.2071,15.2068,15.2065,15.2061,15.2058,15.2055,15.2052,15.2049,15.2047,15.2044,15.2041,15.2038,15.2035,15.2032,15.2029,15.2026,15.2023,15.202,15.2017,15.2014,15.2011,15.2008,15.2005,15.2003,15.2,15.1997,15.1994,15.1991,15.1988,15.1985,15.1983,15.198,15.1977,15.1974,15.1971,15.1969,15.1966,15.1963,15.196,15.1958,15.1955,15.1952,15.1949,15.1947,15.1944,15.1941,15.1938,15.1936,15.1933,15.193,15.1928,15.1925,15.1922,15.192,15.1917","s":"0.0956,0.09597,0.09634,0.09672,0.09709,0.09746,0.09784,0.09821,0.09769,0.09716,0.09664,0.09611,0.09559,0.09507,0.09454,0.09416,0.0938,0.09347,0.09315,0.09285,0.09257,0.0923,0.09204,0.0918,0.09156,0.09134,0.09112,0.09092,0.09072,0.09053,0.09035,0.09017,0.09,0.08984,0.08968,0.08953,0.08938,0.08924,0.0891,0.08897,0.08884,0.08871,0.08859,0.08847,0.08835,0.08824,0.08813,0.08802,0.08792,0.08782,0.08772,0.08762,0.08753,0.08743,0.08734,0.08725,0.08717,0.08708,0.087,0.08692,0.08684,0.08676,0.08669,0.08661,0.08654,0.08646,0.08639,0.08632,0.08626,0.08619,0.08612,0.08606,0.08599,0.08593,0.08587,0.08581,0.08575,0.08569,0.08564,0.08558,0.08552,0.08547,0.08541,0.08536,0.08531,0.08526,0.08521,0.08516,0.08511,0.08506,0.08501,0.08496,0.08492,0.08487,0.08483,0.08478,0.08474,0.0847,0.08465,0.08461,0.08457,0.08453,0.08449,0.08445,0.08441,0.08437,0.08433,0.08429,0.08426,0.08422,0.08418,0.08415,0.08411,0.08408,0.08404,0.08401,0.08397,0.08394,0.08391,0.08387,0.08384,0.08381,0.08378,0.08375,0.08371,0.08368,0.08365,0.08362,0.08359,0.08356,0.08354,0.08351,0.08348,0.08345,0.08342,0.0834,0.08337,0.08334,0.08332,0.08329,0.08326,0.08324,0.08321,0.08319,0.08316,0.08314,0.08311,0.08309,0.08306,0.08304,0.08302,0.08299,0.08297,0.08295,0.08292,0.0829,0.08288,0.08285,0.08283,0.08281,0.08279,0.08277,0.08275,0.08272,0.0827,0.08268,0.08266,0.08264,0.08262,0.0826,0.08258,0.08256,0.08254,0.08252,0.0825,0.08248,0.08246,0.08244,0.08242,0.08241,0.08239,0.08237,0.08235,0.08233,0.08231,0.0823,0.08228,0.08226,0.08224,0.08222,0.08221,0.08219,0.08217,0.08216,0.08214,0.08212,0.0821,0.08209,0.08207,0.08205,0.08204,0.08202,0.08201,0.08199,0.08197,0.08196,0.08194,0.08193,0.08191,0.08189,0.08188,0.08186,0.08185,0.08183,0.08182,0.0818,0.08179,0.08177,0.08176,0.08174,0.08173,0.08171,0.0817,0.08168,0.08167,0.08165,0.08164,0.08163,0.08161,0.0816,0.08158,0.08157,0.08155,0.08154,0.08153,0.08151,0.0815,0.08149,0.08147,0.08146,0.08145,0.08143,0.08142,0.08141,0.08139,0.08138,0.08137,0.08135,0.08134,0.08133,0.08131,0.0813,0.08129,0.08128,0.08126,0.08125,0.08124,0.08122,0.08121,0.0812,0.08119,0.08117,0.08116,0.08115,0.08114,0.08113,0.08111,0.0811,0.08109,0.08108,0.08107,0.08105,0.08104,0.08103,0.08102,0.08101,0.08099,0.08098,0.08097,0.08096,0.08095,0.08094,0.08093,0.08091,0.0809,0.08089,0.08088,0.08087,0.08086,0.08085,0.08084,0.08082,0.08081,0.0808,0.08079,0.08078,0.08077,0.08076,0.08075,0.08074,0.08073,0.08071,0.0807,0.08069,0.08068,0.08067,0.08066,0.08065,0.08064,0.08063,0.08062,0.08061,0.0806,0.08059,0.08058,0.08057,0.08056,0.08055,0.08054,0.08053,0.08052,0.08051,0.0805,0.08049,0.08048,0.08047,0.08046,0.08045,0.08044,0.08043,0.08042,0.08041,0.0804,0.08039,0.08038,0.08037,0.08036,0.08035,0.08034,0.08033,0.08032,0.08031,0.0803,0.08029,0.08028,0.08027,0.08026,0.08025,0.08024,0.08023,0.08022,0.08022,0.08021,0.0802,0.08019,0.08018,0.08017,0.08016,0.08015,0.08014,0.08013,0.08012,0.08011,0.08011,0.0801,0.08009,0.08008,0.08007,0.08006,0.08005,0.08004,0.08003,0.08003,0.08002,0.08001,0.08,0.07999,0.07998,0.07997,0.07996,0.07996,0.07995,0.07994,0.07993,0.07992,0.07991,0.0799,0.0799,0.07989,0.07988,0.07987,0.07986,0.07985,0.07984,0.07984,0.07983,0.07982,0.07981,0.0798,0.0798,0.07979,0.07978,0.07977,0.07976,0.07975,0.07975,0.07974,0.07973,0.07972,0.07971,0.07971,0.0797,0.07969,0.07968,0.07967,0.07966,0.07966,0.07965,0.07964,0.07963,0.07963,0.07962,0.07961,0.0796,0.07959,0.07959,0.07958,0.07957,0.07956,0.07955,0.07955,0.07954,0.07953,0.07952,0.07952,0.07951,0.0795,0.07949,0.07949,0.07948,0.07947,0.07946,0.07946,0.07945,0.07944,0.07943,0.07943,0.07942,0.07941,0.0794,0.0794,0.07939,0.07938,0.07937,0.07937,0.07936,0.07935,0.07934,0.07934,0.07933,0.07932,0.07931,0.07931,0.0793,0.07929,0.07929,0.07928,0.07927,0.07926,0.07926,0.07925,0.07924,0.07924,0.07923,0.07922,0.07921,0.07921,0.0792,0.07919,0.07919,0.07918,0.07917,0.07916,0.07916,0.07915,0.07914,0.07914,0.07913,0.07912,0.07912,0.07911,0.0791,0.07909,0.07909,0.07908,0.07907,0.07907,0.07906,0.07905,0.07905,0.07904,0.07903,0.07903,0.07902,0.07901,0.07901,0.079,0.07899,0.07899,0.07898,0.07897,0.07897,0.07896,0.07895,0.07895,0.07894,0.07893,0.07893,0.07892,0.07891,0.07891,0.0789,0.07889,0.07889,0.07888,0.07887,0.07887,0.07886,0.07885,0.07885,0.07884,0.07883,0.07883,0.07882,0.07881,0.07881,0.0788,0.0788,0.07879,0.07878,0.07878,0.07877,0.07876,0.07876,0.07875,0.07874,0.07874,0.07873,0.07873,0.07872,0.07871,0.07871,0.0787,0.07869,0.07869,0.07868,0.07867,0.07867,0.07866,0.07866,0.07865,0.07864,0.07864,0.07863,0.07863,0.07862,0.07861,0.07861,0.0786,0.07859,0.07859,0.07858,0.07858,0.07857,0.07856,0.07856,0.07855,0.07855,0.07854,0.07853,0.07853,0.07852,0.07852,0.07851,0.0785,0.0785,0.07849,0.07849,0.07848,0.07847,0.07847,0.07846,0.07846,0.07845,0.07844,0.07844,0.07843,0.07843,0.07842,0.07841,0.07841,0.0784,0.0784,0.07839,0.07838,0.07838,0.07837,0.07837,0.07836,0.07836,0.07835,0.07834,0.07834,0.07833,0.07833,0.07832,0.07832,0.07831,0.0783,0.0783,0.07829,0.07829,0.07828,0.07827,0.07827,0.07826,0.07826,0.07825,0.07825,0.07824,0.07824,0.07823,0.07822,0.07822,0.07821,0.07821,0.0782,0.0782,0.07819,0.07818,0.07818,0.07817,0.07817,0.07816,0.07816,0.07815,0.07815,0.07814,0.07813,0.07813,0.07812,0.07812,0.07811,0.07811,0.0781,0.0781,0.07809,0.07809,0.07808,0.07807,0.07807,0.07806,0.07806,0.07805,0.07805,0.07804,0.07804,0.07803,0.07803,0.07802,0.07802,0.07801,0.078,0.078,0.07799,0.07799,0.07798,0.07798,0.07797,0.07797,0.07796,0.07796,0.07795,0.07795,0.07794,0.07794,0.07793,0.07792,0.07792,0.07791,0.07791,0.0779,0.0779,0.07789,0.07789,0.07788,0.07788,0.07787,0.07787,0.07786,0.07786,0.07785,0.07785,0.07784,0.07784,0.07783,0.07783,0.07782,0.07782,0.07781,0.07781,0.0778,0.0778,0.07779,0.07779,0.07778,0.07778,0.07777,0.07777,0.07776,0.07776,0.07775,0.07775,0.07774,0.07774,0.07773,0.07773,0.07772,0.07772,0.07771,0.07771,0.07785,0.07785,0.07785,0.07785,0.07786,0.07786,0.07786,0.07786,0.07787,0.07787,0.07787,0.07787,0.07787,0.07788,0.07788,0.07788,0.07788,0.07789,0.07789,0.07789,0.07789,0.07789,0.0779,0.0779,0.0779,0.0779,0.07791,0.07791,0.07791,0.07791,0.07792,0.07792,0.07792,0.07792,0.07793,0.07793,0.07793,0.07793,0.07794,0.07794,0.07794,0.07794,0.07795,0.07795,0.07795,0.07795,0.07796,0.07796,0.07796,0.07796,0.07797,0.07797,0.07797,0.07798,0.07798,0.07798,0.07798,0.07799,0.07799,0.07799,0.07799,0.078,0.078,0.078,0.07801,0.07801,0.07801,0.07801,0.07802,0.07802,0.07802,0.07803,0.07803,0.07803,0.07803,0.07804,0.07804,0.07804,0.07805,0.07805,0.07805,0.07805,0.07806,0.07806,0.07806,0.07807,0.07807,0.07807,0.07808,0.07808,0.07808,0.07809,0.07809,0.07809,0.07809,0.0781,0.0781,0.0781,0.07811,0.07811,0.07811,0.07812,0.07812,0.07812,0.07813,0.07813,0.07813,0.07814,0.07814,0.07814,0.07815,0.07815,0.07815,0.07816,0.07816,0.07816,0.07817,0.07817,0.07817,0.07818,0.07818,0.07818,0.07819,0.07819,0.07819,0.0782,0.0782,0.0782,0.07821,0.07821,0.07821,0.07822,0.07822,0.07822,0.07823,0.07823,0.07824,0.07824,0.07824,0.07825,0.07825,0.07825,0.07826,0.07826,0.07826,0.07827,0.07827,0.07828,0.07828,0.07828,0.07829,0.07829,0.07829,0.0783,0.0783,0.07831,0.07831,0.07831,0.07832,0.07832,0.07832,0.07833,0.07833,0.07834,0.07834,0.07834,0.07835,0.07835,0.07835,0.07836,0.07836,0.07837,0.07837,0.07837,0.07838,0.07838,0.07839,0.07839,0.07839,0.0784,0.0784,0.07841,0.07841,0.07841,0.07842,0.07842,0.07843,0.07843,0.07843,0.07844,0.07844,0.07845,0.07845,0.07845,0.07846,0.07846,0.07847,0.07847,0.07848,0.07848,0.07848,0.07849,0.07849,0.0785,0.0785,0.0785,0.07851,0.07851,0.07852,0.07852,0.07853,0.07853,0.07853,0.07854,0.07854,0.07855,0.07855,0.07856,0.07856,0.07857,0.07857,0.07857,0.07858,0.07858,0.07859,0.07859,0.0786,0.0786,0.07861,0.07861,0.07861,0.07862,0.07862,0.07863,0.07863,0.07864,0.07864,0.07865,0.07865,0.07865,0.07866,0.07866,0.07867,0.07867,0.07868,0.07868,0.07869,0.07869,0.0787,0.0787,0.07871,0.07871,0.07872,0.07872,0.07872,0.07873,0.07873,0.07874,0.07874,0.07875,0.07875,0.07876,0.07876,0.07877,0.07877,0.07878,0.07878,0.07879,0.07879,0.0788,0.0788,0.07881,0.07881,0.07882,0.07882,0.07883,0.07883,0.07884,0.07884,0.07885,0.07885,0.07886,0.07886,0.07887,0.07887,0.07888,0.07888,0.07889,0.07889,0.0789,0.0789,0.07891,0.07891,0.07892,0.07892,0.07893,0.07893,0.07894,0.07894,0.07895,0.07895,0.07896,0.07896,0.07897,0.07897,0.07898,0.07898,0.07899,0.07899,0.079,0.079,0.07901,0.07901,0.07902,0.07903,0.07903,0.07904,0.07904,0.07905,0.07905,0.07906,0.07906,0.07907,0.07907,0.07908,0.07908,0.07909,0.0791,0.0791,0.07911,0.07911,0.07912,0.07912,0.07913,0.07913,0.07914,0.07915,0.07915,0.07916,0.07916,0.07917,0.07917,0.07918,0.07918,0.07919,0.0792,0.0792,0.07921,0.07921,0.07922,0.07922,0.07923,0.07924,0.07924,0.07925,0.07925,0.07926,0.07926,0.07927,0.07928,0.07928,0.07929,0.07929,0.0793,0.07931,0.07931,0.07932,0.07932,0.07933,0.07934,0.07934,0.07935,0.07935,0.07936,0.07936,0.07937,0.07938,0.07938,0.07939,0.0794,0.0794,0.07941,0.07941,0.07942,0.07943,0.07943,0.07944,0.07944,0.07945,0.07946,0.07946,0.07947,0.07948,0.07948,0.07949,0.07949,0.0795,0.07951,0.07951,0.07952,0.07953,0.07953,0.07954,0.07954,0.07955,0.07956,0.07956,0.07957,0.07958,0.07958,0.07959,0.0796,0.0796,0.07961,0.07962,0.07962,0.07963,0.07964,0.07964,0.07965,0.07966,0.07966,0.07967,0.07967,0.07968,0.07969,0.07969,0.0797,0.07971,0.07972,0.07972,0.07973,0.07974,0.07974,0.07975,0.07976,0.07976,0.07977,0.07978,0.07978,0.07979,0.0798,0.0798,0.07981,0.07982,0.07982,0.07983,0.07984,0.07985,0.07985,0.07986,0.07987,0.07987,0.07988,0.07989,0.07989,0.0799,0.07991,0.07992,0.07992,0.07993,0.07994,0.07994,0.07995,0.07996,0.07997,0.07997,0.07998,0.07999,0.07999,0.08,0.08001,0.08002,0.08002,0.08003,0.08004,0.08005,0.08005,0.08006,0.08007,0.08008,0.08008,0.08009,0.0801,0.08011,0.08011,0.08012,0.08013,0.08014,0.08014,0.08015,0.08016,0.08017,0.08017,0.08018,0.08019,0.0802,0.0802,0.08021,0.08022,0.08023,0.08023,0.08024,0.08025,0.08026,0.08027,0.08027,0.08028,0.08029,0.0803,0.08031,0.08031,0.08032,0.08033,0.08034,0.08034,0.08035,0.08036,0.08037,0.08038,0.08038,0.08039,0.0804,0.08041,0.08042,0.08042,0.08043,0.08044,0.08045,0.08046,0.08046,0.08047,0.08048,0.08049,0.0805,0.08051,0.08051,0.08052,0.08053,0.08054,0.08055,0.08056,0.08056,0.08057,0.08058,0.08059,0.0806,0.08061,0.08061,0.08062,0.08063,0.08064,0.08065,0.08066,0.08066,0.08067,0.08068,0.08069,0.0807,0.08071,0.08072,0.08072,0.08073,0.08074,0.08075,0.08076,0.08077,0.08078,0.08078,0.08079,0.0808,0.08081,0.08082,0.08083,0.08084,0.08085,0.08085,0.08086,0.08087,0.08088,0.08089,0.0809,0.08091,0.08092,0.08093,0.08093,0.08094,0.08095,0.08096,0.08097,0.08098,0.08099,0.081,0.08101,0.08102,0.08102,0.08103,0.08104,0.08105,0.08106,0.08107,0.08108,0.08109,0.0811,0.08111,0.08112,0.08113,0.08113,0.08114,0.08115,0.08116,0.08117,0.08118,0.08119,0.0812,0.08121,0.08122,0.08123,0.08124,0.08125,0.08126,0.08127,0.08128,0.08128,0.08129,0.0813,0.08131,0.08132,0.08133,0.08134,0.08135,0.08136,0.08137,0.08138,0.08139,0.0814,0.08141,0.08142,0.08143,0.08144,0.08145,0.08146,0.08147,0.08148,0.08149,0.0815,0.08151,0.08152,0.08153,0.08154,0.08155,0.08156,0.08157,0.08158,0.08159,0.0816,0.08161,0.08162,0.08163,0.08164,0.08165,0.08166,0.08167,0.08168,0.08169,0.0817,0.08171,0.08172,0.08173,0.08174,0.08175,0.08176,0.08177,0.08178,0.08179,0.0818,0.08181,0.08182,0.08183,0.08184,0.08185,0.08186,0.08187,0.08188,0.08189,0.0819,0.08191,0.08192,0.08193,0.08194,0.08195,0.08196,0.08197,0.08198,0.082,0.08201,0.08202,0.08203,0.08204,0.08205,0.08206,0.08207,0.08208,0.08209,0.0821,0.08211,0.08212,0.08213,0.08214,0.08215,0.08216,0.08218,0.08219,0.0822,0.08221,0.08222,0.08223,0.08224,0.08225,0.08226,0.08227,0.08228,0.08229,0.08231,0.08232,0.08233,0.08234,0.08235,0.08236,0.08237,0.08238,0.08239,0.0824,0.08241,0.08243,0.08244,0.08245,0.08246,0.08247,0.08248,0.08249,0.0825,0.08251,0.08253,0.08254,0.08255,0.08256,0.08257,0.08258,0.08259,0.0826,0.08262,0.08263,0.08264,0.08265,0.08266,0.08267,0.08268,0.08269,0.08271,0.08272,0.08273,0.08274,0.08275,0.08276,0.08277,0.08279,0.0828,0.08281,0.08282,0.08283,0.08284,0.08285,0.08287,0.08288,0.08289,0.0829,0.08291,0.08292,0.08293,0.08295,0.08296,0.08297,0.08298,0.08299,0.083,0.08302,0.08303,0.08304,0.08305,0.08306,0.08307,0.08309,0.0831,0.08311,0.08312,0.08313,0.08314,0.08316,0.08317,0.08318,0.08319,0.0832,0.08322,0.08323,0.08324,0.08325,0.08326,0.08327,0.08329,0.0833,0.08331,0.08332,0.08333,0.08335,0.08336,0.08337,0.08338,0.08339,0.08341,0.08342,0.08343,0.08344,0.08345,0.08347,0.08348,0.08349,0.0835,0.08351,0.08353,0.08354,0.08355,0.08356,0.08357,0.08359,0.0836,0.08361,0.08362,0.08364,0.08365,0.08366,0.08367,0.08368,0.0837,0.08371,0.08372,0.08373,0.08375,0.08376,0.08377,0.08378,0.08379,0.08381,0.08382,0.08383,0.08384,0.08386,0.08387,0.08388,0.08389,0.08391,0.08392,0.08393,0.08394,0.08395,0.08397,0.08398,0.08399,0.084,0.08402,0.08403,0.08404,0.08405,0.08407,0.08408,0.08409,0.0841,0.08412,0.08413,0.08414,0.08415,0.08417,0.08418,0.08419,0.0842,0.08422,0.08423,0.08424,0.08425,0.08427,0.08428,0.08429,0.08431,0.08432,0.08433,0.08434,0.08436,0.08437,0.08438,0.08439,0.08441,0.08442,0.08443,0.08444,0.08446,0.08447,0.08448,0.0845,0.08451,0.08452,0.08453,0.08455,0.08456,0.08457,0.08459,0.0846,0.08461,0.08462,0.08464,0.08465,0.08466,0.08468,0.08469,0.0847,0.08471,0.08473,0.08474,0.08475,0.08477,0.08478,0.08479,0.0848,0.08482,0.08483,0.08484,0.08486,0.08487,0.08488,0.0849,0.08491,0.08492,0.08493,0.08495,0.08496,0.08497,0.08499,0.085,0.08501,0.08503,0.08504,0.08505,0.08506,0.08508,0.08509,0.0851,0.08512,0.08513,0.08514,0.08516,0.08517,0.08518,0.0852,0.08521,0.08522,0.08524,0.08525,0.08526,0.08527,0.08529,0.0853,0.08531,0.08533,0.08534,0.08535,0.08537,0.08538,0.08539,0.08541,0.08542,0.08543,0.08545,0.08546,0.08547,0.08549,0.0855,0.08551,0.08553,0.08554,0.08555,0.08557,0.08558,0.08559,0.08561,0.08562,0.08563,0.08565,0.08566,0.08567,0.08569,0.0857,0.08571,0.08573,0.08574,0.08575,0.08577,0.08578,0.08579,0.08581,0.08582,0.08583,0.08585,0.08586,0.08587,0.08589,0.0859,0.08591,0.08593,0.08594,0.08595,0.08597,0.08598,0.08599,0.08601,0.08602,0.08603,0.08605,0.08606,0.08608,0.08609,0.0861,0.08612,0.08613,0.08614,0.08616,0.08617,0.08618,0.0862,0.08621,0.08622,0.08624,0.08625,0.08626,0.08628,0.08629,0.0863,0.08632,0.08633,0.08634,0.08636,0.08637,0.08639,0.0864,0.08641,0.08643,0.08644,0.08645,0.08647,0.08648,0.08649,0.08651,0.08652,0.08653,0.08655,0.08656,0.08657,0.08659,0.0866,0.08662,0.08663,0.08664,0.08666,0.08667,0.08668,0.0867,0.08671,0.08672,0.08674,0.08675,0.08676,0.08678,0.08679,0.0868,0.08682,0.08683,0.08685,0.08686,0.08687,0.08689,0.0869,0.08691,0.08693,0.08694,0.08695,0.08697,0.08698,0.08699"},"P":{"start":0.0,"step":1.0,"n":1827,"l":"-0.0631,0.0362,0.1355,0.2347,0.334,0.4333,0.5326,0.6319,0.6142,0.5965,0.5789,0.5612,0.5435,0.5258,0.5082,0.4947,0.482,0.4699,0.4583,0.4472,0.4365,0.4263,0.4164,0.4069,0.3977,0.3888,0.3802,0.3718,0.3637,0.3558,0.3481,0.3406,0.3333,0.3262,0.3192,0.3124,0.3058,0.2993,0.2929,0.2867,0.2806,0.2747,0.2688,0.263,0.2574,0.2519,0.2464,0.2411,0.2358,0.2306,0.2255,0.2205,0.2156,0.2107,0.2059,0.2012,0.1966,0.192,0.1875,0.183,0.1787,0.1743,0.17,0.1658,0.1617,0.1575,0.1535,0.1495,0.1455,0.1416,0.1377,0.1339,0.1301,0.1263,0.1226,0.119,0.1154,0.1118,0.1082,0.1047,0.1013,0.0978,0.0944,0.0911,0.0877,0.0844,0.0811,0.0779,0.0747,0.0715,0.0684,0.0652,0.0621,0.0591,0.056,0.053,0.05,0.0471,0.0442,0.0412,0.0384,0.0355,0.0327,0.0298,0.027,0.0243,0.0215,0.0188,0.0161,0.0134,0.0107,0.0081,0.0055,0.0029,0.0003,-0.0023,-0.0048,-0.0074,-0.0099,-0.0124,-0.0148,-0.0173,-0.0197,-0.0222,-0.0246,-0.027,-0.0293,-0.0317,-0.034,-0.0364,-0.0387,-0.041,-0.0433,-0.0455,-0.0478,-0.05,-0.0522,-0.0545,-0.0566,-0.0588,-0.061,-0.0632,-0.0653,-0.0674,-0.0696,-0.0717,-0.0737,-0.0758,-0.0779,-0.08,-0.082,-0.084,-0.086,-0.0881,-0.0901,-0.092,-0.094,-0.096,-0.0979,-0.0999,-0.1018,-0.1037,-0.1056,-0.1075,-0.1094,-0.1113,-0.1132,-0.115,-0.1169,-0.1187,-0.1206,-0.1224,-0.1242,-0.126,-0.1278,-0.1296,-0.1314,-0.1331,-0.1349,-0.1366,-0.1384,-0.1401,-0.1418,-0.1436,-0.1453,-0.147,-0.1487,-0.1503,-0.152,-0.1537,-0.1554,-0.157,-0.1587,-0.1603,-0.1619,-0.1635,-0.1652,-0.1668,-0.1684,-0.17,-0.1715,-0.1731,-0.1747,-0.1763,-0.1778,-0.1794,-0.1809,-0.1824,-0.184,-0.1855,-0.187,-0.1885,-0.19,-0.1915,-0.193,-0.1945,-0.196,-0.1975,-0.1989,-0.2004,-0.2018,-0.2033,-0.2047,-0.2062,-0.2076,-0.209,-0.2104,-0.2119,-0.2133,-0.2147,-0.2161,-0.2175,-0.2188,-0.2202,-0.2216,-0.223,-0.2243,-0.2257,-0.227,-0.2284,-0.2297,-0.2311,-0.2324,-0.2337,-0.2351,-0.2364,-0.2377,-0.239,-0.2403,-0.2416,-0.2429,-0.2442,-0.2455,-0.2467,-0.248,-0.2493,-0.2505,-0.2518,-0.2531,-0.2543,-0.2556,-0.2568,-0.258,-0.2593,-0.2605,-0.2617,-0.263,-0.2642,-0.2654,-0.2666,-0.2678,-0.269,-0.2702,-0.2714,-0.2726,-0.2737,-0.2749,-0.2761,-0.2773,-0.2784,-0.2796,-0.2808,-0.2819,-0.2831,-0.2842,-0.2854,-0.2865,-0.2876,-0.2888,-0.2899,-0.291,-0.2922,-0.2933,-0.2944,-0.2955,-0.2966,-0.2977,-0.2988,-0.2999,-0.301,-0.3021,-0.3032,-0.3043,-0.3053,-0.3064,-0.3075,-0.3086,-0.3096,-0.3107,-0.3118,-0.3128,-0.3139,-0.3149,-0.316,-0.317,-0.3181,-0.3191,-0.3201,-0.3212,-0.3222,-0.3232,-0.3242,-0.3253,-0.3263,-0.3273,-0.3283,-0.3293,-0.3303,-0.3313,-0.3323,-0.3333,-0.3343,-0.3353,-0.3363,-0.3373,-0.3382,-0.3392,-0.3402,-0.3412,-0.3421,-0.3431,-0.3441,-0.345,-0.346,-0.347,-0.3479,-0.3489,-0.3498,-0.3508,-0.3517,-0.3526,-0.3536,-0.3545,-0.3555,-0.3564,-0.3573,-0.3582,-0.3592,-0.3601,-0.361,-0.3619,-0.3628,-0.3638,-0.3647,-0.3656,-0.3665,-0.3674,-0.3683,-0.3692,-0.3701,-0.371,-0.3719,-0.3727,-0.3736,-0.3745,-0.3754,-0.3763,-0.3772,-0.378,-0.3789,-0.3798,-0.3806,-0.3815,-0.3824,-0.3832,-0.3841,-0.385,-0.3858,-0.3867,-0.3875,-0.3884,-0.3892,-0.3901,-0.3909,-0.3917,-0.3926,-0.3934,-0.3943,-0.3951,-0.3959,-0.3968,-0.3976,-0.3984,-0.3992,-0.4001,-0.4009,-0.4017,-0.4025,-0.4033,-0.4041,-0.4049,-0.4057,-0.4066,-0.4074,-0.4082,-0.409,-0.4098,-0.4106,-0.4114,-0.4121,-0.4129,-0.4137,-0.4145,-0.4153,-0.4161,-0.4169,-0.4176,-0.4184,-0.4192,-0.42,-0.4208,-0.4215,-0.4223,-0.4231,-0.4238,-0.4246,-0.4254,-0.4261,-0.4269,-0.4276,-0.4284,-0.4292,-0.4299,-0.4307,-0.4314,-0.4322,-0.4329,-0.4337,-0.4344,-0.4351,-0.4359,-0.4366,-0.4374,-0.4381,-0.4388,-0.4396,-0.4403,-0.441,-0.4418,-0.4425,-0.4432,-0.4439,-0.4447,-0.4454,-0.4461,-0.4468,-0.4475,-0.4482,-0.449,-0.4497,-0.4504,-0.4511,-0.4518,-0.4525,-0.4532,-0.4539,-0.4546,-0.4553,-0.456,-0.4567,-0.4574,-0.4581,-0.4588,-0.4595,-0.4602,-0.4609,-0.4616,-0.4623,-0.4629,-0.4636,-0.4643,-0.465,-0.4657,-0.4663,-0.467,-0.4677,-0.4684,-0.469,-0.4697,-0.4704,-0.4711,-0.4717,-0.4724,-0.4731,-0.4737,-0.4744,-0.4751,-0.4757,-0.4764,-0.477,-0.4777,-0.4783,-0.479,-0.4797,-0.4803,-0.481,-0.4816,-0.4823,-0.4829,-0.4836,-0.4842,-0.4848,-0.4855,-0.4861,-0.4868,-0.4874,-0.488,-0.4887,-0.4893,-0.49,-0.4906,-0.4912,-0.4919,-0.4925,-0.4931,-0.4937,-0.4944,-0.495,-0.4956,-0.4962,-0.4969,-0.4975,-0.4981,-0.4987,-0.4993,-0.5,-0.5006,-0.5012,-0.5018,-0.5024,-0.503,-0.5036,-0.5043,-0.5049,-0.5055,-0.5061,-0.5067,-0.5073,-0.5079,-0.5085,-0.5091,-0.5097,-0.5103,-0.5109,-0.5115,-0.5121,-0.5127,-0.5133,-0.5139,-0.5145,-0.5151,-0.5156,-0.5162,-0.5168,-0.5174,-0.518,-0.5186,-0.5192,-0.5197,-0.5203,-0.5209,-0.5215,-0.5221,-0.5226,-0.5232,-0.5238,-0.5244,-0.525,-0.5255,-0.5261,-0.5267,-0.5272,-0.5278,-0.5284,-0.529,-0.5295,-0.5301,-0.5307,-0.5312,-0.5318,-0.5323,-0.5329,-0.5335,-0.534,-0.5346,-0.5351,-0.5357,-0.5363,-0.5368,-0.5374,-0.5379,-0.5385,-0.539,-0.5396,-0.5401,-0.5407,-0.5412,-0.5418,-0.5423,-0.5429,-0.5434,-0.544,-0.5445,-0.5451,-0.5456,-0.5461,-0.5467,-0.5472,-0.5478,-0.5483,-0.5488,-0.5494,-0.5499,-0.5504,-0.551,-0.5515,-0.552,-0.5526,-0.5531,-0.5536,-0.5542,-0.5547,-0.5552,-0.5557,-0.5563,-0.5568,-0.5573,-0.5578,-0.5584,-0.5589,-0.5594,-0.5599,-0.5605,-0.561,-0.5615,-0.562,-0.5625,-0.563,-0.5636,-0.5641,-0.5646,-0.5651,-0.5656,-0.5661,-0.5666,-0.5672,-0.5677,-0.5682,-0.5687,-0.5692,-0.5697,-0.5702,-0.5707,-0.5712,-0.5717,-0.5722,-0.5727,-0.5732,-0.5737,-0.5742,-0.5747,-0.5752,-0.5757,-0.5762,-0.5767,-0.5772,-0.5777,-0.5782,-0.5787,-0.5792,-0.5797,-0.5802,-0.5807,-0.5812,-0.5817,-0.5821,-0.5826,-0.5831,-0.5836,-0.5841,-0.5846,-0.5851,-0.5855,-0.586,-0.5865,-0.587,-0.5875,-0.588,-0.5884,-0.5889,-0.5894,-0.5899,-0.5904,-0.5908,-0.5913,-0.5918,-0.5923,-0.5927,-0.5932,-0.5937,-0.5942,-0.5946,-0.5951,-0.5956,-0.5961,-0.5965,-0.597,-0.5975,-0.5979,-0.5984,-0.5989,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684,-0.5684","m":"13.3363,13.3185,13.3006,13.2828,13.2649,13.247,13.2292,13.2113,13.2455,13.2796,13.3137,13.3478,13.3819,13.416,13.4501,13.5169,13.5873,13.6595,13.7325,13.8056,13.8784,13.9505,14.0216,14.0916,14.1603,14.2276,14.2935,14.3579,14.4208,14.4824,14.5422,14.6003,14.6566,14.7112,14.7642,14.8157,14.8657,14.9142,14.9614,15.0073,15.052,15.0955,15.138,15.1794,15.2198,15.2591,15.2974,15.3347,15.3709,15.4063,15.4408,15.4744,15.5072,15.5393,15.5706,15.6012,15.6311,15.6604,15.689,15.717,15.7444,15.7713,15.7975,15.8232,15.8483,15.8729,15.8968,15.9202,15.9431,15.9655,15.9874,16.0087,16.0297,16.0501,16.0702,16.0897,16.1089,16.1277,16.1461,16.164,16.1817,16.1989,16.2158,16.2323,16.2485,16.2644,16.28,16.2952,16.3101,16.3247,16.339,16.3531,16.3668,16.3803,16.3935,16.4065,16.4192,16.4316,16.4438,16.4557,16.4673,16.4788,16.49,16.5009,16.5117,16.5222,16.5325,16.5426,16.5525,16.5622,16.5717,16.581,16.5901,16.5991,16.6078,16.6164,16.6249,16.6331,16.6412,16.6492,16.657,16.6647,16.6722,16.6795,16.6868,16.6939,16.7009,16.7077,16.7144,16.721,16.7274,16.7337,16.7399,16.746,16.7519,16.7577,16.7634,16.7689,16.7743,16.7797,16.7848,16.7899,16.7948,16.7997,16.8044,16.809,16.8134,16.8178,16.822,16.8262,16.8302,16.8341,16.8379,16.8416,16.8452,16.8487,16.8521,16.8554,16.8586,16.8617,16.8648,16.8677,16.8705,16.8732,16.8759,16.8784,16.8808,16.8832,16.8854,16.8876,16.8897,16.8917,16.8936,16.8954,16.8971,16.8987,16.9002,16.9017,16.9031,16.9043,16.9055,16.9066,16.9077,16.9086,16.9095,16.9102,16.9109,16.9116,16.9121,16.9125,16.9129,16.9132,16.9135,16.9136,16.9137,16.9137,16.9136,16.9135,16.9133,16.913,16.9127,16.9122,16.9118,16.9112,16.9106,16.9099,16.9091,16.9083,16.9074,16.9065,16.9055,16.9044,16.9033,16.9021,16.9008,16.8995,16.8981,16.8967,16.8952,16.8937,16.8921,16.8905,16.8888,16.887,16.8852,16.8834,16.8814,16.8795,16.8775,16.8754,16.8733,16.8712,16.869,16.8667,16.8644,16.8621,16.8597,16.8572,16.8548,16.8522,16.8497,16.8471,16.8444,16.8417,16.839,16.8362,16.8334,16.8305,16.8276,16.8247,16.8217,16.8187,16.8157,16.8126,16.8095,16.8063,16.8031,16.7999,16.7967,16.7934,16.79,16.7867,16.7833,16.7799,16.7764,16.773,16.7695,16.7659,16.7624,16.7588,16.7551,16.7515,16.7478,16.7441,16.7404,16.7367,16.7329,16.7291,16.7253,16.7214,16.7176,16.7137,16.7098,16.7059,16.7019,16.698,16.694,16.69,16.686,16.682,16.6779,16.6739,16.6698,16.6657,16.6616,16.6575,16.6534,16.6492,16.6451,16.6409,16.6367,16.6326,16.6284,16.6242,16.62,16.6157,16.6115,16.6073,16.603,16.5988,16.5945,16.5903,16.586,16.5817,16.5774,16.5731,16.5688,16.5645,16.5602,16.5559,16.5516,16.5473,16.543,16.5387,16.5343,16.53,16.5257,16.5213,16.517,16.5127,16.5083,16.504,16.4997,16.4953,16.491,16.4867,16.4823,16.478,16.4737,16.4693,16.465,16.4607,16.4563,16.452,16.4477,16.4434,16.4391,16.4347,16.4304,16.4261,16.4218,16.4175,16.4132,16.4089,16.4046,16.4004,16.3961,16.3918,16.3875,16.3833,16.379,16.3748,16.3705,16.3663,16.3621,16.3578,16.3536,16.3494,16.3452,16.341,16.3368,16.3326,16.3284,16.3242,16.32,16.3158,16.3117,16.3075,16.3034,16.2992,16.2951,16.291,16.2868,16.2827,16.2786,16.2745,16.2704,16.2663,16.2622,16.2582,16.2541,16.25,16.246,16.2419,16.2379,16.2339,16.2298,16.2258,16.2218,16.2178,16.2138,16.2099,16.2059,16.2019,16.198,16.194,16.1901,16.1862,16.1822,16.1783,16.1744,16.1705,16.1667,16.1628,16.1589,16.1551,16.1512,16.1474,16.1435,16.1397,16.1359,16.1321,16.1283,16.1245,16.1207,16.117,16.1132,16.1095,16.1057,16.102,16.0983,16.0946,16.0909,16.0872,16.0835,16.0798,16.0762,16.0725,16.0689,16.0652,16.0616,16.058,16.0544,16.0508,16.0472,16.0436,16.04,16.0365,16.0329,16.0294,16.0258,16.0223,16.0188,16.0153,16.0118,16.0083,16.0048,16.0013,15.9979,15.9944,15.991,15.9875,15.9841,15.9807,15.9773,15.9739,15.9705,15.9671,15.9638,15.9604,15.9571,15.9537,15.9504,15.9471,15.9438,15.9405,15.9372,15.9339,15.9307,15.9274,15.9241,15.9209,15.9177,15.9145,15.9112,15.908,15.9049,15.9017,15.8985,15.8953,15.8922,15.8891,15.8859,15.8828,15.8797,15.8766,15.8735,15.8704,15.8673,15.8643,15.8612,15.8582,15.8552,15.8521,15.8491,15.8461,15.8431,15.8401,15.8372,15.8342,15.8313,15.8283,15.8254,15.8224,15.8195,15.8166,15.8137,15.8108,15.808,15.8051,15.8022,15.7994,15.7965,15.7937,15.7909,15.7881,15.7853,15.7825,15.7797,15.7769,15.7742,15.7714,15.7687,15.7659,15.7632,15.7605,15.7578,15.7551,15.7524,15.7497,15.747,15.7444,15.7417,15.7391,15.7364,15.7338,15.7312,15.7286,15.726,15.7234,15.7208,15.7183,15.7157,15.7132,15.7106,15.7081,15.7056,15.703,15.7005,15.698,15.6956,15.6931,15.6906,15.6882,15.6857,15.6833,15.6808,15.6784,15.676,15.6736,15.6712,15.6688,15.6665,15.6641,15.6617,15.6594,15.6571,15.6547,15.6524,15.6501,15.6478,15.6455,15.6432,15.6409,15.6387,15.6364,15.6342,15.6319,15.6297,15.6275,15.6253,15.6231,15.6209,15.6187,15.6165,15.6144,15.6122,15.61,15.6079,15.6058,15.6037,15.6015,15.5994,15.5973,15.5953,15.5932,15.5911,15.589,15.587,15.585,15.5829,15.5809,15.5789,15.5769,15.5749,15.5729,15.5709,15.569,15.567,15.5651,15.5631,15.5612,15.5593,15.5574,15.5555,15.5536,15.5517,15.5498,15.548,15.5461,15.5443,15.5424,15.5406,15.5388,15.537,15.5352,15.5334,15.5316,15.5299,15.5281,15.5263,15.5246,15.5229,15.5212,15.5194,15.5177,15.5161,15.5144,15.5127,15.511,15.5094,15.5077,15.5061,15.5045,15.5028,15.5012,15.4996,15.498,15.4965,15.4949,15.4933,15.4918,15.4902,15.4887,15.4872,15.4856,15.4841,15.4826,15.4811,15.4797,15.4782,15.4767,15.4753,15.4738,15.4724,15.471,15.4695,15.4681,15.4667,15.4653,15.4639,15.4626,15.4612,15.4598,15.4585,15.4572,15.4558,15.4545,15.4532,15.4519,15.4506,15.4493,15.448,15.4467,15.4455,15.4442,15.443,15.4417,15.4405,15.4393,15.4381,15.4368,15.4356,15.4345,15.4333,15.4321,15.4309,15.4298,15.4286,15.4275,15.4263,15.4252,15.4241,15.423,15.4219,15.4208,15.4197,15.4186,15.4175,15.4164,15.4154,15.4143,15.4133,15.4122,15.4112,15.4102,15.4092,15.4082,15.4072,15.4062,15.4052,15.6881,15.6871,15.6861,15.6851,15.6841,15.6831,15.6822,15.6812,15.6802,15.6792,15.6782,15.6772,15.6763,15.6753,15.6743,15.6733,15.6724,15.6714,15.6704,15.6695,15.6685,15.6675,15.6666,15.6656,15.6646,15.6637,15.6627,15.6618,15.6608,15.6599,15.6589,15.658,15.657,15.6561,15.6551,15.6542,15.6532,15.6523,15.6514,15.6504,15.6495,15.6486,15.6476,15.6467,15.6458,15.6448,15.6439,15.643,15.6421,15.6411,15.6402,15.6393,15.6384,15.6375,15.6366,15.6356,15.6347,15.6338,15.6329,15.632,15.6311,15.6302,15.6293,15.6284,15.6275,15.6266,15.6257,15.6248,15.6239,15.623,15.6221,15.6212,15.6203,15.6194,15.6185,15.6176,15.6168,15.6159,15.615,15.6141,15.6132,15.6123,15.6115,15.6106,15.6097,15.6088,15.6079,15.6071,15.6062,15.6053,15.6044,15.6036,15.6027,15.6018,15.601,15.6001,15.5992,15.5984,15.5975,15.5966,15.5958,15.5949,15.5941,15.5932,15.5923,15.5915,15.5906,15.5898,15.5889,15.5881,15.5872,15.5863,15.5855,15.5846,15.5838,15.5829,15.5821,15.5812,15.5804,15.5796,15.5787,15.5779,15.577,15.5762,15.5753,15.5745,15.5737,15.5728,15.572,15.5711,15.5703,15.5695,15.5686,15.5678,15.567,15.5661,15.5653,15.5645,15.5636,15.5628,15.562,15.5611,15.5603,15.5595,15.5587,15.5578,15.557,15.5562,15.5554,15.5545,15.5537,15.5529,15.5521,15.5513,15.5504,15.5496,15.5488,15.548,15.5472,15.5463,15.5455,15.5447,15.5439,15.5431,15.5423,15.5414,15.5406,15.5398,15.539,15.5382,15.5374,15.5366,15.5358,15.535,15.5341,15.5333,15.5325,15.5317,15.5309,15.5301,15.5293,15.5285,15.5277,15.5269,15.5261,15.5253,15.5245,15.5237,15.5229,15.5221,15.5213,15.5205,15.5197,15.5189,15.5181,15.5173,15.5165,15.5157,15.5149,15.5141,15.5133,15.5125,15.5117,15.5109,15.5101,15.5093,15.5086,15.5078,15.507,15.5062,15.5054,15.5046,15.5038,15.503,15.5023,15.5015,15.5007,15.4999,15.4991,15.4983,15.4976,15.4968,15.496,15.4952,15.4944,15.4937,15.4929,15.4921,15.4913,15.4906,15.4898,15.489,15.4883,15.4875,15.4867,15.4859,15.4852,15.4844,15.4836,15.4829,15.4821,15.4814,15.4806,15.4798,15.4791,15.4783,15.4776,15.4768,15.476,15.4753,15.4745,15.4738,15.473,15.4723,15.4715,15.4708,15.47,15.4693,15.4685,15.4678,15.467,15.4663,15.4656,15.4648,15.4641,15.4633,15.4626,15.4619,15.4611,15.4604,15.4597,15.4589,15.4582,15.4575,15.4568,15.456,15.4553,15.4546,15.4539,15.4531,15.4524,15.4517,15.451,15.4503,15.4495,15.4488,15.4481,15.4474,15.4467,15.446,15.4453,15.4446,15.4439,15.4432,15.4425,15.4418,15.4411,15.4404,15.4397,15.439,15.4383,15.4376,15.4369,15.4362,15.4355,15.4349,15.4342,15.4335,15.4328,15.4321,15.4315,15.4308,15.4301,15.4294,15.4288,15.4281,15.4274,15.4268,15.4261,15.4254,15.4248,15.4241,15.4234,15.4228,15.4221,15.4215,15.4208,15.4202,15.4195,15.4189,15.4182,15.4176,15.4169,15.4163,15.4157,15.415,15.4144,15.4137,15.4131,15.4125,15.4119,15.4112,15.4106,15.41,15.4093,15.4087,15.4081,15.4075,15.4069,15.4063,15.4056,15.405,15.4044,15.4038,15.4032,15.4026,15.402,15.4014,15.4008,15.4002,15.3996,15.399,15.3984,15.3978,15.3972,15.3966,15.396,15.3954,15.3949,15.3943,15.3937,15.3931,15.3925,15.392,15.3914,15.3908,15.3902,15.3897,15.3891,15.3885,15.388,15.3874,15.3868,15.3863,15.3857,15.3852,15.3846,15.384,15.3835,15.3829,15.3824,15.3818,15.3813,15.3808,15.3802,15.3797,15.3791,15.3786,15.378,15.3775,15.377,15.3764,15.3759,15.3754,15.3748,15.3743,15.3738,15.3733,15.3727,15.3722,15.3717,15.3712,15.3707,15.3702,15.3696,15.3691,15.3686,15.3681,15.3676,15.3671,15.3666,15.3661,15.3656,15.3651,15.3646,15.3641,15.3636,15.3631,15.3626,15.3621,15.3616,15.3611,15.3606,15.3601,15.3597,15.3592,15.3587,15.3582,15.3577,15.3572,15.3568,15.3563,15.3558,15.3553,15.3549,15.3544,15.3539,15.3535,15.353,15.3525,15.3521,15.3516,15.3511,15.3507,15.3502,15.3497,15.3493,15.3488,15.3484,15.3479,15.3475,15.347,15.3465,15.3461,15.3456,15.3452,15.3448,15.3443,15.3439,15.3434,15.343,15.3425,15.3421,15.3416,15.3412,15.3408,15.3403,15.3399,15.3395,15.339,15.3386,15.3382,15.3377,15.3373,15.3369,15.3364,15.336,15.3356,15.3352,15.3347,15.3343,15.3339,15.3335,15.3331,15.3326,15.3322,15.3318,15.3314,15.331,15.3306,15.3301,15.3297,15.3293,15.3289,15.3285,15.3281,15.3277,15.3273,15.3269,15.3265,15.3261,15.3257,15.3252,15.3248,15.3244,15.324,15.3236,15.3233,15.3229,15.3225,15.3221,15.3217,15.3213,15.3209,15.3205,15.3201,15.3197,15.3193,15.3189,15.3185,15.3182,15.3178,15.3174,15.317,15.3166,15.3162,15.3159,15.3155,15.3151,15.3147,15.3143,15.314,15.3136,15.3132,15.3128,15.3125,15.3121,15.3117,15.3114,15.311,15.3106,15.3102,15.3099,15.3095,15.3091,15.3088,15.3084,15.308,15.3077,15.3073,15.307,15.3066,15.3062,15.3059,15.3055,15.3052,15.3048,15.3044,15.3041,15.3037,15.3034,15.303,15.3027,15.3023,15.302,15.3016,15.3013,15.3009,15.3006,15.3002,15.2999,15.2996,15.2992,15.2989,15.2985,15.2982,15.2978,15.2975,15.2972,15.2968,15.2965,15.2962,15.2958,15.2955,15.2952,15.2948,15.2945,15.2942,15.2938,15.2935,15.2932,15.2929,15.2925,15.2922,15.2919,15.2916,15.2913,15.2909,15.2906,15.2903,15.29,15.2897,15.2894,15.289,15.2887,15.2884,15.2881,15.2878,15.2875,15.2872,15.2869,15.2866,15.2863,15.286,15.2857,15.2854,15.2851,15.2848,15.2845,15.2842,15.2839,15.2836,15.2833,15.283,15.2827,15.2824,15.2821,15.2818,15.2816,15.2813,15.281,15.2807,15.2804,15.2801,15.2799,15.2796,15.2793,15.279,15.2788,15.2785,15.2782,15.2779,15.2777,15.2774,15.2771,15.2769,15.2766,15.2763,15.2761,15.2758,15.2755,15.2753,15.275,15.2748,15.2745,15.2742,15.274,15.2737,15.2735,15.2732,15.273,15.2727,15.2725,15.2722,15.272,15.2717,15.2715,15.2713,15.271,15.2708,15.2705,15.2703,15.2701,15.2698,15.2696,15.2694,15.2691,15.2689,15.2687,15.2685,15.2682,15.268,15.2678,15.2676,15.2673,15.2671,15.2669,15.2667,15.2665,15.2662,15.266,15.2658,15.2656,15.2654,15.2652,15.265,15.2648,15.2646,15.2644,15.2642,15.264,15.2638,15.2636,15.2634,15.2632,15.263,15.2628,15.2626,15.2624,15.2622,15.262,15.2619,15.2617,15.2615,15.2613,15.2611,15.2609,15.2608,15.2606,15.2604,15.2602,15.2601,15.2599,15.2597,15.2596,15.2594,15.2592,15.2591,15.2589,15.2587,15.2586,15.2584,15.2583,15.2581,15.2579,15.2578,15.2576,15.2575,15.2573,15.2572,15.257,15.2569,15.2568,15.2566,15.2565,15.2563,15.2562,15.2561,15.2559,15.2558,15.2557,15.2555,15.2554,15.2553,15.2551,15.255,15.2549,15.2548,15.2547,15.2545,15.2544,15.2543,15.2542,15.2541,15.254,15.2538,15.2537,15.2536,15.2535,15.2534,15.2533,15.2532,15.2531,15.253,15.2529,15.2528,15.2527,15.2526,15.2525,15.2525,15.2524,15.2523,15.2522,15.2521,15.252,15.2519,15.2519,15.2518,15.2517,15.2516,15.2515,15.2515,15.2514,15.2513,15.2513,15.2512,15.2511,15.2511,15.251,15.2509,15.2509,15.2508,15.2508,15.2507,15.2507,15.2506,15.2506,15.2505,15.2505,15.2504,15.2504,15.2503,15.2503,15.2502,15.2502,15.2502,15.2501,15.2501,15.25,15.25,15.25,15.25,15.2499,15.2499,15.2499,15.2498,15.2498,15.2498,15.2498,15.2498,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2496,15.2496,15.2496,15.2496,15.2496,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2497,15.2498,15.2498,15.2498,15.2498,15.2498,15.2499,15.2499,15.2499,15.2499,15.25,15.25,15.25,15.25,15.2501,15.2501,15.2501,15.2502,15.2502,15.2502,15.2503,15.2503,15.2504,15.2504,15.2505,15.2505,15.2505,15.2506,15.2506,15.2507,15.2507,15.2508,15.2508,15.2509,15.2509,15.251,15.2511,15.2511,15.2512,15.2512,15.2513,15.2514,15.2514,15.2515,15.2515,15.2516,15.2517,15.2517,15.2518,15.2519,15.2519,15.252,15.2521,15.2522,15.2522,15.2523,15.2524,15.2525,15.2525,15.2526,15.2527,15.2528,15.2529,15.2529,15.253,15.2531,15.2532,15.2533,15.2534,15.2534,15.2535,15.2536,15.2537,15.2538,15.2539,15.254,15.2541,15.2542,15.2543,15.2543,15.2544,15.2545,15.2546,15.2547,15.2548,15.2549,15.255,15.2551,15.2552,15.2553,15.2554,15.2555,15.2556,15.2557,15.2558,15.2559,15.256,15.2561,15.2563,15.2564,15.2565,15.2566,15.2567,15.2568,15.2569,15.257,15.2571,15.2572,15.2574,15.2575,15.2576,15.2577,15.2578,15.2579,15.258,15.2582,15.2583,15.2584,15.2585,15.2586,15.2587,15.2589,15.259,15.2591,15.2592,15.2593,15.2595,15.2596,15.2597,15.2598,15.2599,15.2601,15.2602,15.2603,15.2604,15.2606,15.2607,15.2608,15.261,15.2611,15.2612,15.2613,15.2615,15.2616,15.2617,15.2619,15.262,15.2621,15.2622,15.2624,15.2625,15.2626,15.2628,15.2629,15.263,15.2632,15.2633,15.2635,15.2636,15.2637,15.2639,15.264,15.2641,15.2643,15.2644,15.2646,15.2647,15.2648,15.265,15.2651,15.2653,15.2654,15.2655,15.2657,15.2658,15.266,15.2661,15.2663,15.2664,15.2665,15.2667,15.2668,15.267,15.2671,15.2673,15.2674,15.2676,15.2677,15.2679,15.268,15.2682,15.2683,15.2685,15.2686,15.2688,15.2689,15.2691,15.2692,15.2694,15.2695,15.2697,15.2698,15.27,15.2702,15.2703,15.2705,15.2706,15.2708,15.2709,15.2711,15.2713,15.2714,15.2716,15.2717,15.2719,15.272,15.2722,15.2724,15.2725,15.2727,15.2729,15.273,15.2732,15.2733,15.2735,15.2737,15.2738,15.274,15.2742,15.2743,15.2745,15.2747","s":"0.09272,0.0936,0.09448,0.09535,0.09623,0.09711,0.09799,0.09887,0.09866,0.09845,0.09824,0.09804,0.09783,0.09762,0.09741,0.09726,0.09711,0.09697,0.09684,0.09671,0.09659,0.09647,0.09636,0.09625,0.09615,0.09605,0.09595,0.09586,0.09577,0.09568,0.09559,0.09551,0.09543,0.09535,0.09527,0.0952,0.09513,0.09506,0.09499,0.09492,0.09485,0.09479,0.09472,0.09466,0.0946,0.09454,0.09448,0.09442,0.09436,0.09431,0.09425,0.0942,0.09415,0.0941,0.09404,0.09399,0.09394,0.09389,0.09385,0.0938,0.09375,0.09371,0.09366,0.09361,0.09357,0.09353,0.09348,0.09344,0.0934,0.09336,0.09332,0.09328,0.09324,0.0932,0.09316,0.09312,0.09308,0.09304,0.093,0.09297,0.09293,0.09289,0.09286,0.09282,0.09279,0.09275,0.09272,0.09268,0.09265,0.09262,0.09258,0.09255,0.09252,0.09249,0.09245,0.09242,0.09239,0.09236,0.09233,0.0923,0.09227,0.09224,0.09221,0.09218,0.09215,0.09212,0.09209,0.09206,0.09203,0.09201,0.09198,0.09195,0.09192,0.09189,0.09187,0.09184,0.09181,0.09179,0.09176,0.09173,0.09171,0.09168,0.09166,0.09163,0.09161,0.09158,0.09156,0.09153,0.09151,0.09148,0.09146,0.09143,0.09141,0.09139,0.09136,0.09134,0.09131,0.09129,0.09127,0.09125,0.09122,0.0912,0.09118,0.09116,0.09113,0.09111,0.09109,0.09107,0.09104,0.09102,0.091,0.09098,0.09096,0.09094,0.09092,0.0909,0.09088,0.09085,0.09083,0.09081,0.09079,0.09077,0.09075,0.09073,0.09071,0.09069,0.09067,0.09065,0.09063,0.09061,0.09059,0.09058,0.09056,0.09054,0.09052,0.0905,0.09048,0.09046,0.09044,0.09043,0.09041,0.09039,0.09037,0.09035,0.09033,0.09032,0.0903,0.09028,0.09026,0.09024,0.09023,0.09021,0.09019,0.09017,0.09016,0.09014,0.09012,0.09011,0.09009,0.09007,0.09006,0.09004,0.09002,0.09001,0.08999,0.08997,0.08996,0.08994,0.08992,0.08991,0.08989,0.08988,0.08986,0.08984,0.08983,0.08981,0.0898,0.08978,0.08976,0.08975,0.08973,0.08972,0.0897,0.08969,0.08967,0.08966,0.08964,0.08963,0.08961,0.0896,0.08958,0.08957,0.08955,0.08954,0.08952,0.08951,0.08949,0.08948,0.08947,0.08945,0.08944,0.08942,0.08941,0.08939,0.08938,0.08937,0.08935,0.08934,0.08932,0.08931,0.0893,0.08928,0.08927,0.08926,0.08924,0.08923,0.08921,0.0892,0.08919,0.08917,0.08916,0.08915,0.08913,0.08912,0.08911,0.08909,0.08908,0.08907,0.08906,0.08904,0.08903,0.08902,0.089,0.08899,0.08898,0.08897,0.08895,0.08894,0.08893,0.08892,0.0889,0.08889,0.08888,0.08887,0.08885,0.08884,0.08883,0.08882,0.08881,0.08879,0.08878,0.08877,0.08876,0.08874,0.08873,0.08872,0.08871,0.0887,0.08869,0.08867,0.08866,0.08865,0.08864,0.08863,0.08862,0.0886,0.08859,0.08858,0.08857,0.08856,0.08855,0.08854,0.08852,0.08851,0.0885,0.08849,0.08848,0.08847,0.08846,0.08845,0.08843,0.08842,0.08841,0.0884,0.08839,0.08838,0.08837,0.08836,0.08835,0.08834,0.08833,0.08832,0.0883,0.08829,0.08828,0.08827,0.08826,0.08825,0.08824,0.08823,0.08822,0.08821,0.0882,0.08819,0.08818,0.08817,0.08816,0.08815,0.08814,0.08813,0.08812,0.08811,0.0881,0.08809,0.08808,0.08807,0.08806,0.08805,0.08804,0.08803,0.08802,0.08801,0.088,0.08799,0.08798,0.08797,0.08796,0.08795,0.08794,0.08793,0.08792,0.08791,0.0879,0.08789,0.08788,0.08787,0.08786,0.08785,0.08784,0.08783,0.08782,0.08782,0.08781,0.0878,0.08779,0.08778,0.08777,0.08776,0.08775,0.08774,0.08773,0.08772,0.08771,0.0877,0.08769,0.08769,0.08768,0.08767,0.08766,0.08765,0.08764,0.08763,0.08762,0.08761,0.08761,0.0876,0.08759,0.08758,0.08757,0.08756,0.08755,0.08754,0.08753,0.08753,0.08752,0.08751,0.0875,0.08749,0.08748,0.08747,0.08747,0.08746,0.08745,0.08744,0.08743,0.08742,0.08741,0.08741,0.0874,0.08739,0.08738,0.08737,0.08736,0.08736,0.08735,0.08734,0.08733,0.08732,0.08731,0.08731,0.0873,0.08729,0.08728,0.08727,0.08727,0.08726,0.08725,0.08724,0.08723,0.08722,0.08722,0.08721,0.0872,0.08719,0.08718,0.08718,0.08717,0.08716,0.08715,0.08714,0.08714,0.08713,0.08712,0.08711,0.08711,0.0871,0.08709,0.08708,0.08707,0.08707,0.08706,0.08705,0.08704,0.08704,0.08703,0.08702,0.08701,0.08701,0.087,0.08699,0.08698,0.08698,0.08697,0.08696,0.08695,0.08695,0.08694,0.08693,0.08692,0.08692,0.08691,0.0869,0.08689,0.08689,0.08688,0.08687,0.08686,0.08686,0.08685,0.08684,0.08683,0.08683,0.08682,0.08681,0.08681,0.0868,0.08679,0.08678,0.08678,0.08677,0.08676,0.08676,0.08675,0.08674,0.08673,0.08673,0.08672,0.08671,0.08671,0.0867,0.08669,0.08668,0.08668,0.08667,0.08666,0.08666,0.08665,0.08664,0.08664,0.08663,0.08662,0.08662,0.08661,0.0866,0.0866,0.08659,0.08658,0.08657,0.08657,0.08656,0.08655,0.08655,0.08654,0.08653,0.08653,0.08652,0.08651,0.08651,0.0865,0.08649,0.08649,0.08648,0.08647,0.08647,0.08646,0.08645,0.08645,0.08644,0.08643,0.08643,0.08642,0.08642,0.08641,0.0864,0.0864,0.08639,0.08638,0.08638,0.08637,0.08636,0.08636,0.08635,0.08634,0.08634,0.08633,0.08632,0.08632,0.08631,0.08631,0.0863,0.08629,0.08629,0.08628,0.08627,0.08627,0.08626,0.08626,0.08625,0.08624,0.08624,0.08623,0.08622,0.08622,0.08621,0.08621,0.0862,0.08619,0.08619,0.08618,0.08618,0.08617,0.08616,0.08616,0.08615,0.08614,0.08614,0.08613,0.08613,0.08612,0.08611,0.08611,0.0861,0.0861,0.08609,0.08608,0.08608,0.08607,0.08607,0.08606,0.08605,0.08605,0.08604,0.08604,0.08603,0.08603,0.08602,0.08601,0.08601,0.086,0.086,0.08599,0.08598,0.08598,0.08597,0.08597,0.08596,0.08596,0.08595,0.08594,0.08594,0.08593,0.08593,0.08592,0.08591,0.08591,0.0859,0.0859,0.08589,0.08589,0.08588,0.08587,0.08587,0.08586,0.08586,0.08585,0.08585,0.08584,0.08584,0.08583,0.08582,0.08582,0.08581,0.08581,0.0858,0.0858,0.08579,0.08579,0.08578,0.08577,0.08577,0.08576,0.08576,0.08575,0.08575,0.08574,0.08574,0.08573,0.08573,0.08572,0.08571,0.08571,0.0857,0.0857,0.08569,0.08569,0.08568,0.08568,0.08567,0.08567,0.08566,0.08565,0.08565,0.08564,0.08564,0.08563,0.08563,0.08562,0.08562,0.08561,0.08561,0.0856,0.0856,0.08559,0.08559,0.08558,0.08558,0.08557,0.08556,0.08556,0.08555,0.08555,0.08554,0.08554,0.08553,0.08553,0.08552,0.08552,0.08551,0.08551,0.0855,0.0855,0.08549,0.08549,0.08548,0.08548,0.08547,0.08547,0.08546,0.08546,0.08545,0.08545,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08454,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08453,0.08452,0.08452,0.08452,0.08452,0.08452,0.08452,0.08452,0.08452,0.08452,0.08452,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.08451,0.0845,0.0845,0.0845,0.0845,0.0845,0.0845,0.0845,0.0845,0.0845,0.0845,0.08449,0.08449,0.08449,0.08449,0.08449,0.08449,0.08449,0.08449,0.08449,0.08449,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08443,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08444,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08445,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08446,0.08447,0.08447,0.08447,0.08447,0.08447,0.08447,0.08448,0.08448,0.08448,0.08448,0.08448,0.08448,0.08449,0.08449,0.08449,0.08449,0.0845,0.0845,0.0845,0.0845,0.0845,0.08451,0.08451,0.08451,0.08451,0.08452,0.08452,0.08452,0.08452,0.08453,0.08453,0.08453,0.08454,0.08454,0.08454,0.08455,0.08455,0.08455,0.08455,0.08456,0.08456,0.08456,0.08457,0.08457,0.08457,0.08458,0.08458,0.08459,0.08459,0.08459,0.0846,0.0846,0.0846,0.08461,0.08461,0.08462,0.08462,0.08462,0.08463,0.08463,0.08464,0.08464,0.08465,0.08465,0.08465,0.08466,0.08466,0.08467,0.08467,0.08468,0.08468,0.08469,0.08469,0.0847,0.0847,0.08471,0.08471,0.08472,0.08472,0.08473,0.08473,0.08474,0.08474,0.08475,0.08476,0.08476,0.08477,0.08477,0.08478,0.08478,0.08479,0.0848,0.0848,0.08481,0.08482,0.08482,0.08483,0.08483,0.08484,0.08485,0.08485,0.08486,0.08487,0.08487,0.08488,0.08489,0.08489,0.0849,0.08491,0.08492,0.08492,0.08493,0.08494,0.08494,0.08495,0.08496,0.08497,0.08497,0.08498,0.08499,0.085,0.08501,0.08501,0.08502,0.08503,0.08504,0.08505,0.08505,0.08506,0.08507,0.08508,0.08509,0.0851,0.0851,0.08511,0.08512,0.08513,0.08514,0.08515,0.08516,0.08517,0.08517,0.08518,0.08519,0.0852,0.08521,0.08522,0.08523,0.08524,0.08525,0.08526,0.08527,0.08528,0.08529,0.0853,0.08531,0.08532,0.08533,0.08534,0.08535,0.08536,0.08537,0.08538,0.08539,0.0854,0.08541,0.08542,0.08543,0.08544,0.08545,0.08547,0.08548,0.08549,0.0855,0.08551,0.08552,0.08553,0.08554,0.08556,0.08557,0.08558,0.08559,0.0856,0.08561,0.08563,0.08564,0.08565,0.08566,0.08567,0.08569,0.0857,0.08571,0.08572,0.08574,0.08575,0.08576,0.08577,0.08579,0.0858,0.08581,0.08582,0.08584,0.08585,0.08586,0.08588,0.08589,0.0859,0.08592,0.08593,0.08594,0.08596,0.08597,0.08598,0.086,0.08601,0.08602,0.08604,0.08605,0.08606,0.08608,0.08609,0.08611,0.08612,0.08614,0.08615,0.08616,0.08618,0.08619,0.08621,0.08622,0.08624,0.08625,0.08627,0.08628,0.08629,0.08631,0.08632,0.08634,0.08635,0.08637,0.08638,0.0864,0.08641,0.08643,0.08645,0.08646,0.08648,0.08649,0.08651,0.08652,0.08654,0.08655,0.08657,0.08659,0.0866,0.08662,0.08663,0.08665,0.08666,0.08668,0.0867,0.08671,0.08673,0.08675,0.08676,0.08678,0.08679,0.08681,0.08683,0.08684,0.08686,0.08688,0.08689,0.08691,0.08693,0.08694,0.08696,0.08698,0.08699,0.08701,0.08703,0.08704,0.08706,0.08708,0.0871,0.08711,0.08713,0.08715,0.08716,0.08718,0.0872,0.08722,0.08723,0.08725,0.08727,0.08729,0.0873,0.08732,0.08734,0.08736,0.08737,0.08739,0.08741,0.08743,0.08745,0.08746,0.08748,0.0875,0.08752,0.08753,0.08755,0.08757,0.08759,0.08761,0.08763,0.08764,0.08766,0.08768,0.0877,0.08772,0.08773,0.08775,0.08777,0.08779,0.08781,0.08783,0.08785,0.08786,0.08788,0.0879,0.08792,0.08794,0.08796,0.08798,0.08799,0.08801,0.08803,0.08805,0.08807,0.08809,0.08811,0.08813,0.08814,0.08816,0.08818,0.0882,0.08822,0.08824,0.08826,0.08828,0.0883,0.08832,0.08833,0.08835,0.08837,0.08839,0.08841,0.08843,0.08845,0.08847,0.08849,0.08851,0.08853,0.08855,0.08857,0.08859,0.0886,0.08862,0.08864,0.08866,0.08868,0.0887,0.08872,0.08874,0.08876,0.08878,0.0888,0.08882,0.08884,0.08886,0.08888,0.0889,0.08892,0.08894,0.08896,0.08898,0.089,0.08901,0.08903,0.08905,0.08907,0.08909,0.08911,0.08913,0.08915,0.08917,0.08919,0.08921,0.08923,0.08925,0.08927,0.08929,0.08931,0.08933,0.08935,0.08937,0.08939,0.08941,0.08943,0.08945,0.08947,0.08949,0.08951,0.08953,0.08955,0.08957,0.08959,0.08961,0.08963,0.08964,0.08966,0.08968,0.0897,0.08972,0.08974,0.08976,0.08978,0.0898,0.08982,0.08984,0.08986,0.08988,0.0899,0.08992,0.08994,0.08996,0.08998,0.09,0.09002,0.09004,0.09006,0.09008,0.0901,0.09012,0.09013,0.09015,0.09017,0.09019,0.09021,0.09023,0.09025,0.09027,0.09029,0.09031,0.09033,0.09035,0.09037,0.09039,0.09041,0.09043,0.09045,0.09047,0.09049,0.0905,0.09052,0.09054,0.09056,0.09058,0.0906,0.09062,0.09064,0.09066,0.09068,0.0907,0.09072,0.09074,0.09076,0.09078,0.0908,0.09081,0.09083,0.09085,0.09087,0.09089,0.09091,0.09093,0.09095,0.09097,0.09099,0.09101,0.09103,0.09105,0.09107,0.09109,0.0911,0.09112,0.09114,0.09116,0.09118,0.0912,0.09122,0.09124,0.09126,0.09128,0.0913,0.09132,0.09134,0.09136,0.09138,0.09139,0.09141,0.09143,0.09145,0.09147,0.09149,0.09151,0.09153,0.09155,0.09157,0.09159,0.09161,0.09163,0.09165,0.09167,0.09168,0.0917,0.09172,0.09174,0.09176,0.09178,0.0918,0.09182,0.09184,0.09186,0.09188,0.0919,0.09192,0.09194,0.09196,0.09198,0.092,0.09201,0.09203,0.09205,0.09207,0.09209,0.09211,0.09213,0.09215,0.09217,0.09219,0.09221,0.09223,0.09225,0.09227,0.09229,0.09231,0.09232,0.09234,0.09236,0.09238,0.0924,0.09242,0.09244,0.09246,0.09248,0.0925,0.09252,0.09254,0.09256,0.09258,0.0926,0.09262,0.09263,0.09265,0.09267,0.09269,0.09271,0.09273,0.09275,0.09277,0.09279,0.09281,0.09283,0.09285,0.09287,0.09289,0.09291,0.09292,0.09294,0.09296,0.09298,0.093,0.09302,0.09304,0.09306,0.09308,0.0931,0.09312,0.09314,0.09316,0.09318,0.0932,0.09321,0.09323,0.09325,0.09327,0.09329,0.09331,0.09333,0.09335,0.09337,0.09339,0.09341,0.09343,0.09345,0.09346,0.09348,0.0935,0.09352,0.09354,0.09356,0.09358,0.0936,0.09362,0.09364,0.09366,0.09368,0.09369,0.09371,0.09373,0.09375,0.09377,0.09379,0.09381,0.09383,0.09385,0.09387,0.09388,0.0939,0.09392,0.09394,0.09396,0.09398,0.094,0.09402,0.09404,0.09406,0.09407,0.09409,0.09411,0.09413,0.09415,0.09417,0.09419,0.09421,0.09422,0.09424,0.09426,0.09428,0.0943,0.09432,0.09434,0.09436,0.09437,0.09439,0.09441,0.09443,0.09445,0.09447,0.09449,0.0945,0.09452,0.09454,0.09456,0.09458,0.0946,0.09461,0.09463,0.09465,0.09467,0.09469,0.09471,0.09472,0.09474,0.09476,0.09478,0.0948,0.09481,0.09483,0.09485,0.09487,0.09489,0.09491,0.09492,0.09494,0.09496,0.09498,0.095,0.09501,0.09503,0.09505,0.09507,0.09508,0.0951,0.09512,0.09514,0.09516,0.09517,0.09519,0.09521,0.09523,0.09524,0.09526,0.09528,0.0953,0.09531,0.09533,0.09535,0.09537,0.09538,0.0954,0.09542,0.09544,0.09545,0.09547,0.09549,0.0955,0.09552,0.09554,0.09556,0.09557,0.09559,0.09561,0.09562,0.09564,0.09566,0.09567,0.09569,0.09571,0.09573,0.09574,0.09576,0.09578,0.09579,0.09581,0.09583,0.09584,0.09586,0.09588,0.09589,0.09591,0.09593,0.09594,0.09596,0.09597,0.09599,0.09601,0.09602,0.09604,0.09606,0.09607,0.09609,0.0961,0.09612,0.09614,0.09615,0.09617,0.09618,0.0962,0.09622,0.09623,0.09625,0.09626,0.09628,0.0963,0.09631,0.09633,0.09634,0.09636,0.09637,0.09639,0.09641,0.09642,0.09644,0.09645,0.09647,0.09648,0.0965,0.09651,0.09653,0.09654,0.09656,0.09657,0.09659,0.0966,0.09662,0.09663,0.09665,0.09666,0.09668,0.09669,0.09671,0.09672,0.09674,0.09675,0.09677,0.09678,0.0968,0.09681,0.09683,0.09684,0.09686,0.09687,0.09688,0.0969,0.09691,0.09693,0.09694,0.09696,0.09697,0.09699,0.097,0.09701,0.09703,0.09704,0.09706,0.09707,0.09708,0.0971,0.09711,0.09713,0.09714,0.09715,0.09717,0.09718,0.0972,0.09721,0.09722,0.09724,0.09725,0.09726,0.09728,0.09729,0.0973,0.09732,0.09733,0.09734,0.09736,0.09737,0.09739,0.0974,0.09741,0.09743,0.09744,0.09745,0.09746,0.09748,0.09749,0.0975,0.09752,0.09753,0.09754,0.09756,0.09757,0.09758,0.0976,0.09761,0.09762,0.09763,0.09765,0.09766,0.09767,0.09769,0.0977,0.09771,0.09772,0.09774,0.09775,0.09776,0.09777,0.09779,0.0978,0.09781,0.09782,0.09784,0.09785,0.09786,0.09787,0.09789"}},"wfl06":{"L":{"start":45.0,"step":0.1,"n":651,"l":"-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521","m":"2.441,2.4577,2.4744,2.4911,2.5078,2.5244,2.5411,2.5578,2.5744,2.5911,2.6077,2.6244,2.6411,2.6578,2.6745,2.6913,2.7081,2.7249,2.7417,2.7586,2.7755,2.7925,2.8095,2.8266,2.8437,2.8609,2.8782,2.8955,2.9129,2.9304,2.948,2.9657,2.9835,3.0014,3.0195,3.0377,3.056,3.0745,3.0931,3.1119,3.1308,3.1499,3.1691,3.1884,3.2079,3.2276,3.2473,3.2672,3.2873,3.3075,3.3278,3.3482,3.3688,3.3894,3.4102,3.4311,3.4522,3.4733,3.4946,3.5161,3.5376,3.5593,3.5812,3.6032,3.6254,3.6477,3.6702,3.6929,3.7157,3.7388,3.762,3.7855,3.8092,3.833,3.8571,3.8814,3.9059,3.9306,3.9555,3.9806,4.006,4.0315,4.0572,4.0831,4.1092,4.1354,4.1619,4.1885,4.2153,4.2422,4.2693,4.2965,4.3239,4.3513,4.3789,4.4066,4.4344,4.4623,4.4903,4.5185,4.5467,4.575,4.6034,4.6319,4.6605,4.6892,4.718,4.7469,4.7758,4.8048,4.8338,4.8629,4.892,4.9212,4.9504,4.9796,5.0088,5.0381,5.0673,5.0966,5.1259,5.1551,5.1844,5.2137,5.2429,5.2721,5.3014,5.3306,5.3598,5.3889,5.418,5.4471,5.4762,5.5053,5.5343,5.5632,5.5922,5.621,5.6499,5.6787,5.7074,5.7361,5.7647,5.7933,5.8217,5.8501,5.8784,5.9067,5.9348,5.9628,5.9907,6.0185,6.0461,6.0737,6.1011,6.1284,6.1556,6.1827,6.2096,6.2365,6.2632,6.2899,6.3164,6.3428,6.3692,6.3954,6.4215,6.4475,6.4735,6.4993,6.5251,6.5508,6.5764,6.6019,6.6273,6.6527,6.678,6.7033,6.7284,6.7535,6.7786,6.8035,6.8285,6.8533,6.8781,6.9028,6.9275,6.9521,6.9766,7.0011,7.0255,7.0499,7.0742,7.0984,7.1226,7.1467,7.1708,7.1948,7.2188,7.2427,7.2666,7.2905,7.3143,7.338,7.3617,7.3854,7.4091,7.4327,7.4563,7.4799,7.5034,7.5269,7.5504,7.5738,7.5973,7.6206,7.644,7.6673,7.6906,7.7138,7.737,7.7602,7.7834,7.8065,7.8296,7.8526,7.8757,7.8986,7.9216,7.9445,7.9674,7.9903,8.0132,8.036,8.0588,8.0816,8.1044,8.1272,8.15,8.1727,8.1955,8.2183,8.241,8.2638,8.2865,8.3092,8.332,8.3547,8.3774,8.4001,8.4227,8.4454,8.468,8.4906,8.5132,8.5358,8.5583,8.5808,8.6032,8.6257,8.648,8.6704,8.6927,8.715,8.7372,8.7594,8.7815,8.8036,8.8257,8.8477,8.8697,8.8916,8.9135,8.9353,8.9571,8.9788,9.0005,9.0221,9.0436,9.0651,9.0865,9.1079,9.1292,9.1504,9.1716,9.1927,9.2137,9.2347,9.2557,9.2766,9.2974,9.3182,9.339,9.3597,9.3803,9.401,9.4215,9.442,9.4625,9.4829,9.5032,9.5235,9.5438,9.5639,9.5841,9.6041,9.6241,9.644,9.6639,9.6836,9.7033,9.723,9.7425,9.762,9.7814,9.8007,9.82,9.8392,9.8583,9.8773,9.8963,9.9152,9.9341,9.9528,9.9716,9.9902,10.0088,10.0274,10.0459,10.0643,10.0827,10.1011,10.1194,10.1377,10.1559,10.1741,10.1923,10.2105,10.2286,10.2468,10.2649,10.2831,10.3012,10.3194,10.3376,10.3558,10.3741,10.3923,10.4107,10.4291,10.4475,10.466,10.4845,10.5031,10.5217,10.5405,10.5592,10.5781,10.597,10.6161,10.6352,10.6544,10.6737,10.6931,10.7126,10.7322,10.752,10.7718,10.7918,10.8119,10.8321,10.8524,10.8728,10.8934,10.9142,10.935,10.956,10.9772,10.9985,11.0199,11.0415,11.0632,11.0851,11.1071,11.1293,11.1516,11.174,11.1966,11.2193,11.2422,11.2651,11.2882,11.3114,11.3347,11.3581,11.3817,11.4053,11.429,11.4529,11.4768,11.5007,11.5248,11.549,11.5732,11.5975,11.6218,11.6462,11.6707,11.6952,11.7198,11.7444,11.769,11.7937,11.8184,11.8431,11.8678,11.8926,11.9173,11.9421,11.9668,11.9916,12.0163,12.0411,12.0658,12.0905,12.1152,12.1398,12.1645,12.1891,12.2136,12.2382,12.2627,12.2871,12.3116,12.336,12.3603,12.3846,12.4089,12.4332,12.4574,12.4815,12.5057,12.5298,12.5538,12.5778,12.6017,12.6257,12.6495,12.6734,12.6972,12.7209,12.7446,12.7683,12.792,12.8156,12.8392,12.8628,12.8864,12.9099,12.9334,12.9569,12.9804,13.0038,13.0273,13.0507,13.0742,13.0976,13.1209,13.1443,13.1677,13.191,13.2143,13.2376,13.2609,13.2842,13.3075,13.3308,13.3541,13.3773,13.4006,13.4239,13.4472,13.4705,13.4937,13.5171,13.5404,13.5637,13.587,13.6104,13.6338,13.6572,13.6806,13.7041,13.7275,13.751,13.7746,13.7981,13.8217,13.8454,13.8691,13.8928,13.9165,13.9403,13.9642,13.9881,14.012,14.036,14.06,14.0841,14.1083,14.1325,14.1567,14.1811,14.2055,14.2299,14.2544,14.279,14.3037,14.3284,14.3533,14.3782,14.4031,14.4282,14.4533,14.4785,14.5038,14.5292,14.5547,14.5802,14.6058,14.6316,14.6574,14.6832,14.7092,14.7353,14.7614,14.7877,14.814,14.8404,14.8669,14.8934,14.9201,14.9468,14.9736,15.0005,15.0275,15.0546,15.0818,15.109,15.1363,15.1637,15.1912,15.2187,15.2463,15.274,15.3018,15.3297,15.3576,15.3856,15.4137,15.4419,15.4701,15.4985,15.5268,15.5553,15.5838,15.6125,15.6412,15.6699,15.6987,15.7276,15.7566,15.7857,15.8148,15.844,15.8732,15.9026,15.932,15.9615,15.991,16.0206,16.0503,16.0801,16.1099,16.1398,16.1697,16.1997,16.2298,16.26,16.2902,16.3204,16.3508,16.3812,16.4117,16.4422,16.4728,16.5035,16.5342,16.565,16.5959,16.6268,16.6579,16.6889,16.7201,16.7513,16.7826,16.8139,16.8454,16.8769,16.9084,16.9401,16.9718,17.0036,17.0355,17.0674,17.0995,17.1316,17.1637,17.196,17.2283,17.2607,17.2931,17.3256,17.3582,17.3909,17.4237,17.4565,17.4894,17.5224,17.5554,17.5885,17.6217,17.655,17.6884,17.7218,17.7553,17.7889,17.8226,17.8564,17.8903,17.9242,17.9583,17.9924,18.0267,18.061,18.0954,18.1299,18.1645,18.1992,18.234,18.2689","s":"0.09182,0.09176,0.0917,0.09164,0.09159,0.09153,0.09147,0.09141,0.09135,0.09129,0.09124,0.09118,0.09112,0.09106,0.091,0.09094,0.09088,0.09083,0.09077,0.09071,0.09065,0.09059,0.09053,0.09047,0.09042,0.09036,0.0903,0.09024,0.09018,0.09012,0.09007,0.09001,0.08995,0.08989,0.08983,0.08977,0.08972,0.08966,0.0896,0.08954,0.08948,0.08943,0.08937,0.08931,0.08925,0.08919,0.08913,0.08908,0.08902,0.08896,0.0889,0.08884,0.08878,0.08872,0.08867,0.08861,0.08855,0.08849,0.08843,0.08837,0.08831,0.08825,0.08819,0.08813,0.08807,0.08801,0.08795,0.08789,0.08783,0.08777,0.08771,0.08765,0.08759,0.08753,0.08747,0.08741,0.08735,0.08729,0.08723,0.08717,0.08711,0.08705,0.08699,0.08693,0.08687,0.08681,0.08675,0.08669,0.08663,0.08657,0.08651,0.08645,0.08639,0.08633,0.08627,0.08621,0.08615,0.0861,0.08604,0.08598,0.08592,0.08586,0.0858,0.08575,0.08569,0.08563,0.08558,0.08552,0.08546,0.08541,0.08535,0.08529,0.08524,0.08518,0.08513,0.08507,0.08502,0.08497,0.08491,0.08486,0.08481,0.08475,0.0847,0.08465,0.0846,0.08455,0.08449,0.08444,0.08439,0.08434,0.0843,0.08425,0.0842,0.08415,0.0841,0.08406,0.08401,0.08397,0.08392,0.08388,0.08383,0.08379,0.08375,0.0837,0.08366,0.08362,0.08358,0.08354,0.0835,0.08346,0.08342,0.08339,0.08335,0.08331,0.08328,0.08324,0.08321,0.08317,0.08314,0.08311,0.08308,0.08304,0.08301,0.08298,0.08295,0.08292,0.0829,0.08287,0.08284,0.08281,0.08279,0.08276,0.08273,0.08271,0.08268,0.08266,0.08264,0.08261,0.08259,0.08257,0.08255,0.08253,0.08251,0.08249,0.08247,0.08245,0.08243,0.08241,0.0824,0.08238,0.08236,0.08235,0.08233,0.08232,0.0823,0.08229,0.08228,0.08227,0.08225,0.08224,0.08223,0.08222,0.08221,0.0822,0.08219,0.08218,0.08218,0.08217,0.08216,0.08216,0.08215,0.08214,0.08214,0.08214,0.08213,0.08213,0.08213,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08213,0.08213,0.08213,0.08214,0.08214,0.08214,0.08215,0.08215,0.08216,0.08217,0.08217,0.08218,0.08219,0.08219,0.0822,0.08221,0.08222,0.08223,0.08224,0.08225,0.08226,0.08227,0.08228,0.08229,0.0823,0.08231,0.08232,0.08233,0.08235,0.08236,0.08237,0.08238,0.0824,0.08241,0.08242,0.08243,0.08245,0.08246,0.08248,0.08249,0.0825,0.08252,0.08253,0.08254,0.08256,0.08257,0.08259,0.0826,0.08262,0.08263,0.08264,0.08266,0.08267,0.08269,0.0827,0.08272,0.08273,0.08274,0.08276,0.08277,0.08278,0.0828,0.08281,0.08283,0.08284,0.08285,0.08287,0.08288,0.08289,0.0829,0.08292,0.08293,0.08294,0.08295,0.08297,0.08298,0.08299,0.083,0.08301,0.08302,0.08303,0.08305,0.08306,0.08307,0.08307,0.08308,0.08309,0.0831,0.08311,0.08312,0.08312,0.08313,0.08314,0.08314,0.08315,0.08315,0.08316,0.08316,0.08317,0.08317,0.08317,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08317,0.08317,0.08317,0.08316,0.08316,0.08315,0.08315,0.08314,0.08313,0.08313,0.08312,0.08311,0.0831,0.08309,0.08308,0.08307,0.08305,0.08304,0.08303,0.08301,0.083,0.08298,0.08297,0.08295,0.08293,0.08291,0.0829,0.08288,0.08286,0.08284,0.08282,0.08279,0.08277,0.08275,0.08273,0.0827,0.08268,0.08265,0.08263,0.0826,0.08258,0.08255,0.08252,0.08249,0.08246,0.08244,0.08241,0.08238,0.08235,0.08231,0.08228,0.08225,0.08222,0.08219,0.08215,0.08212,0.08209,0.08205,0.08202,0.08198,0.08195,0.08191,0.08188,0.08184,0.08181,0.08177,0.08174,0.0817,0.08166,0.08163,0.08159,0.08156,0.08152,0.08148,0.08145,0.08141,0.08138,0.08134,0.08131,0.08128,0.08124,0.08121,0.08118,0.08114,0.08111,0.08108,0.08105,0.08102,0.08099,0.08096,0.08093,0.0809,0.08087,0.08084,0.08082,0.08079,0.08076,0.08074,0.08071,0.08069,0.08067,0.08064,0.08062,0.0806,0.08058,0.08056,0.08054,0.08052,0.0805,0.08048,0.08047,0.08045,0.08044,0.08042,0.08041,0.08039,0.08038,0.08037,0.08035,0.08034,0.08033,0.08032,0.08031,0.0803,0.0803,0.08029,0.08028,0.08027,0.08027,0.08026,0.08026,0.08025,0.08025,0.08025,0.08025,0.08025,0.08024,0.08024,0.08024,0.08025,0.08025,0.08025,0.08025,0.08026,0.08026,0.08027,0.08027,0.08028,0.08028,0.08029,0.0803,0.08031,0.08032,0.08033,0.08034,0.08035,0.08036,0.08037,0.08038,0.0804,0.08041,0.08043,0.08044,0.08046,0.08047,0.08049,0.08051,0.08052,0.08054,0.08056,0.08058,0.0806,0.08062,0.08064,0.08067,0.08069,0.08071,0.08073,0.08076,0.08078,0.08081,0.08083,0.08086,0.08089,0.08092,0.08094,0.08097,0.081,0.08103,0.08106,0.08109,0.08112,0.08116,0.08119,0.08122,0.08125,0.08129,0.08132,0.08136,0.08139,0.08143,0.08146,0.0815,0.08154,0.08157,0.08161,0.08165,0.08169,0.08173,0.08177,0.08181,0.08185,0.08189,0.08194,0.08198,0.08202,0.08206,0.08211,0.08215,0.0822,0.08224,0.08229,0.08233,0.08238,0.08243,0.08247,0.08252,0.08257,0.08262,0.08267,0.08272,0.08277,0.08281,0.08287,0.08292,0.08297,0.08302,0.08307,0.08312,0.08317,0.08322,0.08328,0.08333,0.08338,0.08343,0.08349,0.08354,0.08359,0.08365,0.0837,0.08376,0.08381,0.08386,0.08392,0.08397,0.08403,0.08408,0.08414,0.08419,0.08425,0.08431,0.08436,0.08442,0.08447,0.08453,0.08458,0.08464,0.0847,0.08475,0.08481,0.08487,0.08493,0.08498,0.08504,0.0851,0.08516,0.08521,0.08527,0.08533,0.08539,0.08545,0.08551,0.08557,0.08562,0.08568,0.08574,0.0858,0.08586,0.08592,0.08599,0.08605,0.08611,0.08617,0.08623,0.08629,0.08635,0.08641,0.08648,0.08654,0.0866,0.08666,0.08673,0.08679,0.08685,0.08691,0.08698,0.08704,0.0871,0.08717,0.08723,0.0873,0.08736,0.08742,0.08749,0.08755"},"P":{"start":45.0,"step":0.1,"n":651,"l":"-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833","m":"2.4607,2.4777,2.4947,2.5117,2.5287,2.5457,2.5627,2.5797,2.5967,2.6137,2.6306,2.6476,2.6646,2.6816,2.6986,2.7155,2.7326,2.7496,2.7666,2.7837,2.8007,2.8179,2.835,2.8522,2.8694,2.8867,2.9041,2.9215,2.939,2.9565,2.9741,2.9918,3.0096,3.0275,3.0455,3.0636,3.0818,3.1001,3.1186,3.1372,3.156,3.1749,3.1939,3.2131,3.2325,3.252,3.2717,3.2915,3.3114,3.3316,3.3518,3.3723,3.3929,3.4136,3.4346,3.4557,3.4769,3.4983,3.5199,3.5417,3.5636,3.5856,3.6078,3.6302,3.6527,3.6754,3.6982,3.7212,3.7444,3.7677,3.7911,3.8147,3.8385,3.8623,3.8863,3.9105,3.9348,3.9592,3.9837,4.0084,4.0332,4.0581,4.0832,4.1084,4.1337,4.1591,4.1846,4.2102,4.2359,4.2617,4.2875,4.3135,4.3395,4.3655,4.3917,4.4179,4.4442,4.4705,4.4969,4.5233,4.5498,4.5763,4.6029,4.6295,4.6561,4.6827,4.7094,4.7361,4.7628,4.7895,4.8162,4.843,4.8697,4.8964,4.9232,4.95,4.9767,5.0034,5.0302,5.0569,5.0837,5.1104,5.1371,5.1639,5.1906,5.2173,5.244,5.2707,5.2974,5.324,5.3507,5.3773,5.4039,5.4304,5.4569,5.4834,5.5098,5.5362,5.5625,5.5888,5.6151,5.6413,5.6674,5.6935,5.7195,5.7454,5.7713,5.7971,5.8229,5.8485,5.8742,5.8997,5.9252,5.9507,5.9761,6.0014,6.0266,6.0518,6.0769,6.102,6.127,6.1519,6.1768,6.2017,6.2264,6.2511,6.2758,6.3004,6.3249,6.3494,6.3738,6.3981,6.4224,6.4466,6.4708,6.4948,6.5189,6.5429,6.5668,6.5906,6.6144,6.6382,6.6619,6.6856,6.7092,6.7328,6.7563,6.7798,6.8033,6.8267,6.8501,6.8734,6.8967,6.9199,6.9431,6.9662,6.9893,7.0124,7.0354,7.0583,7.0812,7.1041,7.1269,7.1497,7.1724,7.195,7.2177,7.2402,7.2627,7.2852,7.3076,7.33,7.3523,7.3745,7.3967,7.4189,7.441,7.463,7.485,7.5069,7.5288,7.5507,7.5724,7.5942,7.6158,7.6375,7.659,7.6806,7.702,7.7234,7.7448,7.7661,7.7874,7.8086,7.8298,7.8509,7.872,7.893,7.914,7.935,7.9559,7.9768,7.9976,8.0184,8.0392,8.0599,8.0806,8.1012,8.1218,8.1424,8.163,8.1835,8.2039,8.2244,8.2448,8.2651,8.2855,8.3058,8.3261,8.3464,8.3666,8.3869,8.4071,8.4273,8.4474,8.4676,8.4877,8.5078,8.5278,8.5479,8.5679,8.5879,8.6078,8.6277,8.6476,8.6674,8.6872,8.707,8.7267,8.7464,8.7661,8.7857,8.8053,8.8248,8.8443,8.8638,8.8831,8.9025,8.9217,8.941,8.9601,8.9792,8.9983,9.0173,9.0363,9.0552,9.074,9.0928,9.1116,9.1303,9.149,9.1676,9.1862,9.2048,9.2233,9.2418,9.2602,9.2786,9.297,9.3154,9.3337,9.352,9.3703,9.3886,9.4069,9.4252,9.4435,9.4617,9.48,9.4983,9.5166,9.535,9.5533,9.5717,9.5901,9.6086,9.6271,9.6456,9.6642,9.6828,9.7015,9.7202,9.739,9.7578,9.7767,9.7957,9.8147,9.8338,9.853,9.8722,9.8915,9.9109,9.9303,9.9499,9.9695,9.9892,10.009,10.0289,10.0489,10.069,10.0891,10.1094,10.1298,10.1503,10.1709,10.1916,10.2123,10.2332,10.2542,10.2753,10.2965,10.3178,10.3393,10.3608,10.3824,10.4041,10.4258,10.4477,10.4697,10.4918,10.514,10.5363,10.5586,10.5811,10.6037,10.6263,10.6491,10.6719,10.6948,10.7178,10.741,10.7641,10.7874,10.8108,10.8343,10.8578,10.8814,10.9051,10.9289,10.9527,10.9767,11.0007,11.0248,11.0489,11.0731,11.0974,11.1218,11.1462,11.1707,11.1952,11.2198,11.2444,11.2691,11.2939,11.3187,11.3435,11.3684,11.3934,11.4183,11.4434,11.4684,11.4935,11.5186,11.5437,11.5689,11.594,11.6192,11.6444,11.6696,11.6948,11.7201,11.7453,11.7705,11.7957,11.8209,11.8461,11.8713,11.8965,11.9217,11.9468,11.972,11.9971,12.0223,12.0474,12.0725,12.0976,12.1227,12.1478,12.1728,12.1978,12.2229,12.2479,12.2729,12.2978,12.3228,12.3477,12.3727,12.3976,12.4225,12.4474,12.4723,12.4971,12.522,12.5468,12.5717,12.5965,12.6213,12.6461,12.6709,12.6957,12.7205,12.7453,12.77,12.7948,12.8196,12.8443,12.8691,12.8939,12.9186,12.9434,12.9681,12.9929,13.0177,13.0424,13.0672,13.092,13.1167,13.1415,13.1663,13.1911,13.2158,13.2406,13.2654,13.2902,13.3151,13.3399,13.3647,13.3896,13.4145,13.4394,13.4643,13.4892,13.5142,13.5391,13.5641,13.5892,13.6142,13.6393,13.6644,13.6895,13.7146,13.7398,13.765,13.7902,13.8155,13.8408,13.8661,13.8914,13.9168,13.9422,13.9676,13.9931,14.0186,14.0441,14.0697,14.0953,14.1209,14.1466,14.1724,14.1981,14.2239,14.2498,14.2757,14.3016,14.3276,14.3537,14.3798,14.4059,14.4321,14.4584,14.4848,14.5112,14.5376,14.5642,14.5908,14.6174,14.6442,14.671,14.6979,14.7248,14.7519,14.779,14.8062,14.8334,14.8608,14.8882,14.9157,14.9434,14.9711,14.9989,15.0267,15.0547,15.0828,15.1109,15.1392,15.1676,15.196,15.2246,15.2532,15.2819,15.3108,15.3397,15.3687,15.3979,15.4271,15.4564,15.4858,15.5154,15.545,15.5747,15.6046,15.6345,15.6646,15.6947,15.725,15.7553,15.7858,15.8164,15.847,15.8778,15.9087,15.9396,15.9707,16.0019,16.0332,16.0645,16.096,16.1276,16.1593,16.191,16.2229,16.2549,16.287,16.3191,16.3514,16.3837,16.4162,16.4488,16.4814,16.5142,16.547,16.58,16.6131,16.6462,16.6795,16.7129,16.7464,16.78,16.8137,16.8475,16.8814,16.9154,16.9496,16.9838,17.0182,17.0527,17.0873,17.122,17.1569,17.1918,17.2269,17.262,17.2973,17.3327,17.3683,17.4039,17.4397,17.4755,17.5115,17.5476,17.5839,17.6202,17.6567,17.6932,17.7299,17.7668,17.8037,17.8407,17.8779,17.9152,17.9526,17.9901,18.0277,18.0654,18.1033,18.1412,18.1792,18.2174,18.2556,18.294,18.3324","s":"0.09029,0.0903,0.0903,0.09031,0.09032,0.09033,0.09033,0.09034,0.09035,0.09036,0.09037,0.09037,0.09038,0.09039,0.0904,0.0904,0.09041,0.09042,0.09043,0.09044,0.09044,0.09045,0.09046,0.09047,0.09047,0.09048,0.09049,0.0905,0.0905,0.09051,0.09052,0.09053,0.09054,0.09054,0.09055,0.09056,0.09057,0.09057,0.09058,0.09059,0.0906,0.09061,0.09061,0.09062,0.09063,0.09064,0.09065,0.09065,0.09066,0.09067,0.09068,0.09069,0.09069,0.0907,0.09071,0.09072,0.09073,0.09074,0.09074,0.09075,0.09076,0.09077,0.09078,0.09079,0.0908,0.0908,0.09081,0.09082,0.09083,0.09084,0.09085,0.09086,0.09086,0.09087,0.09088,0.09089,0.0909,0.09091,0.09092,0.09093,0.09093,0.09094,0.09095,0.09096,0.09097,0.09098,0.09099,0.09099,0.091,0.09101,0.09102,0.09103,0.09104,0.09105,0.09105,0.09106,0.09107,0.09108,0.09109,0.09109,0.0911,0.09111,0.09112,0.09113,0.09113,0.09114,0.09115,0.09116,0.09116,0.09117,0.09118,0.09119,0.09119,0.0912,0.09121,0.09121,0.09122,0.09123,0.09123,0.09124,0.09125,0.09125,0.09126,0.09126,0.09127,0.09128,0.09128,0.09129,0.09129,0.0913,0.0913,0.09131,0.09131,0.09131,0.09132,0.09132,0.09133,0.09133,0.09133,0.09134,0.09134,0.09134,0.09135,0.09135,0.09135,0.09135,0.09136,0.09136,0.09136,0.09136,0.09136,0.09136,0.09137,0.09137,0.09137,0.09137,0.09137,0.09137,0.09137,0.09137,0.09137,0.09137,0.09136,0.09136,0.09136,0.09136,0.09136,0.09136,0.09135,0.09135,0.09135,0.09135,0.09134,0.09134,0.09134,0.09133,0.09133,0.09133,0.09132,0.09132,0.09131,0.09131,0.0913,0.0913,0.09129,0.09129,0.09128,0.09128,0.09127,0.09127,0.09126,0.09125,0.09125,0.09124,0.09123,0.09123,0.09122,0.09121,0.0912,0.0912,0.09119,0.09118,0.09117,0.09116,0.09116,0.09115,0.09114,0.09113,0.09112,0.09111,0.0911,0.09109,0.09109,0.09108,0.09107,0.09106,0.09105,0.09104,0.09103,0.09102,0.09101,0.091,0.09099,0.09098,0.09097,0.09096,0.09095,0.09094,0.09093,0.09091,0.0909,0.09089,0.09088,0.09087,0.09086,0.09085,0.09084,0.09083,0.09082,0.0908,0.09079,0.09078,0.09077,0.09076,0.09075,0.09074,0.09072,0.09071,0.0907,0.09069,0.09068,0.09067,0.09065,0.09064,0.09063,0.09062,0.09061,0.09059,0.09058,0.09057,0.09056,0.09055,0.09053,0.09052,0.09051,0.0905,0.09048,0.09047,0.09046,0.09045,0.09043,0.09042,0.09041,0.0904,0.09039,0.09037,0.09036,0.09035,0.09034,0.09032,0.09031,0.0903,0.09028,0.09027,0.09026,0.09025,0.09023,0.09022,0.09021,0.0902,0.09018,0.09017,0.09016,0.09014,0.09013,0.09012,0.09011,0.09009,0.09008,0.09007,0.09005,0.09004,0.09003,0.09001,0.09,0.08999,0.08997,0.08996,0.08995,0.08993,0.08992,0.08991,0.08989,0.08988,0.08987,0.08985,0.08984,0.08983,0.08981,0.0898,0.08979,0.08977,0.08976,0.08975,0.08973,0.08972,0.08971,0.08969,0.08968,0.08966,0.08965,0.08964,0.08963,0.08961,0.0896,0.08959,0.08957,0.08956,0.08955,0.08953,0.08952,0.08951,0.0895,0.08948,0.08947,0.08946,0.08945,0.08943,0.08942,0.08941,0.0894,0.08939,0.08937,0.08936,0.08935,0.08934,0.08933,0.08932,0.0893,0.08929,0.08928,0.08927,0.08926,0.08925,0.08924,0.08923,0.08922,0.08921,0.0892,0.08919,0.08918,0.08917,0.08916,0.08915,0.08915,0.08914,0.08913,0.08912,0.08911,0.0891,0.0891,0.08909,0.08908,0.08907,0.08907,0.08906,0.08905,0.08905,0.08904,0.08903,0.08903,0.08902,0.08902,0.08901,0.08901,0.089,0.089,0.08899,0.08899,0.08899,0.08898,0.08898,0.08897,0.08897,0.08897,0.08897,0.08896,0.08896,0.08896,0.08896,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08896,0.08896,0.08896,0.08896,0.08896,0.08897,0.08897,0.08897,0.08898,0.08898,0.08898,0.08899,0.08899,0.089,0.089,0.08901,0.08901,0.08902,0.08902,0.08903,0.08903,0.08904,0.08904,0.08905,0.08906,0.08906,0.08907,0.08908,0.08909,0.08909,0.0891,0.08911,0.08912,0.08912,0.08913,0.08914,0.08915,0.08916,0.08917,0.08918,0.08919,0.0892,0.08921,0.08922,0.08923,0.08924,0.08925,0.08926,0.08927,0.08928,0.0893,0.08931,0.08932,0.08933,0.08934,0.08936,0.08937,0.08938,0.0894,0.08941,0.08942,0.08944,0.08945,0.08947,0.08948,0.08949,0.08951,0.08952,0.08954,0.08955,0.08957,0.08959,0.0896,0.08962,0.08963,0.08965,0.08967,0.08968,0.0897,0.08972,0.08974,0.08975,0.08977,0.08979,0.08981,0.08983,0.08984,0.08986,0.08988,0.0899,0.08992,0.08994,0.08996,0.08998,0.09,0.09002,0.09004,0.09006,0.09008,0.0901,0.09012,0.09015,0.09017,0.09019,0.09021,0.09023,0.09026,0.09028,0.0903,0.09033,0.09035,0.09037,0.0904,0.09042,0.09044,0.09047,0.09049,0.09052,0.09054,0.09057,0.09059,0.09062,0.09064,0.09067,0.09069,0.09072,0.09075,0.09077,0.0908,0.09083,0.09085,0.09088,0.09091,0.09093,0.09096,0.09099,0.09102,0.09105,0.09107,0.0911,0.09113,0.09116,0.09119,0.09122,0.09125,0.09128,0.09131,0.09133,0.09136,0.09139,0.09142,0.09146,0.09149,0.09152,0.09155,0.09158,0.09161,0.09164,0.09167,0.0917,0.09173,0.09177,0.0918,0.09183,0.09186,0.0919,0.09193,0.09196,0.09199,0.09203,0.09206,0.09209,0.09213,0.09216,0.09219,0.09223,0.09226,0.09229,0.09233,0.09236,0.0924,0.09243,0.09247,0.0925,0.09254,0.09257,0.09261,0.09264,0.09268,0.09271,0.09275,0.09278,0.09282,0.09286,0.09289,0.09293,0.09296,0.093,0.09304,0.09307,0.09311,0.09315,0.09318,0.09322,0.09326,0.09329,0.09333,0.09337,0.09341,0.09344,0.09348,0.09352,0.09356,0.09359,0.09363,0.09367,0.09371,0.09375,0.09378,0.09382,0.09386,0.0939,0.09394,0.09397,0.09401"}},"wfh06":{"L":{"start":65.0,"step":0.1,"n":551,"l":"-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521,-0.3521","m":"7.4327,7.4563,7.4799,7.5034,7.5269,7.5504,7.5738,7.5973,7.6206,7.644,7.6673,7.6906,7.7138,7.737,7.7602,7.7834,7.8065,7.8296,7.8526,7.8757,7.8986,7.9216,7.9445,7.9674,7.9903,8.0132,8.036,8.0588,8.0816,8.1044,8.1272,8.15,8.1727,8.1955,8.2183,8.241,8.2638,8.2865,8.3092,8.332,8.3547,8.3774,8.4001,8.4227,8.4454,8.468,8.4906,8.5132,8.5358,8.5583,8.5808,8.6032,8.6257,8.648,8.6704,8.6927,8.715,8.7372,8.7594,8.7815,8.8036,8.8257,8.8477,8.8697,8.8916,8.9135,8.9353,8.9571,8.9788,9.0005,9.0221,9.0436,9.0651,9.0865,9.1079,9.1292,9.1504,9.1716,9.1927,9.2137,9.2347,9.2557,9.2766,9.2974,9.3182,9.339,9.3597,9.3803,9.401,9.4215,9.442,9.4625,9.4829,9.5032,9.5235,9.5438,9.5639,9.5841,9.6041,9.6241,9.644,9.6639,9.6836,9.7033,9.723,9.7425,9.762,9.7814,9.8007,9.82,9.8392,9.8583,9.8773,9.8963,9.9152,9.9341,9.9528,9.9716,9.9902,10.0088,10.0274,10.0459,10.0643,10.0827,10.1011,10.1194,10.1377,10.1559,10.1741,10.1923,10.2105,10.2286,10.2468,10.2649,10.2831,10.3012,10.3194,10.3376,10.3558,10.3741,10.3923,10.4107,10.4291,10.4475,10.466,10.4845,10.5031,10.5217,10.5405,10.5592,10.5781,10.597,10.6161,10.6352,10.6544,10.6737,10.6931,10.7126,10.7322,10.752,10.7718,10.7918,10.8119,10.8321,10.8524,10.8728,10.8934,10.9142,10.935,10.956,10.9772,10.9985,11.0199,11.0415,11.0632,11.0851,11.1071,11.1293,11.1516,11.174,11.1966,11.2193,11.2422,11.2651,11.2882,11.3114,11.3347,11.3581,11.3817,11.4053,11.429,11.4529,11.4768,11.5007,11.5248,11.549,11.5732,11.5975,11.6218,11.6462,11.6707,11.6952,11.7198,11.7444,11.769,11.7937,11.8184,11.8431,11.8678,11.8926,11.9173,11.9421,11.9668,11.9916,12.0163,12.0411,12.0658,12.0905,12.1152,12.1398,12.1645,12.1891,12.2136,12.2382,12.2627,12.2871,12.3116,12.336,12.3603,12.3846,12.4089,12.4332,12.4574,12.4815,12.5057,12.5298,12.5538,12.5778,12.6017,12.6257,12.6495,12.6734,12.6972,12.7209,12.7446,12.7683,12.792,12.8156,12.8392,12.8628,12.8864,12.9099,12.9334,12.9569,12.9804,13.0038,13.0273,13.0507,13.0742,13.0976,13.1209,13.1443,13.1677,13.191,13.2143,13.2376,13.2609,13.2842,13.3075,13.3308,13.3541,13.3773,13.4006,13.4239,13.4472,13.4705,13.4937,13.5171,13.5404,13.5637,13.587,13.6104,13.6338,13.6572,13.6806,13.7041,13.7275,13.751,13.7746,13.7981,13.8217,13.8454,13.8691,13.8928,13.9165,13.9403,13.9642,13.9881,14.012,14.036,14.06,14.0841,14.1083,14.1325,14.1567,14.1811,14.2055,14.2299,14.2544,14.279,14.3037,14.3284,14.3533,14.3782,14.4031,14.4282,14.4533,14.4785,14.5038,14.5292,14.5547,14.5802,14.6058,14.6316,14.6574,14.6832,14.7092,14.7353,14.7614,14.7877,14.814,14.8404,14.8669,14.8934,14.9201,14.9468,14.9736,15.0005,15.0275,15.0546,15.0818,15.109,15.1363,15.1637,15.1912,15.2187,15.2463,15.274,15.3018,15.3297,15.3576,15.3856,15.4137,15.4419,15.4701,15.4985,15.5268,15.5553,15.5838,15.6125,15.6412,15.6699,15.6987,15.7276,15.7566,15.7857,15.8148,15.844,15.8732,15.9026,15.932,15.9615,15.991,16.0206,16.0503,16.0801,16.1099,16.1398,16.1697,16.1997,16.2298,16.26,16.2902,16.3204,16.3508,16.3812,16.4117,16.4422,16.4728,16.5035,16.5342,16.565,16.5959,16.6268,16.6579,16.6889,16.7201,16.7513,16.7826,16.8139,16.8454,16.8769,16.9084,16.9401,16.9718,17.0036,17.0355,17.0674,17.0995,17.1316,17.1637,17.196,17.2283,17.2607,17.2931,17.3256,17.3582,17.3909,17.4237,17.4565,17.4894,17.5224,17.5554,17.5885,17.6217,17.655,17.6884,17.7218,17.7553,17.7889,17.8226,17.8564,17.8903,17.9242,17.9583,17.9924,18.0267,18.061,18.0954,18.1299,18.1645,18.1992,18.234,18.2689,18.3039,18.339,18.3742,18.4094,18.4448,18.4802,18.5158,18.5514,18.5871,18.6229,18.6588,18.6948,18.7308,18.767,18.8032,18.8395,18.8759,18.9123,18.9489,18.9855,19.0222,19.059,19.0958,19.1327,19.1697,19.2067,19.2439,19.281,19.3183,19.3556,19.393,19.4304,19.4679,19.5055,19.5431,19.5807,19.6185,19.6563,19.6941,19.7321,19.77,19.8081,19.8461,19.8843,19.9225,19.9607,19.999,20.0373,20.0757,20.1142,20.1527,20.1912,20.2298,20.2684,20.3071,20.3458,20.3846,20.4233,20.4622,20.501,20.54,20.5789,20.6179,20.6569,20.6959,20.735,20.7741,20.8132,20.8524,20.8916,20.9308,20.97,21.0093,21.0486,21.0879,21.1272,21.1666,21.2059,21.2453,21.2847,21.3242,21.3636,21.4031,21.4426,21.482,21.5215,21.5611,21.6006,21.6401,21.6797,21.7193,21.7588,21.7984,21.838,21.8776,21.9172,21.9568,21.9964,22.036,22.0757,22.1153,22.1549,22.1945,22.2341,22.2738,22.3134,22.353","s":"0.08217,0.08216,0.08216,0.08215,0.08214,0.08214,0.08214,0.08213,0.08213,0.08213,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08212,0.08213,0.08213,0.08213,0.08214,0.08214,0.08214,0.08215,0.08215,0.08216,0.08217,0.08217,0.08218,0.08219,0.08219,0.0822,0.08221,0.08222,0.08223,0.08224,0.08225,0.08226,0.08227,0.08228,0.08229,0.0823,0.08231,0.08232,0.08233,0.08235,0.08236,0.08237,0.08238,0.0824,0.08241,0.08242,0.08243,0.08245,0.08246,0.08248,0.08249,0.0825,0.08252,0.08253,0.08254,0.08256,0.08257,0.08259,0.0826,0.08262,0.08263,0.08264,0.08266,0.08267,0.08269,0.0827,0.08272,0.08273,0.08274,0.08276,0.08277,0.08278,0.0828,0.08281,0.08283,0.08284,0.08285,0.08287,0.08288,0.08289,0.0829,0.08292,0.08293,0.08294,0.08295,0.08297,0.08298,0.08299,0.083,0.08301,0.08302,0.08303,0.08305,0.08306,0.08307,0.08307,0.08308,0.08309,0.0831,0.08311,0.08312,0.08312,0.08313,0.08314,0.08314,0.08315,0.08315,0.08316,0.08316,0.08317,0.08317,0.08317,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08318,0.08317,0.08317,0.08317,0.08316,0.08316,0.08315,0.08315,0.08314,0.08313,0.08313,0.08312,0.08311,0.0831,0.08309,0.08308,0.08307,0.08305,0.08304,0.08303,0.08301,0.083,0.08298,0.08297,0.08295,0.08293,0.08291,0.0829,0.08288,0.08286,0.08284,0.08282,0.08279,0.08277,0.08275,0.08273,0.0827,0.08268,0.08265,0.08263,0.0826,0.08258,0.08255,0.08252,0.08249,0.08246,0.08244,0.08241,0.08238,0.08235,0.08231,0.08228,0.08225,0.08222,0.08219,0.08215,0.08212,0.08209,0.08205,0.08202,0.08198,0.08195,0.08191,0.08188,0.08184,0.08181,0.08177,0.08174,0.0817,0.08166,0.08163,0.08159,0.08156,0.08152,0.08148,0.08145,0.08141,0.08138,0.08134,0.08131,0.08128,0.08124,0.08121,0.08118,0.08114,0.08111,0.08108,0.08105,0.08102,0.08099,0.08096,0.08093,0.0809,0.08087,0.08084,0.08082,0.08079,0.08076,0.08074,0.08071,0.08069,0.08067,0.08064,0.08062,0.0806,0.08058,0.08056,0.08054,0.08052,0.0805,0.08048,0.08047,0.08045,0.08044,0.08042,0.08041,0.08039,0.08038,0.08037,0.08035,0.08034,0.08033,0.08032,0.08031,0.0803,0.0803,0.08029,0.08028,0.08027,0.08027,0.08026,0.08026,0.08025,0.08025,0.08025,0.08025,0.08025,0.08024,0.08024,0.08024,0.08025,0.08025,0.08025,0.08025,0.08026,0.08026,0.08027,0.08027,0.08028,0.08028,0.08029,0.0803,0.08031,0.08032,0.08033,0.08034,0.08035,0.08036,0.08037,0.08038,0.0804,0.08041,0.08043,0.08044,0.08046,0.08047,0.08049,0.08051,0.08052,0.08054,0.08056,0.08058,0.0806,0.08062,0.08064,0.08067,0.08069,0.08071,0.08073,0.08076,0.08078,0.08081,0.08083,0.08086,0.08089,0.08092,0.08094,0.08097,0.081,0.08103,0.08106,0.08109,0.08112,0.08116,0.08119,0.08122,0.08125,0.08129,0.08132,0.08136,0.08139,0.08143,0.08146,0.0815,0.08154,0.08157,0.08161,0.08165,0.08169,0.08173,0.08177,0.08181,0.08185,0.08189,0.08194,0.08198,0.08202,0.08206,0.08211,0.08215,0.0822,0.08224,0.08229,0.08233,0.08238,0.08243,0.08247,0.08252,0.08257,0.08262,0.08267,0.08272,0.08277,0.08281,0.08287,0.08292,0.08297,0.08302,0.08307,0.08312,0.08317,0.08322,0.08328,0.08333,0.08338,0.08343,0.08349,0.08354,0.08359,0.08365,0.0837,0.08376,0.08381,0.08386,0.08392,0.08397,0.08403,0.08408,0.08414,0.08419,0.08425,0.08431,0.08436,0.08442,0.08447,0.08453,0.08458,0.08464,0.0847,0.08475,0.08481,0.08487,0.08493,0.08498,0.08504,0.0851,0.08516,0.08521,0.08527,0.08533,0.08539,0.08545,0.08551,0.08557,0.08562,0.08568,0.08574,0.0858,0.08586,0.08592,0.08599,0.08605,0.08611,0.08617,0.08623,0.08629,0.08635,0.08641,0.08648,0.08654,0.0866,0.08666,0.08673,0.08679,0.08685,0.08691,0.08698,0.08704,0.0871,0.08717,0.08723,0.0873,0.08736,0.08742,0.08749,0.08755,0.08762,0.08768,0.08774,0.08781,0.08787,0.08794,0.088,0.08806,0.08813,0.08819,0.08826,0.08832,0.08838,0.08845,0.08851,0.08858,0.08864,0.08871,0.08877,0.08883,0.0889,0.08896,0.08903,0.08909,0.08915,0.08922,0.08928,0.08934,0.08941,0.08947,0.08953,0.0896,0.08966,0.08972,0.08979,0.08985,0.08991,0.08997,0.09004,0.0901,0.09016,0.09022,0.09029,0.09035,0.09041,0.09047,0.09054,0.0906,0.09066,0.09072,0.09079,0.09085,0.09091,0.09097,0.09103,0.0911,0.09116,0.09122,0.09128,0.09134,0.0914,0.09147,0.09153,0.09159,0.09165,0.09171,0.09177,0.09183,0.0919,0.09196,0.09202,0.09208,0.09214,0.0922,0.09227,0.09233,0.09239,0.09245,0.09251,0.09257,0.09263,0.0927,0.09276,0.09282,0.09288,0.09294,0.093,0.09307,0.09313,0.09319,0.09325,0.09331,0.09338,0.09344,0.0935,0.09356,0.09362,0.09368,0.09375,0.09381,0.09387,0.09393,0.09399,0.09406,0.09412,0.09418,0.09424"},"P":{"start":65.0,"step":0.1,"n":551,"l":"-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833,-0.3833","m":"7.2402,7.2627,7.2852,7.3076,7.33,7.3523,7.3745,7.3967,7.4189,7.441,7.463,7.485,7.5069,7.5288,7.5507,7.5724,7.5942,7.6158,7.6375,7.659,7.6806,7.702,7.7234,7.7448,7.7661,7.7874,7.8086,7.8298,7.8509,7.872,7.893,7.914,7.935,7.9559,7.9768,7.9976,8.0184,8.0392,8.0599,8.0806,8.1012,8.1218,8.1424,8.163,8.1835,8.2039,8.2244,8.2448,8.2651,8.2855,8.3058,8.3261,8.3464,8.3666,8.3869,8.4071,8.4273,8.4474,8.4676,8.4877,8.5078,8.5278,8.5479,8.5679,8.5879,8.6078,8.6277,8.6476,8.6674,8.6872,8.707,8.7267,8.7464,8.7661,8.7857,8.8053,8.8248,8.8443,8.8638,8.8831,8.9025,8.9217,8.941,8.9601,8.9792,8.9983,9.0173,9.0363,9.0552,9.074,9.0928,9.1116,9.1303,9.149,9.1676,9.1862,9.2048,9.2233,9.2418,9.2602,9.2786,9.297,9.3154,9.3337,9.352,9.3703,9.3886,9.4069,9.4252,9.4435,9.4617,9.48,9.4983,9.5166,9.535,9.5533,9.5717,9.5901,9.6086,9.6271,9.6456,9.6642,9.6828,9.7015,9.7202,9.739,9.7578,9.7767,9.7957,9.8147,9.8338,9.853,9.8722,9.8915,9.9109,9.9303,9.9499,9.9695,9.9892,10.009,10.0289,10.0489,10.069,10.0891,10.1094,10.1298,10.1503,10.1709,10.1916,10.2123,10.2332,10.2542,10.2753,10.2965,10.3178,10.3393,10.3608,10.3824,10.4041,10.4258,10.4477,10.4697,10.4918,10.514,10.5363,10.5586,10.5811,10.6037,10.6263,10.6491,10.6719,10.6948,10.7178,10.741,10.7641,10.7874,10.8108,10.8343,10.8578,10.8814,10.9051,10.9289,10.9527,10.9767,11.0007,11.0248,11.0489,11.0731,11.0974,11.1218,11.1462,11.1707,11.1952,11.2198,11.2444,11.2691,11.2939,11.3187,11.3435,11.3684,11.3934,11.4183,11.4434,11.4684,11.4935,11.5186,11.5437,11.5689,11.594,11.6192,11.6444,11.6696,11.6948,11.7201,11.7453,11.7705,11.7957,11.8209,11.8461,11.8713,11.8965,11.9217,11.9468,11.972,11.9971,12.0223,12.0474,12.0725,12.0976,12.1227,12.1478,12.1728,12.1978,12.2229,12.2479,12.2729,12.2978,12.3228,12.3477,12.3727,12.3976,12.4225,12.4474,12.4723,12.4971,12.522,12.5468,12.5717,12.5965,12.6213,12.6461,12.6709,12.6957,12.7205,12.7453,12.77,12.7948,12.8196,12.8443,12.8691,12.8939,12.9186,12.9434,12.9681,12.9929,13.0177,13.0424,13.0672,13.092,13.1167,13.1415,13.1663,13.1911,13.2158,13.2406,13.2654,13.2902,13.3151,13.3399,13.3647,13.3896,13.4145,13.4394,13.4643,13.4892,13.5142,13.5391,13.5641,13.5892,13.6142,13.6393,13.6644,13.6895,13.7146,13.7398,13.765,13.7902,13.8155,13.8408,13.8661,13.8914,13.9168,13.9422,13.9676,13.9931,14.0186,14.0441,14.0697,14.0953,14.1209,14.1466,14.1724,14.1981,14.2239,14.2498,14.2757,14.3016,14.3276,14.3537,14.3798,14.4059,14.4321,14.4584,14.4848,14.5112,14.5376,14.5642,14.5908,14.6174,14.6442,14.671,14.6979,14.7248,14.7519,14.779,14.8062,14.8334,14.8608,14.8882,14.9157,14.9434,14.9711,14.9989,15.0267,15.0547,15.0828,15.1109,15.1392,15.1676,15.196,15.2246,15.2532,15.2819,15.3108,15.3397,15.3687,15.3979,15.4271,15.4564,15.4858,15.5154,15.545,15.5747,15.6046,15.6345,15.6646,15.6947,15.725,15.7553,15.7858,15.8164,15.847,15.8778,15.9087,15.9396,15.9707,16.0019,16.0332,16.0645,16.096,16.1276,16.1593,16.191,16.2229,16.2549,16.287,16.3191,16.3514,16.3837,16.4162,16.4488,16.4814,16.5142,16.547,16.58,16.6131,16.6462,16.6795,16.7129,16.7464,16.78,16.8137,16.8475,16.8814,16.9154,16.9496,16.9838,17.0182,17.0527,17.0873,17.122,17.1569,17.1918,17.2269,17.262,17.2973,17.3327,17.3683,17.4039,17.4397,17.4755,17.5115,17.5476,17.5839,17.6202,17.6567,17.6932,17.7299,17.7668,17.8037,17.8407,17.8779,17.9152,17.9526,17.9901,18.0277,18.0654,18.1033,18.1412,18.1792,18.2174,18.2556,18.294,18.3324,18.371,18.4096,18.4484,18.4872,18.5262,18.5652,18.6043,18.6436,18.6829,18.7223,18.7618,18.8015,18.8412,18.8809,18.9208,18.9608,19.0009,19.041,19.0812,19.1215,19.1619,19.2024,19.243,19.2836,19.3243,19.3651,19.406,19.447,19.488,19.5291,19.5703,19.6116,19.6529,19.6943,19.7358,19.7774,19.819,19.8607,19.9024,19.9442,19.9861,20.028,20.07,20.112,20.1541,20.1963,20.2385,20.2807,20.323,20.3653,20.4077,20.4502,20.4926,20.5351,20.5777,20.6203,20.6629,20.7056,20.7483,20.791,20.8338,20.8766,20.9194,20.9622,21.0051,21.048,21.0909,21.1339,21.1769,21.2199,21.2629,21.3059,21.3489,21.392,21.4351,21.4782,21.5213,21.5644,21.6075,21.6507,21.6938,21.737,21.7802,21.8233,21.8665,21.9097,21.9529,21.9961,22.0393,22.0825,22.1258,22.169,22.2122,22.2554,22.2986,22.3419,22.3851,22.4283,22.4715,22.5148,22.558,22.6012,22.6444,22.6877,22.7309,22.7741,22.8173","s":"0.09113,0.09112,0.09111,0.0911,0.09109,0.09109,0.09108,0.09107,0.09106,0.09105,0.09104,0.09103,0.09102,0.09101,0.091,0.09099,0.09098,0.09097,0.09096,0.09095,0.09094,0.09093,0.09091,0.0909,0.09089,0.09088,0.09087,0.09086,0.09085,0.09084,0.09083,0.09082,0.0908,0.09079,0.09078,0.09077,0.09076,0.09075,0.09074,0.09072,0.09071,0.0907,0.09069,0.09068,0.09067,0.09065,0.09064,0.09063,0.09062,0.09061,0.09059,0.09058,0.09057,0.09056,0.09055,0.09053,0.09052,0.09051,0.0905,0.09048,0.09047,0.09046,0.09045,0.09043,0.09042,0.09041,0.0904,0.09039,0.09037,0.09036,0.09035,0.09034,0.09032,0.09031,0.0903,0.09028,0.09027,0.09026,0.09025,0.09023,0.09022,0.09021,0.0902,0.09018,0.09017,0.09016,0.09014,0.09013,0.09012,0.09011,0.09009,0.09008,0.09007,0.09005,0.09004,0.09003,0.09001,0.09,0.08999,0.08997,0.08996,0.08995,0.08993,0.08992,0.08991,0.08989,0.08988,0.08987,0.08985,0.08984,0.08983,0.08981,0.0898,0.08979,0.08977,0.08976,0.08975,0.08973,0.08972,0.08971,0.08969,0.08968,0.08966,0.08965,0.08964,0.08963,0.08961,0.0896,0.08959,0.08957,0.08956,0.08955,0.08953,0.08952,0.08951,0.0895,0.08948,0.08947,0.08946,0.08945,0.08943,0.08942,0.08941,0.0894,0.08939,0.08937,0.08936,0.08935,0.08934,0.08933,0.08932,0.0893,0.08929,0.08928,0.08927,0.08926,0.08925,0.08924,0.08923,0.08922,0.08921,0.0892,0.08919,0.08918,0.08917,0.08916,0.08915,0.08915,0.08914,0.08913,0.08912,0.08911,0.0891,0.0891,0.08909,0.08908,0.08907,0.08907,0.08906,0.08905,0.08905,0.08904,0.08903,0.08903,0.08902,0.08902,0.08901,0.08901,0.089,0.089,0.08899,0.08899,0.08899,0.08898,0.08898,0.08897,0.08897,0.08897,0.08897,0.08896,0.08896,0.08896,0.08896,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08895,0.08896,0.08896,0.08896,0.08896,0.08896,0.08897,0.08897,0.08897,0.08898,0.08898,0.08898,0.08899,0.08899,0.089,0.089,0.08901,0.08901,0.08902,0.08902,0.08903,0.08903,0.08904,0.08904,0.08905,0.08906,0.08906,0.08907,0.08908,0.08909,0.08909,0.0891,0.08911,0.08912,0.08912,0.08913,0.08914,0.08915,0.08916,0.08917,0.08918,0.08919,0.0892,0.08921,0.08922,0.08923,0.08924,0.08925,0.08926,0.08927,0.08928,0.0893,0.08931,0.08932,0.08933,0.08934,0.08936,0.08937,0.08938,0.0894,0.08941,0.08942,0.08944,0.08945,0.08947,0.08948,0.08949,0.08951,0.08952,0.08954,0.08955,0.08957,0.08959,0.0896,0.08962,0.08963,0.08965,0.08967,0.08968,0.0897,0.08972,0.08974,0.08975,0.08977,0.08979,0.08981,0.08983,0.08984,0.08986,0.08988,0.0899,0.08992,0.08994,0.08996,0.08998,0.09,0.09002,0.09004,0.09006,0.09008,0.0901,0.09012,0.09015,0.09017,0.09019,0.09021,0.09023,0.09026,0.09028,0.0903,0.09033,0.09035,0.09037,0.0904,0.09042,0.09044,0.09047,0.09049,0.09052,0.09054,0.09057,0.09059,0.09062,0.09064,0.09067,0.09069,0.09072,0.09075,0.09077,0.0908,0.09083,0.09085,0.09088,0.09091,0.09093,0.09096,0.09099,0.09102,0.09105,0.09107,0.0911,0.09113,0.09116,0.09119,0.09122,0.09125,0.09128,0.09131,0.09133,0.09136,0.09139,0.09142,0.09146,0.09149,0.09152,0.09155,0.09158,0.09161,0.09164,0.09167,0.0917,0.09173,0.09177,0.0918,0.09183,0.09186,0.0919,0.09193,0.09196,0.09199,0.09203,0.09206,0.09209,0.09213,0.09216,0.09219,0.09223,0.09226,0.09229,0.09233,0.09236,0.0924,0.09243,0.09247,0.0925,0.09254,0.09257,0.09261,0.09264,0.09268,0.09271,0.09275,0.09278,0.09282,0.09286,0.09289,0.09293,0.09296,0.093,0.09304,0.09307,0.09311,0.09315,0.09318,0.09322,0.09326,0.09329,0.09333,0.09337,0.09341,0.09344,0.09348,0.09352,0.09356,0.09359,0.09363,0.09367,0.09371,0.09375,0.09378,0.09382,0.09386,0.0939,0.09394,0.09397,0.09401,0.09405,0.09409,0.09413,0.09417,0.09421,0.09424,0.09428,0.09432,0.09436,0.0944,0.09444,0.09448,0.09452,0.09456,0.0946,0.09464,0.09467,0.09471,0.09475,0.09479,0.09483,0.09487,0.09491,0.09495,0.09499,0.09503,0.09507,0.09511,0.09515,0.09519,0.09523,0.09527,0.09531,0.09534,0.09538,0.09542,0.09546,0.0955,0.09554,0.09558,0.09562,0.09566,0.0957,0.09574,0.09578,0.09582,0.09586,0.0959,0.09594,0.09598,0.09602,0.09606,0.0961,0.09614,0.09618,0.09622,0.09626,0.0963,0.09634,0.09638,0.09642,0.09646,0.0965,0.09654,0.09658,0.09662,0.09666,0.0967,0.09674,0.09678,0.09682,0.09686,0.09691,0.09695,0.09699,0.09703,0.09707,0.09711,0.09715,0.09719,0.09723,0.09727,0.09731,0.09735,0.09739,0.09743,0.09747,0.09751,0.09755,0.09759,0.09763,0.09767,0.09771,0.09775,0.0978,0.09784,0.09788,0.09792,0.09796,0.098,0.09804,0.09808,0.09812,0.09816,0.0982,0.09824,0.09828"}},"wfa07":{"L":{"start":60.0,"step":1.0,"n":62,"l":"-0.1922,-0.2026,-0.213,-0.2234,-0.2338,-0.2443,-0.2548,-0.2653,-0.2758,-0.2864,-0.2969,-0.3075,-0.318,-0.3285,-0.339,-0.3494,-0.3598,-0.3701,-0.3804,-0.3906,-0.4007,-0.4107,-0.4207,-0.4305,-0.4402,-0.4499,-0.4594,-0.4688,-0.4781,-0.4873,-0.4964,-0.5053,-0.5142,-0.5229,-0.5315,-0.5399,-0.5482,-0.5564,-0.5644,-0.5722,-0.5799,-0.5873,-0.5946,-0.6017,-0.6085,-0.6152,-0.6216,-0.6278,-0.6337,-0.6393,-0.6446,-0.6496,-0.6543,-0.6585,-0.6624,-0.6659,-0.6689,-0.6714,-0.6735,-0.6752,-0.6764,-0.6764","m":"18.3328,18.5057,18.6802,18.8563,19.034,19.2132,19.394,19.5765,19.7607,19.9468,20.1344,20.3235,20.5137,20.7052,20.8979,21.0918,21.287,21.4833,21.681,21.8799,22.08,22.2813,22.4837,22.6872,22.8915,23.0968,23.3029,23.5101,23.7182,23.9272,24.1371,24.3479,24.5595,24.7722,24.9858,25.2005,25.4163,25.6332,25.8513,26.0706,26.2911,26.5128,26.7358,26.9602,27.1861,27.4137,27.6432,27.875,28.1092,28.3459,28.5854,28.8277,29.0731,29.3217,29.5736,29.8289,30.0877,30.3501,30.616,30.8854,31.1586,31.1586","s":"0.12947,0.12988,0.13028,0.13067,0.13105,0.13142,0.13178,0.13213,0.13246,0.13279,0.13311,0.13342,0.13372,0.13402,0.13432,0.13462,0.13493,0.13523,0.13554,0.13586,0.13618,0.13652,0.13686,0.13722,0.13759,0.13797,0.13838,0.1388,0.13923,0.13969,0.14016,0.14065,0.14117,0.1417,0.14226,0.14284,0.14344,0.14407,0.14472,0.14539,0.14608,0.14679,0.14752,0.14828,0.14905,0.14984,0.15066,0.15149,0.15233,0.15319,0.15406,0.15493,0.15581,0.1567,0.1576,0.1585,0.1594,0.16031,0.16122,0.16213,0.16305,0.16305"},"P":{"start":60.0,"step":1.0,"n":62,"l":"-0.465,-0.4681,-0.4711,-0.4742,-0.4773,-0.4803,-0.4834,-0.4864,-0.4894,-0.4924,-0.4954,-0.4984,-0.5013,-0.5043,-0.5072,-0.51,-0.5129,-0.5157,-0.5185,-0.5213,-0.524,-0.5268,-0.5294,-0.5321,-0.5347,-0.5372,-0.5398,-0.5423,-0.5447,-0.5471,-0.5495,-0.5518,-0.5541,-0.5563,-0.5585,-0.5606,-0.5627,-0.5647,-0.5667,-0.5686,-0.5704,-0.5722,-0.574,-0.5757,-0.5773,-0.5789,-0.5804,-0.5819,-0.5833,-0.5847,-0.5859,-0.5872,-0.5883,-0.5895,-0.5905,-0.5915,-0.5925,-0.5934,-0.5942,-0.595,-0.5958,-0.5958","m":"18.0823,18.2579,18.4329,18.6073,18.7811,18.9545,19.1276,19.3004,19.473,19.6455,19.818,19.9908,20.1639,20.3377,20.5124,20.6885,20.8661,21.0457,21.2274,21.4113,21.5979,21.7872,21.9795,22.1751,22.374,22.5762,22.7816,22.9904,23.2025,23.418,23.6369,23.8593,24.0853,24.3149,24.5482,24.7853,25.0262,25.271,25.5197,25.7721,26.0284,26.2883,26.5519,26.819,27.0896,27.3635,27.6406,27.9208,28.204,28.4901,28.7791,29.0711,29.3663,29.6646,29.9663,30.2715,30.5805,30.8934,31.2105,31.5319,31.8578,31.8578","s":"0.1424,0.14295,0.1435,0.14404,0.14459,0.14514,0.14569,0.14624,0.14679,0.14735,0.1479,0.14845,0.149,0.14955,0.1501,0.15065,0.1512,0.15175,0.1523,0.15284,0.15339,0.15393,0.15448,0.15502,0.15556,0.1561,0.15663,0.15717,0.1577,0.15823,0.15876,0.15928,0.1598,0.16032,0.16084,0.16135,0.16186,0.16237,0.16287,0.16337,0.16386,0.16435,0.16483,0.16532,0.16579,0.16626,0.16673,0.16719,0.16764,0.16809,0.16854,0.16897,0.16941,0.16983,0.17025,0.17066,0.17107,0.17146,0.17186,0.17224,0.17262,0.17262"}},"hfa07":{"L":{"start":60.0,"step":1.0,"n":170,"l":"1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1","m":"109.727,110.265,110.801,111.334,111.864,112.389,112.911,113.428,113.941,114.45,114.955,115.455,115.951,116.443,116.933,117.42,117.905,118.388,118.87,119.351,119.83,120.308,120.785,121.26,121.734,122.205,122.675,123.143,123.609,124.074,124.536,124.996,125.454,125.91,126.364,126.816,127.265,127.713,128.159,128.603,129.047,129.489,129.93,130.37,130.81,131.25,131.688,132.127,132.565,133.003,133.44,133.877,134.313,134.748,135.183,135.617,136.05,136.483,136.915,137.347,137.78,138.212,138.645,139.08,139.516,139.954,140.395,140.839,141.286,141.737,142.192,142.65,143.113,143.579,144.051,144.528,145.009,145.496,145.989,146.488,146.993,147.504,148.022,148.548,149.081,149.621,150.169,150.726,151.29,151.862,152.442,153.03,153.623,154.222,154.826,155.433,156.043,156.654,157.266,157.877,158.487,159.094,159.696,160.294,160.886,161.472,162.05,162.621,163.182,163.732,164.272,164.799,165.315,165.816,166.305,166.78,167.242,167.69,168.125,168.548,168.958,169.355,169.739,170.11,170.468,170.814,171.147,171.468,171.777,172.075,172.361,172.635,172.897,173.147,173.386,173.613,173.828,174.032,174.225,174.407,174.578,174.739,174.89,175.03,175.161,175.282,175.395,175.5,175.596,175.685,175.767,175.843,175.913,175.978,176.038,176.094,176.145,176.192,176.237,176.278,176.316,176.352,176.385,176.416,176.445,176.472,176.498,176.521,176.543,176.543","s":"0.04156,0.04164,0.04172,0.0418,0.04187,0.04195,0.04203,0.04211,0.04218,0.04226,0.04234,0.04241,0.04249,0.04257,0.04264,0.04272,0.0428,0.04287,0.04295,0.04303,0.04311,0.04318,0.04326,0.04334,0.04342,0.0435,0.04358,0.04366,0.04374,0.04382,0.0439,0.04398,0.04406,0.04414,0.04422,0.0443,0.04438,0.04446,0.04454,0.04462,0.0447,0.04478,0.04487,0.04495,0.04503,0.04511,0.04519,0.04527,0.04535,0.04543,0.04551,0.04559,0.04566,0.04574,0.04582,0.04589,0.04597,0.04604,0.04612,0.04619,0.04626,0.04633,0.0464,0.04647,0.04654,0.04661,0.04667,0.04674,0.0468,0.04686,0.04692,0.04698,0.04703,0.04709,0.04714,0.04719,0.04723,0.04728,0.04732,0.04736,0.0474,0.04744,0.04747,0.0475,0.04753,0.04755,0.04758,0.04759,0.04761,0.04762,0.04763,0.04763,0.04764,0.04763,0.04763,0.04762,0.0476,0.04758,0.04756,0.04754,0.04751,0.04747,0.04744,0.0474,0.04735,0.0473,0.04725,0.0472,0.04714,0.04707,0.04701,0.04694,0.04687,0.04679,0.04671,0.04663,0.04655,0.04646,0.04637,0.04628,0.04619,0.04609,0.04599,0.04589,0.04579,0.04569,0.04559,0.04548,0.04538,0.04527,0.04516,0.04506,0.04495,0.04484,0.04473,0.04462,0.04451,0.0444,0.04429,0.04418,0.04407,0.04396,0.04385,0.04375,0.04364,0.04353,0.04343,0.04332,0.04322,0.04311,0.04301,0.04291,0.04281,0.04271,0.04261,0.04251,0.04241,0.04232,0.04222,0.04213,0.04204,0.04195,0.04185,0.04177,0.04168,0.04159,0.0415,0.04142,0.04134,0.04134"},"P":{"start":60.0,"step":1.0,"n":170,"l":"1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1","m":"109.073,109.602,110.126,110.645,111.16,111.67,112.175,112.677,113.174,113.667,114.156,114.642,115.124,115.604,116.081,116.557,117.031,117.504,117.977,118.449,118.921,119.393,119.865,120.337,120.811,121.284,121.759,122.234,122.71,123.187,123.665,124.144,124.623,125.105,125.587,126.071,126.556,127.042,127.53,128.02,128.511,129.004,129.498,129.993,130.49,130.989,131.489,131.991,132.494,132.999,133.505,134.012,134.52,135.03,135.541,136.053,136.567,137.082,137.599,138.117,138.636,139.157,139.68,140.205,140.731,141.259,141.789,142.321,142.853,143.387,143.922,144.458,144.993,145.528,146.062,146.595,147.126,147.655,148.18,148.702,149.22,149.732,150.239,150.739,151.233,151.718,152.195,152.663,153.121,153.568,154.004,154.429,154.842,155.244,155.633,156.01,156.375,156.727,157.067,157.394,157.708,158.01,158.3,158.577,158.843,159.096,159.338,159.569,159.789,159.998,160.197,160.386,160.564,160.733,160.893,161.043,161.185,161.318,161.442,161.56,161.669,161.772,161.867,161.956,162.039,162.116,162.188,162.254,162.315,162.372,162.424,162.472,162.516,162.556,162.593,162.628,162.659,162.689,162.716,162.743,162.767,162.79,162.813,162.834,162.855,162.874,162.893,162.912,162.93,162.948,162.965,162.982,162.998,163.014,163.03,163.045,163.06,163.073,163.086,163.098,163.109,163.119,163.128,163.136,163.142,163.147,163.151,163.153,163.155,163.155","s":"0.04346,0.04355,0.04364,0.04373,0.04382,0.0439,0.04399,0.04407,0.04415,0.04423,0.04431,0.04439,0.04447,0.04454,0.04461,0.04469,0.04475,0.04482,0.04489,0.04495,0.04502,0.04508,0.04514,0.0452,0.04525,0.04531,0.04536,0.04542,0.04547,0.04551,0.04556,0.04561,0.04565,0.04569,0.04573,0.04577,0.04581,0.04585,0.04588,0.04591,0.04594,0.04597,0.046,0.04602,0.04604,0.04607,0.04608,0.0461,0.04612,0.04613,0.04614,0.04615,0.04616,0.04616,0.04617,0.04617,0.04616,0.04616,0.04616,0.04615,0.04614,0.04612,0.04611,0.04609,0.04607,0.04605,0.04603,0.046,0.04597,0.04594,0.04591,0.04588,0.04584,0.0458,0.04576,0.04571,0.04567,0.04562,0.04557,0.04552,0.04546,0.04541,0.04535,0.04529,0.04523,0.04516,0.0451,0.04503,0.04497,0.0449,0.04483,0.04476,0.04468,0.04461,0.04454,0.04446,0.04439,0.04431,0.04423,0.04415,0.04408,0.044,0.04392,0.04384,0.04376,0.04369,0.04361,0.04353,0.04345,0.04337,0.0433,0.04322,0.04314,0.04307,0.04299,0.04292,0.04284,0.04277,0.0427,0.04263,0.04255,0.04248,0.04241,0.04235,0.04228,0.04221,0.04214,0.04208,0.04201,0.04195,0.04189,0.04182,0.04176,0.0417,0.04164,0.04158,0.04152,0.04147,0.04141,0.04136,0.0413,0.04125,0.04119,0.04114,0.04109,0.04104,0.04099,0.04094,0.04089,0.04084,0.0408,0.04075,0.04071,0.04066,0.04062,0.04058,0.04053,0.04049,0.04045,0.04041,0.04037,0.04034,0.0403,0.04026,0.04023,0.04019,0.04016,0.04012,0.04009,0.04009"}},"bfa07":{"L":{"start":60.0,"step":1.0,"n":170,"l":"-0.7151,-0.7387,-0.7621,-0.7856,-0.8089,-0.8322,-0.8554,-0.8785,-0.9015,-0.9243,-0.9471,-0.9697,-0.9921,-1.0144,-1.0365,-1.0584,-1.0801,-1.1017,-1.123,-1.1441,-1.1649,-1.1856,-1.206,-1.2261,-1.246,-1.2656,-1.2849,-1.304,-1.3228,-1.3414,-1.3596,-1.3776,-1.3953,-1.4126,-1.4297,-1.4464,-1.4629,-1.479,-1.4947,-1.5101,-1.5252,-1.5399,-1.5542,-1.5681,-1.5817,-1.5948,-1.6076,-1.6199,-1.6318,-1.6433,-1.6544,-1.6651,-1.6753,-1.6851,-1.6944,-1.7032,-1.7116,-1.7196,-1.7271,-1.7341,-1.7407,-1.7468,-1.7525,-1.7578,-1.7626,-1.767,-1.771,-1.7745,-1.7777,-1.7804,-1.7828,-1.7847,-1.7862,-1.7873,-1.7881,-1.7884,-1.7884,-1.788,-1.7873,-1.7861,-1.7846,-1.7828,-1.7806,-1.778,-1.7751,-1.7719,-1.7684,-1.7645,-1.7604,-1.7559,-1.7511,-1.7461,-1.7408,-1.7352,-1.7293,-1.7232,-1.7168,-1.7102,-1.7033,-1.6962,-1.6888,-1.6811,-1.6732,-1.6651,-1.6568,-1.6482,-1.6394,-1.6304,-1.6211,-1.6116,-1.602,-1.5921,-1.5821,-1.5719,-1.5615,-1.551,-1.5403,-1.5294,-1.5185,-1.5074,-1.4961,-1.4848,-1.4733,-1.4617,-1.45,-1.4382,-1.4263,-1.4143,-1.4022,-1.39,-1.3777,-1.3653,-1.3529,-1.3403,-1.3277,-1.3149,-1.3021,-1.2892,-1.2762,-1.2631,-1.2499,-1.2366,-1.2233,-1.2098,-1.1962,-1.1826,-1.1688,-1.155,-1.141,-1.127,-1.1129,-1.0986,-1.0843,-1.0699,-1.0553,-1.0407,-1.026,-1.0112,-0.9962,-0.9812,-0.9661,-0.9509,-0.9356,-0.9202,-0.9048,-0.8892,-0.8735,-0.8578,-0.8419,-0.8419","m":"15.2679,15.2641,15.2616,15.2604,15.2605,15.2619,15.2645,15.2684,15.2737,15.2801,15.2877,15.2965,15.3062,15.3169,15.3285,15.3408,15.354,15.3679,15.3825,15.3978,15.4137,15.4302,15.4473,15.465,15.4832,15.5019,15.521,15.5407,15.5608,15.5814,15.6023,15.6237,15.6455,15.6677,15.6903,15.7133,15.7368,15.7606,15.7848,15.8094,15.8344,15.8597,15.8855,15.9116,15.9381,15.9651,15.9925,16.0205,16.049,16.0781,16.1078,16.1381,16.1692,16.2009,16.2333,16.2665,16.3004,16.3351,16.3704,16.4065,16.4433,16.4807,16.5189,16.5578,16.5974,16.6376,16.6786,16.7203,16.7628,16.8059,16.8497,16.8941,16.9392,16.985,17.0314,17.0784,17.1262,17.1746,17.2236,17.2734,17.324,17.3752,17.4272,17.4799,17.5334,17.5877,17.6427,17.6985,17.7551,17.8124,17.8704,17.9292,17.9887,18.0488,18.1096,18.171,18.233,18.2955,18.3586,18.4221,18.486,18.5502,18.6148,18.6795,18.7445,18.8095,18.8746,18.9398,19.005,19.0701,19.1351,19.2,19.2648,19.3294,19.3937,19.4578,19.5217,19.5853,19.6486,19.7117,19.7744,19.8367,19.8987,19.9603,20.0215,20.0823,20.1427,20.2026,20.2621,20.3211,20.3796,20.4376,20.4951,20.5521,20.6085,20.6644,20.7197,20.7745,20.8287,20.8824,20.9355,20.9881,21.04,21.0914,21.1423,21.1925,21.2423,21.2914,21.34,21.388,21.4354,21.4822,21.5285,21.5742,21.6193,21.6638,21.7077,21.751,21.7937,21.8358,21.8773,21.9182,21.9585,21.9982,22.0374,22.076,22.114,22.1514,22.1883,22.1883","s":"0.08366,0.0839,0.08414,0.08439,0.08464,0.0849,0.08516,0.08543,0.0857,0.08597,0.08625,0.08653,0.08682,0.08711,0.08741,0.08771,0.08802,0.08833,0.08865,0.08898,0.08931,0.08964,0.08998,0.09033,0.09068,0.09103,0.09139,0.09176,0.09213,0.09251,0.09289,0.09327,0.09366,0.09406,0.09445,0.09486,0.09526,0.09567,0.09609,0.09651,0.09693,0.09735,0.09778,0.09821,0.09864,0.09907,0.09951,0.09994,0.10038,0.10082,0.10126,0.1017,0.10214,0.10259,0.10303,0.10347,0.10391,0.10435,0.10478,0.10522,0.10566,0.10609,0.10652,0.10695,0.10738,0.1078,0.10823,0.10865,0.10906,0.10948,0.10989,0.1103,0.1107,0.1111,0.1115,0.11189,0.11228,0.11266,0.11304,0.11342,0.11379,0.11415,0.11451,0.11487,0.11522,0.11556,0.1159,0.11623,0.11656,0.11688,0.1172,0.11751,0.11781,0.11811,0.11841,0.11869,0.11898,0.11925,0.11952,0.11979,0.12005,0.1203,0.12055,0.12079,0.12102,0.12125,0.12148,0.1217,0.12191,0.12212,0.12233,0.12253,0.12272,0.12291,0.1231,0.12328,0.12346,0.12363,0.1238,0.12396,0.12412,0.12428,0.12443,0.12458,0.12473,0.12487,0.12501,0.12514,0.12528,0.12541,0.12554,0.12567,0.12579,0.12591,0.12603,0.12615,0.12627,0.12638,0.1265,0.12661,0.12672,0.12683,0.12694,0.12704,0.12715,0.12726,0.12736,0.12746,0.12756,0.12767,0.12777,0.12787,0.12797,0.12807,0.12816,0.12826,0.12836,0.12845,0.12855,0.12864,0.12874,0.12883,0.12893,0.12902,0.12911,0.1292,0.1293,0.12939,0.12948,0.12948"},"P":{"start":60.0,"step":1.0,"n":170,"l":"-0.8702,-0.8886,-0.9068,-0.9248,-0.9427,-0.9605,-0.978,-0.9954,-1.0126,-1.0296,-1.0464,-1.063,-1.0794,-1.0956,-1.1115,-1.1272,-1.1427,-1.1579,-1.1728,-1.1875,-1.2019,-1.216,-1.2298,-1.2433,-1.2565,-1.2693,-1.2819,-1.2941,-1.306,-1.3175,-1.3287,-1.3395,-1.3499,-1.36,-1.3697,-1.379,-1.388,-1.3966,-1.4047,-1.4125,-1.4199,-1.427,-1.4336,-1.4398,-1.4456,-1.4511,-1.4561,-1.4607,-1.465,-1.4688,-1.4723,-1.4753,-1.478,-1.4803,-1.4823,-1.4838,-1.485,-1.4859,-1.4864,-1.4866,-1.4864,-1.4859,-1.4851,-1.4839,-1.4825,-1.4807,-1.4787,-1.4763,-1.4737,-1.4708,-1.4677,-1.4642,-1.4606,-1.4567,-1.4526,-1.4482,-1.4436,-1.4389,-1.4339,-1.4288,-1.4235,-1.418,-1.4123,-1.4065,-1.4006,-1.3945,-1.3883,-1.3819,-1.3755,-1.3689,-1.3621,-1.3553,-1.3483,-1.3413,-1.3341,-1.3269,-1.3195,-1.3121,-1.3046,-1.297,-1.2894,-1.2816,-1.2739,-1.2661,-1.2583,-1.2504,-1.2425,-1.2345,-1.2266,-1.2186,-1.2107,-1.2027,-1.1947,-1.1867,-1.1788,-1.1708,-1.1629,-1.1549,-1.147,-1.139,-1.1311,-1.1232,-1.1153,-1.1074,-1.0996,-1.0917,-1.0838,-1.076,-1.0681,-1.0603,-1.0525,-1.0447,-1.0368,-1.029,-1.0212,-1.0134,-1.0055,-0.9977,-0.9898,-0.9819,-0.974,-0.9661,-0.9582,-0.9503,-0.9423,-0.9344,-0.9264,-0.9184,-0.9104,-0.9024,-0.8944,-0.8863,-0.8783,-0.8703,-0.8623,-0.8542,-0.8462,-0.8382,-0.8301,-0.8221,-0.814,-0.806,-0.798,-0.7899,-0.7819,-0.7738,-0.7658,-0.7577,-0.7496,-0.7496","m":"15.2453,15.2441,15.2434,15.2433,15.2438,15.2448,15.2464,15.2487,15.2516,15.2551,15.2592,15.2641,15.2697,15.276,15.2831,15.2911,15.2998,15.3095,15.32,15.3314,15.3439,15.3572,15.3717,15.3871,15.4036,15.4211,15.4397,15.4593,15.4798,15.5014,15.524,15.5476,15.5723,15.5979,15.6246,15.6523,15.681,15.7107,15.7415,15.7732,15.8058,15.8394,15.8738,15.909,15.9451,15.9818,16.0194,16.0575,16.0964,16.1358,16.1759,16.2166,16.258,16.2999,16.3425,16.3858,16.4298,16.4746,16.52,16.5663,16.6133,16.6612,16.71,16.7595,16.81,16.8614,16.9136,16.9667,17.0208,17.0757,17.1316,17.1883,17.2459,17.3044,17.3637,17.4238,17.4847,17.5464,17.6088,17.6719,17.7357,17.8001,17.8651,17.9306,17.9966,18.063,18.1297,18.1967,18.2639,18.3312,18.3986,18.466,18.5333,18.6006,18.6677,18.7346,18.8012,18.8675,18.9335,18.9991,19.0642,19.1289,19.1931,19.2567,19.3197,19.382,19.4437,19.5045,19.5647,19.624,19.6824,19.74,19.7966,19.8523,19.907,19.9607,20.0133,20.0648,20.1152,20.1644,20.2125,20.2595,20.3053,20.3499,20.3934,20.4357,20.4769,20.517,20.556,20.5938,20.6306,20.6663,20.7008,20.7344,20.7668,20.7982,20.8286,20.858,20.8863,20.9137,20.9401,20.9656,20.9901,21.0138,21.0367,21.0587,21.0801,21.1007,21.1206,21.1399,21.1586,21.1768,21.1944,21.2116,21.2282,21.2444,21.2603,21.2757,21.2908,21.3055,21.32,21.3341,21.348,21.3617,21.3752,21.3884,21.4014,21.4143,21.4269,21.4269","s":"0.09646,0.09692,0.09738,0.09783,0.09829,0.09875,0.0992,0.09966,0.10012,0.10058,0.10104,0.10149,0.10195,0.10241,0.10287,0.10333,0.10379,0.10425,0.10471,0.10517,0.10562,0.10608,0.10654,0.107,0.10746,0.10792,0.10837,0.10883,0.10929,0.10974,0.1102,0.11065,0.1111,0.11156,0.11201,0.11246,0.11291,0.11335,0.1138,0.11424,0.11469,0.11513,0.11557,0.11601,0.11644,0.11688,0.11731,0.11774,0.11816,0.11859,0.11901,0.11943,0.11985,0.12026,0.12067,0.12108,0.12148,0.12188,0.12228,0.12268,0.12307,0.12346,0.12384,0.12422,0.1246,0.12497,0.12534,0.12571,0.12607,0.12643,0.12678,0.12713,0.12748,0.12782,0.12816,0.12849,0.12882,0.12914,0.12946,0.12978,0.13009,0.1304,0.1307,0.13099,0.13129,0.13158,0.13186,0.13214,0.13241,0.13268,0.13295,0.13321,0.13347,0.13372,0.13397,0.13421,0.13445,0.13469,0.13492,0.13514,0.13537,0.13559,0.1358,0.13601,0.13622,0.13642,0.13662,0.13681,0.137,0.13719,0.13738,0.13756,0.13774,0.13791,0.13808,0.13825,0.13841,0.13858,0.13873,0.13889,0.13904,0.1392,0.13934,0.13949,0.13963,0.13977,0.13991,0.14005,0.14018,0.14031,0.14044,0.14057,0.1407,0.14082,0.14094,0.14106,0.14118,0.1413,0.14142,0.14153,0.14164,0.14176,0.14187,0.14198,0.14208,0.14219,0.1423,0.1424,0.1425,0.14261,0.14271,0.14281,0.14291,0.14301,0.14311,0.1432,0.1433,0.1434,0.14349,0.14359,0.14368,0.14377,0.14386,0.14396,0.14405,0.14414,0.14423,0.14432,0.14441,0.14441"}}};

if (typeof module === "object" && module && module.exports) module.exports = GIZI_WHO_DATA;

// ============================================================================
// AUTO KLINIK — DATA TABEL CDC 2000 (LMS). DIBUAT OTOMATIS, JANGAN DIUBAH TANGAN.
// Sumber: CDC 2000 Growth Charts, file LMS resmi CDC (cdc.gov/growthcharts/data/zscore/:
// bmiagerev.csv, statage.csv, wtage.csv), diunduh 2026-11-30. Umur dalam bulan (24–240).
// Dipakai hanya untuk baris "IDAI (CDC 2000)" sesuai Rekomendasi IDAI Asuhan Nutrisi Pediatrik.
// Kunci: L = laki-laki, P = perempuan.
// ============================================================================
const GIZI_CDC_DATA = {"bmi": {"L": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240,240.5", "l": "-2.01118,-1.98237,-1.9241,-1.8655,-1.80726,-1.75012,-1.69482,-1.64211,-1.59274,-1.54744,-1.5069,-1.47177,-1.44263,-1.41999,-1.40428,-1.39586,-1.39494,-1.40167,-1.4161,-1.43816,-1.46767,-1.50438,-1.54794,-1.5979,-1.65373,-1.71487,-1.78067,-1.85047,-1.92355,-1.99922,-2.07671,-2.15535,-2.23444,-2.31332,-2.39138,-2.46803,-2.54278,-2.61517,-2.68479,-2.75132,-2.81446,-2.87402,-2.92984,-2.9818,-3.02983,-3.07392,-3.11409,-3.15039,-3.18289,-3.21171,-3.23695,-3.25876,-3.27728,-3.29268,-3.30512,-3.31477,-3.32179,-3.32635,-3.3286,-3.32873,-3.32687,-3.32319,-3.31783,-3.31092,-3.30261,-3.29302,-3.28226,-3.27045,-3.2577,-3.24411,-3.22976,-3.21475,-3.19916,-3.18306,-3.16652,-3.14961,-3.13239,-3.11491,-3.09723,-3.07938,-3.06142,-3.04339,-3.02531,-3.00723,-2.98916,-2.97115,-2.95321,-2.93536,-2.91764,-2.90004,-2.88259,-2.86531,-2.8482,-2.83129,-2.81456,-2.79804,-2.78174,-2.76565,-2.74978,-2.73414,-2.71873,-2.70356,-2.68861,-2.6739,-2.65943,-2.64519,-2.63119,-2.61741,-2.60387,-2.59056,-2.57747,-2.56461,-2.55197,-2.53954,-2.52733,-2.51532,-2.50352,-2.49192,-2.48051,-2.4693,-2.45827,-2.44743,-2.43676,-2.42626,-2.41592,-2.40575,-2.39573,-2.38586,-2.37613,-2.36654,-2.35709,-2.34776,-2.33855,-2.32946,-2.32047,-2.3116,-2.30282,-2.29413,-2.28553,-2.27702,-2.26858,-2.26021,-2.25191,-2.24367,-2.23549,-2.22736,-2.21928,-2.21124,-2.20324,-2.19527,-2.18734,-2.17943,-2.17154,-2.16367,-2.15582,-2.14799,-2.14016,-2.13234,-2.12454,-2.11674,-2.10894,-2.10115,-2.09336,-2.08557,-2.07779,-2.07002,-2.06225,-2.0545,-2.04675,-2.03902,-2.0313,-2.02361,-2.01594,-2.00831,-2.00071,-1.99315,-1.98564,-1.97819,-1.97081,-1.9635,-1.95627,-1.94913,-1.9421,-1.93518,-1.92838,-1.92171,-1.91519,-1.90883,-1.90264,-1.89663,-1.89082,-1.88521,-1.87982,-1.87467,-1.86976,-1.86511,-1.86073,-1.85663,-1.85283,-1.84932,-1.84613,-1.84326,-1.84072,-1.83852,-1.83666,-1.83514,-1.83397,-1.83316,-1.8327,-1.83258,-1.83282,-1.8334,-1.83432,-1.83556,-1.83712,-1.83899,-1.84115,-1.84233,-1.84358", "m": "16.575,16.5478,16.4944,16.4426,16.3922,16.3433,16.2958,16.2497,16.205,16.1615,16.1193,16.0784,16.0388,16.0003,15.963,15.927,15.892,15.8582,15.8256,15.7941,15.7636,15.7343,15.7061,15.679,15.6531,15.6282,15.6044,15.5818,15.5603,15.5399,15.5206,15.5026,15.4857,15.47,15.4555,15.4421,15.43,15.4191,15.4095,15.401,15.3938,15.3878,15.3831,15.3795,15.3772,15.3761,15.3762,15.3775,15.3799,15.3835,15.3883,15.3942,15.4013,15.4094,15.4187,15.429,15.4404,15.4529,15.4664,15.4809,15.4964,15.5129,15.5303,15.5488,15.5681,15.5884,15.6096,15.6317,15.6547,15.6785,15.7032,15.7288,15.7551,15.7823,15.8103,15.839,15.8686,15.8989,15.9299,15.9617,15.9942,16.0274,16.0613,16.0959,16.1312,16.1671,16.2037,16.2409,16.2788,16.3173,16.3564,16.3961,16.4363,16.4772,16.5186,16.5606,16.6031,16.6461,16.6897,16.7338,16.7784,16.8235,16.8691,16.9151,16.9616,17.0086,17.056,17.1039,17.1522,17.2009,17.25,17.2995,17.3494,17.3997,17.4504,17.5014,17.5528,17.6045,17.6565,17.7089,17.7616,17.8146,17.8679,17.9216,17.9754,18.0296,18.084,18.1387,18.1937,18.2488,18.3043,18.3599,18.4157,18.4718,18.5281,18.5845,18.6411,18.6979,18.7549,18.812,18.8693,18.9267,18.9842,19.0419,19.0997,19.1576,19.2156,19.2737,19.3318,19.3901,19.4484,19.5067,19.5651,19.6236,19.6821,19.7406,19.7991,19.8577,19.9162,19.9747,20.0332,20.0917,20.1502,20.2086,20.2669,20.3252,20.3835,20.4416,20.4997,20.5576,20.6155,20.6733,20.7309,20.7884,20.8457,20.9029,20.96,21.0169,21.0736,21.1301,21.1864,21.2425,21.2984,21.354,21.4094,21.4646,21.5195,21.5742,21.6285,21.6826,21.7364,21.7899,21.843,21.8959,21.9484,22.0005,22.0523,22.1037,22.1548,22.2054,22.2557,22.3055,22.355,22.404,22.4526,22.5007,22.5484,22.5957,22.6424,22.6887,22.7346,22.7799,22.8247,22.8691,22.9129,22.9563,22.9991,23.0203,23.0414", "s": "0.0805925,0.0801274,0.079234,0.0783894,0.0775935,0.0768465,0.0761483,0.0754991,0.074899,0.074348,0.0738461,0.0733934,0.0729896,0.0726344,0.0723276,0.0720686,0.0718568,0.0716913,0.0715711,0.0714951,0.0714621,0.0714706,0.0715192,0.0716063,0.0717302,0.0718892,0.0720817,0.0723061,0.0725606,0.0728438,0.0731543,0.0734907,0.0738517,0.0742362,0.0746434,0.0750723,0.0755221,0.0759922,0.0764821,0.0769912,0.0775191,0.0780654,0.0786296,0.0792114,0.0798103,0.0804261,0.0810582,0.0817062,0.0823697,0.0830482,0.083741,0.0844477,0.0851677,0.0859002,0.0866447,0.0874004,0.0881667,0.0889429,0.0897282,0.0905219,0.0913232,0.0921313,0.0929455,0.0937651,0.0945893,0.0954172,0.0962483,0.0970817,0.0979167,0.0987526,0.0995887,0.100424,0.101259,0.102091,0.102921,0.103748,0.104571,0.10539,0.106204,0.107013,0.107815,0.108611,0.1094,0.110182,0.110955,0.111721,0.112477,0.113224,0.113962,0.114689,0.115407,0.116113,0.116809,0.117493,0.118166,0.118827,0.119476,0.120112,0.120737,0.121348,0.121947,0.122533,0.123105,0.123664,0.12421,0.124742,0.125261,0.125766,0.126257,0.126735,0.127198,0.127648,0.128084,0.128506,0.128914,0.129309,0.12969,0.130057,0.13041,0.13075,0.131076,0.131389,0.131689,0.131975,0.132248,0.132508,0.132756,0.132991,0.133213,0.133423,0.13362,0.133806,0.133979,0.134141,0.134292,0.134431,0.134559,0.134677,0.134783,0.13488,0.134966,0.135042,0.135108,0.135165,0.135212,0.135251,0.135281,0.135302,0.135316,0.135321,0.135318,0.135309,0.135292,0.135268,0.135238,0.135201,0.135158,0.13511,0.135057,0.134998,0.134934,0.134866,0.134794,0.134718,0.134638,0.134556,0.13447,0.134382,0.134291,0.134198,0.134104,0.134009,0.133912,0.133815,0.133718,0.13362,0.133523,0.133427,0.133332,0.133238,0.133146,0.133057,0.13297,0.132885,0.132804,0.132727,0.132654,0.132585,0.132521,0.132462,0.132409,0.132361,0.13232,0.132286,0.13226,0.13224,0.132229,0.132227,0.132233,0.132249,0.132275,0.132311,0.132357,0.132415,0.132485,0.132566,0.132661,0.132768,0.132889,0.133024,0.133174,0.133339,0.133519,0.133716,0.13393,0.13416,0.134408,0.134539,0.134675"}, "P": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240,240.5", "l": "-0.986609,-1.0245,-1.1027,-1.18397,-1.26807,-1.35475,-1.44369,-1.53454,-1.62693,-1.72043,-1.81464,-1.90908,-2.0033,-2.09683,-2.18921,-2.27999,-2.36873,-2.45502,-2.53847,-2.61873,-2.69549,-2.76846,-2.83743,-2.90218,-2.96258,-3.01852,-3.06994,-3.1168,-3.15911,-3.19691,-3.23028,-3.2593,-3.2841,-3.30481,-3.3216,-3.33462,-3.34405,-3.35008,-3.35289,-3.35269,-3.34966,-3.344,-3.33589,-3.32552,-3.31308,-3.29873,-3.28265,-3.265,-3.24594,-3.22561,-3.20415,-3.18169,-3.15836,-3.13428,-3.10956,-3.08429,-3.05858,-3.03251,-3.00616,-2.97961,-2.95293,-2.92619,-2.89944,-2.87273,-2.84612,-2.81966,-2.79337,-2.76731,-2.7415,-2.71597,-2.69075,-2.66587,-2.64134,-2.61719,-2.59343,-2.57008,-2.54714,-2.52464,-2.50257,-2.48095,-2.45979,-2.43908,-2.41884,-2.39906,-2.37976,-2.36092,-2.34256,-2.32466,-2.30724,-2.29029,-2.2738,-2.25778,-2.24223,-2.22713,-2.2125,-2.19831,-2.18458,-2.1713,-2.15845,-2.14605,-2.13408,-2.12255,-2.11144,-2.10075,-2.09048,-2.08062,-2.07117,-2.06213,-2.05348,-2.04524,-2.03738,-2.02991,-2.02282,-2.01611,-2.00977,-2.0038,-1.9982,-1.99296,-1.98807,-1.98354,-1.97936,-1.97552,-1.97202,-1.96886,-1.96604,-1.96354,-1.96137,-1.95952,-1.95799,-1.95677,-1.95587,-1.95527,-1.95497,-1.95498,-1.95528,-1.95587,-1.95676,-1.95792,-1.95937,-1.9611,-1.9631,-1.96537,-1.96791,-1.97071,-1.97376,-1.97707,-1.98063,-1.98444,-1.98848,-1.99276,-1.99728,-2.00201,-2.00697,-2.01215,-2.01753,-2.02312,-2.02891,-2.03489,-2.04106,-2.04741,-2.05393,-2.06062,-2.06746,-2.07446,-2.0816,-2.08888,-2.09628,-2.1038,-2.11143,-2.11916,-2.12698,-2.13487,-2.14284,-2.15087,-2.15894,-2.16704,-2.17518,-2.18332,-2.19146,-2.19958,-2.20768,-2.21574,-2.22374,-2.23167,-2.23951,-2.24726,-2.25489,-2.26238,-2.26973,-2.27692,-2.28393,-2.29073,-2.29732,-2.30369,-2.3098,-2.31565,-2.32122,-2.32648,-2.33143,-2.33604,-2.3403,-2.34418,-2.34768,-2.35077,-2.35344,-2.35568,-2.35746,-2.35876,-2.35959,-2.35991,-2.35971,-2.35898,-2.35771,-2.35589,-2.3535,-2.35053,-2.34696,-2.34496,-2.3428", "m": "16.4234,16.388,16.319,16.2521,16.1873,16.1248,16.0643,16.0059,15.9497,15.8955,15.8434,15.7933,15.7453,15.6992,15.6552,15.6132,15.5732,15.5351,15.4989,15.4647,15.4324,15.4019,15.3734,15.3466,15.3217,15.2985,15.2772,15.2576,15.2397,15.2235,15.2089,15.1961,15.1848,15.1751,15.167,15.1605,15.1554,15.1519,15.1498,15.1492,15.1499,15.1521,15.1557,15.1606,15.1668,15.1743,15.1831,15.1931,15.2044,15.2169,15.2306,15.2454,15.2614,15.2785,15.2968,15.3161,15.3364,15.3579,15.3803,15.4037,15.4282,15.4536,15.4799,15.5072,15.5354,15.5644,15.5944,15.6252,15.6568,15.6893,15.7226,15.7566,15.7914,15.827,15.8633,15.9003,15.938,15.9764,16.0155,16.0552,16.0955,16.1365,16.178,16.2201,16.2628,16.3061,16.3499,16.3942,16.439,16.4843,16.53,16.5763,16.6229,16.67,16.7175,16.7654,16.8137,16.8623,16.9113,16.9606,17.0103,17.0602,17.1105,17.161,17.2117,17.2628,17.314,17.3655,17.4172,17.4691,17.5211,17.5733,17.6257,17.6782,17.7308,17.7836,17.8364,17.8893,17.9423,17.9953,18.0484,18.1015,18.1546,18.2077,18.2609,18.3139,18.367,18.42,18.473,18.5259,18.5787,18.6314,18.684,18.7364,18.7888,18.841,18.893,18.9449,18.9966,19.0481,19.0994,19.1505,19.2014,19.252,19.3024,19.3526,19.4024,19.452,19.5014,19.5504,19.5991,19.6475,19.6955,19.7432,19.7906,19.8376,19.8843,19.9306,19.9765,20.022,20.067,20.1117,20.156,20.1998,20.2432,20.2861,20.3286,20.3706,20.4122,20.4533,20.4938,20.5339,20.5735,20.6126,20.6511,20.6891,20.7266,20.7636,20.7999,20.8358,20.8711,20.9058,20.9399,20.9734,21.0064,21.0387,21.0705,21.1016,21.1322,21.1621,21.1913,21.22,21.248,21.2753,21.302,21.3281,21.3534,21.3781,21.4021,21.4255,21.4481,21.4701,21.4913,21.5119,21.5317,21.5508,21.5692,21.5869,21.6038,21.62,21.6354,21.6501,21.664,21.6771,21.6895,21.7011,21.7119,21.717,21.7219", "s": "0.0854518,0.0850258,0.0842141,0.0834551,0.0827483,0.0820927,0.0814877,0.0809324,0.0804262,0.0799682,0.0795577,0.0791942,0.0788769,0.0786053,0.0783787,0.0781967,0.0780587,0.0779642,0.0779127,0.0779037,0.0779368,0.0780113,0.0781268,0.0782827,0.0784784,0.0787133,0.0789867,0.0792978,0.079646,0.0800304,0.0804501,0.0809044,0.0813922,0.0819126,0.0824647,0.0830473,0.0836595,0.0843001,0.0849682,0.0856625,0.086382,0.0871256,0.087892,0.0886803,0.0894891,0.0903174,0.0911641,0.092028,0.092908,0.093803,0.0947119,0.0956336,0.096567,0.097511,0.0984647,0.099427,0.100397,0.101373,0.102355,0.103342,0.104332,0.105325,0.10632,0.107316,0.108313,0.109308,0.110303,0.111295,0.112284,0.113269,0.11425,0.115225,0.116195,0.117159,0.118115,0.119064,0.120004,0.120936,0.121858,0.122771,0.123673,0.124564,0.125445,0.126313,0.12717,0.128014,0.128845,0.129663,0.130467,0.131258,0.132034,0.132797,0.133545,0.134277,0.134995,0.135698,0.136385,0.137057,0.137713,0.138353,0.138978,0.139586,0.140178,0.140754,0.141314,0.141857,0.142384,0.142895,0.14339,0.143868,0.14433,0.144776,0.145206,0.14562,0.146017,0.146399,0.146765,0.147115,0.14745,0.147769,0.148073,0.148361,0.148635,0.148894,0.149138,0.149367,0.149582,0.149783,0.149971,0.150144,0.150304,0.150451,0.150584,0.150705,0.150813,0.15091,0.150994,0.151066,0.151127,0.151176,0.151215,0.151243,0.151261,0.151269,0.151267,0.151256,0.151235,0.151206,0.151169,0.151123,0.15107,0.15101,0.150942,0.150868,0.150787,0.150701,0.150609,0.150512,0.15041,0.150303,0.150193,0.150079,0.149962,0.149843,0.14972,0.149596,0.149471,0.149344,0.149217,0.14909,0.148963,0.148837,0.148712,0.148589,0.148468,0.148349,0.148234,0.148123,0.148015,0.147913,0.147815,0.147723,0.147638,0.147559,0.147488,0.147424,0.147369,0.147323,0.147287,0.14726,0.147245,0.147241,0.147248,0.147269,0.147302,0.14735,0.147411,0.147488,0.14758,0.147689,0.147815,0.147959,0.148121,0.148302,0.148502,0.148724,0.148966,0.14923,0.149517,0.149827,0.150161,0.150521,0.150905,0.151317,0.151755,0.152221,0.152716,0.152975,0.153241"}}, "tb": {"L": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240", "l": "0.941524,1.00721,0.837251,0.681493,0.53878,0.407697,0.286762,0.174489,0.0694445,-0.0297206,-0.124252,-0.215288,-0.303854,-0.390918,-0.254801,-0.125655,-0.00316735,0.112912,0.222755,0.32653,0.424362,0.516353,0.602595,0.683171,0.758158,0.827637,0.891686,0.950392,1.00383,1.05214,1.09537,1.13365,1.1671,1.19585,1.22,1.23972,1.25512,1.26637,1.27361,1.277,1.2767,1.27289,1.26573,1.2554,1.24209,1.22598,1.20726,1.18614,1.1628,1.13744,1.11029,1.08154,1.0514,1.0201,0.987847,0.954853,0.921335,0.887506,0.853577,0.819756,0.786246,0.753244,0.72094,0.689516,0.659143,0.629998,0.602204,0.575908,0.551231,0.52828,0.507144,0.487895,0.470591,0.455268,0.441945,0.430625,0.421292,0.41391,0.408428,0.404778,0.402877,0.402626,0.403911,0.406609,0.410583,0.415687,0.421768,0.428663,0.436207,0.44423,0.452562,0.461031,0.469467,0.477705,0.485583,0.492947,0.499653,0.505564,0.510559,0.514529,0.517381,0.519041,0.519455,0.518588,0.516433,0.513006,0.508353,0.502548,0.495696,0.487939,0.47945,0.470438,0.461147,0.451859,0.442887,0.434576,0.427303,0.421464,0.417478,0.415771,0.416777,0.420919,0.428606,0.440218,0.456097,0.476536,0.501766,0.531952,0.56718,0.607457,0.652704,0.70276,0.757379,0.81624,0.878947,0.945053,1.01405,1.08538,1.15849,1.23277,1.30763,1.38247,1.45672,1.52981,1.60122,1.67043,1.737,1.80048,1.86052,1.91677,1.96893,2.01678,2.06011,2.09877,2.13264,2.16168,2.18585,2.20518,2.21973,2.22959,2.23491,2.23583,2.23257,2.22533,2.21435,2.19991,2.18226,2.1617,2.13852,2.11302,2.08549,2.05622,2.0255,1.9936,1.96079,1.92732,1.89343,1.85934,1.82525,1.79134,1.75779,1.72474,1.69232,1.66066,1.62985,1.59996,1.57108,1.54325,1.51652,1.49091,1.46645,1.44315,1.421,1.4,1.38014,1.3614,1.34376,1.3272,1.31167,1.29715,1.2836,1.27099,1.25928,1.24844,1.23841,1.22916,1.22066,1.21287,1.20574,1.19925,1.19335,1.18802,1.18321,1.1789,1.17506,1.17164,1.16864,1.16728", "m": "86.4522,86.8616,87.6525,88.4233,89.1755,89.9104,90.6291,91.3324,92.0213,92.6964,93.3585,94.0082,94.6464,95.2736,95.9147,96.5473,97.1719,97.789,98.399,99.0025,99.6,100.192,100.778,101.36,101.937,102.51,103.08,103.646,104.209,104.769,105.326,105.881,106.434,106.985,107.535,108.083,108.63,109.175,109.72,110.263,110.806,111.348,111.889,112.43,112.97,113.509,114.048,114.586,115.124,115.661,116.197,116.733,117.268,117.802,118.335,118.867,119.398,119.927,120.455,120.982,121.507,122.031,122.552,123.071,123.589,124.104,124.616,125.126,125.633,126.137,126.639,127.137,127.632,128.124,128.612,129.097,129.578,130.055,130.529,130.998,131.464,131.926,132.384,132.838,133.288,133.734,134.177,134.616,135.05,135.482,135.91,136.334,136.756,137.174,137.59,138.003,138.414,138.823,139.231,139.637,140.043,140.448,140.853,141.258,141.665,142.072,142.482,142.895,143.311,143.73,144.155,144.584,145.019,145.461,145.91,146.367,146.832,147.307,147.791,148.286,148.792,149.309,149.838,150.378,150.931,151.496,152.073,152.662,153.263,153.874,154.495,155.126,155.764,156.41,157.061,157.717,158.375,159.034,159.693,160.349,161.001,161.648,162.287,162.916,163.535,164.142,164.735,165.314,165.877,166.424,166.953,167.464,167.957,168.431,168.887,169.323,169.741,170.139,170.519,170.881,171.226,171.553,171.863,172.156,172.434,172.697,172.946,173.18,173.401,173.61,173.807,173.992,174.166,174.331,174.485,174.631,174.768,174.897,175.018,175.132,175.24,175.341,175.436,175.526,175.61,175.69,175.765,175.836,175.903,175.966,176.025,176.082,176.135,176.185,176.233,176.278,176.32,176.361,176.399,176.435,176.47,176.502,176.533,176.563,176.591,176.618,176.643,176.668,176.691,176.713,176.734,176.754,176.773,176.791,176.809,176.825,176.841,176.849", "s": "0.0403215,0.0403956,0.0405775,0.0407231,0.0408332,0.0409091,0.0409524,0.0409653,0.04095,0.0409087,0.0408441,0.0407584,0.0406543,0.0405341,0.0405729,0.0406169,0.0406664,0.0407215,0.040782,0.040848,0.0409193,0.0409955,0.0410765,0.0411618,0.0412512,0.0413443,0.0414405,0.0415396,0.0416411,0.0417446,0.0418496,0.0419557,0.0420625,0.0421696,0.0422766,0.0423831,0.0424888,0.0425933,0.0426963,0.0427976,0.0428969,0.0429939,0.0430885,0.0431805,0.0432698,0.0433563,0.0434399,0.0435206,0.0435984,0.0436734,0.0437455,0.043815,0.0438819,0.0439465,0.0440088,0.0440691,0.0441277,0.0441847,0.0442405,0.0442954,0.0443496,0.0444034,0.0444571,0.0445111,0.0445657,0.0446211,0.0446777,0.0447356,0.0447953,0.0448569,0.0449207,0.0449869,0.0450556,0.0451271,0.0452014,0.0452787,0.045359,0.0454424,0.0455289,0.0456185,0.0457111,0.0458067,0.0459053,0.0460066,0.0461106,0.046217,0.0463258,0.0464367,0.0465494,0.0466639,0.0467797,0.0468968,0.0470148,0.0471335,0.0472527,0.047372,0.0474912,0.0476101,0.0477285,0.047846,0.0479626,0.0480779,0.0481919,0.0483043,0.0484149,0.0485236,0.0486304,0.0487351,0.0488375,0.0489377,0.0490356,0.0491311,0.0492242,0.0493149,0.0494031,0.0494889,0.0495722,0.0496529,0.049731,0.0498063,0.0498786,0.0499478,0.0500135,0.0500754,0.0501329,0.0501855,0.0502325,0.0502733,0.0503069,0.0503324,0.0503489,0.0503552,0.0503504,0.0503334,0.0503033,0.050259,0.0501998,0.0501251,0.0500342,0.0499269,0.049803,0.0496626,0.0495061,0.0493338,0.0491466,0.0489452,0.0487307,0.0485044,0.0482674,0.0480212,0.0477672,0.0475068,0.0472415,0.0469726,0.0467018,0.0464301,0.046159,0.0458896,0.045623,0.0453601,0.0451019,0.0448492,0.0446026,0.0443627,0.04413,0.0439049,0.0436877,0.0434787,0.043278,0.0430857,0.0429018,0.0427264,0.0425594,0.0424007,0.0422501,0.0421075,0.0419727,0.0418455,0.0417257,0.041613,0.0415072,0.0414081,0.0413154,0.0412288,0.0411481,0.0410729,0.0410032,0.0409385,0.0408786,0.0408234,0.0407725,0.0407257,0.0406828,0.0406436,0.0406079,0.0405754,0.0405461,0.0405195,0.0404957,0.0404744,0.0404555,0.0404388,0.0404241,0.0404114,0.0404004,0.0403911,0.0403833,0.040377,0.040372,0.0403681,0.0403655,0.0403638,0.0403631,0.0403632,0.0403642,0.0403659,0.0403682,0.0403696"}, "P": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240", "l": "1.07245,1.05127,1.04195,1.01259,0.970542,0.92113,0.868221,0.814544,0.761958,0.71166,0.664323,0.620285,0.579556,0.541981,0.51143,0.4828,0.455521,0.42915,0.403352,0.377878,0.352556,0.32727,0.301955,0.276584,0.251158,0.225706,0.200271,0.174913,0.1497,0.124707,0.100013,0.0756989,0.0518476,0.0285397,0.00585385,-0.0161339,-0.0373512,-0.0577299,-0.0772067,-0.0957228,-0.113225,-0.129666,-0.145002,-0.159198,-0.172222,-0.184048,-0.19466,-0.204031,-0.212174,-0.219069,-0.224722,-0.22914,-0.232336,-0.234325,-0.235128,-0.234772,-0.233286,-0.230704,-0.227062,-0.222403,-0.21677,-0.210211,-0.202775,-0.194515,-0.185486,-0.175744,-0.165348,-0.154357,-0.142831,-0.130831,-0.118416,-0.105648,-0.0925847,-0.0792831,-0.0657979,-0.0521805,-0.0384782,-0.0247335,-0.0109829,0.00274431,0.0164267,0.0300522,0.0436197,0.0571399,0.0706366,0.0841485,0.0977299,0.111452,0.125404,0.139693,0.154445,0.169805,0.185934,0.20301,0.221225,0.240781,0.261885,0.284749,0.309578,0.336566,0.36589,0.397699,0.432104,0.46918,0.508943,0.551354,0.596307,0.643627,0.693062,0.74429,0.796911,0.850457,0.904396,0.958138,1.01105,1.06247,1.11173,1.15814,1.20105,1.23985,1.27401,1.30304,1.32661,1.34444,1.35644,1.3626,1.36309,1.35816,1.34823,1.33377,1.31537,1.29366,1.2693,1.24297,1.21531,1.18696,1.15847,1.13037,1.10308,1.07697,1.05233,1.02937,1.00825,0.989062,0.971838,0.956572,0.943242,0.931767,0.922058,0.914013,0.907517,0.902452,0.898699,0.896143,0.89466,0.894139,0.894475,0.89557,0.89733,0.899672,0.902516,0.905794,0.90944,0.913398,0.917615,0.922045,0.926648,0.931386,0.936228,0.941146,0.946114,0.95111,0.956117,0.961116,0.966094,0.971038,0.975938,0.980785,0.985572,0.99029,0.994937,0.999506,1.00399,1.0084,1.01272,1.01695,1.02109,1.02514,1.0291,1.03298,1.03676,1.04045,1.04406,1.04757,1.051,1.05434,1.0576,1.06077,1.06386,1.06687,1.0698,1.07266,1.07543,1.07813,1.08076,1.08332,1.0858,1.08822,1.09057,1.09285,1.09507,1.09723,1.09933,1.10136,1.10334,1.10526,1.10713,1.10805", "m": "84.9756,85.3973,86.2903,87.1571,87.996,88.8055,89.5848,90.3334,91.0515,91.7396,92.3985,93.0295,93.6338,94.2134,94.7964,95.3739,95.9469,96.5164,97.0834,97.6485,98.2125,98.7759,99.3394,99.9033,100.468,101.034,101.601,102.17,102.741,103.313,103.887,104.463,105.041,105.621,106.203,106.786,107.371,107.957,108.544,109.132,109.72,110.309,110.898,111.488,112.076,112.665,113.252,113.838,114.423,115.005,115.586,116.165,116.741,117.314,117.883,118.45,119.012,119.571,120.125,120.676,121.221,121.762,122.297,122.828,123.353,123.873,124.387,124.896,125.398,125.896,126.387,126.872,127.352,127.826,128.295,128.758,129.215,129.668,130.115,130.557,130.995,131.429,131.859,132.286,132.709,133.13,133.549,133.967,134.383,134.8,135.216,135.634,136.054,136.477,136.903,137.333,137.769,138.211,138.66,139.117,139.583,140.058,140.543,141.04,141.547,142.066,142.597,143.14,143.695,144.261,144.838,145.424,146.019,146.622,147.23,147.842,148.457,149.071,149.684,150.292,150.894,151.487,152.069,152.638,153.193,153.732,154.253,154.756,155.238,155.701,156.143,156.564,156.964,157.344,157.702,158.041,158.36,158.661,158.943,159.207,159.456,159.688,159.906,160.109,160.3,160.478,160.644,160.8,160.945,161.081,161.208,161.327,161.438,161.542,161.64,161.731,161.817,161.898,161.974,162.045,162.112,162.175,162.235,162.291,162.344,162.394,162.441,162.486,162.529,162.569,162.607,162.644,162.678,162.711,162.742,162.772,162.8,162.827,162.853,162.878,162.901,162.924,162.945,162.966,162.986,163.005,163.023,163.04,163.057,163.073,163.088,163.103,163.117,163.131,163.144,163.156,163.169,163.18,163.191,163.202,163.213,163.223,163.232,163.241,163.25,163.259,163.267,163.275,163.283,163.29,163.298,163.304,163.311,163.318,163.324,163.33,163.335,163.338", "s": "0.0407914,0.0408597,0.0411422,0.0413494,0.0415004,0.0416105,0.0416918,0.0417537,0.0418036,0.0418469,0.0418876,0.0419286,0.0419715,0.0420175,0.0421045,0.0421995,0.0423003,0.0424052,0.0425127,0.0426216,0.0427308,0.0428396,0.0429474,0.0430536,0.0431579,0.0432599,0.0433595,0.0434564,0.0435506,0.0436421,0.0437308,0.0438167,0.0438999,0.0439803,0.0440582,0.0441334,0.0442062,0.0442766,0.0443446,0.0444104,0.0444741,0.0445357,0.0445953,0.0446529,0.0447088,0.0447629,0.0448154,0.0448663,0.0449157,0.0449636,0.0450103,0.0450556,0.0450998,0.0451429,0.045185,0.0452262,0.0452667,0.0453064,0.0453455,0.0453842,0.0454226,0.0454607,0.0454988,0.045537,0.0455755,0.0456144,0.045654,0.0456944,0.045736,0.0457788,0.0458231,0.0458693,0.0459175,0.0459682,0.0460215,0.0460778,0.0461375,0.0462008,0.0462682,0.04634,0.0464166,0.0464984,0.0465856,0.0466787,0.0467781,0.046884,0.0469968,0.0471166,0.0472438,0.0473784,0.0475205,0.0476701,0.0478269,0.0479908,0.0481612,0.0483376,0.048519,0.0487045,0.0488928,0.0490822,0.0492711,0.0494574,0.0496386,0.0498122,0.0499754,0.050125,0.050258,0.050371,0.0504608,0.0505242,0.0505582,0.0505601,0.0505275,0.0504586,0.0503523,0.0502078,0.0500254,0.049806,0.049551,0.0492629,0.0489445,0.0485993,0.0482312,0.0478444,0.0474434,0.0470324,0.046616,0.0461984,0.0457834,0.0453746,0.0449753,0.0445881,0.0442155,0.0438591,0.0435205,0.0432005,0.0428998,0.0426186,0.0423568,0.0421142,0.0418902,0.0416842,0.0414954,0.0413228,0.0411654,0.0410224,0.0408927,0.0407752,0.0406691,0.0405733,0.040487,0.0404094,0.0403395,0.0402768,0.0402205,0.0401699,0.0401246,0.0400838,0.0400473,0.0400145,0.039985,0.0399585,0.0399346,0.0399131,0.0398936,0.0398761,0.0398602,0.0398458,0.0398326,0.0398207,0.0398097,0.0397997,0.0397905,0.039782,0.0397741,0.0397668,0.0397601,0.0397537,0.0397478,0.0397422,0.039737,0.039732,0.0397274,0.0397229,0.0397186,0.0397146,0.0397107,0.039707,0.0397034,0.0396999,0.0396966,0.0396934,0.0396903,0.0396873,0.0396844,0.0396816,0.0396788,0.0396762,0.0396736,0.0396711,0.0396686,0.0396663,0.0396639,0.0396617,0.0396595,0.0396573,0.0396553,0.0396532,0.0396512,0.0396493,0.0396474,0.0396456,0.0396438,0.0396421,0.0396404,0.0396387,0.0396371,0.0396363"}}, "bb": {"L": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240", "l": "-0.206152,-0.216501,-0.23979,-0.266316,-0.295755,-0.327729,-0.361817,-0.397568,-0.43452,-0.472189,-0.510117,-0.547886,-0.58507,-0.62132,-0.656296,-0.689735,-0.72141,-0.751175,-0.778904,-0.804515,-0.828003,-0.84938,-0.8687,-0.886034,-0.901508,-0.915242,-0.927378,-0.93807,-0.947478,-0.955766,-0.963097,-0.969633,-0.975532,-0.980938,-0.986007,-0.990867,-0.995644,-1.00045,-1.0054,-1.01058,-1.01606,-1.02193,-1.02824,-1.03504,-1.04237,-1.05025,-1.05871,-1.06773,-1.07732,-1.08747,-1.09815,-1.10933,-1.12097,-1.13302,-1.14543,-1.15813,-1.17106,-1.18414,-1.19731,-1.21048,-1.22357,-1.2365,-1.24919,-1.26156,-1.27352,-1.28501,-1.29595,-1.30627,-1.3159,-1.32478,-1.33286,-1.34008,-1.34641,-1.35181,-1.35625,-1.35971,-1.36217,-1.36361,-1.36404,-1.36346,-1.36187,-1.35928,-1.35572,-1.3512,-1.34575,-1.33941,-1.33219,-1.32414,-1.31529,-1.30569,-1.29537,-1.28437,-1.27275,-1.26054,-1.24778,-1.23453,-1.22082,-1.20669,-1.19219,-1.17736,-1.16224,-1.14688,-1.1313,-1.11554,-1.09965,-1.08365,-1.06759,-1.05148,-1.03537,-1.01928,-1.00324,-0.98727,-0.971407,-0.95567,-0.940084,-0.92467,-0.909451,-0.894446,-0.879676,-0.86516,-0.850916,-0.836962,-0.823315,-0.809993,-0.797011,-0.784387,-0.772136,-0.760274,-0.748816,-0.73778,-0.727182,-0.717035,-0.707358,-0.698166,-0.689476,-0.681305,-0.673669,-0.666585,-0.66007,-0.654143,-0.64882,-0.644119,-0.640057,-0.636651,-0.633919,-0.631877,-0.63054,-0.629923,-0.630041,-0.630906,-0.632529,-0.634919,-0.638084,-0.642029,-0.646756,-0.652262,-0.658552,-0.665609,-0.673426,-0.681987,-0.691274,-0.701261,-0.711921,-0.723218,-0.735121,-0.74758,-0.760551,-0.773985,-0.787818,-0.801993,-0.816446,-0.83111,-0.845914,-0.860787,-0.875652,-0.890436,-0.905063,-0.919457,-0.933545,-0.947252,-0.960508,-0.973245,-0.985398,-0.996905,-1.00771,-1.01776,-1.027,-1.0354,-1.04292,-1.04951,-1.05516,-1.05984,-1.06353,-1.06622,-1.06791,-1.06859,-1.06826,-1.06693,-1.06462,-1.06134,-1.05712,-1.05199,-1.04599,-1.03917,-1.03158,-1.02329,-1.01439,-1.00495,-0.995102,-0.984958,-0.974663,-0.964377,-0.954275,-0.944551,-0.93541,-0.92706,-0.919718,-0.916488", "m": "12.6708,12.7415,12.881,13.0184,13.1545,13.2899,13.4252,13.5609,13.6974,13.835,13.9742,14.115,14.2578,14.4026,14.5496,14.6989,14.8505,15.0045,15.1608,15.3194,15.4803,15.6434,15.8087,15.9761,16.1455,16.3168,16.4899,16.6647,16.8411,17.019,17.1984,17.3791,17.561,17.744,17.9281,18.1132,18.2991,18.4859,18.6735,18.8618,19.0508,19.2404,19.4306,19.6214,19.8127,20.0046,20.197,20.39,20.5836,20.7777,20.9724,21.1678,21.3638,21.5606,21.7581,21.9564,22.1557,22.3558,22.557,22.7593,22.9627,23.1674,23.3734,23.5809,23.7898,24.0003,24.2125,24.4265,24.6423,24.8601,25.0799,25.3019,25.5261,25.7526,25.9815,26.2128,26.4468,26.6834,26.9227,27.1649,27.4099,27.658,27.909,28.1632,28.4206,28.6813,28.9453,29.2127,29.4836,29.758,30.036,30.3177,30.6031,30.8923,31.1853,31.4823,31.7831,32.088,32.3969,32.7099,33.027,33.3484,33.6739,34.0036,34.3377,34.676,35.0186,35.3656,35.7169,36.0726,36.4327,36.797,37.1658,37.5388,37.9162,38.2978,38.6836,39.0736,39.4678,39.866,40.2683,40.6744,41.0844,41.4982,41.9155,42.3364,42.7607,43.1883,43.619,44.0526,44.489,44.9281,45.3696,45.8134,46.2592,46.7068,47.1561,47.6067,48.0585,48.5111,48.9644,49.4181,49.8719,50.3255,50.7786,51.231,51.6823,52.1323,52.5806,53.027,53.4711,53.9126,54.3513,54.7868,55.2188,55.647,56.0712,56.491,56.9061,57.3163,57.7214,58.121,58.5149,58.9029,59.2848,59.6603,60.0293,60.3916,60.747,61.0954,61.4366,61.7706,62.0972,62.4164,62.7281,63.0323,63.3289,63.618,63.8996,64.1737,64.4403,64.6996,64.9516,65.1965,65.4344,65.6654,65.8897,66.1075,66.319,66.5244,66.7239,66.9178,67.1064,67.2899,67.4686,67.6428,67.8128,67.9788,68.1411,68.3,68.4558,68.6087,68.7589,68.9065,69.0518,69.1947,69.3353,69.4735,69.6093,69.7423,69.8722,69.9987,70.121,70.2386,70.3504,70.4555,70.5525,70.5976", "s": "0.108126,0.108166,0.108275,0.108421,0.108605,0.108826,0.109083,0.109378,0.109708,0.110073,0.110473,0.110907,0.111375,0.111875,0.112406,0.112967,0.113558,0.114177,0.114822,0.115493,0.116188,0.116904,0.117641,0.118397,0.119169,0.119955,0.120755,0.121565,0.122385,0.123212,0.124044,0.124879,0.125716,0.126554,0.12739,0.128224,0.129054,0.129879,0.130698,0.13151,0.132315,0.133111,0.133898,0.134676,0.135444,0.136203,0.136952,0.137691,0.138422,0.139143,0.139855,0.14056,0.141256,0.141947,0.142631,0.14331,0.143985,0.144657,0.145327,0.145996,0.146666,0.147337,0.148012,0.14869,0.149374,0.150065,0.150764,0.151472,0.15219,0.15292,0.153663,0.154419,0.155189,0.155974,0.156775,0.157592,0.158425,0.159275,0.160142,0.161026,0.161926,0.162842,0.163775,0.164722,0.165684,0.166659,0.167647,0.168646,0.169655,0.170673,0.171698,0.172729,0.173763,0.174799,0.175836,0.176871,0.177903,0.178929,0.179947,0.180955,0.181951,0.182934,0.183899,0.184847,0.185774,0.186678,0.187558,0.188411,0.189236,0.19003,0.190791,0.191518,0.19221,0.192864,0.193479,0.194053,0.194586,0.195077,0.195523,0.195925,0.196281,0.196592,0.196855,0.197072,0.197241,0.197363,0.197437,0.197464,0.197445,0.197378,0.197266,0.197109,0.196907,0.196662,0.196375,0.196046,0.195677,0.195269,0.194825,0.194344,0.19383,0.193283,0.192706,0.1921,0.191467,0.190808,0.190127,0.189425,0.188703,0.187964,0.187209,0.186442,0.185663,0.184874,0.184079,0.183277,0.182472,0.181666,0.180859,0.180054,0.179253,0.178457,0.177668,0.176887,0.176116,0.175357,0.17461,0.173877,0.17316,0.172459,0.171776,0.171111,0.170466,0.169841,0.169237,0.168655,0.168095,0.167558,0.167044,0.166553,0.166085,0.16564,0.165218,0.164819,0.164442,0.164087,0.163753,0.163439,0.163144,0.162867,0.162608,0.162365,0.162137,0.161923,0.161721,0.161532,0.161352,0.161183,0.161022,0.16087,0.160726,0.16059,0.160462,0.160343,0.160234,0.160138,0.160056,0.159992,0.15995,0.159934,0.159951,0.160007,0.160112,0.160274,0.160505,0.160819,0.16123,0.161477"}, "P": {"age": "24,24.5,25.5,26.5,27.5,28.5,29.5,30.5,31.5,32.5,33.5,34.5,35.5,36.5,37.5,38.5,39.5,40.5,41.5,42.5,43.5,44.5,45.5,46.5,47.5,48.5,49.5,50.5,51.5,52.5,53.5,54.5,55.5,56.5,57.5,58.5,59.5,60.5,61.5,62.5,63.5,64.5,65.5,66.5,67.5,68.5,69.5,70.5,71.5,72.5,73.5,74.5,75.5,76.5,77.5,78.5,79.5,80.5,81.5,82.5,83.5,84.5,85.5,86.5,87.5,88.5,89.5,90.5,91.5,92.5,93.5,94.5,95.5,96.5,97.5,98.5,99.5,100.5,101.5,102.5,103.5,104.5,105.5,106.5,107.5,108.5,109.5,110.5,111.5,112.5,113.5,114.5,115.5,116.5,117.5,118.5,119.5,120.5,121.5,122.5,123.5,124.5,125.5,126.5,127.5,128.5,129.5,130.5,131.5,132.5,133.5,134.5,135.5,136.5,137.5,138.5,139.5,140.5,141.5,142.5,143.5,144.5,145.5,146.5,147.5,148.5,149.5,150.5,151.5,152.5,153.5,154.5,155.5,156.5,157.5,158.5,159.5,160.5,161.5,162.5,163.5,164.5,165.5,166.5,167.5,168.5,169.5,170.5,171.5,172.5,173.5,174.5,175.5,176.5,177.5,178.5,179.5,180.5,181.5,182.5,183.5,184.5,185.5,186.5,187.5,188.5,189.5,190.5,191.5,192.5,193.5,194.5,195.5,196.5,197.5,198.5,199.5,200.5,201.5,202.5,203.5,204.5,205.5,206.5,207.5,208.5,209.5,210.5,211.5,212.5,213.5,214.5,215.5,216.5,217.5,218.5,219.5,220.5,221.5,222.5,223.5,224.5,225.5,226.5,227.5,228.5,229.5,230.5,231.5,232.5,233.5,234.5,235.5,236.5,237.5,238.5,239.5,240", "l": "-0.73534,-0.752207,-0.784234,-0.814096,-0.841936,-0.867889,-0.892103,-0.914719,-0.935877,-0.955723,-0.974383,-0.991981,-1.00864,-1.02447,-1.03957,-1.05404,-1.06795,-1.08137,-1.09438,-1.10702,-1.11934,-1.13137,-1.14314,-1.15466,-1.16596,-1.17703,-1.18787,-1.19848,-1.20885,-1.21897,-1.2288,-1.23833,-1.24754,-1.25639,-1.26486,-1.27293,-1.28055,-1.28769,-1.29433,-1.30044,-1.30599,-1.31095,-1.31529,-1.31899,-1.32204,-1.3244,-1.32606,-1.32702,-1.32726,-1.32676,-1.32554,-1.32358,-1.32089,-1.31747,-1.31333,-1.30849,-1.30295,-1.29673,-1.28986,-1.28236,-1.27424,-1.26555,-1.2563,-1.24653,-1.23627,-1.22555,-1.21441,-1.20288,-1.19101,-1.17882,-1.16635,-1.15365,-1.14075,-1.12768,-1.11449,-1.1012,-1.08786,-1.0745,-1.06115,-1.04785,-1.03462,-1.0215,-1.00852,-0.995707,-0.983087,-0.970686,-0.958529,-0.946641,-0.935042,-0.923756,-0.912801,-0.902198,-0.891963,-0.882113,-0.872665,-0.863633,-0.855031,-0.846873,-0.83917,-0.831935,-0.825178,-0.818909,-0.813138,-0.807873,-0.803123,-0.798898,-0.795203,-0.792048,-0.789435,-0.787374,-0.785871,-0.78493,-0.784558,-0.784759,-0.78554,-0.786904,-0.788858,-0.791403,-0.794546,-0.798291,-0.802641,-0.8076,-0.81317,-0.819357,-0.826161,-0.833586,-0.841635,-0.850307,-0.859608,-0.869534,-0.880089,-0.891271,-0.903079,-0.915514,-0.928569,-0.942246,-0.956538,-0.97144,-0.986947,-1.00305,-1.01974,-1.03701,-1.05485,-1.07323,-1.09216,-1.11161,-1.13155,-1.15198,-1.17287,-1.19418,-1.21591,-1.23801,-1.26045,-1.28319,-1.30621,-1.32946,-1.3529,-1.37648,-1.40015,-1.42388,-1.44759,-1.47125,-1.49479,-1.51816,-1.54129,-1.56412,-1.5866,-1.60866,-1.63023,-1.65125,-1.67165,-1.69138,-1.71036,-1.72854,-1.74586,-1.76224,-1.77764,-1.79201,-1.80528,-1.81742,-1.82837,-1.83809,-1.84655,-1.85372,-1.85957,-1.86407,-1.86721,-1.86898,-1.86937,-1.86839,-1.86603,-1.86233,-1.85729,-1.85095,-1.84333,-1.8345,-1.82448,-1.81334,-1.80115,-1.78798,-1.7739,-1.75901,-1.74339,-1.72716,-1.71041,-1.69327,-1.67585,-1.6583,-1.64075,-1.62333,-1.60621,-1.58953,-1.57347,-1.55818,-1.54385,-1.53064,-1.51875,-1.51336", "m": "12.055,12.1346,12.291,12.4447,12.5962,12.7462,12.8952,13.0436,13.1918,13.3402,13.4891,13.6388,13.7894,13.9411,14.0941,14.2484,14.4043,14.5617,14.7206,14.8812,15.0434,15.2072,15.3726,15.5396,15.7082,15.8782,16.0498,16.2228,16.3972,16.5729,16.7499,16.9283,17.1078,17.2886,17.4705,17.6536,17.8378,18.0231,18.2096,18.3971,18.5857,18.7754,18.9663,19.1583,19.3515,19.5459,19.7415,19.9384,20.1367,20.3364,20.5375,20.7401,20.9444,21.1503,21.358,21.5675,21.7789,21.9923,22.2079,22.4256,22.6456,22.868,23.0929,23.3204,23.5505,23.7834,24.0192,24.2579,24.4996,24.7445,24.9926,25.244,25.4988,25.757,26.0187,26.284,26.553,26.8256,27.1019,27.382,27.6659,27.9537,28.2452,28.5406,28.8398,29.1429,29.4498,29.7605,30.0749,30.3931,30.7149,31.0403,31.3693,31.7017,32.0374,32.3765,32.7187,33.0639,33.4121,33.763,34.1166,34.4727,34.8312,35.1918,35.5544,35.9188,36.2849,36.6524,37.0211,37.3909,37.7615,38.1327,38.5043,38.8761,39.2477,39.6191,39.99,40.3601,40.7292,41.097,41.4634,41.828,42.1906,42.5511,42.9091,43.2644,43.6168,43.9661,44.312,44.6544,44.9929,45.3274,45.6578,45.9837,46.305,46.6216,46.9331,47.2396,47.5408,47.8366,48.1269,48.4114,48.6902,48.963,49.2299,49.4908,49.7454,49.9939,50.2362,50.4722,50.702,50.9254,51.1426,51.3535,51.5582,51.7568,51.9493,52.1357,52.3162,52.4908,52.6597,52.823,52.9808,53.1333,53.2806,53.4228,53.5603,53.6931,53.8214,53.9454,54.0654,54.1816,54.2941,54.4032,54.5092,54.6122,54.7126,54.8104,54.9061,54.9998,55.0917,55.1822,55.2714,55.3595,55.4469,55.5336,55.62,55.7062,55.7925,55.8789,55.9657,56.053,56.141,56.2297,56.3192,56.4096,56.501,56.5932,56.6863,56.7803,56.8749,56.9701,57.0656,57.1613,57.2568,57.3518,57.4458,57.5384,57.6291,57.7173,57.8023,57.8833,57.9597,58.0304,58.0945,58.151,58.1988,58.219", "s": "0.107399,0.10774,0.108477,0.109281,0.110144,0.111061,0.112023,0.113023,0.114056,0.115115,0.116193,0.117286,0.118387,0.119492,0.120596,0.121695,0.122785,0.123863,0.124927,0.125973,0.127,0.128006,0.12899,0.129951,0.130889,0.131802,0.132692,0.133559,0.134403,0.135226,0.136028,0.136811,0.137576,0.138324,0.139058,0.139779,0.14049,0.141191,0.141885,0.142574,0.14326,0.143944,0.144629,0.145317,0.146009,0.146707,0.147412,0.148127,0.148852,0.14959,0.15034,0.151105,0.151885,0.152682,0.153495,0.154326,0.155174,0.156041,0.156927,0.157831,0.158753,0.159693,0.160651,0.161627,0.162619,0.163628,0.164651,0.165689,0.16674,0.167802,0.168876,0.169959,0.17105,0.172147,0.173249,0.174355,0.175462,0.176568,0.177673,0.178774,0.17987,0.180958,0.182037,0.183105,0.18416,0.185201,0.186225,0.187231,0.188218,0.189183,0.190124,0.191041,0.191932,0.192796,0.19363,0.194434,0.195207,0.195947,0.196653,0.197325,0.197961,0.198561,0.199123,0.199648,0.200134,0.200581,0.200988,0.201356,0.201684,0.201971,0.202218,0.202425,0.202591,0.202717,0.202803,0.202848,0.202854,0.20282,0.202747,0.202636,0.202486,0.202299,0.202074,0.201814,0.201517,0.201185,0.200819,0.200419,0.199987,0.199522,0.199027,0.198501,0.197946,0.197363,0.196753,0.196116,0.195455,0.194769,0.194061,0.19333,0.19258,0.191809,0.191021,0.190216,0.189395,0.18856,0.187712,0.186852,0.185983,0.185104,0.184219,0.183328,0.182432,0.181534,0.180635,0.179736,0.17884,0.177947,0.177059,0.176179,0.175307,0.174446,0.173597,0.172761,0.171941,0.171137,0.170352,0.169588,0.168844,0.168125,0.167429,0.16676,0.166118,0.165504,0.164921,0.164368,0.163847,0.163359,0.162905,0.162486,0.162101,0.161753,0.16144,0.161164,0.160924,0.160721,0.160554,0.160423,0.160329,0.160269,0.160245,0.160254,0.160296,0.16037,0.160474,0.160607,0.160768,0.160955,0.161166,0.161399,0.161652,0.161923,0.162209,0.162509,0.162819,0.163138,0.163463,0.163791,0.16412,0.164447,0.164771,0.165088,0.165398,0.165698,0.165985,0.16626,0.16652,0.166645"}}};
if (typeof module === "object" && module && module.exports) module.exports = GIZI_CDC_DATA;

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

// ============================================================================
// AUTO KLINIK — MESIN STATUS GIZI ANAK (v0.12.0). TANPA ANGKA KLINIS.
// Ambang & kategori dari gizi-rules.js; tabel LMS dari gizi-who-data.js.
// Algoritme mengikuti paket resmi WHO "anthro" (0–5 th) dan "anthroplus" (5–19 th):
//  z = ((y/M)^L - 1)/(S*L); indeks berbasis berat (BB/U, BB/TB, IMT/U) memakai koreksi
//  z di luar ±3 (jarak SD2–SD3); PB/U·TB/U tanpa koreksi; z dibulatkan 2 desimal.
// ============================================================================
function createGiziEngine(DATA, RULES, CDC) {
  const cache = {};
  function table(key, sex) {
    const id = key + sex;
    if (cache[id]) return cache[id];
    const t = DATA[key] && DATA[key][sex];
    if (!t) return null;
    const arr = (s) => s.split(",").map(Number);
    return (cache[id] = { start: t.start, step: t.step, n: t.n, l: arr(t.l), m: arr(t.m), s: arr(t.s) });
  }
  const r2 = (z) => Math.round(z * 100) / 100 + 0; // + 0: -0 menjadi 0
  // Pembulatan setengah ke atas (round_up di anthro).
  const roundUp = (x) => Math.floor(x + 0.5);

  function zRaw(y, L, M, S) {
    return Math.abs(L) < 1e-12 ? Math.log(y / M) / S : (Math.pow(y / M, L) - 1) / (S * L);
  }
  function zAdj(y, L, M, S) {
    const z = zRaw(y, L, M, S);
    const sd = (k) => M * Math.pow(1 + L * S * k, 1 / L);
    if (z > 3) return 3 + (y - sd(3)) / (sd(3) - sd(2));
    if (z < -3) return -3 + (y - sd(-3)) / (sd(-2) - sd(-3));
    return z;
  }
  // LMS pada baris i (+ interpolasi linear ke baris i+1 sebesar frac).
  function lmsAt(t, i, frac) {
    if (i < 0 || i >= t.n) return null;
    if (!(frac > 0)) return { L: t.l[i], M: t.m[i], S: t.s[i] };
    if (i + 1 >= t.n) return null;
    const f = (a) => a[i] + frac * (a[i + 1] - a[i]);
    return { L: f(t.l), M: f(t.m), S: f(t.s) };
  }
  function lmsByIndex(t, x) {
    // x = posisi pada tabel (umur/panjang); baris bawah = trunc, sama seperti anthro.
    const pos = (x - t.start) / t.step;
    const i = Math.floor(pos + 1e-9);
    const frac = pos - i;
    return lmsAt(t, i, frac < 1e-9 ? 0 : frac);
  }

  function sexCode(v) {
    const t = String(v == null ? "" : v).trim().toLowerCase();
    if (!t) return null;
    if (/^(l|lk|laki|laki-laki|laki laki|pria|male|m|1)$/.test(t) || /^laki/.test(t)) return "L";
    if (/^(p|pr|perempuan|wanita|female|f|w|2)$/.test(t) || /^perem/.test(t)) return "P";
    return null;
  }

  function pilihBatas(batas, v) {
    for (const b of batas) {
      if (b.lt != null && v < b.lt) return b;
      if (b.le != null && v <= b.le) return b;
      if (b.lt == null && b.le == null) return b;
    }
    return batas[batas.length - 1];
  }
  function kategori(indeksKey, z) {
    return pilihBatas(RULES.indeks[indeksKey].batas, r2(z));
  }
  function flagged(indeksKey, z) {
    const f = RULES.indeks[indeksKey].flag;
    return f ? z < f.lt || z > f.gt : false;
  }
  // Persentil dari z (fungsi distribusi normal baku).
  function persentil(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
    const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? (1 - p) * 100 : p * 100;
  }

  // Hitung satu z-score. jenis: "BBU" | "TBU" | "BBTB" | "IMTU". Mengembalikan null bila di luar tabel.
  function zscore(jenis, sex, ageDays, bbKg, tbCm) {
    const balita = ageDays / 30.4375 < RULES.batas_balita_bulan;
    const days = roundUp(ageDays);
    const months = ageDays / 30.4375;
    const pb = days < RULES.batas_pb_tb_hari;
    let t, x, y, adj;
    if (jenis === "BBU") {
      if (!(bbKg > 0)) return null;
      y = bbKg;
      adj = true;
      if (balita) (t = table("wfa06", sex)), (x = days);
      else return null;
    } else if (jenis === "TBU") {
      if (!(tbCm > 0)) return null;
      y = tbCm;
      adj = false;
      if (balita) (t = table("lhfa06", sex)), (x = days);
      else (t = table("hfa07", sex)), (x = months);
    } else if (jenis === "IMTU") {
      if (!(bbKg > 0 && tbCm > 0)) return null;
      y = bbKg / Math.pow(tbCm / 100, 2);
      adj = true;
      if (balita) (t = table("bfa06", sex)), (x = days);
      else (t = table("bfa07", sex)), (x = months);
    } else if (jenis === "BBTB") {
      if (!balita || !(bbKg > 0 && tbCm > 0)) return null;
      y = bbKg;
      adj = true;
      t = table(pb ? "wfl06" : "wfh06", sex);
      x = tbCm;
    } else return null;
    if (!t) return null;
    const lms = lmsByIndex(t, x);
    if (!lms) return null;
    const z = (adj ? zAdj : zRaw)(y, lms.L, lms.M, lms.S);
    return Number.isFinite(z) ? { z: r2(z), nilai: y } : null;
  }

  // input: { sex: "L"|"P"|teks, ageDays, bbKg, tbCm }
  function assess(input) {
    const sex = sexCode(input.sex);
    const ageDays = Number(input.ageDays);
    const bbKg = Number(input.bbKg) || 0;
    const tbCm = Number(input.tbCm) || 0;
    const out = { ok: false, sex, ageDays, anak: false, kelompok: null, pengukuran: null, items: [], kurang: [] };
    if (!Number.isFinite(ageDays) || ageDays < 0) {
      out.kurang.push("umur");
      return out;
    }
    const months = ageDays / 30.4375;
    out.anak = months / 12 < RULES.umur_maks_tahun;
    if (!out.anak) return out;
    out.kelompok = months < RULES.batas_balita_bulan ? "balita" : "anak";
    out.pengukuran = roundUp(ageDays) < RULES.batas_pb_tb_hari ? "PB" : "TB";
    if (!sex) out.kurang.push("jenis kelamin");
    if (!(bbKg > 0)) out.kurang.push("BB");
    if (!(tbCm > 0)) out.kurang.push(out.pengukuran);
    if (!sex) return out;
    for (const row of RULES.tampil[out.kelompok]) {
      const key = row.indeks;
      const jenis = key.startsWith("IMTU") ? "IMTU" : key;
      const r = zscore(jenis, sex, ageDays, bbKg, tbCm);
      const def = RULES.indeks[key];
      if (!r) {
        out.items.push({ key, label: def.label, nama: def.nama, utama: !!row.utama, z: null });
        continue;
      }
      const b = kategori(key, r.z);
      out.items.push({
        key,
        label: key === "TBU" ? (out.pengukuran === "PB" ? "PB/U" : "TB/U") : key === "BBTB" ? (out.pengukuran === "PB" ? "BB/PB" : "BB/TB") : def.label,
        nama: def.nama,
        utama: !!row.utama,
        z: r.z,
        nilai: r.nilai,
        persentil: persentil(r.z),
        kategori: b.kategori,
        en: b.en,
        level: b.level,
        catatan: b.catatan || "",
        flag: flagged(key, r.z),
      });
    }
    out.ok = out.items.some((i) => i.z != null);
    const bbtb = out.items.find((i) => i.key === "BBTB");
    out.idai = idai({ sex, ageDays, bbKg, tbCm }, bbtb ? bbtb.z : null).items;
    return out;
  }

  // ---- IDAI ANP 2011 dengan CDC 2000 (pelengkap) ----
  const cdcCache = {};
  function cdcTable(key, sex) {
    const id = key + sex;
    if (cdcCache[id]) return cdcCache[id];
    const t = CDC && CDC[key] && CDC[key][sex];
    if (!t) return null;
    const arr = (s) => s.split(",").map(Number);
    return (cdcCache[id] = { age: arr(t.age), l: arr(t.l), m: arr(t.m), s: arr(t.s) });
  }
  // LMS CDC pada umur (bulan), interpolasi linear antar titik tabel.
  function cdcLms(t, bulan) {
    const a = t.age;
    if (!(bulan >= a[0] && bulan <= a[a.length - 1])) return null;
    let i = 0;
    while (i < a.length - 2 && a[i + 1] <= bulan) i++;
    const f = a[i + 1] === a[i] ? 0 : Math.min(1, (bulan - a[i]) / (a[i + 1] - a[i]));
    const g = (x) => x[i] + f * (x[i + 1] - x[i]);
    return { L: g(t.l), M: g(t.m), S: g(t.s) };
  }
  // BB ideal: median BB pada umur ketika TB pasien = median TB (umur tinggi). Di atas median
  // TB umur tertinggi tabel dipakai umur tertinggi (dewasa).
  function bbIdealCdc(sex, tbCm) {
    const tb = cdcTable("tb", sex),
      bb = cdcTable("bb", sex);
    if (!tb || !bb || !(tbCm > 0) || tbCm < tb.m[0]) return null;
    let umurTinggi = tb.age[tb.age.length - 1],
      lewat = true;
    for (let i = 0; i + 1 < tb.m.length; i++)
      if (tbCm >= tb.m[i] && tbCm <= tb.m[i + 1]) {
        const f = tb.m[i + 1] === tb.m[i] ? 0 : (tbCm - tb.m[i]) / (tb.m[i + 1] - tb.m[i]);
        umurTinggi = tb.age[i] + f * (tb.age[i + 1] - tb.age[i]);
        lewat = false;
        break;
      }
    const lms = cdcLms(bb, umurTinggi);
    return lms ? { kg: lms.M, umurTinggiBulan: umurTinggi, lewat } : null;
  }
  function imtCdc(sex, bulan, bbKg, tbCm) {
    const t = cdcTable("bmi", sex);
    if (!t || !(bbKg > 0 && tbCm > 0)) return null;
    const lms = cdcLms(t, bulan);
    if (!lms) return null;
    const imt = bbKg / Math.pow(tbCm / 100, 2);
    const z = zRaw(imt, lms.L, lms.M, lms.S);
    const p = Math.round(persentil(z) * 10) / 10;
    const b = pilihBatas(RULES.idai.imt_cdc.batas, p);
    return { label: RULES.idai.imt_cdc.label, imt, z: r2(z), persentil: p, kategori: b.kategori, level: b.level };
  }
  // input sama dengan assess; whoBbtbZ = z BB/TB WHO (untuk anak 2–5 th).
  function idai(input, whoBbtbZ) {
    const sex = sexCode(input.sex);
    const bulan = Number(input.ageDays) / 30.4375;
    const bbKg = Number(input.bbKg) || 0,
      tbCm = Number(input.tbCm) || 0;
    const R = RULES.idai;
    const out = { items: [] };
    if (!R || !CDC || !sex || !(bulan >= 0) || bulan / 12 >= RULES.umur_maks_tahun) return out;
    if (bulan >= RULES.batas_balita_bulan) {
      const ideal = bbIdealCdc(sex, tbCm);
      if (ideal && bbKg > 0) {
        const persen = Math.round((bbKg / ideal.kg) * 1000) / 10;
        const b = pilihBatas(R.waterlow.batas, persen);
        out.items.push({ key: "WATERLOW", label: R.waterlow.label, persen, bbIdeal: Math.round(ideal.kg * 10) / 10, lewat: ideal.lewat, kategori: b.kategori, level: b.level });
        if (persen > R.cek_imt_persen_bbi) {
          const m = imtCdc(sex, bulan, bbKg, tbCm);
          // IDAI: penentu kelebihan berat = IMT/U CDC, bukan % BB ideal.
          if (m) {
            Object.assign(out.items[0], { catatan: R.catatan_imt, kategori: R.kategori_bila_cek_imt.kategori, level: R.kategori_bila_cek_imt.level });
            out.items.push({ key: "IMT_CDC", utama: true, ...m });
          }
        }
      }
    } else if (bulan >= R.cek_imt_mulai_bulan && whoBbtbZ != null && whoBbtbZ > R.cek_imt_z_balita) {
      const m = imtCdc(sex, bulan, bbKg, tbCm);
      if (m) out.items.push({ key: "IMT_CDC", ...m });
    }
    return out;
  }

  // Umur (hari) dari tanggal lahir & tanggal periksa (ms UTC tengah malam).
  function ageDaysFrom(lahirMs, periksaMs) {
    return Math.round((periksaMs - lahirMs) / 86400000);
  }

  return { zscore, assess, kategori, persentil, sexCode, ageDaysFrom, zRaw, zAdj, idai, bbIdealCdc, imtCdc };
}
if (typeof module === "object" && module && module.exports) module.exports = createGiziEngine;

// Potongan UI STATUS GIZI ANAK (v0.12.1: + baris IDAI/CDC 2000); disisipkan build ke dalam IIFE userscript (memakai pasienAktif, escapePreviewHtml, parseWeightKg).
  // ===== STATUS GIZI ANAK (v0.12.0) — HANYA MENAMPILKAN di Paket Resep, tidak mengisi/menyimpan =====
  let akgEngine = null;
  const akgE = () => akgEngine || (akgEngine = createGiziEngine(GIZI_WHO_DATA, GIZI_RULES, GIZI_CDC_DATA));
  const akgState = {}; // isian manual JK/TB per halaman kunjungan, hanya di memori

  function akgParseTgl(v) {
    const t = String(v == null ? "" : v).trim();
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    let y, mo, d;
    if (m) [y, mo, d] = [m[1], m[2], m[3]].map(Number);
    else if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) [d, mo, y] = [m[1], m[2], m[3]].map(Number);
    else return null;
    if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return Date.UTC(y, mo - 1, d);
  }

  // Jenis kelamin, PB/TB, tanggal lahir dari store Medisin (nama kolom dicari, tidak ditebak satu).
  function readGiziPasien() {
    const p = pasienAktif() || null;
    const out = { sex: null, tbCm: 0, lahirMs: null, periksaMs: null, sumberSex: "", sumberLahir: "" };
    if (!p) return out;
    const objs = [["", p]];
    for (const k of ["pasien", "users", "user", "data_pasien", "patient", "kunjungan"]) if (p[k] && typeof p[k] === "object") objs.push([k + ".", p[k]]);
    const find = (re, conv) => {
      for (const [pre, o] of objs)
        for (const [k, v] of Object.entries(o)) {
          if (!re.test(k) || v == null || typeof v === "object") continue;
          const c = conv(v);
          if (c != null) return { v: c, key: pre + k };
        }
      return null;
    };
    const sx = find(/^jenis_?kelamin$|^jk$|^gender$|^sex$|kelamin/i, (v) => akgE().sexCode(v));
    if (sx) Object.assign(out, { sex: sx.v, sumberSex: sx.key });
    const lahir = find(/^(tgl|tanggal)_?lahir$|lahir|birth|^dob$/i, akgParseTgl);
    if (lahir) Object.assign(out, { lahirMs: lahir.v, sumberLahir: lahir.key });
    const kunj = find(/^(tgl|tanggal)_?(kunjungan|daftar|registrasi|periksa|pelayanan)$|kunjungan_entrytime|entrytime|tgl_masuk|tanggal_masuk/i, akgParseTgl);
    if (kunj) out.periksaMs = kunj.v;
    const tb = Number(String(p.tinggi_badan ?? "").replace(",", "."));
    if (tb >= 30 && tb <= 230) out.tbCm = tb;
    return out;
  }

  function akgEnsureStyle() {
    if (document.getElementById("ak-gizi-style")) return;
    const st = document.createElement("style");
    st.id = "ak-gizi-style";
    st.textContent = `
    .akg{margin-top:8px!important;padding:8px 9px!important;border:1px solid #cbd5e1!important;border-radius:10px!important;background:#f8fafc!important;font:500 12px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif!important;color:#1e293b!important;}
    .akg-head{display:flex!important;justify-content:space-between!important;gap:6px!important;font-weight:700!important;margin-bottom:5px!important;}
    .akg-src{font-weight:500!important;color:#64748b!important;font-size:10.5px!important;}
    .akg-inp{display:flex!important;flex-wrap:wrap!important;gap:8px!important;margin-bottom:5px!important;align-items:center!important;}
    .akg-inp label{display:flex!important;gap:4px!important;align-items:center!important;color:#475569!important;}
    .akg-inp select,.akg-inp input{font:600 12px system-ui,sans-serif!important;padding:2px 4px!important;border:1px solid #94a3b8!important;border-radius:6px!important;background:#fff!important;color:#0f172a!important;height:auto!important;}
    .akg-inp input{width:62px!important;}
    .akg-row{display:flex!important;flex-wrap:wrap!important;align-items:center!important;gap:6px!important;padding:2px 0!important;}
    .akg-row b{min-width:58px!important;}
    .akg-z{color:#475569!important;font-variant-numeric:tabular-nums!important;min-width:64px!important;}
    .akg-chip{padding:1px 7px!important;border-radius:999px!important;font-weight:700!important;font-size:11.5px!important;}
    .akg-normal .akg-chip{background:#dcfce7!important;color:#166534!important;}
    .akg-waspada .akg-chip{background:#fef3c7!important;color:#92400e!important;}
    .akg-bahaya .akg-chip{background:#fee2e2!important;color:#991b1b!important;}
    .akg-info .akg-chip{background:#e0f2fe!important;color:#075985!important;}
    .akg-flag{color:#b91c1c!important;font-weight:700!important;font-size:11px!important;}
    .akg-note{margin-top:4px!important;color:#64748b!important;font-size:10.5px!important;}
    .akg-sub{margin-top:5px!important;padding-top:4px!important;border-top:1px dashed #cbd5e1!important;font-weight:700!important;color:#334155!important;font-size:11px!important;}
    .akg-utama{font-size:10px!important;color:#0369a1!important;font-weight:700!important;}`;
    document.head.appendChild(st);
  }

  // Pasang kotak di `el`. getBbKg() = BB dari kolom berat badan Paket Resep. Mengembalikan fungsi refresh.
  function renderGiziBox(el, getBbKg, ageInfo) {
    const noop = () => {};
    if (!el) return noop;
    try {
      const E = akgE();
      const pas = readGiziPasien();
      const now = new Date();
      const periksaMs = pas.periksaMs || Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      let ageDays = null,
        ageNote = "";
      if (pas.lahirMs != null && periksaMs >= pas.lahirMs) {
        ageDays = E.ageDaysFrom(pas.lahirMs, periksaMs);
        ageNote = "umur dari tanggal lahir";
      } else if (ageInfo) {
        ageDays = (ageInfo.years || 0) * 365.25 + (ageInfo.months || 0) * 30.4375 + (ageInfo.days || 0);
        ageNote = "umur dari identitas (perkiraan)";
      }
      if (ageDays == null || ageDays / 365.25 >= GIZI_RULES.umur_maks_tahun) {
        el.style.display = "none";
        return noop;
      }
      akgEnsureStyle();
      const stKey = location.pathname;
      const st = (akgState[stKey] = akgState[stKey] || {});
      const pbtb = Math.floor(ageDays + 0.5) < GIZI_RULES.batas_pb_tb_hari ? "PB" : "TB";
      el.style.display = "";
      el.innerHTML = `<div class="akg">
        <div class="akg-head"><span>📏 Status gizi anak</span><span class="akg-src">Permenkes 2/2020 (WHO) + IDAI</span></div>
        <div class="akg-inp">
          <label>JK <select data-akg="sex"><option value="">?</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></label>
          <label>${pbtb} <input data-akg="tb" type="number" min="30" max="230" step="0.1" inputmode="decimal" placeholder="—"> cm</label>
        </div>
        <div class="akg-res"></div>
        <div class="akg-note"></div>
      </div>`;
      const sexEl = el.querySelector('[data-akg="sex"]'),
        tbEl = el.querySelector('[data-akg="tb"]'),
        resEl = el.querySelector(".akg-res"),
        noteEl = el.querySelector(".akg-note");
      sexEl.value = st.sex || pas.sex || "";
      tbEl.value = st.tb || (pas.tbCm ? String(pas.tbCm) : "");
      const fz = (z) => (z > 0 ? "+" : "") + (Math.abs(z) < 0.005 ? "0.00" : z.toFixed(2));
      const refresh = () => {
        try {
          const bb = Number(getBbKg()) || 0;
          const tb = Number(String(tbEl.value).replace(",", ".")) || 0;
          const r = E.assess({ sex: sexEl.value, ageDays, bbKg: bb, tbCm: tb });
          const rows = r.items
            .filter((i) => i.z != null)
            .map(
              (i) =>
                `<div class="akg-row akg-${i.level}"><b>${escapePreviewHtml(i.label)}</b><span class="akg-z">z ${fz(i.z)}</span><span class="akg-chip">${escapePreviewHtml(i.kategori)}</span>` +
                (i.utama ? '<span class="akg-utama">utama</span>' : "") +
                (i.flag ? '<span class="akg-flag">⚠ cek ulang ukuran/input</span>' : "") +
                (i.catatan ? `<span class="akg-z">${escapePreviewHtml(i.catatan)}</span>` : "") +
                "</div>",
            );
          const idaiRows = (r.idai || []).map(
            (i) =>
              `<div class="akg-row akg-${i.level}"><b>${escapePreviewHtml(i.key === "WATERLOW" ? "BB/TB" : "IMT/U")}</b><span class="akg-z">` +
              (i.key === "WATERLOW" ? `${i.persen}% BBI` : `P${i.persentil}`) +
              `</span><span class="akg-chip">${escapePreviewHtml(i.kategori)}</span>` +
              (i.utama ? '<span class="akg-utama">utama</span>' : "") +
              (i.key === "WATERLOW" ? `<span class="akg-z">BB ideal ${i.bbIdeal} kg${i.lewat ? " (TB ≥ dewasa)" : ""}</span>` : "") +
              (i.catatan ? `<span class="akg-z">${escapePreviewHtml(i.catatan)}</span>` : "") +
              "</div>",
          );
          if (rows.length) rows.unshift('<div class="akg-sub" style="margin-top:0!important;padding-top:0!important;border-top:0!important">Permenkes 2/2020 (WHO)</div>');
          if (idaiRows.length) rows.push('<div class="akg-sub">IDAI (CDC 2000)</div>', ...idaiRows);
          const miss = r.kurang.length ? `Isi ${r.kurang.join(", ")} untuk hitung lengkap.` : "";
          resEl.innerHTML = rows.join("") || `<div class="akg-z">${escapePreviewHtml(miss || "Belum bisa dihitung (di luar rentang tabel WHO).")}</div>`;
          noteEl.textContent = [rows.length ? miss : "", `${ageNote}; ${pbtb === "PB" ? "PB diukur berbaring (<2 th)" : "TB diukur berdiri"}. Hanya info, tidak disimpan.`]
            .filter(Boolean)
            .join(" ");
        } catch (e) {
          resEl.textContent = "Status gizi gagal dihitung.";
        }
      };
      sexEl.addEventListener("change", () => {
        st.sex = sexEl.value;
        refresh();
      });
      tbEl.addEventListener("input", () => {
        st.tb = tbEl.value;
        refresh();
      });
      refresh();
      return refresh;
    } catch (e) {
      el.style.display = "none";
      return noop;
    }
  }

  const MAIN_MENU = [
    {
      id: "auto-klinik-resume-dx",
      icon: "🧪",
      label: "RESUME + DIAGNOSIS + RESEP",
      desc: "Resume, diagnosis dari keluhan, lalu Paket Resep · Alt+R",
      primary: true,
      run: () => runTemplate("resume-diagnosis"),
    },
    {
      id: "auto-klinik-resume",
      icon: "📋",
      label: "RESUME",
      desc: "Anamnesa, kesadaran, prognosa, layanan, status pulang",
      run: () => runTemplate("resume"),
    },
    {
      id: "auto-klinik-paket-obat",
      icon: "💊",
      label: "PAKET RESEP GOLONGAN",
      desc: "Pilih obat & racikan sesuai umur/BB · Alt+P",
      run: () => whenPasienReady(() => renderMedicationGroupPackagePicker()),
    },
    {
      id: "auto-klinik-vaksin",
      icon: "💉",
      label: "CEK VAKSIN",
      desc: "Status imunisasi anak & jadwal kejar (hanya tampil)",
      run: () => openVaksinPanel(),
    },
    {
      id: "auto-klinik-simpan",
      icon: "💾",
      label: "SIMPAN SEMUA",
      desc: "Simpan Diagnosa, Resep, BHP, Tindakan · Alt+S",
      run: () => saveAll(),
    },
    {
      id: "auto-klinik-next",
      icon: "⏭️",
      label: "PASIEN BERIKUTNYA",
      desc: "Buka antrean & panggil pasien menunggu · Alt+N",
      anywhere: true,
      run: () => goNextPatient(),
    },
    {
      id: "auto-klinik-otomatis",
      icon: "⚙️",
      label: "JALAN OTOMATIS",
      desc: autoRunLabel(),
      toggle: true,
      keepOpen: true,
      anywhere: true,
      run: () => toggleAutoRun(),
    },
  ];

  function closeMainSubmenu() {
    const submenu = document.getElementById("auto-klinik-submenu");
    if (!submenu) return;
    submenu.classList.remove("ak-open");
    submenu.setAttribute("aria-hidden", "true");
  }

  function ensureButtonMounted() {
    const existing = document.getElementById("auto-klinik-box");
    // v0.6.0: tombol di semua halaman Medisin (bukan hanya pelayanan pasien).
    if (!isMedisinPage()) {
      existing?.remove();
      return;
    }
    if (existing?.isConnected) return;

    const mountRoot = document.body || document.documentElement;
    if (!mountRoot) return;

    const box = document.createElement("div");
    box.id = "auto-klinik-box";
    box.setAttribute("data-auto-klinik", "1");
    // v10.0.8: menu muncul DI ATAS tombol utama, jadi tombol tidak bergeser saat menu dibuka.
    const menuButton = (m) =>
      `<button id="${m.id}" type="button"${m.primary ? ' class="ak-primary"' : m.toggle ? ` class="ak-toggle ${autoRunEnabled() ? "ak-on" : "ak-off"}" role="switch" aria-checked="${autoRunEnabled()}"` : ""}>` +
      `<span class="ak-ico">${m.icon}</span>` +
      `<span class="ak-txt"><span>${escapePreviewHtml(m.label)}</span><small>${escapePreviewHtml(m.desc)}</small></span>` +
      (m.toggle ? '<span class="ak-sw" aria-hidden="true"></span>' : "") +
      `</button>`;
    box.innerHTML = `
      <div class="ak-menu">
        <div id="auto-klinik-submenu" class="ak-submenu" aria-hidden="true">
          <div class="ak-sub-head"><span>Auto Klinik</span><span>v${escapePreviewHtml(VERSION)}</span></div>
          <div class="ak-sub-note">Buka pasien dari antrean poli (tab DOKTER) dulu.</div>
          ${MAIN_MENU.map(menuButton).join("")}
        </div>
        <button id="auto-klinik-main" type="button">${mainButtonHtml(taskRunning ? "Berjalan" : null)}</button>
      </div>`;
    mountRoot.appendChild(box);
    if (taskRunning) box.querySelector("#auto-klinik-main").disabled = true;
    makeLauncherDraggable(box);
    applyLauncherPos(box);
    if (akLocked()) {
      // Dikunci jarak jauh: hanya tombol abu-abu bergembok, menu tidak bisa dibuka.
      box.classList.add("ak-locked");
      box.querySelector("#auto-klinik-main").innerHTML = "🔒 AUTO KLINIK dikunci";
      box.querySelector("#auto-klinik-main").addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        showPinPanel(box);
      });
      return;
    }
    const endText = sessionEndText();
    if (endText) {
      const note = document.createElement("div");
      note.className = "ak-sub-note";
      note.textContent = `🔒 Terkunci otomatis pukul ${endText} (7 jam); buka lagi dengan PIN.`;
      box.querySelector("#auto-klinik-submenu .ak-sub-note")?.after(note);
    }
    if (remoteLocked() || sessionStart()) {
      // Tombol untuk mengunci perangkat ini sekarang (buka lagi dengan PIN).
      const relock = document.createElement("button");
      relock.type = "button";
      relock.className = "ak-relock";
      relock.textContent = "🔒 Kunci sekarang di perangkat ini";
      relock.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        setLocalOpen(false);
        setSessionStart(Date.now() - SESSION_MS);
        remountLauncher();
        reportDevice(true);
        notify("AUTO KLINIK dikunci lagi di perangkat ini.", "warn", 6000);
      });
      box.querySelector("#auto-klinik-submenu")?.appendChild(relock);
    }

    const submenu = box.querySelector("#auto-klinik-submenu");
    box.querySelector("#auto-klinik-main")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const isOpen = submenu.classList.toggle("ak-open");
      submenu.classList.toggle("ak-offpage", !isMedicalRecordCreatePage());
      // v0.12.5: batasi tinggi menu ke ruang yang tersedia di arah menu dibuka.
      if (isOpen) {
        const r = box.querySelector("#auto-klinik-main").getBoundingClientRect();
        const space = box.classList.contains("ak-pos-top") ? window.innerHeight - r.bottom : r.top;
        submenu.style.setProperty("--ak-sub-max", `${Math.max(160, Math.floor(space - 20))}px`);
      }
      submenu.setAttribute("aria-hidden", isOpen ? "false" : "true");
    });

    for (const item of MAIN_MENU) {
      box.querySelector(`#${item.id}`)?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!item.keepOpen) closeMainSubmenu();
        if (akLocked()) return notify(lockMessage(), "warn", 6000);
        if (!item.anywhere && !isTargetPage())
          return notify("Buka pasien dari antrean poli (tab DOKTER) dulu.", "warn", 6000);
        try {
          Promise.resolve(item.run()).catch((e) => notify(`${item.label}: ${e?.message || e}`, "error", 12000));
        } catch (e) {
          notify(`${item.label}: ${e?.message || e}`, "error", 12000);
        }
      });
    }
  }

  function hookSpaNavigation() {
    // Medisin adalah SPA: rute berganti lewat pushState/replaceState
    // tanpa reload halaman, jadi launcher dicek ulang setiap perpindahan rute.
    if (window.__AUTO_ISPA_SPA_HOOKED__) return;
    window.__AUTO_ISPA_SPA_HOOKED__ = true;

    for (const method of ["pushState", "replaceState"]) {
      const original = history[method];
      history[method] = function () {
        const result = original.apply(this, arguments);
        window.dispatchEvent(new Event("auto-ispa-route-change"));
        return result;
      };
    }

    const recheck = () => {
      setTimeout(ensureButtonMounted, 50);
      setTimeout(ensureButtonMounted, 250);
    };
    window.addEventListener("popstate", recheck);
    window.addEventListener("hashchange", recheck);
    window.addEventListener("auto-ispa-route-change", recheck);
    window.addEventListener("pageshow", recheck);
  }

  // v10.0.8: satu keluarga huruf sistem (lebih nyaman dibaca di HP & desktop).
  const AK_FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';

  const STYLES = `
    /* ---------- Launcher (kanan bawah, di atas tombol TEAM CHAT Medisin) ---------- */
    #auto-klinik-box{position:fixed!important;right:16px!important;bottom:56px!important;z-index:2147483644!important;
      display:flex!important;flex-direction:column!important;align-items:flex-end!important;gap:8px!important;
      width:auto!important;max-width:calc(100vw - 24px)!important;box-sizing:border-box!important;
      font-family:${AK_FONT}!important;pointer-events:none!important;}
    #auto-klinik-box .ak-menu{display:flex!important;flex-direction:column!important;align-items:flex-end!important;gap:8px!important;}
    #auto-klinik-box .ak-menu > *{pointer-events:auto!important;}
    #auto-klinik-main{display:inline-flex!important;align-items:center!important;gap:8px!important;min-height:44px!important;
      padding:10px 14px 10px 16px!important;border:0!important;border-radius:999px!important;
      background:linear-gradient(135deg,#fb923c,#ea580c)!important;color:#fff!important;
      font:700 14px/1 ${AK_FONT}!important;letter-spacing:.2px!important;white-space:nowrap!important;
      cursor:pointer!important;touch-action:manipulation!important;box-sizing:border-box!important;
      box-shadow:0 6px 18px rgba(234,88,12,.32),0 2px 6px rgba(15,23,42,.12)!important;}
    #auto-klinik-main .ak-ver{font:600 10.5px/1 ${AK_FONT}!important;padding:3px 7px!important;border-radius:999px!important;
      background:rgba(255,255,255,.22)!important;color:#fff!important;}
    #auto-klinik-main:hover{filter:brightness(1.06)!important;}
    #auto-klinik-main:disabled{cursor:wait!important;background:#64748b!important;box-shadow:0 4px 12px rgba(15,23,42,.2)!important;}
    #auto-klinik-submenu{display:none!important;}
    #auto-klinik-submenu.ak-open{display:flex!important;flex-direction:column!important;gap:6px!important;
      width:min(300px,calc(100vw - 24px))!important;padding:8px!important;border:1px solid #e2e8f0!important;border-radius:16px!important;
      background:#fff!important;box-shadow:0 14px 36px rgba(15,23,42,.2)!important;box-sizing:border-box!important;
      max-height:var(--ak-sub-max,calc(100vh - 80px))!important;overflow-y:auto!important;overscroll-behavior:contain!important;-webkit-overflow-scrolling:touch!important;}
    #auto-klinik-submenu .ak-sub-head{display:flex!important;justify-content:space-between!important;align-items:center!important;
      padding:4px 6px 2px!important;font:700 11px/1.3 ${AK_FONT}!important;color:#64748b!important;letter-spacing:.5px!important;text-transform:uppercase!important;}
    #auto-klinik-submenu .ak-sub-note{display:none!important;}
    #auto-klinik-submenu.ak-offpage .ak-sub-note{display:block!important;margin:0 2px 2px!important;padding:8px 10px!important;border-radius:10px!important;
      background:#fffbeb!important;color:#92400e!important;font:600 12px/1.4 ${AK_FONT}!important;}
    #auto-klinik-submenu button{display:flex!important;align-items:center!important;gap:10px!important;width:100%!important;min-height:48px!important;
      margin:0!important;padding:9px 12px!important;text-align:left!important;border:1px solid #e2e8f0!important;border-radius:12px!important;
      background:#fff!important;color:#0f172a!important;font:700 13.5px/1.25 ${AK_FONT}!important;cursor:pointer!important;
      touch-action:manipulation!important;box-sizing:border-box!important;box-shadow:none!important;}
    #auto-klinik-submenu button:hover{background:#fff7ed!important;border-color:#fdba74!important;}
    #auto-klinik-submenu button .ak-ico{flex:none!important;width:22px!important;text-align:center!important;font-size:17px!important;line-height:1!important;}
    #auto-klinik-submenu button .ak-txt{display:flex!important;flex-direction:column!important;gap:2px!important;min-width:0!important;}
    #auto-klinik-submenu button small{font:500 11.5px/1.3 ${AK_FONT}!important;color:#64748b!important;white-space:normal!important;}
    #auto-klinik-submenu button.ak-primary{background:#f97316!important;border-color:#ea580c!important;color:#fff!important;}
    #auto-klinik-submenu button.ak-primary small{color:#ffedd5!important;}
    #auto-klinik-submenu button.ak-primary:hover{background:#ea580c!important;}

    /* ---------- Notifikasi (kiri bawah; ketuk untuk menutup) ---------- */
    #ak-notify-stack{position:fixed!important;left:12px!important;bottom:12px!important;z-index:2147483647!important;
      display:flex!important;flex-direction:column!important;gap:8px!important;max-width:min(380px,calc(100vw - 24px))!important;
      pointer-events:none!important;}
    .ai-notify{display:flex!important;gap:9px!important;align-items:flex-start!important;padding:10px 12px!important;border-radius:12px!important;
      color:#fff!important;font:500 12.5px/1.42 ${AK_FONT}!important;box-shadow:0 8px 24px rgba(15,23,42,.24)!important;
      pointer-events:auto!important;cursor:pointer!important;word-break:break-word!important;}
    .ai-notify .ak-ni{flex:none!important;font-weight:800!important;}
    .ai-notify.success{background:#15803d!important}
    .ai-notify.error{background:#b91c1c!important}
    .ai-notify.warn{background:#b45309!important}
    .ai-notify.info{background:#1d4ed8!important}

    /* ---------- Overlay & kartu Paket Resep ---------- */
    #ak-medgroup-picker{position:fixed!important;inset:0!important;z-index:2147483646!important;
      background:rgba(15,23,42,.45)!important;display:flex!important;align-items:center!important;justify-content:center!important;
      font-family:${AK_FONT}!important;}
    .ak-rp-card{width:min(680px,calc(100vw - 24px))!important;max-height:calc(100vh - 40px)!important;overflow:auto!important;
      background:#fff!important;border-radius:16px!important;padding:16px!important;box-shadow:0 24px 60px rgba(15,23,42,.35)!important;
      box-sizing:border-box!important;color:#0f172a!important;}
    .ak-rp-title{font:800 18px/1.25 ${AK_FONT}!important;color:#0f172a!important}
    .ak-rp-sub{font:500 13px/1.45 ${AK_FONT}!important;color:#64748b!important;margin-top:4px!important}
    .ak-rp-x{flex:none!important;width:36px!important;height:36px!important;border:0!important;border-radius:10px!important;background:#f1f5f9!important;
      color:#475569!important;font:400 24px/1 ${AK_FONT}!important;cursor:pointer!important;}
    .ak-rp-x:hover{background:#e2e8f0!important;}
    .ak-rp-label{margin-bottom:6px!important;font:800 11px/1.3 ${AK_FONT}!important;color:#64748b!important;letter-spacing:.4px!important;}

    /* ---------- Paket Resep: isi ---------- */
    .akm-dx-row{font:500 12.5px/1.5 ${AK_FONT}!important;color:#334155!important;display:flex!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;padding:2px 0!important;}
    .akm-dx-del{flex:none!important;width:28px!important;height:28px!important;border:1px solid #fecaca!important;border-radius:999px!important;background:#fff1f2!important;color:#dc2626!important;font:700 13px/1 ${AK_FONT}!important;cursor:pointer!important;padding:0!important;}
    .akm-dx-del:hover{background:#dc2626!important;color:#fff!important;}
    .akm-dx-saved{flex:none!important;font:600 10.5px/1.4 ${AK_FONT}!important;color:#64748b!important;background:#f1f5f9!important;border-radius:999px!important;padding:2px 8px!important;}
    .akm-dx-row b{color:#0f172a!important;}
    .akm-dx-role{font:700 10px/1.4 ${AK_FONT}!important;color:#0369a1!important;background:#f0f9ff!important;border:1px solid #bae6fd!important;
      border-radius:999px!important;padding:0 6px!important;margin-right:4px!important;}
    .akm-dxp{margin-top:8px!important;padding:8px 10px!important;border:1px dashed #93c5fd!important;border-radius:10px!important;
      background:#eff6ff!important;color:#1e3a8a!important;font:500 12.5px/1.5 ${AK_FONT}!important;}
    .akm-dxp b{color:#0f172a!important;}
    .akm-dxp small{color:#475569!important;}
    .akm-dxp.none{border-color:#cbd5e1!important;background:#f8fafc!important;color:#64748b!important;}
    .akm-dxp-head{display:flex!important;align-items:center!important;gap:6px!important;font-weight:700!important;margin-bottom:2px!important;}
    .akm-dxp-tag{margin-left:auto!important;padding:1px 8px!important;border-radius:999px!important;background:#2563eb!important;color:#fff!important;
      font:700 10.5px/1.5 ${AK_FONT}!important;}
    .akm-dxp-tag.ok{background:#16a34a!important;}
    .akm-sync:empty{display:none!important;}
    .akm-sync{color:#15803d!important;font-weight:600!important;}
    .akm-vitals{margin-top:6px!important;font:600 12px/1.5 ${AK_FONT}!important;color:#334155!important;}
    .akm-vflag{display:inline-block!important;margin:3px 4px 0 0!important;padding:1px 7px!important;border-radius:999px!important;font:700 11px/1.5 ${AK_FONT}!important;}
    .akm-vflag.warn{background:#fef3c7!important;color:#92400e!important;}
    .akm-vflag.danger{background:#fee2e2!important;color:#b91c1c!important;}
    .ak-package-choice{display:flex!important;align-items:center!important;gap:9px!important;padding:10px 12px!important;border:1px solid #e2e8f0!important;
      border-radius:10px!important;background:#fff!important;cursor:pointer!important;font-weight:700!important;}
    .ak-package-choice input{flex:none!important;width:18px!important;height:18px!important;margin:0!important;accent-color:#f97316!important;}
    .ak-package-anamnesis{display:block!important;width:100%!important;margin-top:7px!important;padding:10px 12px!important;border:1px solid #cbd5e1!important;
      border-radius:10px!important;background:#fff!important;color:#0f172a!important;font:500 13px/1.45 ${AK_FONT}!important;box-sizing:border-box!important;resize:vertical!important;}
    .ak-package-anamnesis:focus{outline:none!important;border-color:#f97316!important;box-shadow:0 0 0 3px rgba(249,115,22,.14)!important;}
    .ak-package-suggestion{margin-top:8px!important;}
    .ak-package-suggestion-box{padding:10px 12px!important;border:1px solid #ddd6fe!important;border-radius:10px!important;background:#f5f3ff!important;
      color:#3b0764!important;font:500 12px/1.6 ${AK_FONT}!important;}
    .ak-package-suggestion-box .ak-live-preview-title{color:#6d28d9!important;margin-bottom:4px!important;}
    .ak-package-suggestion-warn{margin-top:6px!important;color:#92400e!important;font:600 11px/1.4 ${AK_FONT}!important;}
    .ak-suggest-badge{flex:none!important;margin-left:auto!important;padding:2px 7px!important;border-radius:999px!important;background:#7c3aed!important;color:#fff!important;
      font:700 10px/1.4 ${AK_FONT}!important;font-style:normal!important;}

    /* ---------- Paket Resep: tata letak kartu ---------- */
    .ak-rp-card.akm{display:flex!important;flex-direction:column!important;width:min(1120px,calc(100vw - 32px))!important;max-width:none!important;
      height:min(900px,calc(100vh - 32px))!important;max-height:none!important;padding:0!important;overflow:hidden!important;background:#f1f5f9!important;}
    .akm-head{display:flex!important;justify-content:space-between!important;align-items:flex-start!important;gap:12px!important;
      padding:14px 18px!important;background:#fff!important;border-bottom:1px solid #e2e8f0!important;}
    .akm-head .ak-rp-title{font-size:19px!important;}
    .akm-head .ak-rp-sub{font-size:12.5px!important;line-height:1.5!important;}
    .akm-body{flex:1!important;min-height:0!important;overflow:auto!important;padding:14px!important;display:grid!important;gap:12px!important;
      grid-template-columns:minmax(0,5fr) minmax(0,7fr)!important;align-items:start!important;}
    .akm-col{display:flex!important;flex-direction:column!important;gap:12px!important;min-width:0!important;}
    .akm-sec{background:#fff!important;border:1px solid #e2e8f0!important;border-radius:14px!important;padding:12px 14px!important;min-width:0!important;
      box-shadow:0 1px 2px rgba(15,23,42,.04)!important;}
    .akm-preview{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;}
    .akm-sec-title{display:flex!important;align-items:center!important;gap:8px!important;margin:0 0 10px!important;
      font:800 13px/1.3 ${AK_FONT}!important;color:#0f172a!important;letter-spacing:.2px!important;}
    .akm-sec-title small{font-weight:600!important;color:#94a3b8!important;}
    .akm-count{margin-left:auto!important;padding:2px 9px!important;border-radius:999px!important;background:#f97316!important;color:#fff!important;font-size:11px!important;}
    .akm-count:empty{display:none!important;}
    .akm-link{margin-left:auto!important;border:0!important;background:transparent!important;color:#ea580c!important;
      font:700 12px ${AK_FONT}!important;cursor:pointer!important;padding:2px 4px!important;}
    .akm-hint{margin-top:8px!important;color:#64748b!important;font:500 11.5px/1.45 ${AK_FONT}!important;}
    .akm-stats{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:8px!important;}
    .akm-stat{display:flex!important;flex-direction:column!important;gap:4px!important;padding:9px 10px!important;border:1px solid #e2e8f0!important;
      border-radius:10px!important;background:#f8fafc!important;min-width:0!important;}
    .akm-stat > span:first-child{font:700 10.5px ${AK_FONT}!important;color:#64748b!important;text-transform:uppercase!important;letter-spacing:.4px!important;}
    .akm-stat b{font:800 16px/1.2 ${AK_FONT}!important;color:#0f172a!important;}
    .akm-stat-bb{cursor:text!important;}
    .akm-bb{display:flex!important;align-items:baseline!important;gap:4px!important;}
    .akm-bb input{width:100%!important;min-width:0!important;padding:0!important;border:0!important;border-bottom:2px solid #f97316!important;
      border-radius:0!important;background:transparent!important;font:800 16px/1.2 ${AK_FONT}!important;color:#0f172a!important;outline:none!important;}
    .akm-bb i{font:700 12px ${AK_FONT}!important;color:#64748b!important;font-style:normal!important;}
    .akm-cat{align-self:flex-start!important;padding:2px 9px!important;border-radius:999px!important;font-size:13px!important;}
    .akm-cat.adult{background:#ffedd5!important;color:#9a3412!important;}
    .akm-cat.child{background:#dbeafe!important;color:#1d4ed8!important;}
    .akm-missing{color:#b45309!important;}
    .akm-cat.akm-missing{background:#fef3c7!important;}
    .akm .ak-package-anamnesis{margin-top:0!important;min-height:64px!important;}
    .akm-items{display:flex!important;flex-direction:column!important;gap:12px!important;}
    .ak-package-choice.akm-age-blocked{opacity:.45!important;cursor:not-allowed!important;}
    .ak-package-choice.akm-no-stock small{color:#c62828!important;font-weight:700!important;}
    .akm-group-title{margin:0 0 6px!important;font:800 10.5px ${AK_FONT}!important;color:#64748b!important;text-transform:uppercase!important;letter-spacing:.5px!important;}
    .akm-choices{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important;}
    .akm .ak-package-choice{min-height:40px!important;padding:7px 10px!important;gap:9px!important;font:600 13px/1.3 ${AK_FONT}!important;color:#1e293b!important;}
    .akm .ak-package-choice:hover{border-color:#cbd5e1!important;}
    .akm .ak-package-choice.akm-suggested{border-color:#c4b5fd!important;}
    .akm .ak-package-choice.akm-on{border-color:#f97316!important;background:#fff7ed!important;box-shadow:inset 3px 0 0 #f97316!important;}
    .akm-name{display:flex!important;flex-direction:column!important;min-width:0!important;}
    .akm-name small{font:500 11px/1.3 ${AK_FONT}!important;color:#64748b!important;}
    .akm .ak-package-suggestion-box{font-size:12px!important;}
    .akm-foot{display:flex!important;align-items:center!important;gap:12px!important;padding:12px 18px!important;background:#fff!important;
      border-top:1px solid #e2e8f0!important;box-shadow:0 -4px 14px rgba(15,23,42,.06)!important;}
    .akm-selected{flex:1!important;min-width:0!important;font:500 12px/1.4 ${AK_FONT}!important;color:#475569!important;
      display:-webkit-box!important;-webkit-line-clamp:2!important;-webkit-box-orient:vertical!important;overflow:hidden!important;}
    .akm-selected b{color:#ea580c!important;}
    .akm-actions{display:flex!important;gap:8px!important;flex:none!important;}
    .akm-btn-ghost,.akm-btn-primary{min-height:44px!important;padding:10px 18px!important;border-radius:12px!important;cursor:pointer!important;
      font:700 14px ${AK_FONT}!important;touch-action:manipulation!important;}
    .akm-btn-ghost{border:1px solid #cbd5e1!important;background:#fff!important;color:#475569!important;}
    .akm-btn-ghost:hover{background:#f8fafc!important;}
    .akm-btn-primary{border:1px solid #ea580c!important;background:#f97316!important;color:#fff!important;}
    .akm-btn-primary:hover{background:#ea580c!important;}
    @media (max-width:860px){
      .akm-body{display:flex!important;flex-direction:column!important;align-items:stretch!important;padding:10px!important;gap:10px!important;}
      .akm-col{display:contents!important;}
      .akm-pasien{order:1!important}.akm-diagnosis{order:2!important}.akm-anamnesa{order:3!important}
      .akm-obat{order:4!important}.akm-tindakan{order:5!important}.akm-preview{order:6!important}
    }
    @media (max-width:600px){
      #ak-medgroup-picker{align-items:stretch!important;}
      .ak-rp-card.akm{width:100vw!important;height:100%!important;border-radius:0!important;}
      .akm-head{padding:12px 14px!important;}
      .akm-head .ak-rp-sub{display:none!important;}
      .akm-choices{grid-template-columns:minmax(0,1fr)!important;}
      .akm-stat b,.akm-bb input{font-size:15px!important;}
      .akm-foot{flex-direction:column!important;align-items:stretch!important;padding:10px 12px!important;gap:8px!important;}
      .akm-actions > *{flex:1!important;}
    }

    /* ---------- Preview obat terpilih ---------- */
    .ak-package-live-preview{margin-top:0!important;}
    .ak-package-preview-meta{margin:0 0 10px!important;padding:10px 12px!important;border-radius:10px!important;background:#fff!important;
      border:1px solid #e2e8f0!important;font:600 13px/1.55 ${AK_FONT}!important;color:#334155!important;}
    .ak-live-preview-box{padding:12px!important;border:1px solid #fed7aa!important;border-radius:14px!important;background:#fffaf5!important;}
    .ak-live-preview-head{display:flex!important;justify-content:space-between!important;gap:10px!important;align-items:flex-start!important;}
    .ak-live-preview-title{font:800 13px/1.3 ${AK_FONT}!important;color:#9a3412!important;}
    .ak-live-preview-sub{font:500 11px/1.4 ${AK_FONT}!important;color:#64748b!important;margin-top:2px!important;}
    .ak-live-preview-count{flex:none!important;padding:3px 9px!important;border-radius:999px!important;background:#f97316!important;color:#fff!important;font:800 11px ${AK_FONT}!important;}
    .ak-preview-section{margin-top:12px!important;}
    .ak-live-preview-row.akr-compact{grid-template-columns:minmax(0,1fr)!important;gap:2px!important;}
    .akr-name b{font-size:13px!important;}
    .akr-signa{font-size:12.5px!important;color:#334155!important;line-height:1.45!important;}
    .akr-kg{display:inline-block!important;font-size:11.5px!important;color:#0f766e!important;font-weight:600!important;}
    .akr-head{display:flex!important;justify-content:space-between!important;align-items:baseline!important;gap:8px!important;flex-wrap:wrap!important;}
    .akr-form{font-size:11.5px!important;font-weight:700!important;color:#9a3412!important;background:#ffedd5!important;border-radius:999px!important;padding:1px 8px!important;}
    .akr-ing{margin-top:4px!important;font-size:12.5px!important;color:#0f172a!important;line-height:1.5!important;}
    .akr-caution{margin:0 0 8px!important;padding:8px 10px!important;border:1px solid #fcd34d!important;background:#fffbeb!important;border-radius:10px!important;font-size:12px!important;color:#78350f!important;line-height:1.45!important;}
    .akm-dx-row.akm-dx-deleting > span:first-child{text-decoration:line-through!important;color:#94a3b8!important;}
    .akm-dx-undo{flex:none!important;border:1px solid #cbd5e1!important;border-radius:999px!important;background:#fff!important;color:#334155!important;font-size:11px!important;padding:3px 8px!important;cursor:pointer!important;}
    .ak-live-preview-row{display:grid!important;grid-template-columns:minmax(0,1.35fr) minmax(180px,.85fr)!important;gap:12px!important;
      padding:11px 12px!important;border:1px solid #e2e8f0!important;border-radius:10px!important;background:#fff!important;margin-top:7px!important;
      font:500 12px/1.45 ${AK_FONT}!important;color:#334155!important;}
    .ak-live-preview-racikan{padding:11px 12px!important;border:1px solid #e2e8f0!important;border-radius:10px!important;background:#fff!important;
      margin-top:7px!important;font:500 12px/1.5 ${AK_FONT}!important;color:#334155!important;}
    .ak-live-preview-row b,.ak-live-preview-racikan b{font-size:13px!important;color:#0f172a!important;}
    .ak-live-preview-row small,.ak-live-preview-racikan small{display:block!important;margin-top:3px!important;color:#64748b!important;font-weight:500!important;}
    .ak-preview-empty{padding:11px 12px!important;border:1px dashed #cbd5e1!important;border-radius:10px!important;color:#64748b!important;
      background:#f8fafc!important;font:500 12px/1.4 ${AK_FONT}!important;}
    .ak-preview-notes{margin-top:12px!important;padding:10px 12px!important;border:1px solid #fde68a!important;border-radius:10px!important;
      background:#fffbeb!important;color:#92400e!important;font:500 12px/1.5 ${AK_FONT}!important;}
    @media (max-width:767px){.ak-live-preview-row{grid-template-columns:1fr!important;}}
  `;

  const DRUGMAP_STYLES = `
    #ak-drugmap{position:fixed!important;inset:0!important;z-index:2147483646!important;display:flex!important;align-items:center!important;
      justify-content:center!important;padding:12px!important;background:rgba(15,23,42,.45)!important;font-family:${AK_FONT}!important;box-sizing:border-box!important;}
    #ak-drugmap .akd-card{width:min(460px,100%)!important;max-height:min(560px,calc(100vh - 24px))!important;display:flex!important;flex-direction:column!important;
      gap:10px!important;padding:16px!important;border-radius:16px!important;background:#fff!important;color:#0f172a!important;
      box-shadow:0 20px 50px rgba(15,23,42,.35)!important;box-sizing:border-box!important;}
    #ak-drugmap .akd-title{font:700 16px/1.3 ${AK_FONT}!important;}
    #ak-drugmap .akd-sub{font:400 13px/1.45 ${AK_FONT}!important;color:#475569!important;}
    #ak-drugmap input{width:100%!important;min-height:40px!important;padding:8px 10px!important;border:1px solid #cbd5e1!important;border-radius:10px!important;
      font:400 14px/1.3 ${AK_FONT}!important;color:#0f172a!important;background:#fff!important;box-sizing:border-box!important;}
    #ak-drugmap .akd-list{display:flex!important;flex-direction:column!important;gap:6px!important;overflow:auto!important;min-height:60px!important;}
    #ak-drugmap .akd-opt{display:flex!important;justify-content:space-between!important;align-items:center!important;gap:10px!important;min-height:40px!important;
      padding:8px 10px!important;border:1px solid #e2e8f0!important;border-radius:10px!important;background:#f8fafc!important;color:#0f172a!important;
      font:600 13px/1.3 ${AK_FONT}!important;text-align:left!important;cursor:pointer!important;}
    #ak-drugmap .akd-opt:hover{background:#ffedd5!important;border-color:#fb923c!important;}
    #ak-drugmap .akd-opt small{flex:none!important;font:400 12px/1.2 ${AK_FONT}!important;color:#64748b!important;}
    #ak-drugmap .akd-empty{padding:14px 8px!important;font:400 13px/1.4 ${AK_FONT}!important;color:#64748b!important;text-align:center!important;}
    #ak-drugmap .akd-foot{display:flex!important;justify-content:space-between!important;align-items:center!important;gap:10px!important;}
    #ak-drugmap .akd-hint{font:400 12px/1.3 ${AK_FONT}!important;color:#64748b!important;}
    #ak-drugmap #ak-drugmap-skip{min-height:36px!important;padding:6px 12px!important;border:1px solid #cbd5e1!important;border-radius:10px!important;
      background:#fff!important;color:#334155!important;font:600 13px/1 ${AK_FONT}!important;cursor:pointer!important;}
  `;


  // ============================================================
  // 9. ALUR CEPAT (v0.4.0, permintaan dokter 2026-11-17)
  //    resep ulang, edukasi per diagnosis, surat sakit, jalan otomatis,
  //    pasien berikutnya, shortcut keyboard, SIMPAN SEMUA
  // ============================================================

  // ---------------- EDUKASI PER DIAGNOSIS (pure, diuji) ----------------
  // Teks singkat untuk kolom Edukasi (pasien.rl_edukasi). Hanya diisi bila kosong.
  const EDUKASI = {
    ISPA: "Istirahat cukup, perbanyak minum air hangat, pakai masker, tutup mulut saat batuk.",
    FARINGITIS: "Perbanyak minum air hangat, hindari gorengan/es/pedas, istirahat cukup.",
    TONSILITIS: "Habiskan antibiotik sesuai aturan, minum air hangat, hindari gorengan/es.",
    SINUSITIS: "Habiskan antibiotik, cuci hidung dengan air garam, hindari debu/asap.",
    OMA: "Jaga telinga tetap kering, jangan mengorek telinga, habiskan antibiotik.",
    RINITIS_ALERGI: "Hindari pencetus (debu, dingin, bulu hewan), pakai masker.",
    ASMA: "Hindari pencetus, segera ke IGD bila sesak berat atau tidak membaik.",
    KONJUNGTIVITIS: "Jangan mengucek mata, cuci tangan, handuk/sapu tangan tidak dipakai bersama.",
    HORDEOLUM: "Kompres hangat 3-4x sehari, jangan dipencet, jaga kebersihan kelopak mata.",
    GEA: "Minum oralit/air sedikit-sedikit tapi sering, makan lunak, cuci tangan. Segera kembali bila lemas atau tidak bisa minum.",
    DISENTRI: "Minum cukup, makan lunak, cuci tangan sebelum makan. Kembali bila BAB darah bertambah atau lemas.",
    TIFOID: "Tirah baring, makan lunak rendah serat, habiskan antibiotik, kontrol 3 hari.",
    DISPEPSIA: "Makan teratur porsi kecil, hindari pedas/asam/kopi, jangan langsung berbaring setelah makan.",
    GASTRITIS: "Makan teratur porsi kecil, hindari pedas/asam/kopi/rokok, kelola stres.",
    NYERI_PERUT: "Makan lunak, minum cukup. Segera kembali bila nyeri makin hebat, muntah terus, atau demam tinggi.",
    KONSTIPASI: "Perbanyak sayur, buah, dan air putih, olahraga ringan.",
    FEVER: "Kompres hangat, minum cukup, istirahat. Kontrol bila demam lebih dari 3 hari.",
    MYALGIA: "Istirahat cukup, kompres hangat bagian yang pegal, peregangan ringan.",
    LBP: "Hindari mengangkat beban berat, perbaiki posisi duduk, kompres hangat.",
    OA_GENU: "Kurangi berat badan bila berlebih, hindari jongkok/naik turun tangga berlebihan.",
    GOUT: "Kurangi jeroan, seafood, emping, dan minuman manis; minum air putih cukup.",
    HIPERURISEMIA: "Kurangi jeroan, seafood, emping, dan minuman manis; minum air putih cukup.",
    CEPHALGIA: "Istirahat dan tidur cukup, kurangi layar/gadget, minum cukup.",
    VERTIGO: "Bangun dari tidur perlahan, hindari gerakan kepala mendadak, hati-hati jatuh.",
    DERMATITIS: "Jangan digaruk, hindari sabun/bahan pencetus, jaga kulit tetap lembap.",
    URTIKARIA: "Hindari pencetus (makanan/obat tertentu), jangan digaruk.",
    TINEA: "Jaga kulit tetap kering, ganti pakaian berkeringat, handuk tidak dipakai bersama.",
    PANU: "Jaga kulit tetap kering, ganti pakaian berkeringat, oles obat sampai bersih.",
    MILIARIA: "Pakai baju tipis yang menyerap keringat, mandi teratur, hindari gerah.",
    VARICELLA: "Jangan digaruk/dipecahkan, isolasi di rumah sampai lenting kering, potong kuku.",
    ZOSTER: "Jangan dipecahkan, jaga lesi tetap kering dan bersih, istirahat cukup.",
    HERPES_LABIALIS: "Jangan dipecahkan, hindari berbagi alat makan.",
    ABSES: "Jaga luka tetap bersih, jangan dipencet, habiskan antibiotik.",
    ISK: "Minum air putih minimal 2 liter, jangan menahan kencing, habiskan antibiotik.",
    DISMENORE: "Kompres hangat perut bawah, istirahat cukup.",
    PULPITIS: "Sikat gigi 2x sehari, kontrol ke dokter gigi untuk perawatan gigi.",
    STOMATITIS: "Perbanyak sayur dan buah, minum cukup, jaga kebersihan mulut.",
    HELMINTHIASIS: "Cuci tangan sebelum makan, potong kuku, pakai alas kaki.",
    HEMOROID: "Perbanyak serat dan air putih, jangan mengejan terlalu kuat, jangan duduk terlalu lama.",
    ANEMIA: "Perbanyak makanan tinggi zat besi (daging, hati, sayur hijau), minum tablet tambah darah dengan air putih.",
    PARESTESIA: "Hindari posisi yang menekan saraf terlalu lama; kontrol gula darah bila diabetes.",
    HT: "Kurangi garam, olahraga teratur, minum obat rutin, kontrol tensi berkala.",
    DM: "Kurangi gula dan nasi, olahraga teratur, minum obat rutin, kontrol gula darah berkala.",
    DISLIPIDEMIA: "Kurangi gorengan, santan, dan jeroan, olahraga teratur.",
    IMUNISASI: "Demam ringan setelah imunisasi wajar; kompres dan beri obat penurun panas bila perlu.",
  };
  for (const d of DIAGNOSIS_TEMPLATES) if (d.edu && !EDUKASI[d.key]) EDUKASI[d.key] = d.edu;
  const EDUKASI_UMUM = "Minum obat sesuai aturan. Kontrol bila keluhan tidak membaik dalam 3 hari atau memberat.";

  // Kode ICD di halaman -> teks edukasi (tanpa dobel). (pure, diuji)
  function educationForCodes(codes, templates = DIAGNOSIS_TEMPLATES) {
    const out = [];
    for (const code of codes || []) {
      const dx = (templates || []).find((d) => (d.icd || []).some((c) => icdCodeMatches(c, code)));
      const t = dx && EDUKASI[dx.key];
      if (t && !out.includes(t)) out.push(t);
    }
    if (!out.length) return EDUKASI_UMUM;
    return out.join(" ");
  }

  // Isi kolom Edukasi (Rencana Lanjutan) bila masih kosong. Tersimpan saat dokter SUBMIT.
  async function fillEducation() {
    const p = needPasien();
    if (!isBlank(p.rl_edukasi)) return { kept: String(p.rl_edukasi).slice(0, 40) };
    const codes = selectedIcdEntries().map((e) => e.code);
    if (!codes.length) return false;
    setReactive(p, "rl_edukasi", educationForCodes(codes));
    LOG("Edukasi terisi (belum disimpan)");
    return true;
  }

  // ---------------- RIWAYAT KUNJUNGAN ----------------
  // Kunjungan terakhir SEBELUM kunjungan ini yang punya diagnosa/resep. (pure, diuji)
  function pickLastVisit(list, currentId) {
    const when = (v) => String(v?.tgl_kunjungan || v?.kunjungan_entrytime || v?.tgl_antrian || "");
    return (
      (Array.isArray(list) ? list : [])
        .filter((v) => v && String(v.id_kunjungan) !== String(currentId))
        .filter((v) => (v.resep || []).length || (v.icdx || []).length)
        .sort((a, b) => when(b).localeCompare(when(a)))[0] || null
    );
  }

  // Ringkasan kunjungan: diagnosa + obat satuan (racikan dihitung saja). (pure, diuji)
  function summarizeVisit(v) {
    const icdx = [];
    for (const d of v?.icdx || []) {
      const code = String(d?.icd_kode || d?.icdx || "").trim().toUpperCase();
      if (code && !icdx.some((x) => x.code === code)) icdx.push({ code, en: String(d?.en || d?.icdx_kasus || "").trim() });
    }
    const drugs = [];
    let racikan = 0;
    for (const r of v?.resep || []) {
      if (String(r?.is_racikan ?? "0") !== "0") {
        racikan++;
        continue;
      }
      const name = String(r?.produk_nm || "").trim();
      if (!name) continue;
      drugs.push({
        name,
        base: splitProductPrefix(name).base,
        qty: Number(r?.resep_qty) > 0 ? Number(r.resep_qty) : 1,
        signa: String(r?.resep_signa || "").trim(),
      });
    }
    const date = String(v?.tgl_kunjungan || v?.kunjungan_entrytime || "").slice(0, 10);
    return { date, icdx, drugs, racikan };
  }

  // ---------------- SURAT SAKIT ----------------
  // "2026-11-17" + n hari (pure, diuji).
  function addDaysIso(iso, n) {
    const [y, m, d] = String(iso).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(n || 0)));
    return dt.toISOString().slice(0, 10);
  }
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  // ---------------- PASIEN BERIKUTNYA ----------------
  // Baris antrean pertama yang masih menunggu poli (201/202). (pure, diuji)
  function nextWaitingRow(rows, currentId) {
    return (
      (Array.isArray(rows) ? rows : []).find(
        (r) =>
          [201, 202].includes(Number(r?.status?.status_id ?? r?.status_antrian)) &&
          String(r?.kunjungan?.id_kunjungan) !== String(currentId || ""),
      ) || null
    );
  }

  // ---------------- DIALOG KONFIRMASI ----------------
  // lines: array teks; buttons: [{label, value, primary}] -> Promise<value|null>
  function askChoice(title, lines, buttons) {
    return new Promise((resolve) => {
      document.getElementById("ak-confirm")?.remove();
      const shade = document.createElement("div");
      shade.id = "ak-confirm";
      shade.innerHTML = `
        <div class="akc-card" role="dialog" aria-modal="true">
          <div class="akc-title">${escapePreviewHtml(title)}</div>
          <div class="akc-body">${(lines || []).map((l) => `<div>${escapePreviewHtml(l)}</div>`).join("")}</div>
          <div class="akc-foot">
            <button type="button" data-v="__cancel">Batal</button>
            ${(buttons || [])
              .map((b, i) => `<button type="button" data-i="${i}"${b.primary ? ' class="akc-primary"' : ""}>${escapePreviewHtml(b.label)}</button>`)
              .join("")}
          </div>
        </div>`;
      (document.body || document.documentElement).appendChild(shade);
      const finish = (v) => {
        shade.remove();
        document.removeEventListener("keydown", onKey, true);
        resolve(v);
      };
      const onKey = (ev) => {
        if (ev.key === "Escape") finish(null);
        if (ev.key === "Enter") {
          const i = (buttons || []).findIndex((b) => b.primary);
          if (i >= 0) {
            ev.preventDefault();
            finish(buttons[i].value);
          }
        }
      };
      document.addEventListener("keydown", onKey, true);
      shade.addEventListener("click", (ev) => {
        const b = ev.target.closest?.("button");
        if (!b) {
          if (ev.target === shade) finish(null);
          return;
        }
        if (b.dataset.v === "__cancel") return finish(null);
        finish(buttons[Number(b.dataset.i)]?.value ?? null);
      });
    });
  }

  const ALUR_STYLES = `
  .ak-rf{border-radius:8px;padding:6px 8px;margin:0 0 6px;font-size:12px;line-height:1.35}
  .ak-rf-danger{background:#fdecea;border:2px solid #d32f2f;color:#7f1010}
  .ak-rf-warn{background:#fff8e1;border:2px solid #f9a825;color:#5d4300}
  .ak-rf-title{font-weight:800;margin-bottom:3px}
  .ak-rf-row{margin:2px 0}
  .ak-rf-held{background:#d32f2f;color:#fff;font-weight:700;border-radius:6px;padding:4px 8px;margin:0 0 6px;font-size:12px}

    /* ---------- Menu: saklar JALAN OTOMATIS ---------- */
    #auto-klinik-submenu button.ak-toggle{position:relative!important;padding-right:62px!important;}
    #auto-klinik-submenu button.ak-toggle .ak-sw{position:absolute!important;right:12px!important;top:50%!important;transform:translateY(-50%)!important;
      width:40px!important;height:22px!important;border-radius:999px!important;background:#cbd5e1!important;transition:background .15s!important;}
    #auto-klinik-submenu button.ak-toggle .ak-sw::after{content:""!important;position:absolute!important;top:3px!important;left:3px!important;width:16px!important;height:16px!important;
      border-radius:50%!important;background:#fff!important;box-shadow:0 1px 3px rgba(15,23,42,.3)!important;transition:left .15s!important;}
    #auto-klinik-submenu button.ak-toggle.ak-on{background:#dcfce7!important;border-color:#22c55e!important;color:#14532d!important;}
    #auto-klinik-submenu button.ak-toggle.ak-on small{color:#15803d!important;font-weight:700!important;}
    #auto-klinik-submenu button.ak-toggle.ak-on .ak-sw{background:#16a34a!important;}
    #auto-klinik-submenu button.ak-toggle.ak-on .ak-sw::after{left:21px!important;}
    #auto-klinik-submenu button.ak-toggle.ak-off{background:#f1f5f9!important;border-color:#cbd5e1!important;color:#475569!important;}
    #auto-klinik-submenu button.ak-toggle.ak-off small{color:#64748b!important;font-weight:700!important;}

    /* ---------- Paket Resep: tampilan berwarna, batas kolom jelas ---------- */
    .ak-rp-card.akm{border:1px solid #94a3b8!important;}
    .akm-head{background:linear-gradient(135deg,#f97316,#ea580c)!important;border-bottom:0!important;}
    .akm-head .ak-rp-title{color:#fff!important;}
    .akm-head .ak-rp-sub{color:#ffedd5!important;}
    .akm-head .ak-rp-x{background:rgba(255,255,255,.22)!important;color:#fff!important;}
    .akm-head .ak-rp-x:hover{background:rgba(255,255,255,.35)!important;}
    .akm-head .ak-suggest-badge{background:#fff!important;color:#6d28d9!important;}
    .akm-body{background:#e2e8f0!important;}
    .akm-sec{border:1px solid #94a3b8!important;border-top:4px solid var(--akc,#64748b)!important;border-radius:12px!important;
      box-shadow:0 1px 2px rgba(15,23,42,.08)!important;padding:0 0 12px!important;overflow:hidden!important;}
    .akm-sec > *:not(.akm-sec-title){margin-left:12px!important;margin-right:12px!important;}
    .akm-sec-title{margin:0 0 10px!important;padding:9px 12px!important;background:var(--akb,#f8fafc)!important;
      border-bottom:1px solid #cbd5e1!important;color:var(--akt,#0f172a)!important;font-size:13px!important;letter-spacing:.2px!important;}
    .akm-pasien{--akc:#2563eb;--akb:#eff6ff;--akt:#1e3a8a;}
    .akm-diagnosis{--akc:#0d9488;--akb:#f0fdfa;--akt:#134e4a;}
    .akm-anamnesa{--akc:#7c3aed;--akb:#f5f3ff;--akt:#4c1d95;}
    .akm-obat{--akc:#ea580c;--akb:#fff7ed;--akt:#7c2d12;}
    .akm-tindakan{--akc:#16a34a;--akb:#f0fdf4;--akt:#14532d;}
    .akm-sec.akm-preview{border:0!important;box-shadow:none!important;padding:0!important;overflow:visible!important;background:transparent!important;}
    .akm-sec.akm-preview > *{margin:0!important;}
    .akm .ak-live-preview-box{border:1px solid #fb923c!important;border-top:4px solid #ea580c!important;border-radius:12px!important;background:#fff!important;}
    .akm .ak-live-preview-row,.akm .ak-live-preview-racikan{border-color:#cbd5e1!important;}
    .akm-stat{border:1px solid #93c5fd!important;background:#f8fbff!important;}
    .akm-items{gap:10px!important;}
    .akm-group{border:1px solid #cbd5e1!important;border-left:5px solid var(--akg,#f97316)!important;border-radius:10px!important;background:#fff!important;overflow:hidden!important;}
    .akm-group-title{margin:0!important;padding:7px 10px!important;background:var(--akgb,#fff7ed)!important;color:var(--akgt,#9a3412)!important;
      border-bottom:1px solid #e2e8f0!important;font-size:11px!important;}
    .akm-group .akm-choices{padding:8px!important;}
    .akm-group:nth-child(6n+1){--akg:#f97316;--akgb:#fff7ed;--akgt:#9a3412;}
    .akm-group:nth-child(6n+2){--akg:#2563eb;--akgb:#eff6ff;--akgt:#1e40af;}
    .akm-group:nth-child(6n+3){--akg:#0d9488;--akgb:#f0fdfa;--akgt:#115e59;}
    .akm-group:nth-child(6n+4){--akg:#7c3aed;--akgb:#f5f3ff;--akgt:#5b21b6;}
    .akm-group:nth-child(6n+5){--akg:#db2777;--akgb:#fdf2f8;--akgt:#9d174d;}
    .akm-group:nth-child(6n+6){--akg:#65a30d;--akgb:#f7fee7;--akgt:#3f6212;}
    .akm .ak-package-choice{border:1px solid #cbd5e1!important;background:#fff!important;}
    .akm .ak-package-choice:hover{border-color:#f97316!important;background:#fffaf5!important;}
    .akm .ak-package-choice.akm-suggested{border-color:#a78bfa!important;background:#faf5ff!important;}
    .akm .ak-package-choice.akm-on{border-color:#ea580c!important;background:#ffedd5!important;color:#7c2d12!important;box-shadow:inset 4px 0 0 #ea580c!important;}
    .akm-foot{border-top:1px solid #94a3b8!important;background:#f8fafc!important;}
    .akm-dxc{margin-top:10px!important;}
    .akm-dxc-title{font:800 11px/1.3 ${AK_FONT}!important;color:#115e59!important;letter-spacing:.3px!important;margin-bottom:6px!important;}
    .akm-dxc-list{display:flex!important;flex-wrap:wrap!important;gap:6px!important;}
    .akm-dxc-btn{display:inline-flex!important;align-items:center!important;gap:6px!important;min-height:34px!important;padding:5px 10px!important;
      border:1px solid #5eead4!important;border-radius:999px!important;background:#f0fdfa!important;color:#134e4a!important;
      font:600 12.5px/1.25 ${AK_FONT}!important;cursor:pointer!important;text-align:left!important;}
    .akm-dxc-btn b{font-weight:800!important;color:#0f766e!important;}
    .akm-dxc-btn:hover{background:#ccfbf1!important;border-color:#14b8a6!important;}
    .akm-dxc-btn.akm-dxc-on{background:#0d9488!important;border-color:#0d9488!important;color:#fff!important;}
    .akm-dxc-btn.akm-dxc-on b{color:#fff!important;}
    .akm-dxc-btn.akm-dxc-icd{border-color:#cbd5e1!important;background:#fff!important;color:#334155!important;border-radius:10px!important;}
    .akm-dxs{margin-top:10px!important;}
    .akm-dxs input{display:block!important;width:100%!important;box-sizing:border-box!important;padding:9px 12px!important;border:1px solid #94a3b8!important;
      border-radius:10px!important;background:#fff!important;color:#0f172a!important;font:500 13px/1.3 ${AK_FONT}!important;}
    .akm-dxs input:focus{outline:none!important;border-color:#0d9488!important;box-shadow:0 0 0 3px rgba(13,148,136,.15)!important;}
    .akm-dxs-res:not(:empty){margin-top:8px!important;display:flex!important;flex-direction:column!important;gap:6px!important;}
    .akm-dxs-res .akm-dxc-list{gap:5px!important;}

    /* ---------- v0.4.3: Paket Resep lebih ringkas & warna lebih tegas ---------- */
    .ak-rp-card.akm{width:min(1000px,calc(100vw - 24px))!important;max-height:calc(100vh - 24px)!important;border:2px solid #c2410c!important;border-radius:14px!important;}
    .akm-head{padding:8px 14px!important;background:linear-gradient(135deg,#ea580c,#c2410c)!important;align-items:center!important;}
    .akm-head .ak-rp-title{font-size:16px!important;}
    .akm-head .ak-rp-sub{font-size:11.5px!important;margin-top:1px!important;}
    .akm-head .ak-rp-x{width:30px!important;height:30px!important;font-size:20px!important;}
    .akm-body{padding:8px!important;gap:8px!important;background:#cbd5e1!important;}
    .akm-col{gap:8px!important;}
    .akm-sec,.akm-group{flex:none!important;}
    .akm-sec > .ak-package-anamnesis{width:calc(100% - 16px)!important;}
    .akm-sec{border:1px solid var(--akc,#64748b)!important;border-top-width:1px!important;border-radius:10px!important;padding:0 0 8px!important;}
    .akm-sec > *:not(.akm-sec-title){margin-left:8px!important;margin-right:8px!important;}
    .akm-sec-title{margin:0 0 7px!important;padding:5px 9px!important;background:var(--akc,#64748b)!important;color:#fff!important;border-bottom:0!important;
      font:800 12.5px/1.3 ${AK_FONT}!important;}
    .akm-sec-title .akm-link{color:#fff!important;font-size:11.5px!important;text-decoration:underline!important;}
    .akm-sec-title .akm-count{background:#fff!important;color:var(--akc,#ea580c)!important;}
    .akm-hint{margin-top:5px!important;font-size:11px!important;line-height:1.35!important;}
    .akm-stats{gap:6px!important;}
    .akm-stat{padding:5px 8px!important;gap:2px!important;border-color:#2563eb!important;border-radius:8px!important;}
    .akm-stat > span:first-child{font-size:9.5px!important;}
    .akm-stat b{font-size:14px!important;}
    .akm-bb input{font-size:14px!important;}
    .akm-cat{font-size:12px!important;padding:1px 8px!important;}
    .akm-vitals{margin-top:4px!important;font-size:11.5px!important;}
    .akm-dxp{margin-top:6px!important;padding:5px 8px!important;font-size:12px!important;border-style:solid!important;border-color:#0d9488!important;background:#f0fdfa!important;color:#134e4a!important;}
    .akm-dxc{margin-top:6px!important;}
    .akm-dxc-title{font-size:10px!important;margin-bottom:4px!important;color:#0f766e!important;}
    .akm-dxc-list{gap:4px!important;}
    .akm-dxc-btn{min-height:28px!important;padding:3px 9px!important;font-size:12px!important;border-color:#0d9488!important;background:#ccfbf1!important;}
    .akm-dxs{margin-top:6px!important;}
    .akm-dxs input{padding:6px 10px!important;font-size:12.5px!important;border-color:#0d9488!important;}
    .akm .ak-package-anamnesis{min-height:44px!important;padding:6px 9px!important;font-size:12.5px!important;border-color:#7c3aed!important;}
    .akm .ak-package-suggestion{margin-top:6px!important;}
    .akm .ak-package-suggestion-box{padding:6px 8px!important;font-size:11.5px!important;border-color:#7c3aed!important;background:#f5f3ff!important;}
    .akm .ak-package-suggestion-warn{margin-top:4px!important;font-size:10.5px!important;}
    .akm .ak-preview-empty{padding:6px 8px!important;font-size:11.5px!important;}
    .akm .ak-live-preview-box{padding:7px 9px!important;border-top-width:1px!important;border-color:#ea580c!important;}
    .akm .ak-live-preview-title{font-size:12px!important;}
    .akm .ak-preview-section{margin-top:6px!important;}
    .akm .ak-live-preview-row,.akm .ak-live-preview-racikan{padding:6px 8px!important;gap:6px!important;font-size:12px!important;}
    .akm .ak-live-preview-row b,.akm .ak-live-preview-racikan b{font-size:12px!important;}
    .akm .ak-package-preview-meta{margin:0 0 6px!important;padding:6px 8px!important;font-size:11.5px!important;}
    .akm-items{gap:7px!important;}
    .akm-group{border:1px solid var(--akg,#f97316)!important;border-left-width:4px!important;border-radius:8px!important;}
    .akm-group-title{padding:4px 8px!important;background:var(--akg,#f97316)!important;color:#fff!important;border-bottom:0!important;font-size:10.5px!important;letter-spacing:.4px!important;}
    .akm-group .akm-choices{padding:5px!important;gap:4px!important;}
    .akm .ak-package-choice{min-height:30px!important;padding:4px 8px!important;gap:7px!important;border-radius:7px!important;font-size:12.5px!important;border-color:#94a3b8!important;}
    .akm .ak-package-choice input{width:16px!important;height:16px!important;}
    .akm .ak-package-choice.akm-on{background:#fed7aa!important;border-color:#c2410c!important;box-shadow:inset 4px 0 0 #c2410c!important;color:#7c2d12!important;}
    .akm .ak-package-choice.akm-suggested{border-color:#7c3aed!important;}
    .akm-name small{font-size:10.5px!important;}
    .ak-suggest-badge{padding:1px 6px!important;font-size:9.5px!important;}
    .akm-foot{padding:7px 12px!important;gap:8px!important;border-top:2px solid #c2410c!important;}
    .akm-selected{font-size:11.5px!important;}
    .akm-btn-ghost,.akm-btn-primary{min-height:36px!important;padding:6px 14px!important;border-radius:9px!important;font-size:13px!important;}
    .akm-btn-primary{background:#ea580c!important;border-color:#c2410c!important;}
    @media (max-width:600px){
      .ak-rp-card.akm{width:100vw!important;max-height:100%!important;border-radius:0!important;border-width:0!important;}
      .akm-head{padding:7px 10px!important;}
      .akm-head .ak-rp-sub{display:none!important;}
      .akm-body{padding:6px!important;gap:6px!important;}
      .akm-choices{grid-template-columns:repeat(2,minmax(0,1fr))!important;}
      .akm .ak-package-choice{font-size:12px!important;padding:4px 6px!important;gap:5px!important;}
      .akm-stat b,.akm-bb input{font-size:13.5px!important;}
      .akm-foot{flex-direction:row!important;align-items:center!important;padding:6px 8px!important;}
      .akm-selected{display:none!important;}
      .akm-actions{flex:1!important;}
      .akm-actions > *{flex:1!important;}
    }

    #ak-confirm{position:fixed!important;inset:0!important;z-index:2147483646!important;display:flex!important;align-items:center!important;
      justify-content:center!important;padding:12px!important;background:rgba(15,23,42,.45)!important;font-family:${AK_FONT}!important;box-sizing:border-box!important;}
    #ak-confirm .akc-card{width:min(480px,100%)!important;max-height:calc(100vh - 24px)!important;display:flex!important;flex-direction:column!important;gap:10px!important;
      padding:16px!important;border-radius:16px!important;background:#fff!important;color:#0f172a!important;box-shadow:0 20px 50px rgba(15,23,42,.35)!important;box-sizing:border-box!important;}
    #ak-confirm .akc-title{font:700 16px/1.3 ${AK_FONT}!important;}
    #ak-confirm .akc-body{display:flex!important;flex-direction:column!important;gap:4px!important;overflow:auto!important;font:400 13px/1.45 ${AK_FONT}!important;color:#334155!important;}
    #ak-confirm .akc-foot{display:flex!important;flex-wrap:wrap!important;justify-content:flex-end!important;gap:8px!important;}
    #ak-confirm .akc-foot button{min-height:38px!important;padding:6px 14px!important;border:1px solid #cbd5e1!important;border-radius:10px!important;
      background:#fff!important;color:#334155!important;font:600 13px/1 ${AK_FONT}!important;cursor:pointer!important;}
    #ak-confirm .akc-foot button.akc-primary{background:#ea580c!important;border-color:#ea580c!important;color:#fff!important;}
  `;

  // ---------------- JALAN OTOMATIS SAAT PASIEN DIBUKA ----------------
  // (dipanggil MAIN_MENU sebelum bagian ini dimuat -> tanpa const)
  function autoRunEnabled() {
    try {
      // v0.12.6 (permintaan dokter): bawaan MATI; jalan hanya bila dokter menyalakan JALAN OTOMATIS.
      // Kunci baru agar perangkat yang dulu NYALA ikut mati.
      return localStorage.getItem("auto-klinik-medisin:jalan-otomatis") === "1";
    } catch (_) {
      return false;
    }
  }
  function toggleAutoRun() {
    const on = !autoRunEnabled();
    try {
      localStorage.setItem("auto-klinik-medisin:jalan-otomatis", on ? "1" : "0");
    } catch (_) {}
    // Menu tetap terbuka; tombol berganti warna (hijau = NYALA, abu-abu = MATI).
    const b = document.getElementById("auto-klinik-otomatis");
    if (b) {
      b.classList.toggle("ak-on", on);
      b.classList.toggle("ak-off", !on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      const s = b.querySelector("small");
      if (s) s.textContent = autoRunLabel();
    }
  }
  function autoRunLabel() {
    return `${autoRunEnabled() ? "NYALA" : "MATI"} · RESUME + Paket Resep saat pasien dibuka`;
  }

  // Sekali per kunjungan, hanya bila belum ada diagnosa/resep tersimpan.
  const autoRunDone = new Set();
  let autoRunBusy = false;
  // v0.8.9 (laporan dokter): klik pertama tab DOKTER memuat ulang data kunjungan Medisin
  // (beberapa permintaan, ~1-2 dtk). Dulu RESUME jalan sebelum muatan selesai lalu
  // tertimpa, sehingga dokter harus mengklik lagi. Sekarang tunggu halaman tenang dulu.
  let lastApiAt = 0;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (/medisin\.id\/api\//.test(e.name)) lastApiAt = Math.max(lastApiAt, e.responseEnd || performance.now());
    }).observe({ type: "resource", buffered: false });
  } catch (_) {}
  // Siap bila komponen sudah >=1,5 dtk, tidak ada respons API >=1 dtk, dan objek pasien
  // tidak berganti >=1 dtk; paling lama 10 dtk lalu jalan juga. (pure, diuji)
  function autoRunSettled(st) {
    if (st.now - st.mountedAt >= 10000) return true;
    return st.now - st.mountedAt >= 1500 && st.now - st.lastApiAt >= 1000 && st.now - st.pasienSince >= 1000;
  }
  const autoWait = { id: null, mountedAt: 0, pasien: null, pasienSince: 0, rs: null };
  let autoRecheck = null;
  async function maybeAutoRun() {
    if (autoRunBusy || !autoRunEnabled() || !isTargetPage()) return;
    const id = urlKunjunganId();
    if (!id) return;
    if (autoRecheck && autoRecheck.id === id) return autoRunRecheck();
    if (autoRunDone.has(id)) return;
    const p = pasienAktif();
    const dg = p && findVm("Diagnosa");
    const rs = p && findVm("Resep");
    const now = performance.now();
    if (!p || !dg || !rs) {
      autoWait.id = null;
      return;
    }
    if (autoWait.id !== id || autoWait.rs !== rs) Object.assign(autoWait, { id, mountedAt: now, pasien: p, pasienSince: now, rs });
    if (autoWait.pasien !== p) Object.assign(autoWait, { pasien: p, pasienSince: now });
    if (!autoRunSettled({ now, mountedAt: autoWait.mountedAt, lastApiAt, pasienSince: autoWait.pasienSince })) return;
    autoRunDone.add(id);
    let seen = false;
    try {
      seen = sessionStorage.getItem("ak-auto:" + id) === "1";
      sessionStorage.setItem("ak-auto:" + id, "1");
    } catch (_) {}
    if (seen) return;
    const saved = (Array.isArray(dg.data) && dg.data.length) || (p.resep || []).length;
    if (saved) {
      LOG("Jalan otomatis dilewati: diagnosa/resep kunjungan ini sudah tersimpan");
      return;
    }
    autoRunBusy = true;
    try {
      await runTemplate("resume-diagnosis");
      autoRecheck = { id, until: performance.now() + 8000, pasien: pasienAktif(), done: false };
    } finally {
      autoRunBusy = false;
    }
  }
  // Jaring pengaman: bila Medisin masih memuat ulang data pasien sesudah RESUME (Anamnesa
  // kembali kosong), jalankan RESUME sekali lagi. Hanya mengisi kolom kosong.
  async function autoRunRecheck() {
    const r = autoRecheck;
    if (performance.now() > r.until || r.done) {
      autoRecheck = null;
      return;
    }
    const p = pasienAktif();
    if (!p || p === r.pasien) return;
    if (!String(p.keluhan || "").trim() || String(p.keluhan_lainya || "").trim()) return;
    r.done = true;
    LOG("Jalan otomatis: data pasien dimuat ulang Medisin, RESUME diulang sekali");
    autoRunBusy = true;
    try {
      await runTemplate("resume-diagnosis");
    } finally {
      autoRunBusy = false;
      autoRecheck = null;
    }
  }

  // ---------------- PILIHAN & PENCARIAN DIAGNOSIS (Paket Resep, v0.4.2) ----------------
  // Kandidat diagnosis dari keluhan: diagnosis utama + yang juga cocok (maks 5). (pure, diuji)
  function diagnosisCandidates(text, vitals) {
    const found = detectDiagnosisFromComplaint(text, { vitals });
    if (!found) return [];
    return [found.key, ...(found.others || [])]
      .filter((k, i, a) => a.indexOf(k) === i)
      .map((k) => DIAGNOSIS_TEMPLATES.find((d) => d.key === k))
      .filter(Boolean)
      .slice(0, 5);
  }

  // Cari diagnosis bawaan dari nama, kode ICD, atau kata keluhan. (pure, diuji)
  function searchDiagnosisTemplates(query, limit = 8) {
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) return [];
    const out = [];
    const add = (d) => d && !out.includes(d) && out.push(d);
    for (const d of DIAGNOSIS_TEMPLATES) {
      const hay = [d.label, d.key.replace(/_/g, " "), d.query || "", ...(d.icd || [])].join(" ").toLowerCase();
      if (hay.includes(q)) add(d);
    }
    const found = detectDiagnosisFromComplaint(q);
    if (found) for (const k of [found.key, ...(found.others || [])]) add(DIAGNOSIS_TEMPLATES.find((d) => d.key === k));
    return out.slice(0, limit);
  }

  // Ganti diagnosis yang diisi SCRIPT (belum disimpan) dengan pilihan dokter.
  // Diagnosa dokter / yang sudah tersimpan tidak disentuh. TIDAK menyimpan.
  async function applyDiagnosisChoice(dx) {
    const page = selectedIcdEntries();
    if (dx.icd.some((c) => page.some((e) => icdCodeMatches(c, e.code)))) return { dx, note: `${dx.label} sudah terisi` };
    const dg = needVm("Diagnosa", "Diagnosa");
    const auto = autoDxForPage();
    const saved = new Set((Array.isArray(dg.data) ? dg.data : []).map(savedIcdCode));
    for (const code of [...auto.codes]) {
      const row = (dg.input_icdx || []).find((r) => r.val && icdOptionCode(r.val) === code);
      if (row && !saved.has(code)) {
        row.val = null;
        row.kasus = null;
      }
      auto.codes.delete(code);
    }
    const r = await fillDiagnosis(dx);
    return { dx, note: `${dx.label} (ICD ${r.icdCode})` };
  }

  // Tambah satu ICD hasil pencarian (pilihan dokter, tidak diganti otomatis). TIDAK menyimpan.
  async function addIcdOption(opt) {
    const dg = needVm("Diagnosa", "Diagnosa");
    const code = icdOptionCode(opt);
    if (!code) throw new Error("kode ICD tidak terbaca");
    if (selectedIcdEntries().some((e) => e.code === code)) return { code, skipped: true };
    let row = (dg.input_icdx || []).find((r) => !r.val);
    if (!row) {
      dg.addColom();
      row = dg.input_icdx[dg.input_icdx.length - 1];
    }
    row.val = opt;
    try {
      dg.setIcdx(opt, row);
    } catch (_) {
      row.kasus = opt.en || row.kasus;
    }
    if (!row.kasus && opt.en) row.kasus = opt.en;
    row.tacc = "-1";
    LOG(`Diagnosa ditambah dokter: ${code} (belum disimpan)`);
    return { code, skipped: false };
  }

  // Cari ICD lewat pencarian Medisin sendiri (PCare untuk BPJS); maks 8 hasil.
  async function searchIcdOptions(query) {
    const q = String(query || "").trim();
    if (q.length < 3) return [];
    return (await searchIcd(q)).filter((o) => icdOptionCode(o)).slice(0, 8);
  }

  // >>> AK-WRITE-BLOCK START
  // Bagian ini SATU-SATUNYA yang boleh menyimpan/mengubah data di Medisin, dan hanya
  // saat dokter menekan tombolnya sendiri (dijaga tes). Yang TIDAK PERNAH dipanggil:
  // SUBMIT (saveData), SUBMIT BPJS/SATUSEHAT, PCare, proses kasir/farmasi, racikan.

  // Riwayat kunjungan pasien (hanya membaca; sama dengan halaman RIWAYAT MEDIS).
  async function loadVisitHistory(p) {
    const ax = vueRoot()?.$axios;
    if (!ax || !p?.users_id) throw new Error("riwayat pasien tidak bisa dibaca");
    // Medisin mewajibkan rentang tanggal; ambil 2 tahun terakhir.
    const res = await ax.post("admin/pelayanan/pasien/riwayat", {
      users_id: p.users_id,
      tgl_awal: addDaysIso(todayIso(), -730),
      tgl_akhir: todayIso(),
    });
    const d = res?.data;
    return Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
  }

  // RESEP ULANG: diagnosa + obat satuan dari kunjungan lalu, stok sesuai penjamin SEKARANG.
  // Hanya mengisi baris (tidak menyimpan).
  function repeatLastVisit() {
    return runTask("RESEP ULANG", async () => {
      const p = await waitPasienReady();
      const rs = needVm("Resep", "Resep");
      const last = pickLastVisit(await loadVisitHistory(p), p.id_kunjungan);
      if (!last) {
        notify("Belum ada kunjungan sebelumnya dengan diagnosa/resep untuk pasien ini.", "warn", 9000);
        return;
      }
      const v = summarizeVisit(last);
      const lines = [
        `Kunjungan ${v.date || "terakhir"}`,
        ...(v.icdx.length ? v.icdx.map((d) => `Diagnosa: ${d.code} ${d.en}`) : ["Diagnosa: -"]),
        ...(v.drugs.length ? v.drugs.map((d) => `Obat: ${d.base} · ${d.qty} · ${d.signa || "-"}`) : ["Obat: -"]),
      ];
      if (v.racikan) lines.push(`Racikan (${v.racikan} bahan) tidak diulang otomatis.`);
      lines.push(`Obat diambil dari stok penjamin ${currentPenjamin()}. Tidak ada yang disimpan.`);
      const ok = await askChoice("Resep ulang dari kunjungan lalu?", lines, [
        { label: "ISI RESEP ULANG", value: "ok", primary: true },
      ]);
      if (ok !== "ok") return;

      const notes = [];
      for (const d of v.icdx) {
        try {
          await fillDiagnosis({ key: "ULANG", label: d.en || d.code, icd: [d.code], query: d.en || d.code });
        } catch (e) {
          notes.push(`ICD ${d.code}: ${e?.message || e}`);
        }
      }
      const penjamin = currentPenjamin();
      const lowStock = [];
      let filled = 0;
      for (const d of v.drugs) {
        let opt = null;
        try {
          const found = await searchProducts(rs, d.base);
          opt = pickProductForPenjamin(found, d.base, penjamin);
        } catch (e) {
          notes.push(`${d.base}: ${e?.message || e}`);
          continue;
        }
        if (!opt) {
          notes.push(`${d.base}: tidak ada untuk penjamin ${penjamin}`);
          continue;
        }
        if (productAlreadyInRecipe(rs, opt)) continue;
        const row = nextEmptyRow(rs, "input_resep");
        putProductInRow(rs, row, opt, d.qty);
        if (d.signa) row.signa = matchSignaMaster(rs.signa_opt, d.signa);
        filled++;
        const stock = Number(opt.totalStockSystem);
        if (Number.isFinite(stock) && Number(row.jumlah) > stock) lowStock.push(`${productName(opt)} (stok ${stock})`);
        await sleep(60);
      }
      try {
        await fillEducation();
      } catch (_) {}
      notify(
        `RESEP ULANG: ${v.icdx.length} diagnosa, ${filled} obat diisi. Periksa lalu SIMPAN SEMUA (Alt+S).` +
          (lowStock.length ? ` STOK KURANG: ${lowStock.join(", ")}.` : "") +
          (notes.length ? ` Belum terisi: ${notes.join("; ")}.` : ""),
        lowStock.length || notes.length ? "warn" : "success",
        16000,
      );
    });
  }

  // SURAT SAKIT: buka tab Keterangan Dokter (Medisin sendiri membuat/memuat draf surat
  // saat tab dibuka), lalu isi tanggal & jenis. Dokter yang menekan SIMPAN/CETAK.
  function fillSickLetter() {
    return runTask("SURAT SAKIT", async () => {
      const p = await waitPasienReady();
      const days = await askChoice("Surat sakit berapa hari?", ["Mulai hari ini. Jenis: Perlu Istirahat, diagnosa ditampilkan."], [
        { label: "1 hari", value: 1 },
        { label: "2 hari", value: 2, primary: true },
        { label: "3 hari", value: 3 },
      ]);
      if (!days) return;
      const root = vueRoot();
      if (vmName(findVm("KeteranganDokter")) !== "KeteranganDokter")
        await root.$router.push({ name: "pelayanan-proses", params: { tab: "KeteranganDokter", id_kunjungan: btoa(p.id_kunjungan) } }).catch(() => {});
      const sk = await waitFor(() => {
        const v = findVm("KeteranganDokter");
        return v && v.form && !v.loading && v.form.no_surat ? v : null;
      }, 20000, 200, "form surat");
      const start = todayIso();
      sk.form.jenis_surat = "Perlu Istirahat";
      sk.form.tgl_mulai = start;
      sk.form.tgl_selesai = addDaysIso(start, days - 1);
      sk.form.show_diagnosa = 1;
      notify(`Surat sakit ${days} hari (${start} s/d ${sk.form.tgl_selesai}) terisi. Periksa lalu tekan SIMPAN / CETAK di surat.`, "success", 12000);
    });
  }

  // PASIEN BERIKUTNYA: buka antrean POLI DOKTER, lalu jalankan tombol PELAYANAN milik
  // Medisin untuk pasien menunggu pertama (status menjadi "Sedang Dilayani").
  const NEXT_KEY = "ak-next-patient";
  async function goNextPatient() {
    const ok = await askChoice(
      "Panggil pasien berikutnya?",
      [
        "Membuka antrean POLI DOKTER lalu menekan PELAYANAN untuk pasien menunggu pertama.",
        "Pastikan pasien ini sudah SIMPAN dan SUBMIT.",
      ],
      [{ label: "PASIEN BERIKUTNYA", value: "ok", primary: true }],
    );
    if (ok !== "ok") return;
    try {
      sessionStorage.setItem(NEXT_KEY, JSON.stringify({ t: Date.now(), from: urlKunjunganId() }));
    } catch (_) {}
    await vueRoot()?.$router.push("/admin/klinik/antrean/poli").catch(() => {});
  }
  let nextBusy = false;
  async function maybeContinueNextPatient() {
    if (nextBusy || location.pathname !== "/admin/klinik/antrean/poli") return;
    let job = null;
    try {
      job = JSON.parse(sessionStorage.getItem(NEXT_KEY) || "null");
    } catch (_) {}
    if (!job || Date.now() - Number(job.t) > 60000) return;
    nextBusy = true;
    try {
      sessionStorage.removeItem(NEXT_KEY);
      const q = await waitFor(
        () => allVm().find((v) => v.$data && "dokter_opt" in v.$data && "filter" in v.$data && typeof v.doPelayanan === "function"),
        15000, 200, "antrean poli",
      );
      await sleep(800);
      await waitFor(() => !q.loading, 15000, 200, "daftar antrean");
      const row = nextWaitingRow(q.data, job.from);
      if (!row) {
        notify("Tidak ada pasien yang menunggu di antrean poli.", "warn", 9000);
        return;
      }
      notify("Membuka pasien berikutnya…", "info", 4000);
      q.doPelayanan(row);
    } catch (e) {
      notify(`PASIEN BERIKUTNYA: ${e?.message || e}`, "error", 10000);
    } finally {
      nextBusy = false;
    }
  }

  // SIMPAN SEMUA: menjalankan tombol SIMPAN milik Medisin per bagian, berurutan:
  // Diagnosa -> Resep -> BHP -> Tindakan. Tidak menekan SUBMIT (anamnesa/TTV + PCare).
  const SAVE_ALLOWED = [
    /^master\/kunjungan\/diagnosa$/,
    /^master\/kunjungan\/resep$/,
    /^master\/kunjungan\/tarif-bhp\/[^/]+$/,
    /^master\/kunjungan\/tindakan$/,
  ];
  // Selama satu simpan, permintaan tulis komponen hanya boleh ke alamat di atas;
  // PCare (rest2) selalu diblokir. globalThis.__AK_DRY_RUN__ = uji tanpa mengirim.
  async function withGuard(vm, fn, { waitMs = 4000, allow = SAVE_ALLOWED } = {}) {
    const log = { calls: [], errors: [] };
    const dry = !!globalThis.__AK_DRY_RUN__;
    const klinik = vm.$klinik;
    const pending = [];
    const blocked = (url) => {
      const e = new Error(`diblokir AUTO KLINIK: ${url}`);
      log.errors.push(e.message);
      return Promise.reject(e);
    };
    const guard = {
      get: (...a) => klinik.get(...a),
      post: (url, body, cfg) => {
        if (!allow.some((re) => re.test(String(url)))) return blocked(url);
        log.calls.push(String(url));
        const pr = dry ? Promise.resolve({ data: { message: "UJI: tidak dikirim", data: [] } }) : klinik.post(url, body, cfg);
        pending.push(
          pr.catch((e) => {
            log.errors.push(String(e?.response?.data?.message || e?.message || e));
          }),
        );
        return pr;
      },
      put: (url) => blocked(url),
      patch: (url) => blocked(url),
      delete: (url, cfg) => {
        if (!allow.some((re) => re.test(String(url)))) return blocked(url);
        log.calls.push(String(url));
        const pr = dry ? Promise.resolve({ data: { message: "UJI: tidak dikirim" } }) : klinik.delete(url, cfg);
        pending.push(
          pr.catch((e) => {
            log.errors.push(String(e?.response?.data?.message || e?.message || e));
          }),
        );
        return pr;
      },
    };
    const KEYS = ["$klinik", "$rest2", "$parseError", "$socket"];
    const saved = KEYS.map((k) => Object.getOwnPropertyDescriptor(vm, k));
    const own = (k, v) => Object.defineProperty(vm, k, { value: v, configurable: true, writable: true });
    const parseError = vm.$parseError;
    own("$klinik", guard);
    own("$rest2", { get: blocked, post: blocked, put: blocked, patch: blocked, delete: blocked });
    own("$parseError", (e, ...rest) => {
      log.errors.push(String(e?.response?.data?.message || e?.message || e));
      return parseError?.call(vm, e, ...rest);
    });
    if (dry) own("$socket", { emit: () => {} });
    try {
      const r = await fn();
      // Validasi form Medisin bisa asinkron: tunggu permintaan simpan muncul, lalu selesai.
      const t0 = Date.now();
      while (!log.calls.length && !log.errors.length && Date.now() - t0 < waitMs) await sleep(100);
      await Promise.all(pending);
      await sleep(300);
      return { ...log, result: r };
    } finally {
      KEYS.forEach((k, i) => {
        delete vm[k];
        if (saved[i]) Object.defineProperty(vm, k, saved[i]);
      });
    }
  }

  // SIMPAN di dialog Tambah Racikan (permintaan dokter 2026-11-17): hanya 2 alamat
  // simpan racikan Medisin. Menunggu dialog tertutup (= tersimpan) maks 15 detik.
  const RACIKAN_SAVE_ALLOWED = [/^master\/kunjungan\/racikan$/, /^racikan-kunjungan\/add\/[^/]+$/];
  async function saveRacikanDialog(rk) {
    return withGuard(
      rk,
      async () => {
        await rk.onSubmitAdd();
        await waitFor(() => !rk.modal_add, 15000, 200, "racikan tersimpan").catch(() => {});
      },
      { allow: RACIKAN_SAVE_ALLOWED },
    );
  }

  // Jasa konsultasi diisi lalu LANGSUNG disimpan (permintaan dokter 2026-11-17), seperti
  // biasanya Medisin. Hanya bila baris Tindakan yang belum tersimpan = jasa konsultasi saja.
  const serviceAutoSave = { running: false, last: null };
  async function addServiceAndSave() {
    const r = await addService();
    if (r !== true) return r;
    const want = serviceNameFor(needPasien().penjamin_nm);
    const s = pendingSections().find((x) => x.key === "tind");
    if (!s || s.names.some((n) => drugNameKey(n) !== drugNameKey(want))) {
      LOG("Tindakan lain belum disimpan -> jasa konsultasi tidak disimpan otomatis");
      return r;
    }
    serviceAutoSave.running = true;
    serviceAutoSave.last = saveSection(s)
      .then(() => {
        notify(`${globalThis.__AK_DRY_RUN__ ? "[UJI, tidak dikirim] " : ""}Tindakan ${want} tersimpan otomatis.`, "success", 8000);
        return true;
      })
      .catch((e) => {
        notify(`Tindakan ${want} BELUM tersimpan: ${e?.message || e}. Tekan SIMPAN di bagian Tindakan.`, "error", 15000);
        return false;
      })
      .finally(() => {
        serviceAutoSave.running = false;
      });
    return r;
  }

  // Bagian yang terisi tetapi belum disimpan. (dipakai juga oleh tes)
  // v0.7.1 (permintaan dokter 2026-11-18): hapus diagnosa tersimpan bertanda ✕, hanya
  // lewat alamat hapus diagnosa Medisin sendiri (sama dengan ikon hapus Medisin).
  const DX_DELETE_ALLOWED = [/^master\/kunjungan\/diagnosa\/[^/]+$/];
  function pendingSections() {
    const out = [];
    const dg = findVm("Diagnosa");
    const marks = dxDeleteMarksForPage();
    const del = (Array.isArray(dg?.data) ? dg.data : []).filter((d) => d?.id_icdx_kunjungan && marks.has(savedIcdCode(d)));
    if (del.length) out.push({ key: "dxdel", label: `Hapus diagnosa (${del.map(savedIcdCode).join(", ")})`, vm: dg, items: del, n: del.length });
    const rs = findVm("Resep");
    const td = findVm("Tindakan");
    const dx = (dg?.input_icdx || []).filter((r) => r?.val);
    if (dx.length) out.push({ key: "dx", label: `Diagnosa (${dx.map((r) => icdOptionCode(r.val)).join(", ")})`, vm: dg, n: dx.length });
    const resep = (rs?.input_resep || []).filter((r) => r?.val);
    if (resep.length) out.push({ key: "resep", label: `Resep (${resep.length} obat)`, vm: rs, n: resep.length });
    const bhp = (rs?.input_bhp || []).filter((r) => r?.produk_id?.produk_id);
    if (bhp.length) out.push({ key: "bhp", label: `BHP (${bhp.length})`, vm: rs, n: bhp.length });
    const tind = (td?.input_tindakan || []).filter((r) => r?.val);
    if (tind.length)
      out.push({ key: "tind", label: `Tindakan (${tind.map((r) => tindakanRowName(td, r)).join(", ")})`, vm: td, n: tind.length, names: tind.map((r) => tindakanRowName(td, r)) });
    return out;
  }

  async function saveSection(s) {
    const vm = s.vm;
    if (s.key === "dxdel") {
      for (const d of s.items) {
        const url = `master/kunjungan/diagnosa/${d.id_icdx_kunjungan}`;
        const g = await withGuard(vm, () => vm.$klinik.delete(url), { allow: DX_DELETE_ALLOWED, waitMs: 0 });
        if (g.errors.length) throw new Error(g.errors.join("; "));
        dxDeleteMarksForPage().delete(savedIcdCode(d));
      }
      if (!globalThis.__AK_DRY_RUN__) await Promise.resolve(vm.getDiagnosa?.()).catch(() => {});
      return true;
    }
    if (s.key === "dx") {
      const ok = await Promise.resolve(vm.$refs?.form_diagnosa?.validate?.() ?? true);
      if (ok === false) throw new Error("kolom diagnosa belum lengkap");
      const g = await withGuard(vm, () => vm.onSaveDiagnosa());
      return check(g, "master/kunjungan/diagnosa");
    }
    if (s.key === "resep") {
      vm.limit = 0;
      const g = await withGuard(vm, () => vm.onSaveResep());
      return check(g, "master/kunjungan/resep");
    }
    if (s.key === "bhp") {
      const g = await withGuard(vm, () => vm.onSaveBhp());
      return check(g, "master/kunjungan/tarif-bhp/");
    }
    if (s.key === "tind") {
      const g = await withGuard(vm, () => vm.onSaveTindakan());
      return check(g, "master/kunjungan/tindakan");
    }
    throw new Error("bagian tidak dikenal");
  }
  function check(g, url) {
    if (g.errors.length) throw new Error(g.errors.join("; "));
    if (!g.calls.some((c) => c.startsWith(url))) throw new Error("tidak tersimpan (periksa kolom wajib di bagian ini)");
    return true;
  }

  async function saveSections(list) {
    const done = [];
    const failed = [];
    for (const s of list) {
      const name = s.label.split(" (")[0];
      setBusy(true, `Simpan ${name}`);
      try {
        await saveSection(s);
        done.push(name);
      } catch (e) {
        failed.push(`${name}: ${String(e?.message || e).replace(/\.$/, "")}`);
      }
    }
    return { done, failed };
  }

  function saveAll({ confirm = true } = {}) {
    return runTask("SIMPAN SEMUA", async () => {
      await waitPasienReady();
      if (findRacikanModal()) throw new Error("dialog racikan masih terbuka. SIMPAN atau tutup racikan dulu.");
      const list = pendingSections();
      if (!list.length) {
        notify("Tidak ada isian baru yang perlu disimpan (Diagnosa/Resep/BHP/Tindakan).", "info", 7000);
        return;
      }
      if (confirm) {
        const ok = await askChoice(
          "Simpan semua bagian?",
          [
            ...list.map((s) => "• " + s.label),
            "Berurutan: Diagnosa → Resep → BHP → Tindakan (tindakan ±30 detik).",
            "SUBMIT / SUBMIT BPJS tetap ditekan dokter setelahnya.",
          ],
          [{ label: "SIMPAN SEMUA", value: "ok", primary: true }],
        );
        if (ok !== "ok") return;
      }
      const { done, failed } = await saveSections(list);
      notify(
        (globalThis.__AK_DRY_RUN__ ? "[UJI, tidak dikirim] " : "") +
          (done.length ? `Tersimpan: ${done.join(", ")}. ` : "") +
          (failed.length ? `GAGAL: ${failed.join("; ")}. ` : "") +
          "Lanjutkan SUBMIT untuk anamnesa/TTV (dan kirim BPJS).",
        failed.length ? "error" : "success",
        failed.length ? 25000 : 12000,
      );
    });
  }
  // <<< AK-WRITE-BLOCK END

  // ---------------- SHORTCUT KEYBOARD ----------------
  const SHORTCUTS = {
    KeyR: () => runTemplate("resume-diagnosis"),
    KeyP: () => whenPasienReady(() => renderMedicationGroupPackagePicker()),
    KeyS: () => saveAll(),
    KeyN: () => goNextPatient(),
  };
  function onShortcut(ev) {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    const fn = SHORTCUTS[ev.code];
    if (!fn || !isTargetPage() || akLocked()) return;
    if (document.getElementById("ak-confirm") || document.getElementById("ak-drugmap")) return;
    ev.preventDefault();
    ev.stopPropagation();
    closeMainSubmenu();
    Promise.resolve()
      .then(fn)
      .catch((e) => notify(`AUTO KLINIK: ${e?.message || e}`, "error", 12000));
  }

  // ---------------- v0.6.0: TOMBOL DI SEMUA HALAMAN, BISA DIGESER, KUNCI JARAK JAUH ----------------
  // Tombol muncul di semua halaman app.medisin.id; menu yang butuh pasien hanya jalan di
  // halaman pelayanan. Posisi tombol disimpan per perangkat (localStorage).
  function isMedisinPage() {
    return location.hostname === MEDISIN_HOST && !/^\/(?:login|auth|register)/i.test(location.pathname);
  }

  const POS_KEY = "auto-klinik-medisin:posisi-tombol";
  // Posisi = titik tengah tombol sebagai pecahan layar (0..1), aman saat layar diputar. (pure, diuji)
  function clampLauncherPos(p) {
    const c = (n, d) => (Number.isFinite(Number(n)) ? Math.min(0.97, Math.max(0.03, Number(n))) : d);
    return { x: c(p?.x, 0.9), y: c(p?.y, 0.88) };
  }
  function readLauncherPos() {
    try {
      const p = JSON.parse(localStorage.getItem(POS_KEY) || "null");
      return p ? clampLauncherPos(p) : null;
    } catch (_) {
      return null;
    }
  }
  function applyLauncherPos(box, pos = readLauncherPos()) {
    if (!box || !pos) return;
    const btn = box.querySelector("#auto-klinik-main");
    const w = btn?.offsetWidth || 150;
    const h = btn?.offsetHeight || 44;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = Math.min(vw - w / 2 - 4, Math.max(w / 2 + 4, pos.x * vw));
    const cy = Math.min(vh - h / 2 - 4, Math.max(h / 2 + 4, pos.y * vh));
    const set = (k, v) => box.style.setProperty(k, v, "important");
    const bottomHalf = pos.y >= 0.5;
    const rightHalf = pos.x >= 0.5;
    set("top", bottomHalf ? "auto" : `${Math.round(cy - h / 2)}px`);
    set("bottom", bottomHalf ? `${Math.round(vh - cy - h / 2)}px` : "auto");
    set("left", rightHalf ? "auto" : `${Math.round(cx - w / 2)}px`);
    set("right", rightHalf ? `${Math.round(vw - cx - w / 2)}px` : "auto");
    // Menu dibuka ke arah tengah layar agar tidak keluar layar.
    box.classList.toggle("ak-pos-top", !bottomHalf);
    box.classList.toggle("ak-pos-left", !rightHalf);
  }

  // Tekan-tahan lalu geser tombol (mouse & sentuh). Geser >8 px = pindah, bukan klik.
  function makeLauncherDraggable(box) {
    const btn = box.querySelector("#auto-klinik-main");
    if (!btn || btn.dataset.akDrag) return;
    btn.dataset.akDrag = "1";
    let start = null;
    let moved = false;
    const onMove = (ev) => {
      if (!start || ev.pointerId !== start.id) return;
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8) return;
      if (!moved) {
        moved = true;
        closeMainSubmenu();
        box.classList.add("ak-dragging");
      }
      ev.preventDefault();
      applyLauncherPos(box, clampLauncherPos({ x: ev.clientX / window.innerWidth, y: ev.clientY / window.innerHeight }));
    };
    const end = (ev) => {
      if (!start || ev.pointerId !== start.id) return;
      start = null;
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      box.classList.remove("ak-dragging");
      if (!moved) return;
      const pos = clampLauncherPos({ x: ev.clientX / window.innerWidth, y: ev.clientY / window.innerHeight });
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(pos));
      } catch (_) {}
      applyLauncherPos(box, pos);
      // Klik yang mengikuti geseran tidak membuka menu.
      const swallow = (e) => (e.preventDefault(), e.stopImmediatePropagation());
      btn.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => btn.removeEventListener("click", swallow, { capture: true }), 400);
    };
    // Gerakan dipantau di seluruh jendela, jadi geser cepat pun tidak lepas dari tombol.
    btn.addEventListener("pointerdown", (ev) => {
      if (ev.button > 0) return;
      start = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
      moved = false;
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", end, true);
      window.addEventListener("pointercancel", end, true);
    });
  }

  // ---- Kunci jarak jauh ----
  // Dokter mengubah file kunci.json di GitHub (dari HP): "aktif": false = AUTO KLINIK
  // dikunci di semua perangkat. Dicek saat mulai, tiap 2 menit, dan saat tab dibuka lagi.
  // Bila internet/GitHub gagal, status terakhir yang diketahui tetap dipakai.
  const LOCK_URL =
    "https://raw.githubusercontent.com/taufanmtknight-debug/medisin-auto-klinik/claude/project-thread-cg0a4l/kunci.json";
  const LOCK_KEY = "auto-klinik-medisin:kunci";
  // (pure, diuji) Teks kunci.json -> { locked, pesan } atau null bila tidak terbaca.
  function parseLockText(text) {
    const t = String(text || "").trim();
    if (!t) return null;
    try {
      const j = JSON.parse(t);
      if (j && typeof j === "object" && "aktif" in j) {
        const off = j.aktif === false || /^(?:false|tidak|mati|off|0|kunci)$/i.test(String(j.aktif).trim());
        // stamp = isi file; bila file diubah lagi (mis. pesan / kunci_ke), buka-PIN batal.
        return { locked: off, pesan: String(j.pesan || ""), stamp: JSON.stringify(j) };
      }
    } catch (_) {}
    const m = t.match(/"?aktif"?\s*:\s*"?(\w+)"?/i);
    if (m) return { locked: /^(?:false|tidak|mati|off|0|kunci)$/i.test(m[1]), pesan: "", stamp: t.replace(/\s+/g, "") };
    return null;
  }
  let lockState = (() => {
    try {
      return JSON.parse(localStorage.getItem(LOCK_KEY) || "null") || { locked: false, pesan: "" };
    } catch (_) {
      return { locked: false, pesan: "" };
    }
  })();
  // v0.6.1: saat dikunci jarak jauh, perangkat ini bisa dibuka dengan PIN dokter
  // (disimpan hanya sebagai hash SHA-256) dan dikunci lagi kapan saja dari menu.
  // Buka-PIN berlaku sampai dokter menekan "Kunci lagi" atau kunci jarak jauh dibuka.
  const PIN_HASH = "ab3c5ba5484877e28875f458dbdfcd9b74aeb6a787bd8e251782e7ae2741125b";
  const LOCAL_OPEN_KEY = "auto-klinik-medisin:buka-pin";
  // Buka-PIN berlaku hanya untuk isi kunci.json yang sama seperti saat PIN dimasukkan.
  function readLocalOpen() {
    try {
      const v = localStorage.getItem(LOCAL_OPEN_KEY);
      return !!v && v === String(lockState?.stamp || "lama");
    } catch (_) {
      return false;
    }
  }
  function setLocalOpen(on) {
    try {
      if (on) localStorage.setItem(LOCAL_OPEN_KEY, String(lockState?.stamp || "lama"));
      else localStorage.removeItem(LOCAL_OPEN_KEY);
    } catch (_) {}
  }
  // (pure, diuji) Terkunci = dikunci jarak jauh DAN belum dibuka PIN di perangkat ini.
  function lockEffective(remoteLocked, localOpen) {
    return !!remoteLocked && !localOpen;
  }
  function remoteLocked() {
    return !!lockState?.locked;
  }
  // v0.11.0 (permintaan dokter): terkunci otomatis 7 jam setelah mulai dipakai. Jam mulai
  // dicatat saat script pertama jalan (setelah dipasang/diaktifkan) dan diulang saat dibuka PIN.
  const SESSION_KEY = "auto-klinik-medisin:mulai-pakai";
  const SESSION_MS = 7 * 60 * 60 * 1000;
  function sessionStart() {
    try {
      const v = Number(localStorage.getItem(SESSION_KEY));
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  function setSessionStart(ms) {
    try {
      localStorage.setItem(SESSION_KEY, String(ms));
    } catch (_) {}
  }
  // (pure, diuji) Habis waktu bila sudah >= 7 jam sejak mulai.
  function sessionExpired(start, now, limit = SESSION_MS) {
    return start > 0 && now - start >= limit;
  }
  function ensureSessionStart() {
    const s = sessionStart();
    // Jam perangkat mundur (s di masa depan) -> mulai dihitung dari sekarang.
    if (!s || s > Date.now() + 60000) setSessionStart(Date.now());
  }
  function timeLocked() {
    return sessionExpired(sessionStart(), Date.now());
  }
  function sessionEndText() {
    const s = sessionStart();
    if (!s) return "";
    const d = new Date(s + SESSION_MS);
    return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function akLocked() {
    return lockEffective(remoteLocked(), readLocalOpen()) || timeLocked();
  }
  async function pinMatches(pin) {
    const digits = String(pin || "").replace(/\s+/g, "");
    if (!/^\d{4,8}$/.test(digits) || !window.crypto?.subtle) return false;
    const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(digits));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    return hex === PIN_HASH;
  }
  function remountLauncher() {
    document.getElementById("auto-klinik-box")?.remove();
    ensureButtonMounted();
  }
  // Panel kecil di atas tombol terkunci: isi PIN lalu BUKA.
  function showPinPanel(box) {
    if (box.querySelector(".ak-pin")) return box.querySelector(".ak-pin input")?.focus();
    const panel = document.createElement("form");
    panel.className = "ak-pin";
    panel.innerHTML =
      '<div class="ak-pin-msg"></div>' +
      '<div class="ak-pin-row"><input type="password" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="PIN" aria-label="PIN">' +
      '<button type="submit">BUKA</button><button type="button" class="ak-pin-x" aria-label="Tutup">✕</button></div>';
    panel.querySelector(".ak-pin-msg").textContent = lockMessage() + " Masukkan PIN untuk membuka di perangkat ini.";
    panel.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    panel.addEventListener("click", (ev) => ev.stopPropagation());
    panel.querySelector(".ak-pin-x").addEventListener("click", () => panel.remove());
    panel.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const input = panel.querySelector("input");
      if (await pinMatches(input.value)) {
        if (remoteLocked()) setLocalOpen(true);
        setSessionStart(Date.now());
        remountLauncher();
        reportDevice(true);
        notify(`AUTO KLINIK dibuka dengan PIN di perangkat ini sampai pukul ${sessionEndText()} (7 jam).`, "success", 8000);
      } else {
        input.value = "";
        panel.querySelector(".ak-pin-msg").textContent = "PIN salah.";
        input.focus();
      }
    });
    box.querySelector(".ak-menu").insertBefore(panel, box.querySelector("#auto-klinik-main"));
    panel.querySelector("input").focus();
  }
  function lockMessage() {
    if (!lockEffective(remoteLocked(), readLocalOpen()) && timeLocked())
      return "AUTO KLINIK terkunci otomatis setelah 7 jam dipakai.";
    return "AUTO KLINIK sedang dikunci dokter." + (lockState?.pesan ? " " + lockState.pesan : "");
  }
  // ---- Laporan perangkat (v0.9.0, permintaan dokter) ----
  // Tiap perangkat melapor ke Google Form milik dokter (masuk ke Google Sheet dokter): saat mulai, tiap 10 menit selama
  // Medisin terbuka, dan saat status kunci berubah. Isinya HANYA kode perangkat acak, jenis
  // perangkat/browser, versi, aktif/terkunci, jalan otomatis, dan jenis halaman.
  // Tanpa data pasien, tanpa alamat halaman, tanpa nama akun.
  const DEVICE_REPORT_URL = "https://docs.google.com/forms/d/e/1FAIpQLSen3SrWByuoOxdxJg7l6ylgkpXPfTP0XA_dAPjI-eijt-KbUA/formResponse";
  const DEVICE_REPORT_FIELD = "entry.1002490282";
  const DEVICE_ID_KEY = "auto-klinik-medisin:perangkat";
  function deviceId() {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (!/^[a-z0-9]{6}$/.test(id || "")) {
        id = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
        localStorage.setItem(DEVICE_ID_KEY, id);
      }
      return id;
    } catch (_) {
      return "------";
    }
  }
  // (pure, diuji) "Android (SM-A145F) · Chrome", "Windows · Chrome", ...
  function deviceLabel(ua) {
    const u = String(ua || "");
    const android = u.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\)/);
    const model = android && android[1] && !/^(?:K|wv|Linux)$/i.test(android[1].trim()) ? ` (${android[1].trim()})` : "";
    const os = /Android/.test(u) ? `Android${model}` : /iPhone|iPad/.test(u) ? "iPhone/iPad" : /Windows/.test(u) ? "Windows" : /Mac OS X/.test(u) ? "Mac" : /CrOS/.test(u) ? "ChromeOS" : /Linux/.test(u) ? "Linux" : "lainnya";
    const br = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox\//.test(u) ? "Firefox" : /Kiwi/.test(u) ? "Kiwi" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "browser lain";
    return `${os} · ${br}`;
  }
  // (pure, diuji) Isi laporan: hanya keterangan perangkat & script.
  function deviceReport(o) {
    return JSON.stringify({
      id: String(o.id || ""),
      perangkat: deviceLabel(o.ua),
      versi: String(o.ver || ""),
      status: o.locked ? "terkunci" : "aktif",
      otomatis: o.auto ? "nyala" : "mati",
      halaman: o.pelayanan ? "pelayanan pasien" : "lain",
    });
  }
  let lastReportAt = 0;
  async function reportDevice(force = false) {
    if (!force && Date.now() - lastReportAt < 600000) return;
    lastReportAt = Date.now();
    const body = new URLSearchParams();
    body.set(DEVICE_REPORT_FIELD, deviceReport({ id: deviceId(), ua: navigator.userAgent, ver: VERSION, locked: akLocked(), auto: autoRunEnabled(), pelayanan: isTargetPage() }));
    try {
      await fetch(DEVICE_REPORT_URL, { method: "POST", mode: "no-cors", body, cache: "no-store", credentials: "omit" });
    } catch (e) {
      LOG("Laporan perangkat gagal (dicoba lagi nanti):", e?.message || e);
    }
  }

  let lockChecking = false;
  async function refreshRemoteLock() {
    if (lockChecking) return;
    lockChecking = true;
    try {
      const res = await fetch(`${LOCK_URL}?t=${Date.now()}`, { method: "GET", cache: "no-store", credentials: "omit" });
      if (!res.ok) return;
      const next = parseLockText(await res.text());
      if (!next) return;
      const before = akLocked();
      lockState = { ...next, t: Date.now() };
      // Kunci jarak jauh dibuka → buka-PIN dihapus, jadi kunci berikutnya berlaku lagi.
      if (!next.locked) setLocalOpen(false);
      const changed = before !== akLocked();
      try {
        localStorage.setItem(LOCK_KEY, JSON.stringify(lockState));
      } catch (_) {}
      if (changed) {
        reportDevice(true);
        remountLauncher();
        notify(next.locked ? lockMessage() : "AUTO KLINIK dibuka kembali.", next.locked ? "warn" : "success", 8000);
      }
    } catch (e) {
      LOG("Cek kunci jarak jauh gagal (status terakhir dipakai):", e?.message || e);
    } finally {
      lockChecking = false;
    }
  }

  const LAUNCHER_STYLES = `
    #auto-klinik-main{touch-action:none!important;user-select:none!important;-webkit-user-select:none!important;}
    #auto-klinik-box.ak-dragging #auto-klinik-main{cursor:grabbing!important;opacity:.85!important;transform:scale(1.06)!important;}
    #auto-klinik-box.ak-pos-top,#auto-klinik-box.ak-pos-top .ak-menu{flex-direction:column-reverse!important;}
    #auto-klinik-box.ak-pos-left,#auto-klinik-box.ak-pos-left .ak-menu{align-items:flex-start!important;}
    #auto-klinik-box .ak-pin{pointer-events:auto!important;background:#fff!important;border:1px solid #cbd5e1!important;border-radius:12px!important;
      padding:10px!important;box-shadow:0 8px 24px rgba(15,23,42,.18)!important;max-width:260px!important;font-size:13px!important;color:#0f172a!important;}
    #auto-klinik-box .ak-pin-msg{margin-bottom:8px!important;line-height:1.35!important;}
    #auto-klinik-box .ak-pin-row{display:flex!important;gap:6px!important;}
    #auto-klinik-box .ak-pin input{flex:1!important;min-width:0!important;width:110px!important;padding:8px!important;border:1px solid #94a3b8!important;border-radius:8px!important;font-size:16px!important;letter-spacing:4px!important;}
    #auto-klinik-box .ak-pin button{padding:8px 12px!important;border:0!important;border-radius:8px!important;background:#ea580c!important;color:#fff!important;font-weight:700!important;cursor:pointer!important;}
    #auto-klinik-box .ak-pin button.ak-pin-x{background:#e2e8f0!important;color:#334155!important;}
    #auto-klinik-box .ak-relock{display:block!important;width:100%!important;margin-top:6px!important;padding:8px!important;border:1px dashed #64748b!important;border-radius:10px!important;
      background:#f1f5f9!important;color:#334155!important;font-weight:700!important;font-size:12px!important;cursor:pointer!important;}
    #auto-klinik-box.ak-locked #auto-klinik-main{background:#64748b!important;box-shadow:0 4px 12px rgba(15,23,42,.2)!important;}
  `;

  function start() {
    // v0.12.5: tunggu <html> ada (document-start sangat awal di Chromium/Tampermonkey).
    if (!document.documentElement) return void setTimeout(start, 10);
    // v10.0.8: cegah eksekusi ganda bila ada dua salinan script aktif.
    const root = document.documentElement;
    if (root?.hasAttribute("data-auto-klinik")) {
      LOG(`Script lain (v${root.getAttribute("data-auto-klinik")}) sudah aktif -> salinan ini tidak dijalankan.`);
      return;
    }
    root?.setAttribute("data-auto-klinik", VERSION);
    addStyle(STYLES + DRUGMAP_STYLES + ALUR_STYLES + LAUNCHER_STYLES);
    ensureSessionStart();
    refreshRemoteLock();
    setInterval(refreshRemoteLock, 120000);
    // Kunci 7 jam: cek tiap 30 detik, launcher diganti saat waktunya habis.
    let lastLocked = akLocked();
    setInterval(() => {
      const now = akLocked();
      if (now === lastLocked) return;
      lastLocked = now;
      reportDevice(true);
      remountLauncher();
      if (now) notify(lockMessage() + " Masukkan PIN untuk 7 jam berikutnya.", "warn", 10000);
    }, 30000);
    setTimeout(() => reportDevice(true), 5000);
    setInterval(() => reportDevice(false), 60000);
    window.addEventListener("resize", () => applyLauncherPos(document.getElementById("auto-klinik-box")));
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refreshRemoteLock());
    hookSpaNavigation();
    ensureButtonMounted();

    // Aplikasi dapat mengganti <body> setelah halaman dimuat; coba ulang beberapa kali.
    [50, 150, 350, 700, 1200, 2000].forEach((ms) => setTimeout(ensureButtonMounted, ms));

    // Pasang ulang launcher bila aplikasi menghapusnya.
    const observer = new MutationObserver(() => {
      if (isMedisinPage() && !document.getElementById("auto-klinik-box")) {
        setTimeout(ensureButtonMounted, 30);
      }
    });
    const observe = () => {
      const root = document.body || document.documentElement;
      if (!root) return setTimeout(observe, 50);
      try {
        observer.observe(root, { childList: true, subtree: true });
      } catch (_) {}
      ensureButtonMounted();
    };
    observe();

    // Jaring pengaman ringan (langsung kembali bila launcher sudah ada).
    setInterval(ensureButtonMounted, 1500);

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        ensureButtonMounted();
        setTimeout(ensureButtonMounted, 100);
        setTimeout(ensureButtonMounted, 500);
      }, { once: true });
    }

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closeMainSubmenu();
    });
    // v0.4.0: shortcut Alt+huruf, jalan otomatis, lanjutan "pasien berikutnya".
    document.addEventListener("keydown", onShortcut, true);
    setInterval(() => {
      if (akLocked()) return;
      maybeAutoRun().catch((e) => LOG("Jalan otomatis gagal:", e?.message || e));
      maybeContinueNextPatient();
    }, 1000);

    // Klik di luar launcher menutup submenu.
    document.addEventListener("click", (ev) => {
      const box = document.getElementById("auto-klinik-box");
      if (box && !box.contains(ev.target)) closeMainSubmenu();
    }, true);

    LOG(`Launcher v${VERSION} aktif | URL:`, location.href);
  }

  // Mode test (Node): ekspos data & fungsi murni tanpa menyentuh DOM.
  if (globalThis.__AUTO_KLINIK_TEST__) {
    Object.assign(globalThis.__AUTO_KLINIK_TEST__, {
      VAKSIN_RULES,
      GIZI_RULES,
      createGiziEngine,
      readGiziPasien,
      renderGiziBox,
      createVaksinEngine,
      readVaksinPasien,
      VERSION,
      SCRIPT_VERSION_FALLBACK,
      ITEMS,
      TEMPLATE,
      RECIPE_TEMPLATES,
      RACIKAN_TEMPLATES,
      capIngredientsForAge,
      PEDIATRIC_AGE_MAX_DOSE,
      CHILD_SYRUP_SERIES,
      CHILD_PUYER_SERIES,
      SALEP_RACIKAN,
      PACKAGE_ACTIONS,
      MEDICATION_GROUP_PACKAGES,
      MEDICATION_ITEMS_FLAT,
      weightBands,
      bandLabel,
      isWeightInBand,
      getWeightTemplate,
      getWeightRecipeTemplate,
      parseWeightKg,
      parseWeightFromVitalsText,
      isSyrupMedication,
      buildDrugForItem,
      ANAMNESIS_SUGGESTION_RULES,
      DIAGNOSIS_TEMPLATES,
      DIAGNOSIS_FROM_COMPLAINT,
      detectDiagnoses,
      DX_BANDING,
      DX_FAMILY,
      fillDiagnoses,
      pageDiagnosisTemplates,
      removeUnsavedDiagnosis,
      toggleSavedDiagnosisDelete,
      PEDIATRIC_DOSE_RULES,
      PEDIATRIC_MIN_AGE,
      DOSE_BANDS_KG,
      dosedBands,
      pediatricQty,
      dosedRacikanPlan,
      FIXED_MIN_ITEMS,
      MINIMAL_PER_KG,
      minimalQty,
      fixedMinQty,
      productOptionsFromList,
      racikanShortName,
      drugShortName,
      packageItemDrugKeys,
      itemStockBlock,
      itemAgeBlock,
      stripIngredientsForAge,
      drugStrengthMg,
      racikanIngredientDose,
      infantCautions,
      formatPreviewRacikanRow,
      formatPreviewMedicineRow,
      addDiagnosisChoice,
      parseLockText,
      lockEffective,
      sessionExpired,
      SESSION_MS,
      clampLauncherPos,
      LOCK_URL,
      DEVICE_REPORT_URL,
      deviceLabel,
      deviceReport,
      RED_FLAGS,
      detectRedFlags,
      redFlagHtml,
      detectDiagnosisFromComplaint,
      assessVitals,
      formatVitalsSummary,
      parseStockText,
      suggestMedicationsFromAnamnesis,
      parsePatientAge,
      formatPatientAge,
      auditMedicationPackageDefinitions,
      auditMedicationPackageRuntimeResolvers,
      resolveMedicationItem,
      getMedicationPackageGroup,
      buildMedicationPackagePreview,
      buildLivePreviewHtml,
      makeNyeriUluHatiAnakRecipe,
      makeZincChildRecipe,
      collectBhpForActions,
      kunjunganIdFromPath,
      icdCodeMatches,
      pickIcdOption,
      signaText,
      buildSigna,
      matchSignaMaster,
      drugSearchWord,
      splitProductPrefix,
      penjaminPrefix,
      pickProductForPenjamin,
      serviceNameFor,
      itemBaseName,
      racikanJenisFor,
      racikanQtyFor,
      racikanSignaFor,
      parseMedisinAge,
      // pengisi form (diuji dengan tiruan state Vue Medisin)
      pasienAktif,
      getPatientAgeFromIdentity,
      getPatientWeightFromLatestVitals,
      readVitalsFromPage,
      readChiefComplaintFromPage,
      selectedIcdEntries,
      fillDiagnosis,
      updateDiagnosisFromComplaint,
      copyChiefComplaintToAnamnesis,
      setConsciousness,
      setPrognosis,
      setDischarge,
      addRecipeItems,
      addBhpItems,
      addService,
      addRacikan,
      // v0.4.0 alur cepat
      EDUKASI,
      educationForCodes,
      fillEducation,
      pickLastVisit,
      summarizeVisit,
      addDaysIso,
      nextWaitingRow,
      pendingSections,
      saveSections,
      withGuard,
      saveRacikanDialog,
      saveAll,
      repeatLastVisit,
      fillSickLetter,
      maybeAutoRun,
      autoRunSettled,
      goNextPatient,
      maybeContinueNextPatient,
      toggleAutoRun,
      SAVE_ALLOWED,
      addServiceAndSave,
      serviceAutoSave,
      diagnosisCandidates,
      searchDiagnosisTemplates,
      applyDiagnosisChoice,
      addIcdOption,
    });
    return;
  }

  start();
})();
