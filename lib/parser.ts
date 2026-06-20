import * as XLSX from 'xlsx'

export type ParsedKehadiran = {
  tanggal: string
  taps: string[]
}

export type ParsedKaryawan = {
  machine_user_id: number
  nama: string
  departemen_file: string | null
  kehadiran: ParsedKehadiran[]
}

export type ParsedRekap = {
  periode: {
    bulan: number
    tahun: number
    tgl_mulai: string
    tgl_akhir: string
  }
  karyawan: ParsedKaryawan[]
}

type MarkerRow = {
  row: number
}

function getCellText(sheet: XLSX.WorkSheet, row: number, col: number) {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })]

  if (!cell || cell.v == null) {
    return ''
  }

  return String(cell.v).trim()
}

function normalizeMarker(value: string) {
  return value.replace(/\s+/g, '').replace(/:/g, '：')
}

function isUserIdMarker(value: string) {
  const normalized = value
    .replace(/[：:]/g, '')
    .replace(/\./g, '')
    .replace(/\s+/g, '')
    .toLowerCase()

  return normalized === 'userid'
}

function normalizeTime(value: string) {
  const match = value.match(/^(\d{1,2}):(\d{1,2})$/)

  if (!match) {
    return value
  }

  const hours = Number(match[1])
  const minutes = Number(match[2])

  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return value
  }

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function splitTaps(raw: string) {
  return raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map(normalizeTime)
}

function createUtcDate(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day))
}

function formatUtcDate(date: Date) {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function addUtcDays(date: Date, delta: number) {
  const nextDate = new Date(date.getTime())
  nextDate.setUTCDate(nextDate.getUTCDate() + delta)
  return nextDate
}

function parsePeriodToken(value: string) {
  // Format Indonesia:
  // Tanggal Kehadiran:01.04.2026~28.04.2026
  let match = value.match(
    /(Tanggal Kehadiran|Attendance date)\s*:?\s*(\d{2})\.(\d{2})\.(\d{4})\s*~\s*(\d{2})\.(\d{2})\.(\d{4})/i
  )

  if (match) {
    const tglMulai = createUtcDate(
      Number(match[4]),
      Number(match[3]),
      Number(match[2])
    )

    const tglAkhir = createUtcDate(
      Number(match[7]),
      Number(match[6]),
      Number(match[5])
    )

    return {
      bulan: tglMulai.getUTCMonth() + 1,
      tahun: tglMulai.getUTCFullYear(),
      tgl_mulai: formatUtcDate(tglMulai),
      tgl_akhir: formatUtcDate(tglAkhir),
    }
  }

  // Format Inggris:
  // Attendance Date:2026-04-01~2026-04-28
  match = value.match(
    /(Tanggal Kehadiran|Attendance date)\s*:?\s*(\d{4})-(\d{2})-(\d{2})\s*~\s*(\d{4})-(\d{2})-(\d{2})/i
  )

  if (match) {
    const tglMulai = createUtcDate(
      Number(match[2]),
      Number(match[3]),
      Number(match[4])
    )

    const tglAkhir = createUtcDate(
      Number(match[5]),
      Number(match[6]),
      Number(match[7])
    )

    return {
      bulan: tglMulai.getUTCMonth() + 1,
      tahun: tglMulai.getUTCFullYear(),
      tgl_mulai: formatUtcDate(tglMulai),
      tgl_akhir: formatUtcDate(tglAkhir),
    }
  }

  throw new Error('Periode tidak ditemukan pada file rekap')
}

function parseMachineUserId(value: string) {
  const machineUserId = Number(value)

  if (!Number.isFinite(machineUserId)) {
    throw new Error(`machine_user_id tidak valid: ${value || '(kosong)'}`)
  }

  return machineUserId
}

function collectMarkerRows(sheet: XLSX.WorkSheet, range: XLSX.Range) {
  const rows: MarkerRow[] = []

  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let col = range.s.c; col <= range.e.c; col += 1) {
      if (isUserIdMarker(getCellText(sheet, row, col))) {
        rows.push({ row })
        break
      }
    }
  }

  return rows
}

