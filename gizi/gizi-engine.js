// ============================================================================
// AUTO KLINIK — MESIN STATUS GIZI ANAK (v0.12.0). TANPA ANGKA KLINIS.
// Ambang & kategori dari gizi-rules.js; tabel LMS dari gizi-who-data.js.
// Algoritme mengikuti paket resmi WHO "anthro" (0–5 th) dan "anthroplus" (5–19 th):
//  z = ((y/M)^L - 1)/(S*L); indeks berbasis berat (BB/U, BB/TB, IMT/U) memakai koreksi
//  z di luar ±3 (jarak SD2–SD3); PB/U·TB/U tanpa koreksi; z dibulatkan 2 desimal.
// ============================================================================
function createGiziEngine(DATA, RULES) {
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

  function kategori(indeksKey, z) {
    const def = RULES.indeks[indeksKey];
    const zz = r2(z);
    for (const b of def.batas) {
      if (b.lt != null && zz < b.lt) return b;
      if (b.le != null && zz <= b.le) return b;
      if (b.lt == null && b.le == null) return b;
    }
    return def.batas[def.batas.length - 1];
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
    return out;
  }

  // Umur (hari) dari tanggal lahir & tanggal periksa (ms UTC tengah malam).
  function ageDaysFrom(lahirMs, periksaMs) {
    return Math.round((periksaMs - lahirMs) / 86400000);
  }

  return { zscore, assess, kategori, persentil, sexCode, ageDaysFrom, zRaw, zAdj };
}
if (typeof module === "object" && module && module.exports) module.exports = createGiziEngine;
