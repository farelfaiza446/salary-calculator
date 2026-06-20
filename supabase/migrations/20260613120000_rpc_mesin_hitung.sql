-- =====================================================================
-- Mesin hitung gaji — model hari-masuk + hari-part + manual + penyesuaian
--
--   gaji_kehadiran = (hari_full × tarif_harian) + (hari_part × tarif_parttime)
--   gaji_bersih    = max(0, gaji_kehadiran + lembur_jam×tarif_lembur
--                          − denda − potongan_telat + penyesuaian)
--
-- tarif_parttime default = tarif_harian/2 (kolom di karyawan, bisa diedit).
-- hari_part diisi manual (default 0). Manual values di gaji_manual.
-- =====================================================================

alter table karyawan add column if not exists tarif_parttime int;

create table if not exists gaji_manual (
  id uuid primary key default gen_random_uuid(),
  karyawan_id uuid not null references karyawan(id) on delete cascade,
  bulan int not null,
  tahun int not null,
  hari_masuk int,
  hari_part int not null default 0,
  lembur_jam int not null default 0,
  denda int not null default 0,
  telat_menit int not null default 0,
  updated_at timestamptz not null default now(),
  unique (karyawan_id, bulan, tahun)
);
alter table gaji_manual add column if not exists telat_menit int not null default 0;
alter table gaji_manual add column if not exists hari_part int not null default 0;
alter table gaji_manual enable row level security;
drop policy if exists "authenticated full access" on gaji_manual;
create policy "authenticated full access" on gaji_manual for all to authenticated using (true) with check (true);

alter table hasil_gaji add column if not exists potongan_telat int not null default 0;

-- tarif part: kolom karyawan, fallback tarif_harian/2
create or replace function tarif_part_of(k karyawan) returns int language sql immutable as $$
  select coalesce(k.tarif_parttime, coalesce(k.tarif_harian, 0) / 2);
$$;

create or replace function hitung_potongan_telat(p_telat_menit int, p_cabang_id uuid)
returns int language sql stable as $$
  select coalesce((
    select (b.potongan_dasar + floor((coalesce(p_telat_menit,0) - b.menit_min) / 60.0) * b.tambahan_per_jam)::int
    from aturan_potongan_telat b
    where b.aktif and (b.cabang_id = p_cabang_id or b.cabang_id is null)
      and coalesce(p_telat_menit,0) >= b.menit_min
      and (b.menit_max is null or coalesce(p_telat_menit,0) <= b.menit_max)
    order by (b.cabang_id = p_cabang_id) desc nulls last, b.menit_min desc
    limit 1
  ), 0);
$$;
grant execute on function hitung_potongan_telat(int, uuid) to authenticated;

create or replace function rpc_refresh_hasil(p_hasil_id uuid)
returns void language plpgsql as $$
declare
  v_hasil hasil_gaji%rowtype;
  v_kar karyawan%rowtype;
  v_tarif_lembur int;
  v_upload_id uuid; v_bulan int; v_tahun int;
  v_auto_hari int; v_hari int; v_hari_part int; v_lembur_jam int; v_denda int; v_telat int;
  v_potongan_telat int; v_penyesuaian int; v_kehadiran int; v_lembur int;
