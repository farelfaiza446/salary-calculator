-- Bucket untuk arsip file rekap XLS
insert into storage.buckets (id, name, public)
values ('rekap-xls', 'rekap-xls', false)
on conflict (id) do nothing;

-- Pastikan authenticated bisa mengelola file di bucket rekap-xls
drop policy if exists "authenticated read rekap-xls" on storage.objects;
create policy "authenticated read rekap-xls"
on storage.objects
for select
to authenticated
using (bucket_id = 'rekap-xls');

drop policy if exists "authenticated insert rekap-xls" on storage.objects;
create policy "authenticated insert rekap-xls"
on storage.objects
for insert
to authenticated
with check (bucket_id = 'rekap-xls');

drop policy if exists "authenticated update rekap-xls" on storage.objects;
create policy "authenticated update rekap-xls"
on storage.objects
for update
to authenticated
using (bucket_id = 'rekap-xls')
with check (bucket_id = 'rekap-xls');

drop policy if exists "authenticated delete rekap-xls" on storage.objects;
create policy "authenticated delete rekap-xls"
on storage.objects
for delete
to authenticated
using (bucket_id = 'rekap-xls');