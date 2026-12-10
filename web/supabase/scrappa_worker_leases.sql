-- Supabase Dashboard → SQL Editor → Run
-- Tarama işçisi kilidi (hat başına 1 satır). Dosya kilidi yalnız aynı klasörü korur;
-- bu tablo başka bilgisayar / klasörden ikinci işçi açılmasını da engeller.

create table if not exists public.scrappa_worker_leases (
  lane text primary key check (lane in ('a', 'b')),
  owner text,
  host text,
  expires_at timestamptz
);

insert into public.scrappa_worker_leases (lane)
values ('a'), ('b')
on conflict (lane) do nothing;

alter table public.scrappa_worker_leases enable row level security;

-- Sadece service role (RLS açık, policy yok)
grant all on table public.scrappa_worker_leases to service_role;

notify pgrst, 'reload schema';