begin
  select * into v_hasil from hasil_gaji where id = p_hasil_id;
  if not found then raise exception 'Hasil gaji % tidak ditemukan', p_hasil_id; end if;
  select * into v_kar from karyawan where id = v_hasil.karyawan_id;
  select coalesce(tarif_lembur_per_jam, 0) into v_tarif_lembur from cabang where id = v_kar.cabang_id;
  select p.upload_id, u.bulan, u.tahun into v_upload_id, v_bulan, v_tahun
    from perhitungan_gaji p join upload_rekap u on u.id = p.upload_id where p.id = v_hasil.perhitungan_id;

  select count(*) into v_auto_hari from absensi_harian
    where upload_id = v_upload_id and karyawan_id = v_hasil.karyawan_id and jam_masuk is not null;

  select coalesce(hari_masuk, v_auto_hari), coalesce(hari_part, 0), coalesce(lembur_jam, 0), coalesce(denda, 0), coalesce(telat_menit, 0)
    into v_hari, v_hari_part, v_lembur_jam, v_denda, v_telat
    from gaji_manual where karyawan_id = v_hasil.karyawan_id and bulan = v_bulan and tahun = v_tahun;
  if not found then
    v_hari := v_auto_hari; v_hari_part := 0; v_lembur_jam := 0; v_denda := 0; v_telat := 0;
  end if;

  v_potongan_telat := hitung_potongan_telat(v_telat, v_kar.cabang_id);
  select coalesce(sum(jumlah), 0)::int into v_penyesuaian from penyesuaian_manual
    where karyawan_id = v_hasil.karyawan_id and bulan = v_bulan and tahun = v_tahun;

  v_kehadiran := v_hari * coalesce(v_kar.tarif_harian, 0) + v_hari_part * tarif_part_of(v_kar);
  v_lembur := v_lembur_jam * v_tarif_lembur;

  update hasil_gaji set
    hari_full = v_hari, hari_part = v_hari_part,
    total_jam_lembur = v_lembur_jam, gaji_lembur = v_lembur,
    total_potongan = v_denda, total_telat_menit = v_telat, potongan_telat = v_potongan_telat,
    total_penyesuaian = v_penyesuaian, gaji_kehadiran = v_kehadiran,
    gaji_bersih = greatest(0, v_kehadiran + v_lembur - v_denda - v_potongan_telat + v_penyesuaian)
  where id = p_hasil_id;
end; $$;
grant execute on function rpc_refresh_hasil(uuid) to authenticated;

create or replace function rpc_hitung_gaji(p_upload_id uuid)
returns uuid language plpgsql as $$
declare
  v_upload upload_rekap%rowtype;
  v_tarif_lembur int;
  v_kosong int;
  v_snapshot jsonb;
  v_perhitungan_id uuid;
begin
  select * into v_upload from upload_rekap where id = p_upload_id;
  if not found then raise exception 'Upload % tidak ditemukan', p_upload_id; end if;

  select coalesce(tarif_lembur_per_jam, 0) into v_tarif_lembur from cabang where id = v_upload.cabang_id;
  v_tarif_lembur := coalesce(v_tarif_lembur, 0);

  select count(*) into v_kosong from (
    select distinct a.karyawan_id from absensi_harian a join karyawan k on k.id = a.karyawan_id
    where a.upload_id = p_upload_id and k.aktif and k.tarif_harian is null
  ) t;
  if v_kosong > 0 then
    raise exception 'Ada % karyawan aktif dengan tarif harian kosong. Isi tarif dulu sebelum hitung gaji.', v_kosong;
  end if;

  v_snapshot := jsonb_build_object(
    'dihitung_pada', now(), 'model', 'hari_masuk', 'tarif_lembur_per_jam', v_tarif_lembur,
    'bracket', (select coalesce(jsonb_agg(to_jsonb(b) order by b.menit_min), '[]'::jsonb)
                from aturan_potongan_telat b where b.aktif and (b.cabang_id = v_upload.cabang_id or b.cabang_id is null)),
    'karyawan', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', k.id, 'machine_user_id', k.machine_user_id, 'nama', k.nama,
                    'tarif_harian', k.tarif_harian, 'tarif_parttime', tarif_part_of(k))), '[]'::jsonb)
                 from karyawan k where k.cabang_id = v_upload.cabang_id and k.aktif)
  );

  insert into perhitungan_gaji (upload_id, snapshot_aturan) values (p_upload_id, v_snapshot)
  returning id into v_perhitungan_id;

  insert into hasil_gaji (
    perhitungan_id, karyawan_id, hari_full, hari_part, total_telat_menit, total_potongan,
    potongan_telat, total_jam_lembur, gaji_lembur, gaji_kehadiran, total_penyesuaian, gaji_bersih, rincian_harian
  )
  with hadir as (
    select a.karyawan_id,
           count(*) filter (where a.jam_masuk is not null) as auto_hari,
           coalesce(jsonb_agg(jsonb_build_object('tanggal', a.tanggal, 'jam_masuk', a.jam_masuk, 'jam_pulang', a.jam_pulang)
                    order by a.tanggal) filter (where a.jam_masuk is not null), '[]'::jsonb) as rincian
    from absensi_harian a join karyawan k on k.id = a.karyawan_id
    where a.upload_id = p_upload_id and k.aktif
    group by a.karyawan_id
  ),
  allkar as (
    select k.id as karyawan_id, coalesce(k.tarif_harian, 0) as tarif, tarif_part_of(k) as tarif_part
    from karyawan k where k.cabang_id = v_upload.cabang_id and k.aktif
  ),
  man as (
    select karyawan_id, hari_masuk, hari_part, lembur_jam, denda, telat_menit
    from gaji_manual where bulan = v_upload.bulan and tahun = v_upload.tahun
  ),
  pny as (
    select karyawan_id, sum(jumlah)::int as total from penyesuaian_manual
    where bulan = v_upload.bulan and tahun = v_upload.tahun group by karyawan_id
  ),
  hitung as (
    select
      ak.karyawan_id,
      coalesce(m.hari_masuk, h.auto_hari, 0) as hari_full,
      coalesce(m.hari_part, 0) as hari_part,
      coalesce(m.lembur_jam, 0) as lembur_jam,
      coalesce(m.denda, 0) as denda,
      coalesce(m.telat_menit, 0) as telat_menit,
      hitung_potongan_telat(coalesce(m.telat_menit, 0), v_upload.cabang_id) as potongan_telat,
      coalesce(pn.total, 0) as penyesuaian,
      ak.tarif, ak.tarif_part,
      coalesce(h.rincian, '[]'::jsonb) as rincian
    from allkar ak
    left join hadir h on h.karyawan_id = ak.karyawan_id
    left join man m on m.karyawan_id = ak.karyawan_id
    left join pny pn on pn.karyawan_id = ak.karyawan_id
  )
  select
    v_perhitungan_id, karyawan_id, hari_full, hari_part, telat_menit, denda, potongan_telat,
    lembur_jam, lembur_jam * v_tarif_lembur,
    (hari_full * tarif + hari_part * tarif_part), penyesuaian,
    greatest(0, hari_full * tarif + hari_part * tarif_part + lembur_jam * v_tarif_lembur - denda - potongan_telat + penyesuaian),
    rincian
  from hitung;

  update upload_rekap set status = 'terhitung' where id = p_upload_id;
  return v_perhitungan_id;
