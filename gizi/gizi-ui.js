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
