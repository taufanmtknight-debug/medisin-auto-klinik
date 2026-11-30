// Tes STATUS GIZI ANAK (v0.12.0): tabel gizi/gizi-who-data.js, aturan gizi/gizi-rules.js, mesin gizi/gizi-engine.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const DATA = require("../gizi/gizi-who-data.js");
const RULES = require("../gizi/gizi-rules.js");
const CDC = require("../gizi/gizi-cdc-data.js");
const createGiziEngine = require("../gizi/gizi-engine.js");

const E = createGiziEngine(DATA, RULES, CDC);
const bln = (m) => m * 30.4375;
const th = (y) => y * 365.25;
const T = (key, sex) => {
  const t = DATA[key][sex];
  return { ...t, l: t.l.split(",").map(Number), m: t.m.split(",").map(Number), s: t.s.split(",").map(Number) };
};
const sdAt = (L, M, S, k) => M * Math.pow(1 + L * S * k, 1 / L);

test("tabel WHO lengkap: jumlah baris sesuai dan nilai awal sesuai tabel resmi", () => {
  const n = { wfa06: 1827, lhfa06: 1827, bfa06: 1827, wfl06: 651, wfh06: 551, wfa07: 62, hfa07: 170, bfa07: 170 };
  for (const [k, rows] of Object.entries(n))
    for (const sx of ["L", "P"]) {
      const t = T(k, sx);
      assert.equal(t.n, rows, `${k} ${sx}`);
      for (const a of ["l", "m", "s"]) assert.equal(t[a].length, rows, `${k} ${sx} ${a}`);
      assert.ok(t.m.every((v) => v > 0) && t.s.every((v) => v > 0), `${k} ${sx} M/S positif`);
    }
  // Median BB lahir WHO 2006: laki-laki 3.3464 kg, perempuan 3.2322 kg.
  assert.equal(T("wfa06", "L").m[0], 3.3464);
  assert.equal(T("wfa06", "P").m[0], 3.2322);
});

test("z-score sama dengan contoh uji paket resmi WHO anthro (0–5 th)", () => {
  assert.equal(E.zscore("BBU", "P", 1522, 17).z, 0.24);
  // Umur bulan -> hari seperti anthro (dibulatkan ke atas setengah).
  assert.equal(E.zscore("TBU", "L", bln(9), 0, 60.7).z, -5.02);
  assert.equal(E.zscore("TBU", "L", bln(8), 0, 60).z, -4.81);
  assert.equal(E.zscore("TBU", "P", bln(24), 0, 77.5).z, -2.55); // 24 bln = tabel TB (berdiri)
});

test("z-score sama dengan contoh uji paket resmi WHO anthroplus (5–19 th)", () => {
  assert.equal(E.zscore("TBU", "P", bln(60.32), 0, 113.8).z, 0.96);
  assert.equal(E.zscore("IMTU", "P", bln(60.32), 18.7, 113.8).z, -0.58);
  assert.equal(E.zscore("TBU", "P", bln(60.911701), 0, 113.6).z, 0.85);
  assert.equal(E.zscore("IMTU", "P", bln(60.911701), 20.5, 113.6).z, 0.42);
});

test("200 baris data rujukan WHO 2007 (anthroplus) cocok sampai pembulatan 0,01", () => {
  const lines = fs
    .readFileSync(path.join(__dirname, "fixtures/who2007-referensi.csv"), "utf8")
    .trim()
    .split("\n")
    .filter((l) => !l.startsWith("#"));
  lines.shift();
  let n = 0;
  for (const l of lines) {
    const [sex, agemons, weight, height, zhfa, zbfa] = l.split(",").map(Number);
    const sx = sex === 1 ? "L" : "P";
    const a = E.zscore("TBU", sx, bln(agemons), weight, height);
    const b = E.zscore("IMTU", sx, bln(agemons), weight, height);
    assert.ok(Math.abs(a.z - zhfa) <= 0.0101, `TB/U ${l} -> ${a.z}`);
    assert.ok(Math.abs(b.z - zbfa) <= 0.0101, `IMT/U ${l} -> ${b.z}`);
    n++;
  }
  assert.equal(n, 200);
});

