# Status gizi anak — kesepakatan yang dipakai AUTO KLINIK (v0.12.1)

Tanggal verifikasi: 2026-11-30.

## Acuan
- **Kurva**: WHO Child Growth Standards 2006 untuk 0–60 bulan; WHO Growth Reference 2007 untuk >5–18 tahun. Tabel LMS dan rumus diambil dari paket R resmi WHO `anthro` 1.1.0 dan `anthroplus` 1.1.0.
- **Kategori & ambang**: Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak (Pasal 4 + Lampiran). Permenkes ini memakai kurva WHO di atas, jadi standar nasional dan internasional sama.
- **Pelengkap IDAI** (v0.12.1): Rekomendasi IDAI Asuhan Nutrisi Pediatrik 2011 (UKK Nutrisi & Penyakit Metabolik; idai.or.id) memakai WHO 2006 untuk 0–5 tahun dan **CDC 2000 untuk >5–18 tahun**, dengan alasan WHO 2007 tidak punya grafik BB/TB. Karena itu yang dipakai spesialis anak, hasil IDAI ditampilkan berdampingan dengan Permenkes.

## Mengapa dua acuan
- Permenkes 2/2020 (WHO) lebih baru, berlaku nasional, dipakai Puskesmas/BPJS/SATUSEHAT, dan merupakan rekomendasi WHO internasional → dipakai untuk pencatatan resmi.
- IDAI ANP 2011 (CDC 2000) dipakai spesialis anak di praktik/rumah sakit untuk anak >5 tahun, terutama % BB ideal dan obesitas (IMT persentil 95) → berguna untuk tata laksana dan rujukan ke Sp.A.
- Untuk 0–5 tahun keduanya sama-sama WHO 2006; IDAI hanya menambah IMT/U CDC untuk gizi lebih umur 2–5 tahun.

## Kriteria IDAI (CDC 2000)
| Umur | Penilaian | Kategori |
|---|---|---|
| >5–18 th | BB/TB % BB ideal (Waterlow) | < 70% gizi buruk · 70–90% gizi kurang · > 90–110% normal · > 110–120% overweight · > 120% obesitas |
| >5–18 th, bila > 110% | IMT/U CDC 2000 (penentu gizi lebih) | ≤ P85 tidak gizi lebih · > P85–P95 overweight · > P95 obesitas |
| 2–5 th, bila BB/TB WHO > +1 SD | IMT/U CDC 2000 | sama |

BB ideal = median BB CDC 2000 pada umur ketika TB anak sama dengan median TB CDC 2000 (umur-tinggi).

## Indeks yang ditampilkan
| Umur | Indeks | Kategori (z-score) |
|---|---|---|
| 0–60 bln | **BB/PB atau BB/TB** (utama) | < −3 gizi buruk · −3 s.d. < −2 gizi kurang · −2 s.d. +1 gizi baik · > +1 s.d. +2 berisiko gizi lebih · > +2 s.d. +3 gizi lebih · > +3 obesitas |
| 0–60 bln | PB/U atau TB/U | < −3 sangat pendek · −3 s.d. < −2 pendek · −2 s.d. +3 normal · > +3 tinggi |
| 0–60 bln | BB/U | < −3 BB sangat kurang · −3 s.d. < −2 BB kurang · −2 s.d. +1 normal · > +1 risiko BB lebih |
| 0–60 bln | IMT/U | sama dengan BB/PB·BB/TB |
| >5–18 th | **IMT/U** (utama) | < −3 gizi buruk · −3 s.d. < −2 gizi kurang · −2 s.d. +1 gizi baik · > +1 s.d. +2 gizi lebih · > +2 obesitas |
| >5–18 th | TB/U | sama dengan PB/U |

## Cara hitung
- PB (berbaring) dipakai < 731 hari, TB (berdiri) mulai 731 hari; dianggap diukur dengan cara yang sesuai umur.
- Umur dari tanggal lahir ke tanggal kunjungan; bila tanggal lahir tidak terbaca, perkiraan dari umur identitas Medisin.
- Nilai z di luar batas flag WHO (BB/U < −6 atau > +5; PB/U·TB/U ±6; BB/PB·BB/TB·IMT/U ±5) ditandai "cek ulang ukuran/input".
