'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Pencil, Loader2, AlertTriangle } from 'lucide-react'

type AbsensiRow = {
  id: string
  tanggal: string
  jam_masuk: string | null
  jam_pulang: string | null
  pulang_hari_berikutnya: boolean
  diedit_admin: boolean
  flags: Record<string, unknown> | null
  catatan: string | null
  karyawan?: { nama: string; machine_user_id: number }
}

const FLAG_LABEL: Record<string, string> = {
  pulang_kosong: 'Pulang kosong',
  masuk_0000: 'Masuk 00:00',
  dipindah_dari_dini_hari: 'Tap dini hari dipindah',
  shift_tidak_dikenali: 'Shift tak dikenali',
}

function activeFlags(row: AbsensiRow): string[] {
  const flags = row.flags ?? {}
  return Object.keys(FLAG_LABEL).filter((key) => Boolean((flags as Record<string, unknown>)[key]))
}

function isAnomali(row: AbsensiRow): boolean {
  return activeFlags(row).length > 0 || row.jam_pulang == null
}

export default function ReviewAbsensi({ uploadId }: { uploadId: string }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<AbsensiRow[]>([])
  const [loading, setLoading] = useState(true)
  const [onlyAnomali, setOnlyAnomali] = useState(true)
  const [editId, setEditId] = useState('')
  const [form, setForm] = useState({ masuk: '', pulang: '', besok: false, catatan: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const { data, error: loadError } = await supabase
      .from('absensi_harian')
      .select(
        'id, tanggal, jam_masuk, jam_pulang, pulang_hari_berikutnya, diedit_admin, flags, catatan, karyawan(nama, machine_user_id)'
      )
      .eq('upload_id', uploadId)
      .order('tanggal')
    if (loadError) setError(loadError.message)
    else setRows((data ?? []) as unknown as AbsensiRow[])
    setLoading(false)
  }, [supabase, uploadId])

  useEffect(() => {
    void load()
  }, [load])

  function startEdit(row: AbsensiRow) {
    setEditId(row.id)
    setForm({
      masuk: row.jam_masuk?.slice(0, 5) ?? '',
      pulang: row.jam_pulang?.slice(0, 5) ?? '',
      besok: row.pulang_hari_berikutnya,
      catatan: row.catatan ?? '',
    })
  }

  async function save() {
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('rpc_koreksi_absensi', {
      p_absensi_id: editId,
      p_jam_masuk: form.masuk || null,
      p_jam_pulang: form.pulang || null,
      p_pulang_besok: form.besok,
      p_catatan: form.catatan || null,
    })
    if (rpcError) {
      setError(rpcError.message)
    } else {
      setEditId('')
      await load()
    }
    setSaving(false)
  }

  const anomaliCount = useMemo(() => rows.filter(isAnomali).length, [rows])
  const shown = onlyAnomali ? rows.filter(isAnomali) : rows

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Memuat absensi...
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-gray-600">
          {rows.length} hari absensi ·{' '}
          <span className={anomaliCount > 0 ? 'font-medium text-amber-600' : 'text-gray-500'}>
            {anomaliCount} perlu ditinjau
          </span>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={onlyAnomali} onChange={(e) => setOnlyAnomali(e.target.checked)} />
          Hanya yang perlu ditinjau
        </label>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-gray-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-gray-500">
            <tr>
              <th className="px-3 py-2.5">Karyawan</th>
              <th className="px-3 py-2.5">Tanggal</th>
              <th className="px-3 py-2.5">Masuk</th>
              <th className="px-3 py-2.5">Pulang</th>
              <th className="px-3 py-2.5">Catatan</th>
              <th className="px-3 py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const editing = editId === row.id
              const flags = activeFlags(row)
              return (
                <tr key={row.id} className="border-t border-gray-100 align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-gray-900">{row.karyawan?.nama ?? '-'}</p>
                    <p className="text-xs text-gray-500">ID {row.karyawan?.machine_user_id ?? '-'}</p>
                    {(flags.length > 0 || row.diedit_admin) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {flags.map((f) => (
                          <span key={f} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            {FLAG_LABEL[f]}
                          </span>
                        ))}
                        {row.diedit_admin && (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                            Diedit admin
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{row.tanggal}</td>
                  {editing ? (
                    <>
                      <td className="px-3 py-2.5">
                        <input
                          type="time"
                          value={form.masuk}
                          onChange={(e) => setForm((f) => ({ ...f, masuk: e.target.value }))}
                          className="w-28 rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="time"
                          value={form.pulang}
                          onChange={(e) => setForm((f) => ({ ...f, pulang: e.target.value }))}
                          className="w-28 rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        />
                        <label className="mt-1 flex items-center gap-1 text-[11px] text-gray-500">
                          <input
                            type="checkbox"
                            checked={form.besok}
                            onChange={(e) => setForm((f) => ({ ...f, besok: e.target.checked }))}
                          />
                          pulang besok
                        </label>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          value={form.catatan}
                          onChange={(e) => setForm((f) => ({ ...f, catatan: e.target.value }))}
                          placeholder="alasan koreksi"
                          className="w-40 rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <button
                          onClick={() => void save()}
                          disabled={saving}
                          className="rounded-lg bg-black px-3 py-1 text-xs text-white disabled:opacity-50"
                        >
                          {saving ? 'Simpan...' : 'Simpan'}
                        </button>
                        <button onClick={() => setEditId('')} className="ml-2 text-xs text-gray-500">
                          Batal
                        </button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2.5 whitespace-nowrap">{row.jam_masuk?.slice(0, 5) ?? '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {row.jam_pulang?.slice(0, 5) ?? '—'}
                        {row.pulang_hari_berikutnya && <span className="ml-1 text-[11px] text-gray-400">+1</span>}
                      </td>
                      <td className="px-3 py-2.5 text-gray-500">{row.catatan ?? '-'}</td>
                      <td className="px-3 py-2.5">
                        <button
                          onClick={() => startEdit(row)}
                          className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              )
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-gray-400">
                  {onlyAnomali ? 'Tidak ada anomali — semua absensi rapi.' : 'Belum ada absensi.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
