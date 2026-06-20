'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

type Cabang = {
  id: string
  nama: string
  tarif_lembur_per_jam: number
  aktif: boolean
}

export default function CabangPage() {
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editTarget, setEditTarget] = useState<Cabang | null>(null)
  const [nama, setNama] = useState('')
  const [tarif, setTarif] = useState('')
  const supabase = createClient()

  async function fetchCabang() {
    const { data } = await supabase.from('cabang').select('*').order('nama')
    setCabangList(data ?? [])
    setLoading(false)
  }

  useEffect(() => {
    void fetchCabang()
  }, [])

  function openAdd() {
    setEditTarget(null)
    setNama('')
    setTarif('')
    setShowForm(true)
  }

  function openEdit(c: Cabang) {
    setEditTarget(c)
    setNama(c.nama)
    setTarif(String(c.tarif_lembur_per_jam))
    setShowForm(true)
  }

  async function handleSave() {
    if (!nama || !tarif) return
    if (editTarget) {
      await supabase.from('cabang').update({
        nama,
        tarif_lembur_per_jam: Number(tarif)
      }).eq('id', editTarget.id)
    } else {
      await supabase.from('cabang').insert({
        nama,
        tarif_lembur_per_jam: Number(tarif)
      })
    }
    setShowForm(false)
    fetchCabang()
  }

  async function toggleAktif(c: Cabang) {
    await supabase.from('cabang').update({ aktif: !c.aktif }).eq('id', c.id)
    fetchCabang()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold">Cabang</h1>
        <button
          onClick={openAdd}
          className="bg-black text-white px-4 py-2 rounded-lg text-sm"
        >
          + Tambah Cabang
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Memuat...</p>
      ) : (
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="py-2 pr-4">Nama</th>
              <th className="py-2 pr-4">Tarif Lembur/Jam</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {cabangList.map(c => (
              <tr key={c.id} className="border-b hover:bg-gray-50">
                <td className="py-3 pr-4 font-medium">{c.nama}</td>
                <td className="py-3 pr-4">Rp {c.tarif_lembur_per_jam.toLocaleString('id-ID')}</td>
                <td className="py-3 pr-4">
                  <span className={`px-2 py-1 rounded-full text-xs ${c.aktif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {c.aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="py-3 flex gap-2">
                  <button onClick={() => openEdit(c)} className="text-blue-600 hover:underline text-xs">Edit</button>
                  <button onClick={() => toggleAktif(c)} className="text-gray-500 hover:underline text-xs">
                    {c.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold mb-4">{editTarget ? 'Edit Cabang' : 'Tambah Cabang'}</h2>
            <label className="block text-sm mb-1">Nama Cabang</label>
            <input
              value={nama}
              onChange={e => setNama(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
              placeholder="contoh: Elio"
            />
            <label className="block text-sm mb-1">Tarif Lembur per Jam (Rp)</label>
            <input
              type="number"
              value={tarif}
              onChange={e => setTarif(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 mb-4 text-sm"
              placeholder="contoh: 10000"
            />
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