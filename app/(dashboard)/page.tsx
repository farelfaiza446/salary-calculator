'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Loader2, Users, Wallet, Clock, TrendingDown } from 'lucide-react'

type Cabang = { id: string; nama: string }
type Upload = { id: string; cabang_id: string; bulan: number; tahun: number; versi: number; is_aktif: boolean }
type Hasil = {
  hari_full: number
  total_jam_lembur: number
  gaji_lembur: number
  total_potongan: number
  potongan_telat: number
  total_penyesuaian: number
  gaji_bersih: number
  total_telat_menit: number
  karyawan?: { nama: string; machine_user_id: number }
}

const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID')

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), [])
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [uploads, setUploads] = useState<Upload[]>([])
  const [cabangId, setCabangId] = useState('')
  const [periode, setPeriode] = useState('')
  const [hasil, setHasil] = useState<Hasil[]>([])
  const [activeVersi, setActiveVersi] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingHasil, setLoadingHasil] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    void (async () => {
      const [cRes, uRes] = await Promise.all([
        supabase.from('cabang').select('id, nama').order('nama'),
        supabase
          .from('upload_rekap')
          .select('id, cabang_id, bulan, tahun, versi, is_aktif')
          .order('tahun', { ascending: false })
          .order('bulan', { ascending: false }),
      ])
      const cs = (cRes.data ?? []) as Cabang[]
      setCabangList(cs)
      setUploads((uRes.data ?? []) as Upload[])
      setCabangId((cur) => cur || cs[0]?.id || '')
      setLoading(false)
    })()
  }, [supabase])

  const periods = useMemo(() => {
    const seen = new Map<string, { bulan: number; tahun: number }>()
    uploads
      .filter((u) => u.cabang_id === cabangId)
      .forEach((u) => seen.set(`${u.bulan}-${u.tahun}`, { bulan: u.bulan, tahun: u.tahun }))
    return Array.from(seen.entries()).map(([key, v]) => ({ key, ...v }))
  }, [uploads, cabangId])

  useEffect(() => {
    setPeriode((cur) => (cur && periods.some((p) => p.key === cur) ? cur : periods[0]?.key ?? ''))
  }, [periods])

  const loadHasil = useCallback(async () => {
    if (!cabangId || !periode) {
      setHasil([])
      setActiveVersi(null)
      return
    }
    const [bulan, tahun] = periode.split('-').map(Number)
    setLoadingHasil(true)
    setStatus('')

    const candidates = uploads.filter((u) => u.cabang_id === cabangId && u.bulan === bulan && u.tahun === tahun)
    const active = candidates.find((u) => u.is_aktif) ?? [...candidates].sort((a, b) => b.versi - a.versi)[0]
    if (!active) {
      setHasil([])
      setActiveVersi(null)
      setStatus('Belum ada upload untuk periode ini.')
      setLoadingHasil(false)
      return
    }
    setActiveVersi(active.versi)

    const { data: perh } = await supabase
      .from('perhitungan_gaji')
      .select('id')
      .eq('upload_id', active.id)
      .order('dijalankan_pada', { ascending: false })
      .limit(1)
    const perhitunganId = perh?.[0]?.id
    if (!perhitunganId) {
      setHasil([])
      setStatus('Upload ini belum dihitung. Buka menu Perhitungan → Hitung Gaji.')
      setLoadingHasil(false)
      return
    }

    const { data } = await supabase
      .from('hasil_gaji')
      .select(
        'hari_full, total_jam_lembur, gaji_lembur, total_potongan, potongan_telat, total_penyesuaian, gaji_bersih, total_telat_menit, karyawan(nama, machine_user_id)'
      )
      .eq('perhitungan_id', perhitunganId)
      .order('gaji_bersih', { ascending: false })
    setHasil((data ?? []) as unknown as Hasil[])
    setLoadingHasil(false)
  }, [supabase, cabangId, periode, uploads])

  useEffect(() => {
    void loadHasil()
  }, [loadHasil])

  const totalBersih = hasil.reduce((s, h) => s + h.gaji_bersih, 0)
  const totalLembur = hasil.reduce((s, h) => s + h.gaji_lembur, 0)
  const totalPotongan = hasil.reduce((s, h) => s + h.total_potongan + h.potongan_telat, 0)

  const gajiData = hasil.map((h) => ({ label: h.karyawan?.nama ?? '-', value: h.gaji_bersih }))
  const telatData = hasil
    .filter((h) => h.total_telat_menit > 0)
    .map((h) => ({ label: h.karyawan?.nama ?? '-', value: h.total_telat_menit }))
    .sort((a, b) => b.value - a.value)

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Memuat dashboard...
      </p>
    )
  }

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-gray-200 bg-gradient-to-br from-white via-gray-50 to-sky-50 p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-gray-500">Ringkasan</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Dashboard Gaji</h1>
        <div className="mt-4 flex flex-wrap gap-3">
          <select
            value={cabangId}
            onChange={(e) => setCabangId(e.target.value)}
            className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-gray-900"
          >
            {cabangList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nama}
              </option>
            ))}
          </select>
          <select
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-gray-900"
            disabled={periods.length === 0}
          >
            {periods.length === 0 && <option value="">Belum ada periode</option>}
            {periods.map((p) => (
              <option key={p.key} value={p.key}>
                {BULAN[p.bulan]} {p.tahun}
              </option>
            ))}
          </select>
          {activeVersi !== null && hasil.length > 0 && (
            <span className="inline-flex items-center rounded-xl bg-white px-3 py-2 text-sm text-gray-600 ring-1 ring-gray-200">
              Versi aktif: V{activeVersi}
            </span>
          )}
        </div>
      </div>

      {loadingHasil ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Memuat data...
        </div>
      ) : hasil.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500 shadow-sm">
          {status || 'Tidak ada data gaji untuk periode ini.'}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard icon={<Users className="h-5 w-5" />} label="Jumlah Karyawan" value={String(hasil.length)} />
            <MetricCard icon={<Wallet className="h-5 w-5" />} label="Total Gaji Bersih" value={rupiah(totalBersih)} />
            <MetricCard icon={<Clock className="h-5 w-5" />} label="Total Lembur" value={rupiah(totalLembur)} />
            <MetricCard icon={<TrendingDown className="h-5 w-5" />} label="Total Potongan" value={rupiah(totalPotongan)} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Gaji Bersih per Karyawan" subtitle="Diurutkan dari terbesar">
              <BarChart data={gajiData} color="bg-emerald-500" format={rupiah} />
            </ChartCard>
            <ChartCard title="Menit Telat per Karyawan" subtitle="Hanya yang punya keterlambatan">
              {telatData.length === 0 ? (
                <p className="text-sm text-gray-400">Tidak ada keterlambatan tercatat.</p>
              ) : (
                <BarChart data={telatData} color="bg-amber-500" format={(n) => `${Math.round(n)} mnt`} />
              )}
            </ChartCard>
          </div>
        </>
      )}
    </div>
  )
}

function MetricCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-gray-400">{icon}</div>
      <p className="mt-3 text-xs font-medium uppercase tracking-[0.18em] text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-900">{value}</p>
    </div>
  )
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      <p className="mb-4 text-sm text-gray-500">{subtitle}</p>
      {children}
    </div>
  )
}

function BarChart({ data, color, format }: { data: { label: string; value: number }[]; color: string; format: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="space-y-2.5">
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-3 text-sm">
          <div className="w-24 shrink-0 truncate text-gray-600" title={d.label}>
            {d.label}
          </div>
          <div className="h-5 flex-1 overflow-hidden rounded-full bg-gray-100">
            <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
          <div className="w-28 shrink-0 text-right font-medium text-gray-900">{format(d.value)}</div>
        </div>
      ))}
    </div>
  )
}
