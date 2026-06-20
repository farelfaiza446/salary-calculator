'use client'

import { useEffect, useMemo, useState } from 'react'
import { Upload, FileSpreadsheet, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { parseRekapXls, type ParsedRekap } from '@/lib/parser'
import { Button } from '@/components/ui/button'

type Cabang = {
  id: string
  nama: string
}

type KaryawanDb = {
  id: string
  cabang_id: string
  machine_user_id: number
  nama: string
  departemen_file: string | null
  tarif_harian: number | null
}

type NewEmployeeForm = {
  machine_user_id: number
  nama: string
  departemen_file: string | null
  tarif_harian: string
}

type Anomali = {
  machine_user_id: number
  nama: string
  tanggal: string
  alasan: string
}

const BUKAN_ANGKA = /^[^0-9]*/
const BATAS_TAP_DINI_HARI = '05:00'

function compareMachineId(a: number, b: number) {
  return a - b
}

function parseTimeToMinutes(value: string) {
  const match = value.match(/^(\d{2}):(\d{2})$/)

  if (!match) {
    return null
  }

  return Number(match[1]) * 60 + Number(match[2])
}

function normalizeTapList(taps: string[]) {
  return taps
    .map((tap) => tap.trim())
    .filter(Boolean)
}

function deriveJamAndFlags(taps: string[]) {
  const normalizedTaps = normalizeTapList(taps)
  const rawHasMidnight = normalizedTaps.includes('00:00')
  const nonMidnightTaps = normalizedTaps.filter((tap) => tap !== '00:00')

  if (normalizedTaps.length === 0) {
    return {
      taps: normalizedTaps,
      jam_masuk: null as string | null,
      jam_pulang: null as string | null,
      pulang_hari_berikutnya: false,
      flags: {
        pulang_kosong: true,
        masuk_0000: false,
      },
    }
  }

  if (nonMidnightTaps.length === 0) {
    return {
      taps: normalizedTaps,
      jam_masuk: '00:00',
      jam_pulang: null,
      pulang_hari_berikutnya: false,
      flags: {
        pulang_kosong: true,
        masuk_0000: true,
      },
    }
  }

  if (nonMidnightTaps.length === 1) {
    return {
      taps: normalizedTaps,
      jam_masuk: nonMidnightTaps[0],
      jam_pulang: null,
      pulang_hari_berikutnya: false,
      flags: {
        pulang_kosong: true,
        masuk_0000: rawHasMidnight,
      },
    }
  }

  const firstValidTap = nonMidnightTaps[0]
  const firstTapMinutes = parseTimeToMinutes(firstValidTap)
  const boundaryMinutes = parseTimeToMinutes(BATAS_TAP_DINI_HARI) ?? 300

  if (firstTapMinutes != null && firstTapMinutes < boundaryMinutes) {
    const shiftedTaps = nonMidnightTaps.slice(1)

    if (shiftedTaps.length >= 2) {
      return {
        taps: normalizedTaps,
        jam_masuk: shiftedTaps[0],
        jam_pulang: shiftedTaps[shiftedTaps.length - 1],
        pulang_hari_berikutnya: true,
        flags: {
          pulang_kosong: false,
          masuk_0000: rawHasMidnight,
        },
      }
    }
  }

  return {
    taps: normalizedTaps,
    jam_masuk: firstValidTap,
    jam_pulang: nonMidnightTaps[nonMidnightTaps.length - 1],
    pulang_hari_berikutnya: false,
    flags: {
      pulang_kosong: false,
      masuk_0000: rawHasMidnight,
    },
  }
}

export default function UploadPage() {
  const supabase = createClient()
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabangId, setSelectedCabangId] = useState('')
  const [parsed, setParsed] = useState<ParsedRekap | null>(null)
  const [existingEmployees, setExistingEmployees] = useState<KaryawanDb[]>([])
  const [newEmployeeForm, setNewEmployeeForm] = useState<Record<number, NewEmployeeForm>>({})
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [loadingCabang, setLoadingCabang] = useState(true)
  const [parsing, setParsing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    async function fetchCabang() {
      const { data, error } = await supabase.from('cabang').select('id, nama').order('nama')

      if (error) {
        setError(error.message)
      } else {
        setCabangList(data ?? [])
      }

      setLoadingCabang(false)
    }

    fetchCabang()
  }, [supabase])

  useEffect(() => {
    async function fetchExistingEmployees() {
      if (!selectedCabangId) {
        setExistingEmployees([])
        return
      }

      const { data, error } = await supabase
        .from('karyawan')
        .select('id, cabang_id, machine_user_id, nama, departemen_file, tarif_harian')
        .eq('cabang_id', selectedCabangId)

      if (error) {
        setError(error.message)
        return
      }

      setExistingEmployees(data ?? [])
    }

    fetchExistingEmployees()
  }, [selectedCabangId, supabase])

  const existingEmployeeIds = useMemo(
    () => new Set(existingEmployees.map((employee) => employee.machine_user_id)),
    [existingEmployees]
  )

  const newEmployees = useMemo(() => {
    if (!parsed) {
      return []
    }

    return parsed.karyawan
      .filter((employee) => !existingEmployeeIds.has(employee.machine_user_id))
      .slice()
      .sort((a, b) => compareMachineId(a.machine_user_id, b.machine_user_id))
  }, [existingEmployeeIds, parsed])

  const anomalies = useMemo<Anomali[]>(() => {
    if (!parsed) {
      return []
    }

    const result: Anomali[] = []

    for (const employee of parsed.karyawan) {
      for (const attendance of employee.kehadiran) {
        const { flags, taps } = deriveJamAndFlags(attendance.taps)

        if (flags.pulang_kosong && taps.length === 1) {
          result.push({
            machine_user_id: employee.machine_user_id,
            nama: employee.nama,
            tanggal: attendance.tanggal,
            alasan: 'Tap tunggal, pulang kosong',
          })
        }

        if (flags.masuk_0000) {
          result.push({
            machine_user_id: employee.machine_user_id,
            nama: employee.nama,
            tanggal: attendance.tanggal,
            alasan: 'Tap masuk 00:00',
          })
        }
      }
    }

    return result
  }, [parsed])

  async function handleFile(file: File) {
    setMessage('')
    setError('')

    if (!file.name.toLowerCase().endsWith('.xls')) {
      setError('File harus berformat .xls')
      return
    }

    setSelectedFile(file)
    setParsing(true)

    try {
      const buffer = await file.arrayBuffer()
      const parsedData = parseRekapXls(buffer)
      setParsed(parsedData)

      const initialForm: Record<number, NewEmployeeForm> = {}

      for (const employee of parsedData.karyawan) {
        initialForm[employee.machine_user_id] = {
          machine_user_id: employee.machine_user_id,
          nama: employee.nama,
          departemen_file: employee.departemen_file,
          tarif_harian: '',
        }
      }

      setNewEmployeeForm(initialForm)
    } catch (error) {
      setParsed(null)
      setNewEmployeeForm({})
      setError(error instanceof Error ? error.message : 'Gagal membaca file XLS')
    } finally {
      setParsing(false)
    }
  }

  async function handleSave() {
    if (!parsed || !selectedCabangId || !selectedFile) {
      setError('Pilih cabang dan file terlebih dahulu')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      const storagePath = `${selectedCabangId}/${parsed.periode.tahun}/${String(parsed.periode.bulan).padStart(2, '0')}/${Date.now()}-${selectedFile.name.replace(BUKAN_ANGKA, '')}`

      const { error: storageError } = await supabase.storage
        .from('rekap-xls')
        .upload(storagePath, selectedFile, {
          upsert: false,
          contentType: selectedFile.type || 'application/vnd.ms-excel',
        })

      if (storageError) {
        throw storageError
      }

      // Simpan atomik via RPC: versi otomatis + nonaktifkan versi lama,
      // auto-create karyawan baru, normalisasi tap dini-hari + tulis log_koreksi.
      const meta = {
        cabang_id: selectedCabangId,
        bulan: parsed.periode.bulan,
        tahun: parsed.periode.tahun,
        tgl_mulai: parsed.periode.tgl_mulai,
        tgl_akhir: parsed.periode.tgl_akhir,
        nama_file: selectedFile.name,
        file_path: storagePath,
      }

      const karyawanPayload = parsed.karyawan.map((employee) => {
        const tarif = newEmployeeForm[employee.machine_user_id]?.tarif_harian
        return {
          machine_user_id: employee.machine_user_id,
          nama: employee.nama,
          departemen_file: employee.departemen_file,
          tarif_harian: tarif ? Number(tarif) : null,
          kehadiran: employee.kehadiran,
        }
      })

      const { data: summaryData, error: rpcError } = await supabase.rpc('rpc_simpan_upload', {
        p_meta: meta,
        p_karyawan: karyawanPayload,
      })

      if (rpcError) {
        throw rpcError
      }

      const summary = summaryData as {
        versi: number
        jumlah_karyawan: number
        jumlah_absensi: number
        karyawan_baru: Array<{ machine_user_id: number; nama: string }>
      }

      const baruInfo = summary.karyawan_baru.length > 0 ? `, ${summary.karyawan_baru.length} karyawan baru` : ''
      setMessage(
        `Tersimpan sebagai versi ${summary.versi} — ${summary.jumlah_karyawan} karyawan, ${summary.jumlah_absensi} hari absensi${baruInfo}.`
      )
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Gagal menyimpan upload')
    } finally {
      setSaving(false)
    }
  }

  const totalEmployees = parsed?.karyawan.length ?? 0

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-gray-200 bg-gradient-to-br from-white via-gray-50 to-amber-50 p-6 shadow-sm">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Upload Rekap Kehadiran</h1>
            <p className="mt-2 max-w-2xl text-sm text-gray-600">
              Pilih cabang, unggah file .xls, tinjau hasil parser, lalu simpan rekap ke Supabase.
            </p>
          </div>
          <div className="rounded-2xl bg-white/80 px-4 py-3 text-sm text-gray-600 ring-1 ring-gray-200 backdrop-blur">
            Parsing dilakukan di browser
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Input</h2>
            <p className="text-sm text-gray-500">Pilih cabang dan file rekap sebelum memproses data.</p>
          </div>

          <label className="block text-sm font-medium text-gray-700">Cabang</label>
          <select
            value={selectedCabangId}
            onChange={(event) => setSelectedCabangId(event.target.value)}
            className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:border-gray-900"
            disabled={loadingCabang}
          >
            <option value="">Pilih cabang</option>
            {cabangList.map((cabang) => (
              <option key={cabang.id} value={cabang.id}>
                {cabang.nama}
              </option>
            ))}
          </select>

          <label className="group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center transition hover:border-gray-900 hover:bg-gray-100">
            <Upload className="h-6 w-6 text-gray-500" />
            <div>
              <p className="text-sm font-medium text-gray-900">Drop file .xls di sini</p>
              <p className="text-xs text-gray-500">Atau klik untuk memilih file</p>
            </div>
            <input
              type="file"
              accept=".xls"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) {
                  void handleFile(file)
                }
              }}
            />
          </label>

          {selectedFile && (
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
              <p className="font-medium text-gray-900">File terpilih</p>
              <p className="mt-1 break-all">{selectedFile.name}</p>
            </div>
          )}

          {parsing && (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <Loader2 className="h-4 w-4 animate-spin" />
              Sedang membaca file...
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <Button
            onClick={() => void handleSave()}
            disabled={!parsed || !selectedCabangId || saving || parsing}
            className="w-full"
          >
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </section>

        <section className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <StatCard label="Periode" value={parsed ? `${parsed.periode.tgl_mulai} - ${parsed.periode.tgl_akhir}` : '-'} />
            <StatCard label="Jumlah Karyawan" value={String(totalEmployees)} />
            <StatCard label="Karyawan Baru" value={String(newEmployees.length)} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Daftar Karyawan Baru" subtitle="Karyawan yang belum ada di database untuk cabang terpilih.">
              {newEmployees.length === 0 ? (
                <EmptyState icon={<FileSpreadsheet className="h-5 w-5" />} text="Tidak ada karyawan baru." />
              ) : (
                <div className="space-y-4">
                  {newEmployees.map((employee) => {
                    const form = newEmployeeForm[employee.machine_user_id]

                    return (
                      <div key={employee.machine_user_id} className="rounded-2xl border border-gray-200 p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="font-medium text-gray-900">{employee.nama}</p>
                            <p className="text-xs text-gray-500">ID Mesin {employee.machine_user_id}</p>
                            <p className="mt-1 text-xs text-gray-500">{employee.departemen_file ?? '-'}</p>
                          </div>
                          <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-700">
                            Baru
                          </span>
                        </div>

                        <div className="mt-4 grid gap-3 md:grid-cols-2">
                          <Field
                            label="Nama"
                            value={form?.nama ?? employee.nama}
                            onChange={(value) =>
                              setNewEmployeeForm((current) => ({
                                ...current,
                                [employee.machine_user_id]: {
                                  ...(current[employee.machine_user_id] ?? {
                                    machine_user_id: employee.machine_user_id,
                                    nama: employee.nama,
                                    departemen_file: employee.departemen_file,
                                    tarif_harian: '',
                                  }),
                                  nama: value,
                                },
                              }))
                            }
                          />
                          <Field
                            label="Tarif Harian"
                            type="number"
                            value={form?.tarif_harian ?? ''}
                            onChange={(value) =>
                              setNewEmployeeForm((current) => ({
                                ...current,
                                [employee.machine_user_id]: {
                                  ...(current[employee.machine_user_id] ?? {
                                    machine_user_id: employee.machine_user_id,
                                    nama: employee.nama,
                                    departemen_file: employee.departemen_file,
                                    tarif_harian: '',
                                  }),
                                  tarif_harian: value,
                                },
                              }))
                            }
                            placeholder="Boleh kosong"
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Panel>

            <Panel title="Anomali Awal" subtitle="Pemeriksaan cepat untuk tap tunggal dan tap masuk 00:00.">
              {anomalies.length === 0 ? (
                <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} text="Belum ada anomali terdeteksi." />
              ) : (
                <div className="space-y-3">
                  {anomalies.map((anomali, index) => (
                    <div key={`${anomali.machine_user_id}-${anomali.tanggal}-${index}`} className="rounded-2xl border border-gray-200 p-4 text-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-medium text-gray-900">{anomali.nama}</p>
                          <p className="text-xs text-gray-500">ID Mesin {anomali.machine_user_id}</p>
                          <p className="mt-1 text-xs text-gray-500">{anomali.tanggal}</p>
                        </div>
                        <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
                          Anomali
                        </span>
                      </div>
                      <p className="mt-3 text-gray-600">{anomali.alasan}</p>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </section>
      </div>
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-gray-500">{label}</p>
      <p className="mt-2 text-lg font-semibold text-gray-900">{value}</p>
    </div>
  )
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
      {children}
    </div>
  )
}

function EmptyState({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50 px-4 py-8 text-center text-sm text-gray-500">
      <div className="mb-3 rounded-full bg-white p-3 text-gray-400 shadow-sm">{icon}</div>
      <p>{text}</p>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="block font-medium text-gray-700">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-gray-900"
      />
    </label>
  )
}