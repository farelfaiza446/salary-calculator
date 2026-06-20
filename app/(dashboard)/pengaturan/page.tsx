'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

type Shift = {
  id: string
  cabang_id: string | null
  nama: string
  rentang_mulai: string
  rentang_akhir: string
  jam_standar: string
  aktif: boolean
  cabang?: { nama: string } | null
}

type Bracket = {
  id: string
  menit_min: number
  menit_max: number | null
  potongan_dasar: number
  tambahan_per_jam: number
  aktif: boolean
}

type Pengaturan = {
  key: string
  value: string
  deskripsi: string
}

export default function PengaturanPage() {
  const [shifts, setShifts] = useState<Shift[]>([])
  const [brackets, setBrackets] = useState<Bracket[]>([])
  const [pengaturan, setPengaturan] = useState<Pengaturan[]>([])
  const [cabangList, setCabangList] = useState<{ id: string; nama: string }[]>([])
  const [loading, setLoading] = useState(true)

  // shift form
  const [showShiftForm, setShowShiftForm] = useState(false)
  const [editShift, setEditShift] = useState<Shift | null>(null)
  const [shiftForm, setShiftForm] = useState({ cabang_id: '', nama: '', rentang_mulai: '', rentang_akhir: '', jam_standar: '' })

  // bracket form
  const [showBracketForm, setShowBracketForm] = useState(false)
  const [editBracket, setEditBracket] = useState<Bracket | null>(null)
  const [bracketForm, setBracketForm] = useState({ menit_min: '', menit_max: '', potongan_dasar: '', tambahan_per_jam: '' })

  const supabase = createClient()

  async function fetchAll() {
    const [{ data: s }, { data: b }, { data: p }, { data: c }] = await Promise.all([
      supabase.from('shift').select('*, cabang(nama)').order('rentang_mulai'),
      supabase.from('aturan_potongan_telat').select('*').order('menit_min'),
      supabase.from('pengaturan').select('*').order('key'),
      supabase.from('cabang').select('id, nama').order('nama'),
    ])
    setShifts(s ?? [])
    setBrackets(b ?? [])
    setPengaturan(p ?? [])
    setCabangList(c ?? [])
    setLoading(false)
  }

  useEffect(() => {
    void fetchAll()
  }, [])

  // --- SHIFT ---
  function openAddShift() {
    setEditShift(null)
    setShiftForm({ cabang_id: '', nama: '', rentang_mulai: '', rentang_akhir: '', jam_standar: '' })
    setShowShiftForm(true)
  }

  function openEditShift(s: Shift) {
    setEditShift(s)
    setShiftForm({
      cabang_id: s.cabang_id ?? '',
      nama: s.nama,
      rentang_mulai: s.rentang_mulai,
      rentang_akhir: s.rentang_akhir,
      jam_standar: s.jam_standar,
    })
    setShowShiftForm(true)
  }

  async function saveShift() {
    const payload = {
      cabang_id: shiftForm.cabang_id || null,
      nama: shiftForm.nama,
      rentang_mulai: shiftForm.rentang_mulai,
      rentang_akhir: shiftForm.rentang_akhir,
      jam_standar: shiftForm.jam_standar,
    }
    if (editShift) {
      await supabase.from('shift').update(payload).eq('id', editShift.id)
    } else {
      await supabase.from('shift').insert(payload)
    }
    setShowShiftForm(false)
    fetchAll()
  }

  async function toggleShift(s: Shift) {
    await supabase.from('shift').update({ aktif: !s.aktif }).eq('id', s.id)
    fetchAll()
  }

  // --- BRACKET ---
  function openAddBracket() {
    setEditBracket(null)
    setBracketForm({ menit_min: '', menit_max: '', potongan_dasar: '', tambahan_per_jam: '' })
    setShowBracketForm(true)
  }

  function openEditBracket(b: Bracket) {
    setEditBracket(b)
    setBracketForm({
      menit_min: String(b.menit_min),
      menit_max: b.menit_max != null ? String(b.menit_max) : '',
      potongan_dasar: String(b.potongan_dasar),
      tambahan_per_jam: String(b.tambahan_per_jam),
    })
    setShowBracketForm(true)
  }

  async function saveBracket() {
    const payload = {
      menit_min: Number(bracketForm.menit_min),
      menit_max: bracketForm.menit_max ? Number(bracketForm.menit_max) : null,
      potongan_dasar: Number(bracketForm.potongan_dasar),
      tambahan_per_jam: Number(bracketForm.tambahan_per_jam),
    }
    if (editBracket) {
      await supabase.from('aturan_potongan_telat').update(payload).eq('id', editBracket.id)
    } else {
      await supabase.from('aturan_potongan_telat').insert(payload)
    }
    setShowBracketForm(false)
    fetchAll()
  }

  // --- PENGATURAN ---
  async function savePengaturan(key: string, value: string) {
    await supabase.from('pengaturan').update({ value }).eq('key', key)
    fetchAll()
  }

  if (loading) return <p className="text-sm text-gray-500">Memuat...</p>

  return (
    <div className="space-y-10">
      <h1 className="text-xl font-bold">Pengaturan</h1>

      {/* SHIFT */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-gray-700">Shift</h2>
          <button onClick={openAddShift} className="bg-black text-white px-3 py-1.5 rounded-lg text-xs">+ Tambah Shift</button>
        </div>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="py-2 pr-3">Nama</th>
              <th className="py-2 pr-3">Cabang</th>
              <th className="py-2 pr-3">Rentang</th>
              <th className="py-2 pr-3">Jam Standar</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {shifts.map(s => (
              <tr key={s.id} className="border-b hover:bg-gray-50">
                <td className="py-2 pr-3 font-medium">{s.nama}</td>
                <td className="py-2 pr-3 text-gray-500">{s.cabang?.nama ?? 'Semua'}</td>
                <td className="py-2 pr-3">{s.rentang_mulai} – {s.rentang_akhir}</td>
                <td className="py-2 pr-3">{s.jam_standar}</td>
                <td className="py-2 pr-3">
                  <span className={`px-2 py-1 rounded-full text-xs ${s.aktif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {s.aktif ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="py-2 flex gap-2">
                  <button onClick={() => openEditShift(s)} className="text-blue-600 hover:underline text-xs">Edit</button>
                  <button onClick={() => toggleShift(s)} className="text-gray-500 hover:underline text-xs">
                    {s.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* BRACKET POTONGAN */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-gray-700">Bracket Potongan Telat</h2>
          <button onClick={openAddBracket} className="bg-black text-white px-3 py-1.5 rounded-lg text-xs">+ Tambah Bracket</button>
        </div>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="py-2 pr-3">Menit Min</th>
              <th className="py-2 pr-3">Menit Max</th>
              <th className="py-2 pr-3">Potongan Dasar</th>
              <th className="py-2 pr-3">Tambahan/Jam</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {brackets.map(b => (
              <tr key={b.id} className="border-b hover:bg-gray-50">
                <td className="py-2 pr-3">{b.menit_min} mnt</td>
                <td className="py-2 pr-3">{b.menit_max != null ? `${b.menit_max} mnt` : '∞'}</td>
                <td className="py-2 pr-3">Rp {b.potongan_dasar.toLocaleString('id-ID')}</td>
                <td className="py-2 pr-3">Rp {b.tambahan_per_jam.toLocaleString('id-ID')}</td>
                <td className="py-2">
                  <button onClick={() => openEditBracket(b)} className="text-blue-600 hover:underline text-xs">Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* PARAMETER GLOBAL */}
      <section>
        <h2 className="font-semibold text-gray-700 mb-3">Parameter Global</h2>
        <div className="space-y-3">
          {pengaturan.map(p => (
            <PengaturanRow key={p.key} item={p} onSave={savePengaturan} />
          ))}
        </div>
      </section>

      {/* MODAL SHIFT */}
      {showShiftForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold mb-4">{editShift ? 'Edit Shift' : 'Tambah Shift'}</h2>

            <label className="block text-sm mb-1">Cabang (kosong = semua cabang)</label>
            <select
              value={shiftForm.cabang_id}
              onChange={e => setShiftForm(f => ({ ...f, cabang_id: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm"
            >
              <option value="">Semua Cabang</option>
              {cabangList.map(c => <option key={c.id} value={c.id}>{c.nama}</option>)}
            </select>

            <label className="block text-sm mb-1">Nama Shift</label>
            <input value={shiftForm.nama} onChange={e => setShiftForm(f => ({ ...f, nama: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" placeholder="contoh: Pagi" />

            <label className="block text-sm mb-1">Rentang Mulai</label>
            <input type="time" value={shiftForm.rentang_mulai} onChange={e => setShiftForm(f => ({ ...f, rentang_mulai: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" />

            <label className="block text-sm mb-1">Rentang Akhir</label>
            <input type="time" value={shiftForm.rentang_akhir} onChange={e => setShiftForm(f => ({ ...f, rentang_akhir: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" />

            <label className="block text-sm mb-1">Jam Standar</label>
            <input type="time" value={shiftForm.jam_standar} onChange={e => setShiftForm(f => ({ ...f, jam_standar: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-4 text-sm" />

            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowShiftForm(false)} className="px-4 py-2 text-sm text-gray-500">Batal</button>
              <button onClick={saveShift} className="bg-black text-white px-4 py-2 rounded-lg text-sm">Simpan</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BRACKET */}
      {showBracketForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold mb-4">{editBracket ? 'Edit Bracket' : 'Tambah Bracket'}</h2>

            <label className="block text-sm mb-1">Menit Min</label>
            <input type="number" value={bracketForm.menit_min} onChange={e => setBracketForm(f => ({ ...f, menit_min: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" />

            <label className="block text-sm mb-1">Menit Max (kosong = tak terhingga)</label>
            <input type="number" value={bracketForm.menit_max} onChange={e => setBracketForm(f => ({ ...f, menit_max: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" />

            <label className="block text-sm mb-1">Potongan Dasar (Rp)</label>
            <input type="number" value={bracketForm.potongan_dasar} onChange={e => setBracketForm(f => ({ ...f, potongan_dasar: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-3 text-sm" />

            <label className="block text-sm mb-1">Tambahan per Jam (Rp)</label>
            <input type="number" value={bracketForm.tambahan_per_jam} onChange={e => setBracketForm(f => ({ ...f, tambahan_per_jam: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 mb-4 text-sm" />

            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowBracketForm(false)} className="px-4 py-2 text-sm text-gray-500">Batal</button>
              <button onClick={saveBracket} className="bg-black text-white px-4 py-2 rounded-lg text-sm">Simpan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function PengaturanRow({ item, onSave }: { item: Pengaturan; onSave: (key: string, value: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [val, setVal] = useState(String(item.value))

  return (
    <div className="flex items-center justify-between border rounded-lg px-4 py-3">
      <div>
        <p className="text-sm font-medium">{item.key}</p>
        <p className="text-xs text-gray-500">{item.deskripsi}</p>
      </div>
      <div className="flex items-center gap-2">
        {editing ? (
          <>
            <input
              value={val}
              onChange={e => setVal(e.target.value)}
              className="border rounded px-2 py-1 text-sm w-24"
            />
            <button onClick={() => { onSave(item.key, val); setEditing(false) }}
              className="text-green-600 text-xs hover:underline">Simpan</button>
            <button onClick={() => setEditing(false)} className="text-gray-400 text-xs hover:underline">Batal</button>
          </>
        ) : (
          <>
            <span className="text-sm font-mono">{item.value}</span>
            <button onClick={() => setEditing(true)} className="text-blue-600 text-xs hover:underline">Edit</button>
          </>
        )}
      </div>
    </div>
  )
}