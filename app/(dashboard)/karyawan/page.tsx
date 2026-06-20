'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

type Cabang = { id: string; nama: string }
type Karyawan = {
  id: string
  cabang_id: string
  machine_user_id: number
  nama: string
  departemen_file: string | null
  tarif_harian: number | null
  tarif_parttime: number | null
  aktif: boolean
  cabang: { nama: string }
}

export default function KaryawanPage() {
  const [list, setList] = useState<Karyawan[]>([])
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [loading, setLoading] = useState(true)
  const [filterCabang, setFilterCabang] = useState('')
  const [filterAktif, setFilterAktif] = useState('true')
  const [showForm, setShowForm] = useState(false)
  const [editTarget, setEditTarget] = useState<Karyawan | null>(null)
  const [form, setForm] = useState({ cabang_id: '', nama: '', machine_user_id: '', tarif_harian: '', tarif_parttime: '' })
  const supabase = createClient()

  async function fetchData() {
    const { data: cabang } = await supabase.from('cabang').select('id, nama').order('nama')
    setCabangList(cabang ?? [])

    let query = supabase
      .from('karyawan')
      .select('*, cabang(nama)')
      .order('nama')

    if (filterCabang) query = query.eq('cabang_id', filterCabang)
    if (filterAktif !== '') query = query.eq('aktif', filterAktif === 'true')

    const { data } = await query
    setList(data ?? [])
    setLoading(false)
  }

  useEffect(() => {
    void fetchData()
  }, [filterCabang, filterAktif])

  function openAdd() {
    setEditTarget(null)
    setForm({ cabang_id: cabangList[0]?.id ?? '', nama: '', machine_user_id: '', tarif_harian: '', tarif_parttime: '' })
    setShowForm(true)
  }

  function openEdit(k: Karyawan) {
    setEditTarget(k)
    setForm({
      cabang_id: k.cabang_id,
      nama: k.nama,
      machine_user_id: String(k.machine_user_id),
      tarif_harian: k.tarif_harian ? String(k.tarif_harian) : '',
      tarif_parttime: k.tarif_parttime != null ? String(k.tarif_parttime) : '',
    })
    setShowForm(true)
  }

  async function handleSave() {
    if (!form.nama || !form.machine_user_id || !form.cabang_id) return
    const payload = {
      cabang_id: form.cabang_id,
      nama: form.nama,
      machine_user_id: Number(form.machine_user_id),
      tarif_harian: form.tarif_harian ? Number(form.tarif_harian) : null,
      tarif_parttime: form.tarif_parttime ? Number(form.tarif_parttime) : null,
    }
    if (editTarget) {
      await supabase.from('karyawan').update(payload).eq('id', editTarget.id)
    } else {
      await supabase.from('karyawan').insert(payload)
    }
    setShowForm(false)
    fetchData()
  }

  async function toggleAktif(k: Karyawan) {
    await supabase.from('karyawan').update({ aktif: !k.aktif }).eq('id', k.id)
    fetchData()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Karyawan</h1>
        <button onClick={openAdd} className="bg-black text-white px-4 py-2 rounded-lg text-sm">
          + Tambah Karyawan
        </button>
      </div>

      <div className="flex gap-3 mb-4">
        <select
          value={filterCabang}
          onChange={e => setFilterCabang(e.target.value)}
          className="border rounded-lg px-3 py-2 text-sm"
        >
          <option value="">Semua Cabang</option>
          {cabangList.map(c => <option key={c.id} value={c.id}>{c.nama}</option>)}
        </select>
        <select
          value={filterAktif}
          onChange={e => setFilterAktif(e.target.value)}
          className="border rounded-lg px-3 py-2 text-sm"
        >
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
          <option value="">Semua</option>
        </select>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Memuat...</p>
      ) : (
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="py-2 pr-3">ID Mesin</th>
              <th className="py-2 pr-3">Nama</th>
              <th className="py-2 pr-3">Cabang</th>
              <th className="py-2 pr-3">Tarif/Hari</th>
              <th className="py-2 pr-3">Tarif Part</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {list.map(k => (
              <tr key={k.id} className="border-b hover:bg-gray-50">
                <td className="py-3 pr-3 text-gray-500">{k.machine_user_id}</td>
                <td className="py-3 pr-3 font-medium">{k.nama}</td>
                <td className="py-3 pr-3">{k.cabang.nama}</td>
                <td className="py-3 pr-3">
                  {k.tarif_harian ? `Rp ${k.tarif_harian.toLocaleString('id-ID')}` : <span className="text-red-500">Belum diisi</span>}
                </td>
                <td className="py-3 pr-3 text-gray-500">
                  {k.tarif_parttime != null
                    ? `Rp ${k.tarif_parttime.toLocaleString('id-ID')}`
                    : k.tarif_harian
                      ? `Rp ${Math.floor(k.tarif_harian / 2).toLocaleString('id-ID')}`
                      : '-'}
                </td>
                <td className="py-3 pr-3">
                  <span className={`px-2 py-1 rounded-full text-xs ${k.aktif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {k.aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="py-3 flex gap-2">
                  <button onClick={() => openEdit(k)} className="text-blue-600 hover:underline text-xs">Edit</button>
                  <button onClick={() => toggleAktif(k)} className="text-gray-500 hover:underline text-xs">
                    {k.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr><td colSpan={7} className="py-6 text-center text-gray-400">Belum ada karyawan</td></tr>
            )}
          </tbody>
        </table>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold mb-4">{editTarget ? 'Edit Karyawan' : 'Tambah Karyawan'}</h2>

            <label className="block text-sm mb-1">Cabang</label>
            <select
              value={form.cabang_id}
              onChange={e => setForm(f => ({ ...f, cabang_id: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
            >
              {cabangList.map(c => <option key={c.id} value={c.id}>{c.nama}</option>)}
            </select>

            <label className="block text-sm mb-1">ID Mesin</label>
            <input
              type="number"
              value={form.machine_user_id}
              onChange={e => setForm(f => ({ ...f, machine_user_id: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
              placeholder="contoh: 1"
            />

            <label className="block text-sm mb-1">Nama</label>
            <input
              value={form.nama}
              onChange={e => setForm(f => ({ ...f, nama: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
              placeholder="contoh: Budi"
            />

            <label className="block text-sm mb-1">Tarif Harian (Rp)</label>
            <input
              type="number"
              value={form.tarif_harian}
              onChange={e => {
                const v = e.target.value
                const half = v ? String(Math.floor(Number(v) / 2)) : ''
                setForm(f => ({ ...f, tarif_harian: v, tarif_parttime: half }))
              }}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
              placeholder="contoh: 60000"
            />

            <label className="block text-sm mb-1">Tarif Part Time (Rp)</label>
            <input
              type="number"
              value={form.tarif_parttime}
              onChange={e => setForm(f => ({ ...f, tarif_parttime: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-1 text-sm"
              placeholder="otomatis ½ tarif harian"
            />
            <p className="text-xs text-gray-400 mb-4">Terisi otomatis setengah tarif harian; bisa diubah manual.</p>

            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-500 hover:text-black">Batal</button>
              <button onClick={handleSave} className="bg-black text-white px-4 py-2 rounded-lg text-sm">Simpan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}