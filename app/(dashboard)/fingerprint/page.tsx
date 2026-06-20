'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { parseRekapXls, type ParsedRekap } from '@/lib/parser'
import { Button } from '@/components/ui/button'
import { Upload, Fingerprint, Loader2, AlertTriangle, CheckCircle2, Clock, Timer, Users, CalendarDays, Pencil } from 'lucide-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { Download } from 'lucide-react'

type Cabang = { id: string; nama: string }
type UploadRow = { id: string; cabang_id: string; bulan: number; tahun: number; nama_file: string | null }
type Harian = {
  id: string
  tanggal: string
  jam_masuk: string | null
  jam_pulang: string | null
  menit_telat: number
  menit_lembur: number
  pulang_hari_berikutnya: boolean
  karyawan_id: string
  karyawan?: { nama: string; machine_user_id: number }
}
type Manual = { karyawan_id: string; total_telat: number | null; total_lembur: number | null }

const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const fmtMenit = (m: number) => {
  const h = Math.floor(m / 60)
  const mm = m % 60
  return h > 0 ? `${h}j ${mm}m` : `${mm}m`
}
const jam = (t: string | null) => (t ? t.slice(0, 5) : '—')

export default function FingerprintPage() {
  const supabase = useMemo(() => createClient(), [])
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabangId, setSelectedCabangId] = useState('')
  const [parsed, setParsed] = useState<ParsedRekap | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [parsing, setParsing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const [viewUpload, setViewUpload] = useState<UploadRow | null>(null)
  const [harian, setHarian] = useState<Harian[]>([])
  const [loadingResults, setLoadingResults] = useState(false)
  const [detailKaryawan, setDetailKaryawan] = useState<string | null>(null)
  const [manual, setManual] = useState<Manual[]>([])
  const [editKarId, setEditKarId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ telat: '', lembur: '' })
  const [savingKar, setSavingKar] = useState(false)
  const [editDayId, setEditDayId] = useState<string | null>(null)
  const [dayForm, setDayForm] = useState({ tanggal: '', masuk: '', pulang: '', telat: '', lembur: '' })
  const [savingDay, setSavingDay] = useState(false)

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('cabang').select('id, nama').order('nama')
      const cs = (data ?? []) as Cabang[]
      setCabangList(cs)
      setSelectedCabangId((cur) => cur || cs[0]?.id || '')
    })()
  }, [supabase])

  const loadResults = useCallback(
    async (upload: UploadRow) => {
      setLoadingResults(true)
      setViewUpload(upload)
      const [hRes, mRes] = await Promise.all([
        supabase
          .from('fingerprint_harian')
          .select('id, tanggal, jam_masuk, jam_pulang, menit_telat, menit_lembur, pulang_hari_berikutnya, karyawan_id, karyawan(nama, machine_user_id)')
          .eq('upload_id', upload.id)
          .order('tanggal'),
        supabase.from('fingerprint_manual').select('karyawan_id, total_telat, total_lembur').eq('upload_id', upload.id),
      ])
      setHarian((hRes.data ?? []) as unknown as Harian[])
      setManual((mRes.data ?? []) as Manual[])
      setLoadingResults(false)
    },
    [supabase]
  )

  // Saat ganti cabang, tampilkan upload fingerprint terakhir cabang itu (jika ada)
  useEffect(() => {
    if (!selectedCabangId) return
    void (async () => {
      const { data } = await supabase
        .from('fingerprint_upload')
        .select('id, cabang_id, bulan, tahun, nama_file')
        .eq('cabang_id', selectedCabangId)
        .order('created_at', { ascending: false })
        .limit(1)
      if (data && data[0]) void loadResults(data[0] as UploadRow)
      else {
        setViewUpload(null)
        setHarian([])
      }
    })()
  }, [selectedCabangId, supabase, loadResults])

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
      setParsed(parseRekapXls(buffer))
    } catch (err) {
      setParsed(null)
      setError(err instanceof Error ? err.message : 'Gagal membaca file')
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
      const meta = {
        cabang_id: selectedCabangId,
        bulan: parsed.periode.bulan,
        tahun: parsed.periode.tahun,
        tgl_mulai: parsed.periode.tgl_mulai,
        tgl_akhir: parsed.periode.tgl_akhir,
        nama_file: selectedFile.name,
      }
      const karyawanPayload = parsed.karyawan.map((e) => ({
        machine_user_id: e.machine_user_id,
        nama: e.nama,
        departemen_file: e.departemen_file,
        kehadiran: e.kehadiran,
      }))
      const { data, error: rpcError } = await supabase.rpc('rpc_simpan_fingerprint', { p_meta: meta, p_karyawan: karyawanPayload })
      if (rpcError) throw rpcError
      const summary = data as { upload_id: string; jumlah_hari: number; jumlah_karyawan: number; karyawan_baru: unknown[] }
      setMessage(`Tersimpan — ${summary.jumlah_karyawan} karyawan, ${summary.jumlah_hari} hari dihitung.`)
      setParsed(null)
      setSelectedFile(null)
      await loadResults({ id: summary.upload_id, cabang_id: selectedCabangId, bulan: meta.bulan, tahun: meta.tahun, nama_file: meta.nama_file })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan fingerprint')
    } finally {
      setSaving(false)
    }
  }

  function openEditKar(row: { id: string; telat: number; lembur: number }) {
    setEditKarId(row.id)
    setEditForm({ telat: String(row.telat), lembur: String(row.lembur) })
  }

  async function saveEditKar() {
    if (!editKarId || !viewUpload) return
    setSavingKar(true)
    setError('')
    try {
      const { error: upErr } = await supabase.from('fingerprint_manual').upsert(
        {
          upload_id: viewUpload.id,
          karyawan_id: editKarId,
          total_telat: Number(editForm.telat) || 0,
          total_lembur: Number(editForm.lembur) || 0,
        },
        { onConflict: 'upload_id,karyawan_id' }
      )
      if (upErr) throw upErr
      setEditKarId(null)
      await loadResults(viewUpload)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan edit')
    } finally {
      setSavingKar(false)
    }
  }

  function openEditDay(h: Harian) {
    setEditDayId(h.id)
    setDayForm({
      tanggal: h.tanggal,
      masuk: h.jam_masuk?.slice(0, 5) ?? '',
      pulang: h.jam_pulang?.slice(0, 5) ?? '',
      telat: String(h.menit_telat),
      lembur: String(h.menit_lembur),
    })
  }

  async function saveDay() {
    if (!editDayId || !viewUpload || !detailKaryawan) return
    setSavingDay(true)
    setError('')
    try {
      const { error: upErr } = await supabase
        .from('fingerprint_harian')
        .update({
          tanggal: dayForm.tanggal,
          jam_masuk: dayForm.masuk || null,
          jam_pulang: dayForm.pulang || null,
          menit_telat: Number(dayForm.telat) || 0,
          menit_lembur: Number(dayForm.lembur) || 0,
        })
        .eq('id', editDayId)
      if (upErr) throw upErr
      // edit rincian harian membatalkan override total (total kembali mengikuti rincian)
      await supabase.from('fingerprint_manual').delete().eq('upload_id', viewUpload.id).eq('karyawan_id', detailKaryawan)
      setEditDayId(null)
      await loadResults(viewUpload)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rincian')
    } finally {
      setSavingDay(false)
    }
  }

  const perKaryawan = useMemo(() => {
    const map = new Map<string, { nama: string; mid: number; telat: number; lembur: number; hari: number }>()
    for (const h of harian) {
      const cur = map.get(h.karyawan_id) ?? { nama: h.karyawan?.nama ?? '-', mid: h.karyawan?.machine_user_id ?? 0, telat: 0, lembur: 0, hari: 0 }
      cur.telat += h.menit_telat
      cur.lembur += h.menit_lembur
      cur.hari += 1
      map.set(h.karyawan_id, cur)
    }
    const ov = new Map(manual.map((m) => [m.karyawan_id, m]))
    return Array.from(map.entries()).map(([id, v]) => {
      const m = ov.get(id)
      return {
        id,
        ...v,
        telat: m?.total_telat ?? v.telat,
        lembur: m?.total_lembur ?? v.lembur,
        edited: Boolean(m),
      }
    })
  }, [harian, manual])

  function exportPDF(
  perKaryawan: { nama: string; mid: number; hari: number; telat: number; lembur: number; edited: boolean }[],
  viewUpload: UploadRow | null,
  cabangNama: string
) {
  const doc = new jsPDF()

  // Header
  doc.setFontSize(14)
  doc.text('Rekap Fingerprint per Karyawan', 14, 16)
  doc.setFontSize(10)
  doc.setTextColor(100)
  if (viewUpload) {
    doc.text(`${cabangNama} · ${BULAN[viewUpload.bulan]} ${viewUpload.tahun}`, 14, 23)
  }

  // Tabel
  autoTable(doc, {
    startY: 28,
    head: [['Nama Karyawan', 'ID', 'Hari', 'Total Telat', 'Total Lembur', 'Ket.']],
    body: [...perKaryawan]
      .sort((a, b) => a.nama.localeCompare(b.nama))
      .map((k) => [
        k.nama,
        String(k.mid),
        String(k.hari),
        k.telat > 0 ? fmtMenit(k.telat) : '-',
        k.lembur > 0 ? fmtMenit(k.lembur) : '-',
        k.edited ? 'Diedit' : '',
      ]),
    styles: { fontSize: 9 },
    headStyles: { fillColor: [30, 30, 30] },
    alternateRowStyles: { fillColor: [248, 248, 248] },
  })

  const filename = viewUpload
    ? `fingerprint_${cabangNama}_${BULAN[viewUpload.bulan]}_${viewUpload.tahun}.pdf`
    : 'fingerprint_rekap.pdf'
  doc.save(filename)
}

  const totalTelat = perKaryawan.reduce((s, k) => s + k.telat, 0)
  const totalLembur = perKaryawan.reduce((s, k) => s + k.lembur, 0)
  const topTelat = [...perKaryawan].filter((k) => k.telat > 0).sort((a, b) => b.telat - a.telat).slice(0, 5)
  const topLembur = [...perKaryawan].filter((k) => k.lembur > 0).sort((a, b) => b.lembur - a.lembur).slice(0, 5)
  const detailRows = detailKaryawan ? harian.filter((h) => h.karyawan_id === detailKaryawan).sort((a, b) => a.tanggal.localeCompare(b.tanggal)) : []
  const detailNama = perKaryawan.find((k) => k.id === detailKaryawan)?.nama ?? ''
  const cabangNama = cabangList.find((c) => c.id === selectedCabangId)?.nama ?? ''

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-gray-200 bg-gradient-to-br from-white via-gray-50 to-violet-50 p-6 shadow-sm">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-gray-500">
          <Fingerprint className="h-4 w-4" /> Fingerprint / RCP
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Upload Fingerprint</h1>
        <p className="mt-2 max-w-2xl text-sm text-gray-600">
          Rekapan ini adalah hasil dari Generate otomatis berdasarkan data fingerprint. Mohon cek secara manual untuk mendapatkan data yang akurat.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-gray-900">Upload</h2>
          <label className="block text-sm font-medium text-gray-700">Cabang</label>
          <select
            value={selectedCabangId}
            onChange={(e) => setSelectedCabangId(e.target.value)}
            className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-gray-900"
          >
            {cabangList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </select>

          <label className="group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center transition hover:border-gray-900 hover:bg-gray-100">
            <Upload className="h-6 w-6 text-gray-500" />
            <div>
              <p className="text-sm font-medium text-gray-900">Drop file .xls RCP</p>
              <p className="text-xs text-gray-500">Atau klik untuk memilih</p>
            </div>
            <input
              type="file"
              accept=".xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void handleFile(f)
              }}
            />
          </label>

          {selectedFile && <p className="break-all rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600">{selectedFile.name}</p>}
          {parsing && (
            <p className="flex items-center gap-2 text-sm text-amber-700">
              <Loader2 className="h-4 w-4 animate-spin" /> Membaca file...
            </p>
          )}
          {parsed && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <p>
                Periode: {BULAN[parsed.periode.bulan]} {parsed.periode.tahun}
              </p>
              <p>{parsed.karyawan.length} karyawan terbaca</p>
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {message && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <Button onClick={() => void handleSave()} disabled={!parsed || !selectedCabangId || saving || parsing} className="w-full">
            {saving ? 'Menyimpan...' : 'Proses & Simpan'}
          </Button>
        </section>

        <section className="space-y-6">
          {loadingResults ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Memuat hasil...
            </div>
          ) : harian.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500 shadow-sm">
              Belum ada data fingerprint untuk cabang ini. Upload file RCP untuk mulai.
            </div>
          ) : (
            <>
              {viewUpload && (
                <p className="text-sm text-gray-500">
                  Menampilkan: <span className="font-medium text-gray-700">{BULAN[viewUpload.bulan]} {viewUpload.tahun}</span>
                  {viewUpload.nama_file ? ` · ${viewUpload.nama_file}` : ''}
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Metric icon={<Users className="h-5 w-5" />} label="Karyawan" value={String(perKaryawan.length)} />
                <Metric icon={<CalendarDays className="h-5 w-5" />} label="Hari Tercatat" value={String(harian.length)} />
                <Metric icon={<Clock className="h-5 w-5" />} label="Total Telat" value={fmtMenit(totalTelat)} />
                <Metric icon={<Timer className="h-5 w-5" />} label="Total Lembur" value={fmtMenit(totalLembur)} />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <RankCard title="Paling Sering Telat" rows={topTelat.map((k) => ({ nama: k.nama, val: fmtMenit(k.telat) }))} color="text-amber-600" />
                <RankCard title="Paling Banyak Lembur" rows={topLembur.map((k) => ({ nama: k.nama, val: fmtMenit(k.lembur) }))} color="text-violet-600" />
              </div>

              <div className="mb-3 flex items-center justify-between">
  <h2 className="text-base font-semibold text-gray-900">Rekap per Karyawan</h2>
  <button
    onClick={() => exportPDF(perKaryawan, viewUpload, cabangNama)}
    className="flex items-center gap-1.5 rounded-xl border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
  >
    <Download className="h-4 w-4" />
    Export PDF
  </button>
</div>

              <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-base font-semibold text-gray-900">Rekap per Karyawan</h2>
                <div className="overflow-x-auto rounded-2xl border border-gray-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 text-gray-500">
                      <tr>
                        <th className="px-4 py-3">Karyawan</th>
                        <th className="px-4 py-3">Hari</th>
                        <th className="px-4 py-3">Total Telat</th>
                        <th className="px-4 py-3">Total Lembur</th>
                        <th className="px-4 py-3"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...perKaryawan].sort((a, b) => a.nama.localeCompare(b.nama)).map((k) => (
                        <tr key={k.id} className="border-t border-gray-100">
                          <td className="px-4 py-3">
                            <p className="flex items-center gap-2 font-medium text-gray-900">
                              {k.nama}
                              {k.edited && (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">Diedit</span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500">ID {k.mid}</p>
                          </td>
                          <td className="px-4 py-3">{k.hari}</td>
                          <td className="px-4 py-3">{k.telat > 0 ? fmtMenit(k.telat) : '-'}</td>
                          <td className="px-4 py-3">{k.lembur > 0 ? fmtMenit(k.lembur) : '-'}</td>
                          <td className="px-4 py-3">
                            <div className="flex gap-2">
                              <button onClick={() => openEditKar(k)} className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100">
                                <Pencil className="h-3 w-3" /> Edit
                              </button>
                              <button onClick={() => setDetailKaryawan(k.id)} className="rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100">
                                Detail
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {detailKaryawan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900">Rincian Harian · {detailNama}</h2>
              <button onClick={() => setDetailKaryawan(null)} className="rounded-lg border border-gray-300 px-3 py-1 text-sm text-gray-600 hover:bg-gray-100">
                Tutup
              </button>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-gray-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-500">
                  <tr>
                    <th className="px-4 py-2.5">Tanggal</th>
                    <th className="px-4 py-2.5">Masuk</th>
                    <th className="px-4 py-2.5">Pulang</th>
                    <th className="px-4 py-2.5">Telat</th>
                    <th className="px-4 py-2.5">Lembur</th>
                    <th className="px-4 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {detailRows.map((h) => {
                    const editing = editDayId === h.id
                    return (
                      <tr key={h.id} className="border-t border-gray-100">
                        {editing ? (
                          <>
                            <td className="px-3 py-2">
                              <input type="date" value={dayForm.tanggal} onChange={(e) => setDayForm((f) => ({ ...f, tanggal: e.target.value }))} className="w-36 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
                            </td>
                            <td className="px-3 py-2">
                              <input type="time" value={dayForm.masuk} onChange={(e) => setDayForm((f) => ({ ...f, masuk: e.target.value }))} className="w-24 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
                            </td>
                            <td className="px-3 py-2">
                              <input type="time" value={dayForm.pulang} onChange={(e) => setDayForm((f) => ({ ...f, pulang: e.target.value }))} className="w-24 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
                            </td>
                            <td className="px-3 py-2">
                              <input type="number" value={dayForm.telat} onChange={(e) => setDayForm((f) => ({ ...f, telat: e.target.value }))} className="w-20 rounded-lg border border-gray-300 px-2 py-1 text-sm" min="0" />
                            </td>
                            <td className="px-3 py-2">
                              <input type="number" value={dayForm.lembur} onChange={(e) => setDayForm((f) => ({ ...f, lembur: e.target.value }))} className="w-20 rounded-lg border border-gray-300 px-2 py-1 text-sm" min="0" />
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <button onClick={() => void saveDay()} disabled={savingDay} className="rounded-lg bg-black px-3 py-1 text-xs text-white disabled:opacity-50">
                                {savingDay ? '...' : 'Simpan'}
                              </button>
                              <button onClick={() => setEditDayId(null)} className="ml-2 text-xs text-gray-500">Batal</button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-4 py-2.5">{h.tanggal}</td>
                            <td className="px-4 py-2.5">{jam(h.jam_masuk)}</td>
                            <td className="px-4 py-2.5">
                              {jam(h.jam_pulang)}
                              {h.pulang_hari_berikutnya && <span className="ml-1 text-[11px] text-gray-400">+1</span>}
                            </td>
                            <td className="px-4 py-2.5">{h.menit_telat > 0 ? fmtMenit(h.menit_telat) : '-'}</td>
                            <td className="px-4 py-2.5">{h.menit_lembur > 0 ? fmtMenit(h.menit_lembur) : '-'}</td>
                            <td className="px-4 py-2.5">
                              <button onClick={() => openEditDay(h)} className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100">
                                <Pencil className="h-3 w-3" /> Edit
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {editKarId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="mb-1 text-base font-semibold text-gray-900">Edit Total</h2>
            <p className="mb-4 text-sm text-gray-500">{perKaryawan.find((k) => k.id === editKarId)?.nama ?? ''}</p>

            <label className="mb-1 block text-sm font-medium text-gray-700">Total Telat (menit)</label>
            <input
              type="number"
              value={editForm.telat}
              onChange={(e) => setEditForm((f) => ({ ...f, telat: e.target.value }))}
              className="mb-3 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />

            <label className="mb-1 block text-sm font-medium text-gray-700">Total Lembur (menit)</label>
            <input
              type="number"
              value={editForm.lembur}
              onChange={(e) => setEditForm((f) => ({ ...f, lembur: e.target.value }))}
              className="mb-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />
            <p className="mb-4 text-xs text-gray-400">Menimpa hasil hitung otomatis. Kembali otomatis jika file di-upload ulang.</p>

            <div className="flex justify-end gap-2">
              <button onClick={() => setEditKarId(null)} className="px-4 py-2 text-sm text-gray-500 hover:text-black">
                Batal
              </button>
              <button
                onClick={() => void saveEditKar()}
                disabled={savingKar}
                className="rounded-xl bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {savingKar ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-gray-400">{icon}</div>
      <p className="mt-3 text-xs font-medium uppercase tracking-[0.18em] text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-900">{value}</p>
    </div>
  )
}

function RankCard({ title, rows, color }: { title: string; rows: { nama: string; val: string }[]; color: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-gray-900">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-400">Tidak ada data.</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-500">{i + 1}</span>
                <span className="text-gray-700">{r.nama}</span>
              </span>
              <span className={`font-medium ${color}`}>{r.val}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