end; $$;
grant execute on function rpc_hitung_gaji(uuid) to authenticated;

create or replace function rpc_edit_gaji_manual(
  p_hasil_id uuid, p_hari_masuk int, p_hari_part int, p_lembur_jam int, p_denda int, p_telat_menit int
) returns void language plpgsql as $$
declare v_kar_id uuid; v_bulan int; v_tahun int;
begin
  select h.karyawan_id, u.bulan, u.tahun into v_kar_id, v_bulan, v_tahun
    from hasil_gaji h join perhitungan_gaji p on p.id = h.perhitungan_id join upload_rekap u on u.id = p.upload_id
    where h.id = p_hasil_id;
  if not found then raise exception 'Hasil gaji % tidak ditemukan', p_hasil_id; end if;

  insert into gaji_manual (karyawan_id, bulan, tahun, hari_masuk, hari_part, lembur_jam, denda, telat_menit)
  values (v_kar_id, v_bulan, v_tahun, p_hari_masuk, coalesce(p_hari_part, 0), coalesce(p_lembur_jam, 0), coalesce(p_denda, 0), coalesce(p_telat_menit, 0))
  on conflict (karyawan_id, bulan, tahun) do update
    set hari_masuk = excluded.hari_masuk, hari_part = excluded.hari_part, lembur_jam = excluded.lembur_jam,
        denda = excluded.denda, telat_menit = excluded.telat_menit, updated_at = now();

  perform rpc_refresh_hasil(p_hasil_id);
end; $$;
grant execute on function rpc_edit_gaji_manual(uuid, int, int, int, int, int) to authenticated;

create or replace function rpc_set_versi_aktif(p_upload_id uuid)
returns void language plpgsql as $$
declare v_upload upload_rekap%rowtype;
begin
  select * into v_upload from upload_rekap where id = p_upload_id;
  if not found then raise exception 'Upload % tidak ditemukan', p_upload_id; end if;
  update upload_rekap set is_aktif = (id = p_upload_id)
  where cabang_id = v_upload.cabang_id and bulan = v_upload.bulan and tahun = v_upload.tahun;
end; $$;
grant execute on function rpc_set_versi_aktif(uuid) to authenticated;
