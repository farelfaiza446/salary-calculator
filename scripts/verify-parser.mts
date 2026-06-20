// Verifikasi logika parser terhadap fixture sintetis yang meniru tata letak
// file fingerprint (penanda "User ID.", baris tanggal, kolom tap).
// Jalankan: node scripts/verify-parser.mts
// Catatan: uji "33 blok file Mei asli" (DoD Fase 2) tetap perlu file .xls nyata.

import * as XLSX from 'xlsx'
import assert from 'node:assert/strict'
import { parseRekapXls } from '../lib/parser'
const aoa: unknown[][] = []
function set(r: number, c: number, v: unknown) {
  if (!aoa[r]) aoa[r] = []
  aoa[r][c] = v
}

// Periode (di-scan dari mana saja oleh parser)
set(0, 0, 'Tanggal Kehadiran: 01.05.2026~30.05.2026')

// Karyawan 1 — blok mulai baris 2
set(2, 0, 'User ID. :'); set(2, 5, '101'); set(2, 11, 'atarik'); set(2, 23, 'Dapur')
set(3, 5, 1); set(3, 6, 2)               // baris tanggal: hari 1 di kol 5, hari 2 di kol 6
set(4, 5, '09:07'); set(5, 5, '21:37')    // hari 1: dua tap (dua baris)
set(4, 6, '08:00')                        // hari 2: satu tap

// Karyawan 2 — blok mulai baris 6
set(6, 0, 'User ID. :'); set(6, 5, '102'); set(6, 11, 'risal'); set(6, 23, 'Kasir')
set(7, 5, 1); set(7, 6, 2)
set(8, 5, '17:57'); set(9, 5, '23:08')    // hari 1: dua tap

const ws = XLSX.utils.aoa_to_sheet(aoa)
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })

const parsed = parseRekapXls(out as ArrayBuffer)

let n = 0
function check(label: string, actual: unknown, expected: unknown) {
  assert.deepEqual(actual, expected, `${label}: dapat ${JSON.stringify(actual)}, harusnya ${JSON.stringify(expected)}`)
  console.log(`  ok  ${label}`)
  n++
}

check('periode.bulan', parsed.periode.bulan, 5)
check('periode.tahun', parsed.periode.tahun, 2026)
check('periode.tgl_mulai', parsed.periode.tgl_mulai, '2026-05-01')
check('periode.tgl_akhir', parsed.periode.tgl_akhir, '2026-05-30')
check('jumlah karyawan', parsed.karyawan.length, 2)

const a = parsed.karyawan[0]
check('k1 machine_user_id', a.machine_user_id, 101)
check('k1 nama', a.nama, 'atarik')
check('k1 departemen', a.departemen_file, 'Dapur')
check('k1 hari1 tanggal', a.kehadiran[0].tanggal, '2026-05-01')
check('k1 hari1 taps', a.kehadiran[0].taps, ['09:07', '21:37'])
check('k1 hari2 tanggal', a.kehadiran[1].tanggal, '2026-05-02')
check('k1 hari2 taps', a.kehadiran[1].taps, ['08:00'])

const r = parsed.karyawan[1]
check('k2 machine_user_id', r.machine_user_id, 102)
check('k2 nama', r.nama, 'risal')
check('k2 hari1 taps', r.kehadiran[0].taps, ['17:57', '23:08'])

console.log(`\n✅ Semua ${n} pemeriksaan parser LULUS (fixture sintetis).`)
