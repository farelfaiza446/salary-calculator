'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Calculator, CheckCircle2, Download, FileText, Loader2, Pencil, Plus, RefreshCw, TriangleAlert } from 'lucide-react'
import * as XLSX from 'xlsx'
import { createClient } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import ReviewAbsensi from '@/components/review-absensi'
import PenyesuaianModal from '@/components/penyesuaian-modal'
import SlipModal from '@/components/slip-modal'

type UploadRow = {
  id: string
  cabang_id: string
  bulan: number
  tahun: number
  nama_file: string | null
  versi: number
  is_aktif: boolean
  status: string
}

type PerhitunganRow = {
  id: string
  upload_id: string
  dijalankan_pada: string
}

type HasilRow = {
  id: string
  karyawan_id: string
  hari_full: number
  hari_part: number
  total_telat_menit: number
  total_potongan: number
  potongan_telat: number
  total_jam_lembur: number
  gaji_lembur: number
  gaji_kehadiran: number
  total_penyesuaian: number
  gaji_bersih: number
  karyawan?: { machine_user_id: number; nama: string }
}

const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID')

export default function PerhitunganPage() {
  const supabase = useMemo(() => createClient(), [])
  const [uploads, setUploads] = useState<UploadRow[]>([])
  const [perhitungan, setPerhitungan] = useState<PerhitunganRow[]>([])
  const [selectedUploadId, setSelectedUploadId] = useState('')
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  // Hasil perhitungan yang sedang ditampilkan (run terbaru atau dari riwayat)
  const [hasil, setHasil] = useState<HasilRow[]>([])
  const [hasilPerhitunganId, setHasilPerhitunganId] = useState('')
  const [hasilLoading, setHasilLoading] = useState(false)
  const [showReview, setShowReview] = useState(false)
  const [editHasil, setEditHasil] = useState<HasilRow | null>(null)
  const [editForm, setEditForm] = useState({ hari_masuk: '', hari_part: '', lembur_jam: '', denda: '', telat_menit: '' })
  const [savingEdit, setSavingEdit] = useState(false)
  const [penyesuaianTarget, setPenyesuaianTarget] = useState<HasilRow | null>(null)
  const [slipTarget, setSlipTarget] = useState<HasilRow | null>(null)

  const fetchData = useCallback(async () => {
    const [uploadRes, perhitunganRes] = await Promise.all([
      supabase
        .from('upload_rekap')
        .select('id, cabang_id, bulan, tahun, nama_file, versi, is_aktif, status')
        .order('uploaded_at', { ascending: false }),
      supabase
        .from('perhitungan_gaji')
        .select('id, upload_id, dijalankan_pada')
        .order('dijalankan_pada', { ascending: false }),
    ])

    if (uploadRes.error) {
      setError(uploadRes.error.message)
      setLoading(false)
      return
    }

    const uploadList = (uploadRes.data ?? []) as UploadRow[]
    setUploads(uploadList)
    setPerhitungan((perhitunganRes.data ?? []) as PerhitunganRow[])
    setSelectedUploadId((current) => current || uploadList[0]?.id || '')
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  const selectedUpload = useMemo(
    () => uploads.find((item) => item.id === selectedUploadId) ?? null,
    [selectedUploadId, uploads]
  )

  const selectedPerhitungan = useMemo(
    () => perhitungan.filter((item) => item.upload_id === selectedUploadId),
    [perhitungan, selectedUploadId]
  )

  const loadHasil = useCallback(
    async (perhitunganId: string) => {
      setHasilLoading(true)
      setHasilPerhitunganId(perhitunganId)
      try {
        const { data, error: hasilError } = await supabase
          .from('hasil_gaji')
          .select(
            'id, karyawan_id, hari_full, hari_part, total_telat_menit, total_potongan, potongan_telat, total_jam_lembur, gaji_lembur, gaji_kehadiran, total_penyesuaian, gaji_bersih, karyawan(machine_user_id, nama)'
          )
          .eq('perhitungan_id', perhitunganId)
          .order('gaji_bersih', { ascending: false })

        if (hasilError) throw hasilError
        setHasil((data ?? []) as unknown as HasilRow[])
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat hasil gaji')
      } finally {
        setHasilLoading(false)
      }
    },
    [supabase]
  )

  async function handleRun() {
    if (!selectedUploadId) {
      setError('Pilih upload terlebih dahulu')
      return
    }

    setRunning(true)
    setError('')
    setMessage('')

    try {
      const { data, error: rpcError } = await supabase.rpc('rpc_hitung_gaji', {
        p_upload_id: selectedUploadId,
      })

      if (rpcError) throw rpcError

      const perhitunganId = data as string
      await loadHasil(perhitunganId)
      await fetchData()
      setMessage('Perhitungan selesai — gaji pokok dari jumlah hari masuk. Isi lembur & denda manual bila perlu.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan perhitungan')
    } finally {
      setRunning(false)
    }
  }

  function openEdit(row: HasilRow) {
    setEditHasil(row)
    setEditForm({
      hari_masuk: String(row.hari_full),
      hari_part: String(row.hari_part),
      lembur_jam: String(row.total_jam_lembur),
      denda: String(row.total_potongan),
      telat_menit: String(row.total_telat_menit),
    })
  }

  async function handleSaveEdit() {
    if (!editHasil) return
    setSavingEdit(true)
    setError('')
    try {
      const { error: rpcError } = await supabase.rpc('rpc_edit_gaji_manual', {
        p_hasil_id: editHasil.id,
        p_hari_masuk: editForm.hari_masuk.trim() === '' ? null : Number(editForm.hari_masuk),
        p_hari_part: Number(editForm.hari_part) || 0,
        p_lembur_jam: Number(editForm.lembur_jam) || 0,
        p_denda: Number(editForm.denda) || 0,
        p_telat_menit: Number(editForm.telat_menit) || 0,
      })
      if (rpcError) throw rpcError
      setEditHasil(null)
      if (hasilPerhitunganId) await loadHasil(hasilPerhitunganId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan input manual')
    } finally {
      setSavingEdit(false)
    }
  }

  function exportExcel() {
    if (hasil.length === 0) return
    const rows = hasil.map((h) => ({
      Nama: h.karyawan?.nama ?? '',
      'ID Mesin': h.karyawan?.machine_user_id ?? '',
      'Hari Masuk': h.hari_full,
      'Hari Part': h.hari_part,
      'Gaji Pokok': h.gaji_kehadiran,
      'Lembur (jam)': h.total_jam_lembur,
      'Gaji Lembur': h.gaji_lembur,
      Denda: h.total_potongan,
      'Telat (menit)': h.total_telat_menit,
      'Potongan Telat': h.potongan_telat,
      Penyesuaian: h.total_penyesuaian,
      'Gaji Bersih': h.gaji_bersih,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Gaji')
    const suffix = selectedUpload ? `${selectedUpload.bulan}-${selectedUpload.tahun}-v${selectedUpload.versi}` : 'gaji'
    XLSX.writeFile(wb, `gaji_${suffix}.xlsx`)
  }

  const totalBersih = useMemo(() => hasil.reduce((sum, item) => sum + item.gaji_bersih, 0), [hasil])
  const totalLembur = useMemo(() => hasil.reduce((sum, item) => sum + item.total_jam_lembur, 0), [hasil])

  if (loading) {
    return <p className="text-sm text-gray-500">Memuat perhitungan...</p>
  }

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-gray-200 bg-gradient-to-br from-white via-gray-50 to-emerald-50 p-6 shadow-sm">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Perhitungan Gaji</h1>
            <p className="mt-2 max-w-2xl text-sm text-gray-600">
              Klik Hitung Gaji untuk menghitung gaji pokok dari jumlah hari masuk. Lembur, denda, dan
              jumlah hari bisa diisi/diubah manual per karyawan — tersimpan walau dihitung ulang.
            </p>
          </div>
          <Button onClick={() => void fetchData()} variant="outline" className="gap-2">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Input</h2>
            <p className="text-sm text-gray-500">Pilih upload yang akan dihitung.</p>
          </div>

          <label className="block text-sm font-medium text-gray-700">Upload Rekap</label>
          <select
            value={selectedUploadId}
            onChange={(event) => setSelectedUploadId(event.target.value)}
            className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:border-gray-900"
          >
            <option value="">Pilih upload</option>
            {uploads.map((upload) => (
              <option key={upload.id} value={upload.id}>
                V{upload.versi} · {upload.bulan}/{upload.tahun} · {upload.nama_file ?? 'Tanpa nama'}
              </option>
            ))}
          </select>

          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <Button onClick={() => void handleRun()} disabled={!selectedUploadId || running} className="w-full gap-2">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
            {running ? 'Menghitung...' : 'Hitung Gaji'}
          </Button>

          <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
            <p className="font-medium text-gray-900">Riwayat upload ini</p>
            <p className="mt-1">
              {selectedPerhitungan.length > 0
                ? `${selectedPerhitungan.length} kali perhitungan tersimpan`
                : 'Belum ada perhitungan'}
            </p>
          </div>
        </section>

        <section className="space-y-6">
          <div className="grid gap-4 md:grid-cols-4">
            <StatCard label="Upload" value={selectedUpload ? `V${selectedUpload.versi}` : '-'} />
            <StatCard label="Periode" value={selectedUpload ? `${selectedUpload.bulan}/${selectedUpload.tahun}` : '-'} />
            <StatCard label="Total Lembur" value={hasil.length > 0 ? `${totalLembur} jam` : '-'} />
            <StatCard label="Total Gaji Bersih" value={hasil.length > 0 ? rupiah(totalBersih) : '-'} />
          </div>

          {selectedUploadId && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <button
                onClick={() => setShowReview((v) => !v)}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <h2 className="text-base font-semibold text-gray-900">Tinjau &amp; Koreksi Absensi</h2>
                  <p className="text-sm text-gray-500">Periksa anomali &amp; perbaiki jam masuk/pulang sebelum menghitung.</p>
                </div>
                <span className="text-sm text-gray-500">{showReview ? 'Sembunyikan' : 'Tampilkan'}</span>
              </button>
              {showReview && (
                <div className="mt-4">
                  <ReviewAbsensi key={selectedUploadId} uploadId={selectedUploadId} />
                </div>
              )}
            </div>
          )}

          {hasilLoading ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              Memuat hasil...
            </div>
          ) : hasil.length > 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-gray-900">Hasil Gaji</h2>
                  <p className="text-sm text-gray-500">
                    {hasilPerhitunganId ? `Snapshot ${hasilPerhitunganId.slice(0, 8)}` : 'Hasil perhitungan terbaru'}
                  </p>
                </div>
                <Button onClick={exportExcel} variant="outline" className="gap-2">
                  <Download className="h-4 w-4" />
                  Export Excel
                </Button>
              </div>
              <HasilTable rows={hasil} onEdit={openEdit} onPenyesuaian={setPenyesuaianTarget} onSlip={setSlipTarget} />
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              Belum ada hasil. Pilih upload lalu klik <span className="font-medium">Hitung Gaji</span>, atau buka
              salah satu riwayat di bawah.
            </div>
          )}

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-gray-900">Riwayat Perhitungan</h2>
            <div className="mt-4 space-y-3">
              {selectedPerhitungan.length === 0 ? (
                <p className="text-sm text-gray-500">Belum ada snapshot untuk upload ini.</p>
              ) : (
                selectedPerhitungan.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-2xl border border-gray-200 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-gray-900">Perhitungan {item.id.slice(0, 8)}</p>
                      <p className="text-xs text-gray-500">{new Date(item.dijalankan_pada).toLocaleString('id-ID')}</p>
                    </div>
                    <button
                      onClick={() => void loadHasil(item.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        hasilPerhitunganId === item.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-900 text-white hover:bg-gray-700'
                      }`}
                    >
                      {hasilPerhitunganId === item.id ? 'Ditampilkan' : 'Buka'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      {editHasil && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="mb-1 text-base font-semibold text-gray-900">Input Manual</h2>
            <p className="mb-4 text-sm text-gray-500">{editHasil.karyawan?.nama ?? '-'}</p>

            <label className="mb-1 block text-sm font-medium text-gray-700">Hari masuk</label>
            <input
              type="number"
              value={editForm.hari_masuk}
              onChange={(e) => setEditForm((f) => ({ ...f, hari_masuk: e.target.value }))}
              className="mb-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />
            <p className="mb-3 text-xs text-gray-400">Kosongkan untuk pakai hitungan otomatis dari absensi.</p>

            <label className="mb-1 block text-sm font-medium text-gray-700">Hari part</label>
            <input
              type="number"
              value={editForm.hari_part}
              onChange={(e) => setEditForm((f) => ({ ...f, hari_part: e.target.value }))}
              className="mb-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />
            <p className="mb-3 text-xs text-gray-400">Dibayar tarif part time (default tarif ÷ 2).</p>

            <label className="mb-1 block text-sm font-medium text-gray-700">Lembur (jam)</label>
            <input
              type="number"
              value={editForm.lembur_jam}
              onChange={(e) => setEditForm((f) => ({ ...f, lembur_jam: e.target.value }))}
              className="mb-3 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />

            <label className="mb-1 block text-sm font-medium text-gray-700">Denda (Rp)</label>
            <input
              type="number"
              value={editForm.denda}
              onChange={(e) => setEditForm((f) => ({ ...f, denda: e.target.value }))}
              className="mb-3 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />

            <label className="mb-1 block text-sm font-medium text-gray-700">Keterlambatan (menit)</label>
            <input
              type="number"
              value={editForm.telat_menit}
              onChange={(e) => setEditForm((f) => ({ ...f, telat_menit: e.target.value }))}
              className="mb-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />
            <p className="mb-4 text-xs text-gray-400">Potongannya dihitung otomatis dari Bracket Potongan Telat di Pengaturan.</p>

            <div className="flex justify-end gap-2">
              <button onClick={() => setEditHasil(null)} className="px-4 py-2 text-sm text-gray-500 hover:text-black">
                Batal
              </button>
              <button
                onClick={() => void handleSaveEdit()}
                disabled={savingEdit}
                className="rounded-xl bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {savingEdit ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {penyesuaianTarget && selectedUpload && (
        <PenyesuaianModal
          hasilId={penyesuaianTarget.id}
          karyawanId={penyesuaianTarget.karyawan_id}
          nama={penyesuaianTarget.karyawan?.nama ?? '-'}
          bulan={selectedUpload.bulan}
          tahun={selectedUpload.tahun}
          onClose={() => setPenyesuaianTarget(null)}
          onChanged={() => {
            if (hasilPerhitunganId) void loadHasil(hasilPerhitunganId)
          }}
        />
      )}

      {slipTarget && selectedUpload && (
        <SlipModal
          hasilId={slipTarget.id}
          bulan={selectedUpload.bulan}
          tahun={selectedUpload.tahun}
          onClose={() => setSlipTarget(null)}
        />
      )}
    </div>
  )
}

function HasilTable({
  rows,
  onEdit,
  onPenyesuaian,
  onSlip,
}: {
  rows: HasilRow[]
  onEdit: (row: HasilRow) => void
  onPenyesuaian: (row: HasilRow) => void
  onSlip: (row: HasilRow) => void
}) {
  return (
    <div className="mt-5 overflow-x-auto rounded-2xl border border-gray-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-gray-50 text-gray-500">
          <tr>
            <th className="px-4 py-3">Karyawan</th>
            <th className="px-4 py-3">Hari Masuk</th>
            <th className="px-4 py-3">Hari Part</th>
            <th className="px-4 py-3">Lembur</th>
            <th className="px-4 py-3">Denda</th>
            <th className="px-4 py-3">Potongan Telat</th>
            <th className="px-4 py-3">Penyesuaian</th>
            <th className="px-4 py-3">Gaji Bersih</th>
            <th className="px-4 py-3"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id} className="border-t border-gray-100">
              <td className="px-4 py-3">
                <p className="font-medium text-gray-900">{item.karyawan?.nama ?? '-'}</p>
                <p className="text-xs text-gray-500">ID Mesin {item.karyawan?.machine_user_id ?? '-'}</p>
              </td>
              <td className="px-4 py-3">{item.hari_full} hari</td>
              <td className="px-4 py-3">{item.hari_part > 0 ? `${item.hari_part} hari` : '-'}</td>
              <td className="px-4 py-3">
                {item.total_jam_lembur > 0 ? `${item.total_jam_lembur} jam · ${rupiah(item.gaji_lembur)}` : '-'}
              </td>
              <td className="px-4 py-3">{item.total_potongan > 0 ? rupiah(item.total_potongan) : '-'}</td>
              <td className="px-4 py-3">
                {item.potongan_telat > 0 ? `${item.total_telat_menit} mnt · ${rupiah(item.potongan_telat)}` : '-'}
              </td>
              <td className="px-4 py-3">
                {item.total_penyesuaian !== 0
                  ? `${item.total_penyesuaian < 0 ? '−' : '+'}${rupiah(Math.abs(item.total_penyesuaian))}`
                  : '-'}
              </td>
              <td className="px-4 py-3 font-medium text-gray-900">{rupiah(item.gaji_bersih)}</td>
              <td className="px-4 py-3">
                <div className="flex gap-2">
                  <button
                    onClick={() => onEdit(item)}
                    className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                  <button
                    onClick={() => onPenyesuaian(item)}
                    className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    <Plus className="h-3 w-3" /> Penyesuaian
                  </button>
                  <button
                    onClick={() => onSlip(item)}
                    className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    <FileText className="h-3 w-3" /> Slip
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