test("median = z 0 dan titik SD tabel = z ±1/±2/±3 untuk semua indeks", () => {
  const cases = [
    ["BBU", "wfa06", 400, (v) => [v, 0]],
    ["TBU", "lhfa06", 1000, (v) => [0, v]],
  ];
  for (const sx of ["L", "P"])
    for (const [j, key, i, args] of cases) {
      const t = T(key, sx);
      for (const k of [-3, -2, -1, 0, 1, 2, 3]) {
        const v = sdAt(t.l[i], t.m[i], t.s[i], k);
        assert.equal(E.zscore(j, sx, i, ...args(v)).z, k, `${j} ${sx} SD${k}`);
      }
    }
  // BB/PB 75,0 cm (anak < 2 th) & BB/TB 100,0 cm (≥ 2 th)
  for (const sx of ["L", "P"]) {
    const l = T("wfl06", sx), iL = Math.round((75 - 45) * 10);
    const h = T("wfh06", sx), iH = Math.round((100 - 65) * 10);
    for (const k of [-3, -2, 0, 2, 3]) {
      assert.equal(E.zscore("BBTB", sx, 300, sdAt(l.l[iL], l.m[iL], l.s[iL], k), 75).z, k);
      assert.equal(E.zscore("BBTB", sx, 900, sdAt(h.l[iH], h.m[iH], h.s[iH], k), 100).z, k);
    }
  }
});

test("koreksi WHO di luar ±3 SD (indeks berbasis berat) linear antar SD", () => {
  const t = T("wfa06", "L"), i = 365;
  const [L, M, S] = [t.l[i], t.m[i], t.s[i]];
  const sd3 = sdAt(L, M, S, 3), sd2 = sdAt(L, M, S, 2);
  const n3 = sdAt(L, M, S, -3), n2 = sdAt(L, M, S, -2);
  assert.equal(E.zscore("BBU", "L", i, sd3 + (sd3 - sd2)).z, 4);
  assert.equal(E.zscore("BBU", "L", i, n3 - (n2 - n3)).z, -4);
  // Tanpa koreksi (PB/U) tetap rumus LMS biasa
  const h = T("lhfa06", "L");
  const y = h.m[i] * 1.2;
  assert.equal(E.zscore("TBU", "L", i, 0, y).z, Math.round(E.zRaw(y, h.l[i], h.m[i], h.s[i]) * 100) / 100);
});

test("PB (berbaring) < 731 hari, TB (berdiri) mulai 731 hari; BB/TB tidak dihitung ≥ 60 bulan", () => {
  const a = E.zscore("TBU", "L", 730, 0, 87.1).z,
    b = E.zscore("TBU", "L", 731, 0, 87.1).z;
  assert.ok(b > a, "tabel TB lebih pendek ~0,7 cm dari PB → z lebih tinggi");
  assert.equal(E.assess({ sex: "L", ageDays: 730, bbKg: 11, tbCm: 85 }).pengukuran, "PB");
  assert.equal(E.assess({ sex: "L", ageDays: 731, bbKg: 11, tbCm: 85 }).pengukuran, "TB");
  assert.equal(E.zscore("BBTB", "L", bln(61), 18, 110), null);
  assert.equal(E.zscore("BBU", "L", bln(61), 18), null);
  // Panjang di luar tabel (45–110 PB, 65–120 TB) -> tidak dihitung
  assert.equal(E.zscore("BBTB", "L", 300, 3, 44.9), null);
  assert.equal(E.zscore("BBTB", "L", 900, 30, 121), null);
});

