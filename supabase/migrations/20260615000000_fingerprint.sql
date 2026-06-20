-- =====================================================================
-- Fitur Upload Fingerprint / RCP — telat & lembur otomatis per hari
-- Terpisah dari upload_rekap. Tabel + RPC baru.
--
--   menit_telat  = max(0, jam_masuk − jam_mulai_shift)
--   menit_lembur = max(0, jam_pulang − max(jam_masuk, jam_mulai_shift) − 9 jam)
--   (datang lebih awal TIDAK menambah lembur; 9 jam normal semua cabang)
--
-- Shift dideteksi dari jam_standar (cabang terpilih) yang paling dekat ke
-- jam masuk. Tap 00:00 diabaikan; masuk = tap valid pertama, pulang = terakhir;
-- tap sebelum batas dini-hari dianggap milik hari sebelumnya (lintas tengah malam).
-- =====================================================================

create table if not exists fingerprint_upload (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references cabang(id),
  nama_file text,
  bulan int not null,
  tahun int not null,
  tgl_mulai date,
  tgl_akhir date,
  created_at timestamptz not null default now()
);

create table if not exists fingerprint_harian (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references fingerprint_upload(id) on delete cascade,
  karyawan_id uuid not null references karyawan(id),
  tanggal date not null,
  jam_masuk time,
  jam_pulang time,
  menit_telat int not null default 0,
  menit_lembur int not null default 0,
  shift_id uuid references shift(id),
  pulang_hari_berikutnya bool not null default false,
  created_at timestamptz not null default now(),
  unique (upload_id, karyawan_id, tanggal)
);

-- Override manual total telat/lembur per karyawan (null = pakai hitungan otomatis)
create table if not exists fingerprint_manual (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references fingerprint_upload(id) on delete cascade,
  karyawan_id uuid not null references karyawan(id),
  total_telat int,
  total_lembur int,
  updated_at timestamptz not null default now(),
  unique (upload_id, karyawan_id)
);

alter table fingerprint_upload enable row level security;
alter table fingerprint_harian enable row level security;
alter table fingerprint_manual enable row level security;
drop policy if exists "authenticated full access" on fingerprint_upload;
create policy "authenticated full access" on fingerprint_upload for all to authenticated using (true) with check (true);
drop policy if exists "authenticated full access" on fingerprint_harian;
create policy "authenticated full access" on fingerprint_harian for all to authenticated using (true) with check (true);
drop policy if exists "authenticated full access" on fingerprint_manual;
create policy "authenticated full access" on fingerprint_manual for all to authenticated using (true) with check (true);

-- Seed shift per cabang (idempotent; bisa diedit lewat menu Pengaturan)
insert into shift (cabang_id, nama, rentang_mulai, rentang_akhir, jam_standar)
select c.id, v.nama, v.mulai, v.akhir, v.standar
from (values
  ('Golio', 'Pagi',            '07:00'::time, '15:00'::time, '07:00'::time),
  ('Golio', 'Middle',          '12:00'::time, '15:00'::time, '12:00'::time),
  ('Golio', 'Sore',            '15:00'::time, '23:59'::time, '15:00'::time),
  ('Golio', 'Midnight',        '23:00'::time, '23:59'::time, '23:00'::time),
  ('Hokca', 'Pagi',            '08:00'::time, '17:00'::time, '08:00'::time),
  ('Hokca', 'Middle',          '11:00'::time, '20:00'::time, '11:00'::time),
  ('Hokca', 'Sore',            '14:00'::time, '23:00'::time, '14:00'::time),
  ('Elio',  'Pagi',            '09:00'::time, '23:59'::time, '09:00'::time),
  ('Elio',  'Middle',          '12:00'::time, '23:59'::time, '12:00'::time),
  ('Elio',  'Sore',            '15:00'::time, '23:59'::time, '15:00'::time),
  ('Elio',  'Part Time Pagi',  '09:00'::time, '15:00'::time, '09:00'::time),
  ('Elio',  'Part Time Malam', '18:00'::time, '23:59'::time, '18:00'::time)
) as v(cab, nama, mulai, akhir, standar)
join cabang c on c.nama = v.cab
where not exists (select 1 from shift s where s.cabang_id = c.id and s.nama = v.nama);

-- RPC: simpan upload fingerprint + hitung telat/lembur per hari
create or replace function rpc_simpan_fingerprint(p_meta jsonb, p_karyawan jsonb)
returns jsonb language plpgsql as $$
declare
  v_cabang_id uuid := (p_meta->>'cabang_id')::uuid;
  v_bulan int := (p_meta->>'bulan')::int;
  v_tahun int := (p_meta->>'tahun')::int;
  v_boundary time;
  v_upload_id uuid;
  v_baru jsonb;
  v_jml_hari int;
  v_jml_kar int;
