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