test("kategori Permenkes 2/2020: batas tepat (z dibulatkan 2 desimal)", () => {
  const k = (idx, z) => E.kategori(idx, z).kategori;
  assert.equal(k("BBU", -3.01), "Berat badan sangat kurang");
  assert.equal(k("BBU", -3), "Berat badan kurang");
  assert.equal(k("BBU", -2.01), "Berat badan kurang");
  assert.equal(k("BBU", -2), "Berat badan normal");
  assert.equal(k("BBU", 1), "Berat badan normal");
  assert.equal(k("BBU", 1.01), "Risiko berat badan lebih");
  assert.equal(k("TBU", -3.01), "Sangat pendek");
  assert.equal(k("TBU", -2.5), "Pendek");
  assert.equal(k("TBU", 3), "Normal");
  assert.equal(k("TBU", 3.01), "Tinggi");
  const bbtb = [[-3.01, "Gizi buruk"], [-3, "Gizi kurang"], [-2, "Gizi baik"], [1, "Gizi baik"], [1.01, "Berisiko gizi lebih"], [2, "Berisiko gizi lebih"], [2.01, "Gizi lebih"], [3, "Gizi lebih"], [3.01, "Obesitas"]];
  for (const [z, c] of bbtb) {
    assert.equal(k("BBTB", z), c, `BB/TB ${z}`);
    assert.equal(k("IMTU_BALITA", z), c, `IMT/U balita ${z}`);
  }
  const imt = [[-3.01, "Gizi buruk"], [-2.01, "Gizi kurang"], [-2, "Gizi baik"], [1, "Gizi baik"], [1.01, "Gizi lebih"], [2, "Gizi lebih"], [2.01, "Obesitas"]];
  for (const [z, c] of imt) assert.equal(k("IMTU_ANAK", z), c, `IMT/U anak ${z}`);
  assert.equal(k("BBU", -2.004), "Berat badan normal", "-2,004 dibulatkan -2,00");
});

test("assess: balita 4 indeks (BB/TB utama), anak >5 th IMT/U utama + TB/U, dewasa tidak dihitung", () => {
  const b = E.assess({ sex: "Perempuan", ageDays: 400, bbKg: 9, tbCm: 75 });
  assert.equal(b.kelompok, "balita");
  assert.deepEqual(b.items.map((i) => i.key), ["BBTB", "TBU", "BBU", "IMTU_BALITA"]);
  assert.equal(b.items[0].utama, true);
  assert.equal(b.items[1].label, "PB/U");
  const a = E.assess({ sex: "L", ageDays: th(10), bbKg: 30, tbCm: 138 });
  assert.equal(a.kelompok, "anak");
  assert.deepEqual(a.items.map((i) => i.key), ["IMTU_ANAK", "TBU"]);
  assert.equal(a.items[1].label, "TB/U");
  const d = E.assess({ sex: "L", ageDays: th(18), bbKg: 60, tbCm: 170 });
  assert.equal(d.anak, false);
  assert.equal(d.items.length, 0);
  // Data kurang: tetap hitung yang bisa
  const c = E.assess({ sex: "L", ageDays: 400, bbKg: 9, tbCm: 0 });
  assert.deepEqual(c.kurang, ["PB"]);
  assert.ok(c.items.find((i) => i.key === "BBU").z != null);
  assert.equal(c.items.find((i) => i.key === "BBTB").z, null);
  assert.deepEqual(E.assess({ sex: "", ageDays: 400, bbKg: 9, tbCm: 75 }).kurang, ["jenis kelamin"]);
});

test("flag WHO: nilai tidak masuk akal ditandai cek ulang", () => {
  const r = E.assess({ sex: "L", ageDays: 400, bbKg: 30, tbCm: 75 });
  assert.equal(r.items.find((i) => i.key === "BBTB").flag, true);
  const ok = E.assess({ sex: "L", ageDays: 400, bbKg: 9.5, tbCm: 76 });
  assert.ok(ok.items.every((i) => !i.flag));
});

test("jenis kelamin dari teks Medisin", () => {
  for (const v of ["L", "l", "Laki-laki", "LAKI-LAKI", "laki laki", "Pria", "1", "male"]) assert.equal(E.sexCode(v), "L", v);
  for (const v of ["P", "Perempuan", "PEREMPUAN", "Wanita", "2", "female"]) assert.equal(E.sexCode(v), "P", v);
  for (const v of ["", null, "x", "3"]) assert.equal(E.sexCode(v), null, String(v));
  assert.equal(Math.round(E.persentil(0)), 50);
  assert.ok(Math.abs(E.persentil(-2) - 2.275) < 0.01);
});

