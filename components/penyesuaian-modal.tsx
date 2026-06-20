'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Loader2, Trash2, Plus } from 'lucide-react'

type Row = { id: string; label: string; jumlah: number }

const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID')

export default function PenyesuaianModal({
  hasilId,
  karyawanId,
  nama,
  bulan,
  tahun,
  onClose,
  onChanged,
}: {
  hasilId: string
  karyawanId: string
  nama: string
  bulan: number
  tahun: number
  onClose: () => void
  onChanged: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [label, setLabel] = useState('')
  const [jumlah, setJumlah] = useState('')
  const [tipe, setTipe] = useState<'plus' | 'minus'>('minus')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error: loadError } = await supabase
      .from('penyesuaian_manual')
      .select('id, label, jumlah')
      .eq('karyawan_id', karyawanId)
      .eq('bulan', bulan)
      .eq('tahun', tahun)
      .order('created_at')
    if (loadError) setError(loadError.message)
    else setRows((data ?? []) as Row[])
    setLoading(false)
  }, [supabase, karyawanId, bulan, tahun])

  useEffect(() => {
    void load()
  }, [load])

  async function recompute() {
    await supabase.rpc('rpc_refresh_hasil', { p_hasil_id: hasilId })
    onChanged()
  }

  async function add() {
    const n = Number(jumlah)
    if (!label.trim() || !n) return
    setBusy(true)
    setError('')
    const signed = tipe === 'minus' ? -Math.abs(n) : Math.abs(n)
    const { error: insErr } = await supabase
      .from('penyesuaian_manual')
      .insert({ karyawan_id: karyawanId, bulan, tahun, label: label.trim(), jumlah: signed })
    if (insErr) {
      setError(insErr.message)
      setBusy(false)
      return
    }
    setLabel('')
    setJumlah('')
    await load()
    await recompute()
    setBusy(false)
  }

  async function remove(id: string) {
    setBusy(true)
    setError('')
    const { error: delErr } = await supabase.from('penyesuaian_manual').delete().eq('id', id)
    if (delErr) {
      setError(delErr.message)
      setBusy(false)
      return
    }
    await load()
    await recompute()
    setBusy(false)
  }

  const total = rows.reduce((sum, r) => sum + r.jumlah, 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 className="mb-1 text-base font-semibold text-gray-900">Penyesuaian</h2>
        <p className="mb-4 text-sm text-gray-500">
          {nama} · {bulan}/{tahun}
        </p>

        {error && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat...
          </div>
        ) : (
          <div className="mb-4 space-y-2">
            {rows.length === 0 && <p className="text-sm text-gray-400">Belum ada penyesuaian.</p>}
            {rows.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-gray-200 px-3 py-2 text-sm">
                <span className="text-gray-700">{r.label}</span>
                <span className="flex items-center gap-3">
                  <span className={r.jumlah < 0 ? 'text-red-600' : 'text-emerald-600'}>
                    {r.jumlah < 0 ? '−' : '+'}
                    {rupiah(Math.abs(r.jumlah))}
                  </span>
                  <button onClick={() => void remove(r.id)} disabled={busy} className="text-gray-400 hover:text-red-600" aria-label="Hapus">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </div>
            ))}
            {rows.length > 0 && (
              <div className="flex justify-between border-t border-gray-100 pt-2 text-sm font-medium">
                <span>Total</span>
                <span className={total < 0 ? 'text-red-600' : 'text-emerald-600'}>
                  {total < 0 ? '−' : '+'}
                  {rupiah(Math.abs(total))}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="mb-4 rounded-xl border border-gray-200 p-3">
          <p className="mb-2 text-xs font-medium text-gray-500">Tambah penyesuaian</p>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Keterangan (mis. THR, kasbon)"
            className="mb-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={tipe}
              onChange={(e) => setTipe(e.target.value as 'plus' | 'minus')}
              className="rounded-lg border border-gray-300 px-2 py-2 text-sm"
            >
              <option value="minus">− Potongan</option>
              <option value="plus">+ Bonus</option>
            </select>
            <input
              type="number"
              value={jumlah}
              onChange={(e) => setJumlah(e.target.value)}
              placeholder="Jumlah (Rp)"
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
              min="0"
            />
            <button
              onClick={() => void add()}
              disabled={busy}
              className="flex items-center rounded-lg bg-black px-3 py-2 text-sm text-white disabled:opacity-50"
              aria-label="Tambah"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <button onClick={onClose} className="rounded-xl border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
            Tutup
          </button>
        </div>
      </div>
    </div>
  )
}
