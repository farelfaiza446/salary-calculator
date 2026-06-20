declare
  v_cabang_id  uuid := (p_meta->>'cabang_id')::uuid;
  v_bulan      int  := (p_meta->>'bulan')::int;
  v_tahun      int  := (p_meta->>'tahun')::int;
  v_boundary   time;
  v_versi      int;
  v_upload_id  uuid;
  v_baru       jsonb;
  v_jml_abs    int;
  v_jml_kar    int;
begin
  if v_cabang_id is null then
    raise exception 'cabang_id wajib diisi';
  end if;

  select coalesce((value #>> '{}')::time, time '05:00') into v_boundary
    from pengaturan where key = 'batas_tap_dini_hari';
  v_boundary := coalesce(v_boundary, time '05:00');

  -- 1. versi + nonaktifkan versi lama
  select coalesce(max(versi), 0) + 1 into v_versi
    from upload_rekap where cabang_id = v_cabang_id and bulan = v_bulan and tahun = v_tahun;

  update upload_rekap set is_aktif = false
    where cabang_id = v_cabang_id and bulan = v_bulan and tahun = v_tahun;

  insert into upload_rekap (cabang_id, bulan, tahun, tgl_mulai, tgl_akhir, nama_file, file_path, versi, is_aktif, status)
  values (v_cabang_id, v_bulan, v_tahun,
          nullif(p_meta->>'tgl_mulai','')::date, nullif(p_meta->>'tgl_akhir','')::date,
          p_meta->>'nama_file', p_meta->>'file_path', v_versi, true, 'tersimpan')
  returning id into v_upload_id;

  -- 2. auto-create karyawan baru (tak menimpa yang sudah ada)
  with incoming as (
    select distinct on ((e->>'machine_user_id')::int)
           (e->>'machine_user_id')::int      as muid,
           e->>'nama'                          as nama,
           nullif(e->>'departemen_file','')    as dept,
           nullif(e->>'tarif_harian','')::int  as tarif
    from jsonb_array_elements(p_karyawan) e
    order by (e->>'machine_user_id')::int
  ),
  ins as (
    insert into karyawan (cabang_id, machine_user_id, nama, departemen_file, tarif_harian, is_parttime, aktif)
    select v_cabang_id, muid, coalesce(nama, '(tanpa nama)'), dept, tarif, false, true
    from incoming
    on conflict (cabang_id, machine_user_id) do nothing
    returning machine_user_id, nama
  )
  select coalesce(jsonb_agg(jsonb_build_object('machine_user_id', machine_user_id, 'nama', nama)), '[]'::jsonb)
    into v_baru from ins;

  -- 3 + 4. normalisasi tap (work-date), insert absensi, log pemindahan dini-hari
  with incoming as (
    select (e->>'machine_user_id')::int as muid, e->'kehadiran' as keh
    from jsonb_array_elements(p_karyawan) e
  ),
  taps as (
    select i.muid,
           (k->>'tanggal')::date as odate,
           (tp.tap)::time        as ttime,
           tp.tap                as traw
    from incoming i
    cross join lateral jsonb_array_elements(i.keh) k
    cross join lateral jsonb_array_elements_text(k->'taps') as tp(tap)
    where tp.tap ~ '^[0-9]{1,2}:[0-9]{2}$'
  ),
  worked as (
    select t.*, case when t.ttime < v_boundary then t.odate - 1 else t.odate end as wdate
    from taps t
  ),
  grp0 as (
    select k.id as karyawan_id, w.wdate as tanggal,
           array_agg(w.traw  order by w.odate, w.ttime) as taps_raw,
           array_agg(w.ttime order by w.odate, w.ttime) as times,
           max(w.odate) as last_odate,
           bool_or(w.wdate <> w.odate) as ada_pindah
    from worked w
    join karyawan k on k.cabang_id = v_cabang_id and k.machine_user_id = w.muid
    group by k.id, w.wdate
  ),
  norm as (
    select karyawan_id, tanggal,
           to_jsonb(taps_raw) as taps_json,
           times[1] as masuk_t,
           case when cardinality(times) > 1 then times[cardinality(times)] else null end as pulang_t,
           (last_odate > tanggal) as pulang_besok,
           ada_pindah
    from grp0
  ),
  norm2 as (
    select n.*,
           jsonb_build_object(
             'pulang_kosong', (n.pulang_t is null),
             'masuk_0000', (n.masuk_t = time '00:00'),
             'dipindah_dari_dini_hari', n.ada_pindah
           ) as flags
    from norm n
  ),
  ins_abs as (
    insert into absensi_harian (upload_id, karyawan_id, tanggal, taps, jam_masuk, jam_pulang, pulang_hari_berikutnya, flags)
    select v_upload_id, karyawan_id, tanggal, taps_json, masuk_t, pulang_t, coalesce(pulang_besok, false), flags
    from norm2
    returning id, karyawan_id, tanggal
  )
  insert into log_koreksi (absensi_id, sumber, field, nilai_lama, nilai_baru, alasan)
  select ia.id, 'otomatis', 'pulang_hari_berikutnya', null, 'true',
         'Tap dini hari dipindah menjadi pulang shift tgl ' || to_char(ia.tanggal, 'YYYY-MM-DD')
  from ins_abs ia
  join norm2 n on n.karyawan_id = ia.karyawan_id and n.tanggal = ia.tanggal
  where n.ada_pindah;

  select count(*), count(distinct karyawan_id) into v_jml_abs, v_jml_kar
    from absensi_harian where upload_id = v_upload_id;

  return jsonb_build_object(
    'upload_id', v_upload_id,
    'versi', v_versi,
    'jumlah_karyawan', v_jml_kar,
    'jumlah_absensi', v_jml_abs,
    'karyawan_baru', v_baru
  );
end;