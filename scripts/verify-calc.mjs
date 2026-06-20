// Verifikasi rumus gaji — MODEL HARI-MASUK. Jalankan: node scripts/verify-calc.mjs
//   gaji_bersih = max(0, hari_masuk × tarif + lembur_jam × tarif_lembur
//                        − denda − potongan_telat + penyesuaian)
// Logika penuh (normalisasi absensi, bracket telat) divalidasi di Postgres lokal.

import assert from 'node:assert/strict'

function gajiBersih({ hariMasuk, tarifHarian, lemburJam = 0, tarifLembur = 0, denda = 0, potonganTelat = 0, penyesuaian = 0 }) {
  return Math.max(0, hariMasuk * tarifHarian + lemburJam * tarifLembur - denda - potonganTelat + penyesuaian)
}

let n = 0
function check(label, actual, expected) {
  assert.equal(actual, expected, `${label}: ${actual} != ${expected}`)
  console.log(`  ok  ${label} = ${actual}`)
  n++
}

check('dasar: 2 hari × 60k', gajiBersih({ hariMasuk: 2, tarifHarian: 60000 }), 120000)
check('+lembur 3j×10k −10k denda −60k telat', gajiBersih({ hariMasuk: 2, tarifHarian: 60000, lemburJam: 3, tarifLembur: 10000, denda: 10000, potonganTelat: 60000 }), 80000)
check('+penyesuaian THR 200k', gajiBersih({ hariMasuk: 2, tarifHarian: 60000, lemburJam: 3, tarifLembur: 10000, denda: 10000, potonganTelat: 60000, penyesuaian: 200000 }), 280000)
check('penyesuaian negatif (kasbon −50k)', gajiBersih({ hariMasuk: 1, tarifHarian: 60000, penyesuaian: -50000 }), 10000)
check('potongan > gaji → minimum 0', gajiBersih({ hariMasuk: 1, tarifHarian: 50000, denda: 99999999 }), 0)

console.log(`\n✅ Semua ${n} pemeriksaan rumus (model hari-masuk) LULUS.`)
