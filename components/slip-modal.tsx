'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Loader2, Printer, X } from 'lucide-react'

type Rincian = { tanggal: string; jam_masuk: string | null; jam_pulang: string | null }
type Penyesuaian = { label: string; jumlah: number }
type Hasil = {
  karyawan_id: string
  hari_full: number
  total_jam_lembur: number
  gaji_lembur: number
  total_potongan: number
  potongan_telat: number
  total_telat_menit: number
  total_penyesuaian: number
  gaji_kehadiran: number
  gaji_bersih: number
  rincian_harian: Rincian[] | null
  karyawan?: { nama: string; machine_user_id: number; tarif_harian: number | null; cabang?: { nama: string } }
}

const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID')
const jam = (t: string | null) => (t ? t.slice(0, 5) : '—')

export default function SlipModal({
  hasilId,
  bulan,
  tahun,
  onClose,
}: {
  hasilId: string
  bulan: number
  tahun: number
  onClose: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [hasil, setHasil] = useState<Hasil | null>(null)
  const [penyesuaian, setPenyesuaian] = useState<Penyesuaian[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const { data, error: hErr } = await supabase
      .from('hasil_gaji')
      .select(
        'karyawan_id, hari_full, total_jam_lembur, gaji_lembur, total_potongan, potongan_telat, total_telat_menit, total_penyesuaian, gaji_kehadiran, gaji_bersih, rincian_harian, karyawan(nama, machine_user_id, tarif_harian, cabang(nama))'
      )
      .eq('id', hasilId)
      .single()
    if (hErr || !data) {
      setError(hErr?.message ?? 'Data tidak ditemukan')
      setLoading(false)
      return
    }
    const row = data as unknown as Hasil
    setHasil(row)
    const { data: pny } = await supabase
      .from('penyesuaian_manual')
      .select('label, jumlah')
      .eq('karyawan_id', row.karyawan_id)
      .eq('bulan', bulan)
      .eq('tahun', tahun)
      .order('created_at')
    setPenyesuaian((pny ?? []) as Penyesuaian[])
    setLoading(false)
  }, [supabase, hasilId, bulan, tahun])

  useEffect(() => {
    void load()
  }, [load])

  const tarif = hasil?.karyawan?.tarif_harian ?? (hasil && hasil.hari_full > 0 ? Math.round(hasil.gaji_kehadiran / hasil.hari_full) : 0)
  const rincian = Array.isArray(hasil?.rincian_harian) ? hasil!.rincian_harian! : []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="no-print flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-gray-900">Slip Gaji</h2>
          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              disabled={loading || !hasil}
              className="flex items-center gap-1 rounded-lg bg-black px-3 py-1.5 text-xs text-white disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" /> Cetak
            </button>
            <button onClick={onClose} className="rounded-lg border border-gray-300 px-2 py-1.5 text-gray-600 hover:bg-gray-100" aria-label="Tutup">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 px-6 py-10 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat slip...
          </div>
        ) : error ? (
          <div className="px-6 py-10 text-sm text-red-600">{error}</div>
        ) : hasil ? (
          <div className="slip-print px-6 py-6 text-sm text-gray-800">
            <div className="mb-4 border-b border-gray-200 pb-3 text-center">
              <p className="text-base font-semibold text-gray-900">{hasil.karyawan?.cabang?.nama ?? 'Cabang'}</p>
              <p className="text-xs uppercase tracking-[0.2em] text-gray-500">Slip Gaji · {BULAN[bulan]} {tahun}</p>
            </div>

            <div className="mb-4 flex justify-between">
              <div>
                <p className="font-medium text-gray-900">{hasil.karyawan?.nama ?? '-'}</p>
                <p className="text-xs text-gray-500">ID Mesin {hasil.karyawan?.machine_user_id ?? '-'}</p>
              </div>
              <div className="text-right text-xs text-gray-500">
                <p>Hari masuk: {hasil.hari_full} hari</p>
                <p>Tarif: {rupiah(tarif)}/hari</p>
              </div>
            </div>

            <table className="w-full">
              <tbody>
                <Baris label={`Gaji pokok (${hasil.hari_full} hari × ${rupiah(tarif)})`} nilai={hasil.gaji_kehadiran} />
                {hasil.total_jam_lembur > 0 && (
                  <Baris label={`Lembur (${hasil.total_jam_lembur} jam)`} nilai={hasil.gaji_lembur} tanda="+" />
                )}
                {hasil.total_potongan > 0 && <Baris label="Denda" nilai={hasil.total_potongan} tanda="−" />}
                {hasil.potongan_telat > 0 && (
                  <Baris label={`Potongan telat (${hasil.total_telat_menit} mnt)`} nilai={hasil.potongan_telat} tanda="−" />
                )}
                {penyesuaian.map((p, i) => (
                  <Baris key={i} label={p.label} nilai={Math.abs(p.jumlah)} tanda={p.jumlah < 0 ? '−' : '+'} />
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-300">
                  <td className="py-2 font-semibold text-gray-900">Gaji Bersih</td>
                  <td className="py-2 text-right text-base font-bold text-gray-900">{rupiah(hasil.gaji_bersih)}</td>
                </tr>
              </tfoot>
            </table>

            {rincian.length > 0 && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">Rincian Hari Hadir</p>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-gray-600 sm:grid-cols-3">
                  {rincian.map((r, i) => (
                    <div key={i} className="flex justify-between border-b border-gray-100 py-0.5">
                      <span>{r.tanggal?.slice(5) ?? '-'}</span>
                      <span>
                        {jam(r.jam_masuk)}–{jam(r.jam_pulang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="mt-6 text-center text-[11px] text-gray-400">
              Dicetak {new Date().toLocaleDateString('id-ID')} · dokumen internal
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Baris({ label, nilai, tanda }: { label: string; nilai: number; tanda?: '+' | '−' }) {
  return (
    <tr className="border-b border-gray-100">
      <td className="py-1.5 text-gray-600">{label}</td>
      <td className={`py-1.5 text-right ${tanda === '−' ? 'text-red-600' : tanda === '+' ? 'text-emerald-600' : 'text-gray-900'}`}>
        {tanda ?? ''}
        {rupiah(nilai)}
      </td>
    </tr>
  )
}