begin
  if v_cabang_id is null then raise exception 'cabang_id wajib diisi'; end if;

  select coalesce((value #>> '{}')::time, time '05:00') into v_boundary from pengaturan where key = 'batas_tap_dini_hari';
  v_boundary := coalesce(v_boundary, time '05:00');

  -- satu upload aktif per periode-cabang: ganti yang lama
  delete from fingerprint_upload where cabang_id = v_cabang_id and bulan = v_bulan and tahun = v_tahun;

  insert into fingerprint_upload (cabang_id, nama_file, bulan, tahun, tgl_mulai, tgl_akhir)
  values (v_cabang_id, p_meta->>'nama_file', v_bulan, v_tahun,
          nullif(p_meta->>'tgl_mulai','')::date, nullif(p_meta->>'tgl_akhir','')::date)
  returning id into v_upload_id;

  -- auto-create karyawan baru (tabel karyawan bersama)
  with incoming as (
    select distinct on ((e->>'machine_user_id')::int)
      (e->>'machine_user_id')::int as muid, e->>'nama' as nama, nullif(e->>'departemen_file','') as dept
    from jsonb_array_elements(p_karyawan) e order by (e->>'machine_user_id')::int
  ),
  ins as (
    insert into karyawan (cabang_id, machine_user_id, nama, departemen_file, is_parttime, aktif)
    select v_cabang_id, muid, coalesce(nama, '(tanpa nama)'), dept, false, true from incoming
    on conflict (cabang_id, machine_user_id) do nothing
    returning machine_user_id, nama
  )
  select coalesce(jsonb_agg(jsonb_build_object('machine_user_id', machine_user_id, 'nama', nama)), '[]'::jsonb) into v_baru from ins;

  -- normalisasi tap + hitung telat/lembur
  insert into fingerprint_harian (upload_id, karyawan_id, tanggal, jam_masuk, jam_pulang, menit_telat, menit_lembur, shift_id, pulang_hari_berikutnya)
  with incoming as (
    select (e->>'machine_user_id')::int as muid, e->'kehadiran' as keh from jsonb_array_elements(p_karyawan) e
  ),
  taps as (
    select i.muid, (k->>'tanggal')::date as odate, (tp.tap)::time as ttime
    from incoming i
    cross join lateral jsonb_array_elements(i.keh) k
    cross join lateral jsonb_array_elements_text(k->'taps') as tp(tap)
    where tp.tap ~ '^[0-9]{1,2}:[0-9]{2}$' and tp.tap <> '00:00'
  ),
  worked as (
    select t.*, case when t.ttime < v_boundary then t.odate - 1 else t.odate end as wdate from taps t
  ),
  grp as (
    select k.id as karyawan_id, w.wdate as tanggal,
      array_agg(w.ttime order by w.odate, w.ttime) as times,
      max(w.odate) as last_odate
    from worked w join karyawan k on k.cabang_id = v_cabang_id and k.machine_user_id = w.muid
    group by k.id, w.wdate
  ),
  norm as (
    select karyawan_id, tanggal,
      times[1] as masuk_t,
      case when cardinality(times) > 1 then times[cardinality(times)] else null end as pulang_t,
      (last_odate > tanggal) as pulang_besok,
      (extract(hour from times[1])*60 + extract(minute from times[1]))::int as masuk_min,
      case when cardinality(times) > 1
        then (extract(hour from times[cardinality(times)])*60 + extract(minute from times[cardinality(times)]))::int
        else null end as pulang_min
    from grp
  ),
  withshift as (
    select n.*, sh.shift_id, sh.standar_min
    from norm n
    left join lateral (
      select s.id as shift_id, (extract(hour from s.jam_standar)*60 + extract(minute from s.jam_standar))::int as standar_min
      from shift s
      where s.aktif and s.cabang_id = v_cabang_id
      order by abs(n.masuk_min - (extract(hour from s.jam_standar)*60 + extract(minute from s.jam_standar)))
      limit 1
    ) sh on true
  ),
  calc as (
    select w.karyawan_id, w.tanggal, w.masuk_t, w.pulang_t, w.shift_id, w.pulang_besok,
      case when w.standar_min is null then 0 else greatest(0, w.masuk_min - w.standar_min) end as menit_telat,
      case when w.pulang_min is null then 0
           else greatest(0,
             (case when w.pulang_besok or w.pulang_min < w.masuk_min then w.pulang_min + 1440 else w.pulang_min end)
             - greatest(w.masuk_min, coalesce(w.standar_min, w.masuk_min))
             - 540
           ) end as menit_lembur
    from withshift w
  )
  select v_upload_id, karyawan_id, tanggal, masuk_t, pulang_t, menit_telat, menit_lembur, shift_id, coalesce(pulang_besok, false)
  from calc;

  select count(*), count(distinct karyawan_id) into v_jml_hari, v_jml_kar from fingerprint_harian where upload_id = v_upload_id;

  return jsonb_build_object(
    'upload_id', v_upload_id,
    'jumlah_hari', v_jml_hari,
    'jumlah_karyawan', v_jml_kar,
    'karyawan_baru', v_baru
  );
end; $$;

grant execute on function rpc_simpan_fingerprint(jsonb, jsonb) to authenticated;
