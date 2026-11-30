# Status gizi anak — kesepakatan yang dipakai AUTO KLINIK (v0.12.0)

Tanggal verifikasi: 2026-11-30.

## Acuan
- **Kurva**: WHO Child Growth Standards 2006 untuk 0–60 bulan; WHO Growth Reference 2007 untuk >5–18 tahun. Tabel LMS dan rumus diambil dari paket R resmi WHO `anthro` 1.1.0 dan `anthroplus` 1.1.0.
- **Kategori & ambang**: Permenkes RI No. 2 Tahun 2020 tentang Standar Antropometri Anak (Pasal 4 + Lampiran). Permenkes ini memakai kurva WHO di atas, jadi standar nasional dan internasional sama.
- **Catatan IDAI**: sebagian rekomendasi IDAI memakai CDC 2000 untuk anak >5 tahun. AUTO KLINIK memakai WHO 2007 (sesuai Permenkes). Bila dokter ingin CDC 2000, perlu diputuskan dokter.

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