test("aturan: sumber, tanggal_verifikasi, status_verifikasi; setiap indeks punya batas & flag", () => {
  assert.match(RULES.tanggal_verifikasi, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["terverifikasi", "perlu verifikasi"].includes(RULES.status_verifikasi));
  for (const [k, d] of Object.entries(RULES.indeks)) {
    assert.ok(d.sumber.length && d.sumber.every((s) => RULES.sumber[s]), k);
    assert.ok(d.batas.length >= 4, k);
    assert.ok(d.flag && d.flag.lt < 0 && d.flag.gt > 0, k);
  }
  // Mesin tidak memuat kategori/ambang klinis (hanya di aturan); ±3 di mesin = rumus koreksi WHO.
  const eng = fs.readFileSync(path.join(__dirname, "../gizi/gizi-engine.js"), "utf8");
  assert.doesNotMatch(eng, /gizi (buruk|kurang|baik|lebih)|pendek|obesitas|[<>]=?\s*-?[12](?![\d.e])/i, "kategori/ambang tidak boleh di mesin");
});

test("readGiziPasien membaca JK, TB, tanggal lahir dari store (tanpa DOM)", () => {
  const ui = fs.readFileSync(path.join(__dirname, "../gizi/gizi-ui.js"), "utf8");
  const ctx = {
    createGiziEngine,
    GIZI_WHO_DATA: DATA,
    GIZI_RULES: RULES,
    GIZI_CDC_DATA: CDC,
    pasienAktif: () => ({ umur: "1 tahun 2 bulan", tinggi_badan: "76", berat_badan: "9", jeniskelamin: "Perempuan", tgl_lahir: "2025-09-30", tgl_kunjungan: "2026-11-30" }),
  };
  vm.createContext(ctx);
  vm.runInContext(ui + "\nthis.out = readGiziPasien();", ctx);
  assert.equal(ctx.out.sex, "P");
  assert.equal(ctx.out.tbCm, 76);
  assert.equal(ctx.out.lahirMs, Date.UTC(2025, 8, 30));
  assert.equal(ctx.out.periksaMs, Date.UTC(2026, 10, 30));
  assert.doesNotMatch(ui, /fetch\(|XMLHttpRequest|\$api|axios|onSubmit|saveData|\.click\(\)/, "panel gizi hanya menampilkan");
});

test("userscript memuat tabel, aturan, mesin & UI gizi apa adanya (build sinkron) + kotak di Paket Resep", () => {
  const source = fs.readFileSync(path.join(__dirname, "../Medisin_AUTO_KLINIK.user.js"), "utf8");
  for (const f of ["gizi-who-data.js", "gizi-cdc-data.js", "gizi-rules.js", "gizi-engine.js", "gizi-ui.js"])
    assert.ok(source.includes(fs.readFileSync(path.join(__dirname, "../gizi", f), "utf8")), `${f} tidak sama dengan isi userscript; jalankan build`);
  assert.match(source, /<div id="ak-medgroup-gizi"><\/div>/);
  assert.match(source, /renderGiziBox\(shade\.querySelector\("#ak-medgroup-gizi"\)/);
  assert.match(source, /weight\?\.addEventListener\("input", \(\) => giziRefresh\(\)\)/);
});

// ---- v0.12.1: pelengkap IDAI ANP 2011 (CDC 2000) ----
const cdcCsvP = (sex, col) => {
  // Nilai persentil dari tabel CDC tidak disimpan; uji pakai rumus LMS terbalik di umur tabel.
  const t = CDC.bmi[sex];
  return { age: t.age.split(",").map(Number), l: t.l.split(",").map(Number), m: t.m.split(",").map(Number), s: t.s.split(",").map(Number) };
};

test("IDAI/CDC: tabel CDC 2000 lengkap (24–240 bln) dan median TB/BB masuk akal", () => {
  for (const k of ["bmi", "tb", "bb"])
    for (const sx of ["L", "P"]) {
      const a = CDC[k][sx].age.split(",").map(Number);
      assert.equal(a[0], 24, `${k} ${sx}`);
      assert.ok(a[a.length - 1] >= 240, `${k} ${sx}`);
      assert.equal(CDC[k][sx].m.split(",").length, a.length);
    }
  // TB median = TB pasien -> % BB ideal 100 bila BB = median BB pada umur yang sama
  const tb = CDC.tb.L, bb = CDC.bb.L;
  const i = tb.age.split(",").map(Number).indexOf(120.5);
  const tbM = Number(tb.m.split(",")[i]), bbM = Number(bb.m.split(",")[i]);
  const r = E.idai({ sex: "L", ageDays: bln(120.5), bbKg: bbM, tbCm: tbM });
  assert.equal(r.items[0].key, "WATERLOW");
  assert.equal(r.items[0].persen, 100);
  assert.equal(r.items[0].kategori, "Normal");
});

test("IDAI/CDC: IMT persentil dari LMS CDC (P85/P95 tepat di batas)", () => {
  const t = cdcCsvP("P");
  const j = t.age.indexOf(144.5);
  const at = (z) => t.m[j] * Math.pow(1 + t.l[j] * t.s[j] * z, 1 / t.l[j]);
  const z85 = 1.0364334, z95 = 1.6448536, z96 = 1.7506861;
  const tb = 150, kg = (imt) => imt * 1.5 * 1.5;
  assert.equal(E.imtCdc("P", 144.5, kg(at(0)), tb).persentil, 50);
  assert.equal(E.imtCdc("P", 144.5, kg(at(z85 - 0.01)), tb).kategori, "Tidak gizi lebih");
  assert.equal(E.imtCdc("P", 144.5, kg(at(z85 + 0.01)), tb).kategori, "Overweight");
  assert.equal(E.imtCdc("P", 144.5, kg(at(z95 - 0.01)), tb).kategori, "Overweight");
  assert.equal(E.imtCdc("P", 144.5, kg(at(z96)), tb).kategori, "Obesitas");
});

test("IDAI/CDC: kategori Waterlow dan algoritme (IMT bila >110%; balita 2–5 th bila BB/TB WHO > +1)", () => {
  const k = (v) => E.idai({ sex: "L", ageDays: bln(120.5), bbKg: v, tbCm: 0 });
  const W = RULES.idai.waterlow.batas;
  const pick = (p) => W.find((b) => (b.lt != null && p < b.lt) || (b.le != null && p <= b.le) || (b.lt == null && b.le == null)).kategori;
  assert.equal(pick(69.9), "Gizi buruk");
  assert.equal(pick(70), "Gizi kurang");
  assert.equal(pick(90), "Gizi kurang");
  assert.equal(pick(90.1), "Normal");
  assert.equal(pick(110), "Normal");
  assert.equal(pick(110.1), "Overweight");
  assert.equal(pick(120), "Overweight");
  assert.equal(pick(120.1), "Obesitas");
  assert.equal(k(30).items.length, 0, "tanpa TB tidak dihitung");
  // 10 th, TB 138 cm: BB 30 -> normal, tanpa IMT; BB 40 -> >110% -> IMT CDC jadi penentu
  const a = E.assess({ sex: "L", ageDays: th(10), bbKg: 30, tbCm: 138 });
  assert.deepEqual(a.idai.map((i) => i.key), ["WATERLOW"]);
  const b = E.assess({ sex: "L", ageDays: th(10), bbKg: 40, tbCm: 138 });
  assert.deepEqual(b.idai.map((i) => i.key), ["WATERLOW", "IMT_CDC"]);
  assert.equal(b.idai[1].utama, true);
  assert.equal(b.idai[0].kategori, "Potensi gizi lebih");
  // Balita 3 th: BB/TB WHO normal -> tidak ada baris IDAI; gemuk -> IMT CDC
  assert.equal(E.assess({ sex: "P", ageDays: th(3), bbKg: 14, tbCm: 95 }).idai.length, 0);
  assert.deepEqual(E.assess({ sex: "P", ageDays: th(3), bbKg: 18, tbCm: 95 }).idai.map((i) => i.key), ["IMT_CDC"]);
  // < 2 th tidak memakai CDC
  assert.equal(E.assess({ sex: "P", ageDays: 500, bbKg: 14, tbCm: 75 }).idai.length, 0);
  // Tanpa tabel CDC mesin tetap jalan (hanya WHO)
  assert.deepEqual(createGiziEngine(DATA, RULES).assess({ sex: "L", ageDays: th(10), bbKg: 40, tbCm: 138 }).idai, []);
});