function collectDateColumns(sheet: XLSX.WorkSheet, row: number, range: XLSX.Range) {
  const columns: { col: number; day: number }[] = []

  for (let col = range.s.c; col <= range.e.c; col += 1) {
    const text = getCellText(sheet, row, col)

    if (!text) {
      continue
    }

    const day = Number(text)

    if (Number.isInteger(day) && day >= 1 && day <= 31) {
      columns.push({ col, day })
    }
  }

  return columns
}

function findPeriodValue(sheet: XLSX.WorkSheet, range: XLSX.Range) {
  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let col = range.s.c; col <= range.e.c; col += 1) {
      const text = getCellText(sheet, row, col)

      if (
    text.includes('Tanggal Kehadiran:') ||
    text.includes('Attendance Date:')
     ) {
  return text
}
    }
  }

  return ''
}

export function parseRekapXls(arrayBuffer: ArrayBuffer): ParsedRekap {
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    cellDates: false,
    cellNF: false,
    cellStyles: false,
  })

  const sheetName = workbook.SheetNames[0]

  if (!sheetName) {
    throw new Error('Workbook tidak memiliki sheet')
  }

  const sheet = workbook.Sheets[sheetName]

  if (!sheet || !sheet['!ref']) {
    throw new Error('Sheet rekap kosong atau tidak memiliki rentang data')
  }

  const range = XLSX.utils.decode_range(sheet['!ref'])
  const periodValue = getCellText(sheet, 2, 25) || findPeriodValue(sheet, range)

  if (!periodValue) {
    throw new Error('Periode tidak ditemukan')
  }

  const periode = parsePeriodToken(periodValue)
  const markerRows = collectMarkerRows(sheet, range)

  if (markerRows.length === 0) {
    throw new Error('Penanda User ID tidak ditemukan')
  }

  const startDate = createUtcDate(
    Number(periode.tgl_mulai.slice(0, 4)),
    Number(periode.tgl_mulai.slice(5, 7)),
    Number(periode.tgl_mulai.slice(8, 10))
  )

  const karyawan = markerRows.map((marker, index) => {
    const nextMarkerRow = markerRows[index + 1]?.row ?? range.e.r + 1
    const headerRow = marker.row
    const dateRow = headerRow + 1
    const dateColumns = collectDateColumns(sheet, dateRow, range)

    if (dateColumns.length === 0) {
      throw new Error(`Baris tanggal tidak ditemukan setelah baris ${headerRow + 1}`)
    }

    const machineUserId = parseMachineUserId(getCellText(sheet, headerRow, 5))
    const nama = getCellText(sheet, headerRow, 11)
    const departemenFile = getCellText(sheet, headerRow, 23) || getCellText(sheet, headerRow, 22) || null


    const kehadiran: ParsedKehadiran[] = dateColumns.map(({ col, day }) => {
      const taps: string[] = []

      for (let row = dateRow + 1; row < nextMarkerRow; row += 1) {
        const text = getCellText(sheet, row, col)

        if (!text) {
          continue
        }

        taps.push(...splitTaps(text))
      }
      

      return {
        tanggal: formatUtcDate(addUtcDays(startDate, day - 1)),
        taps,
      }
    })

    const hasTaps = kehadiran.some((item) => item.taps.length > 0)

    if (!nama) {
      if (hasTaps) {
        throw new Error(
          `Nama tidak ditemukan pada baris ${headerRow + 1} (machine_user_id: ${machineUserId}) padahal memiliki data jam absen`
        )
      }

      return null
    }

    return {
      machine_user_id: machineUserId,
      nama,
      departemen_file: departemenFile,
      kehadiran,
    }
  }).filter((item): item is ParsedKaryawan => item !== null)

  return {
    periode,
    karyawan,
  }
}