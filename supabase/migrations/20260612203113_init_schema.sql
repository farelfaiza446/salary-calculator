-- Enable UUID extension
create extension if not exists "pgcrypto";

-- 1. cabang
create table cabang (
  id uuid primary key default gen_random_uuid(),
  nama text unique not null,
  tarif_lembur_per_jam int not null,
  aktif bool not null default true,
  created_at timestamptz not null default now()
);

-- 2. karyawan
create table karyawan (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references cabang(id),
  machine_user_id int not null,
  nama text not null,
  departemen_file text,
  tarif_harian int,
  is_parttime bool not null default false,
  aktif bool not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cabang_id, machine_user_id)
);

-- 3. shift
create table shift (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid references cabang(id),
  nama text not null,
  rentang_mulai time not null,
  rentang_akhir time not null,
  jam_standar time not null,
  aktif bool not null default true
);

-- 4. aturan_potongan_telat
create table aturan_potongan_telat (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid references cabang(id),
  menit_min int not null,
  menit_max int,
  potongan_dasar int not null,
  tambahan_per_jam int not null,
  aktif bool not null default true
);

-- 5. pengaturan
create table pengaturan (
  key text primary key,
  value jsonb not null,
  deskripsi text
);

-- 6. upload_rekap
create table upload_rekap (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references cabang(id),
  bulan int not null,
  tahun int not null,
  tgl_mulai date,
  tgl_akhir date,
  nama_file text,
  file_path text,
  versi int not null default 1,
  is_aktif bool not null default true,
  status text not null default 'tersimpan',
  uploaded_at timestamptz not null default now()
);

-- 7. absensi_harian
create table absensi_harian (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references upload_rekap(id),
  karyawan_id uuid not null references karyawan(id),
  tanggal date not null,
  taps jsonb,
  jam_masuk time,
  jam_pulang time,
  pulang_hari_berikutnya bool not null default false,
  shift_id uuid references shift(id),
  flags jsonb,
  diedit_admin bool not null default false,
  catatan text,
  unique (upload_id, karyawan_id, tanggal)
);

-- 8. log_koreksi
create table log_koreksi (
  id uuid primary key default gen_random_uuid(),
  absensi_id uuid not null references absensi_harian(id),
  sumber text not null,
  field text,
  nilai_lama text,
  nilai_baru text,
  alasan text,
  created_at timestamptz not null default now()
);

-- 9. perhitungan_gaji
create table perhitungan_gaji (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references upload_rekap(id),
  snapshot_aturan jsonb not null,
  dijalankan_pada timestamptz not null default now()
);

-- 10. hasil_gaji
create table hasil_gaji (
  id uuid primary key default gen_random_uuid(),
  perhitungan_id uuid not null references perhitungan_gaji(id),
  karyawan_id uuid not null references karyawan(id),
  hari_full int not null default 0,
  hari_part int not null default 0,
  total_telat_menit int not null default 0,
  total_potongan int not null default 0,
  total_jam_lembur int not null default 0,
  gaji_lembur int not null default 0,
  gaji_kehadiran int not null default 0,
  total_penyesuaian int not null default 0,
  gaji_bersih int not null default 0,
  rincian_harian jsonb
);

-- 11. penyesuaian_manual
create table penyesuaian_manual (
  id uuid primary key default gen_random_uuid(),
  karyawan_id uuid not null references karyawan(id),
  bulan int not null,
  tahun int not null,
  label text not null,
  jumlah int not null,
  created_at timestamptz not null default now()
);

-- SEED: cabang
insert into cabang (nama, tarif_lembur_per_jam) values
  ('Elio', 10000),
  ('Hokca', 7500),
  ('Golio', 7500);

-- SEED: shift
insert into shift (cabang_id, nama, rentang_mulai, rentang_akhir, jam_standar) values
  (null, 'Pagi',  '05:00', '10:59', '09:00'),
  (null, 'Siang', '11:00', '13:59', '12:00'),
  (null, 'Sore',  '14:00', '16:59', '15:00'),
  (null, 'Malam', '17:00', '23:59', '18:00');

-- SEED: aturan_potongan_telat
insert into aturan_potongan_telat (cabang_id, menit_min, menit_max, potongan_dasar, tambahan_per_jam) values
  (null, 0,   119, 0,     0),
  (null, 120, null, 40000, 20000);

-- SEED: pengaturan
insert into pengaturan (key, value, deskripsi) values
  ('toleransi_menit',       '0',      'Toleransi keterlambatan dalam menit'),
  ('batas_lembur_jam',      '9',      'Durasi kerja di atas jam ini dihitung lembur'),
  ('batas_tap_dini_hari',   '"05:00"','Tap sebelum jam ini dipindah jadi pulang hari sebelumnya'),
  ('ambang_jam_hari_part',  '7',      'Durasi kerja di bawah jam ini dihitung hari part'),
  ('rasio_gaji_part',       '0.5',    'Rasio gaji hari part terhadap hari full');

-- RLS: aktifkan di semua tabel
alter table cabang enable row level security;
alter table karyawan enable row level security;
alter table shift enable row level security;
alter table aturan_potongan_telat enable row level security;
alter table pengaturan enable row level security;
alter table upload_rekap enable row level security;
alter table absensi_harian enable row level security;
alter table log_koreksi enable row level security;
alter table perhitungan_gaji enable row level security;
alter table hasil_gaji enable row level security;
alter table penyesuaian_manual enable row level security;

-- RLS policies: hanya authenticated
create policy "authenticated full access" on cabang for all to authenticated using (true) with check (true);
create policy "authenticated full access" on karyawan for all to authenticated using (true) with check (true);
create policy "authenticated full access" on shift for all to authenticated using (true) with check (true);
create policy "authenticated full access" on aturan_potongan_telat for all to authenticated using (true) with check (true);
create policy "authenticated full access" on pengaturan for all to authenticated using (true) with check (true);
create policy "authenticated full access" on upload_rekap for all to authenticated using (true) with check (true);
create policy "authenticated full access" on absensi_harian for all to authenticated using (true) with check (true);
create policy "authenticated full access" on log_koreksi for all to authenticated using (true) with check (true);
create policy "authenticated full access" on perhitungan_gaji for all to authenticated using (true) with check (true);
create policy "authenticated full access" on hasil_gaji for all to authenticated using (true) with check (true);
create policy "authenticated full access" on penyesuaian_manual for all to authenticated using (true) with check (true);