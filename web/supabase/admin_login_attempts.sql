-- Supabase Dashboard → SQL Editor → Run
-- Admin girişi: aynı IP'den 3 yanlış şifre → 15 dk bekleme. IP açık değil, hash olarak durur.

create table if not exists public.admin_login_attempts (
  id bigserial primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists admin_login_attempts_ip_created_idx
  on public.admin_login_attempts (ip_hash, created_at desc);

alter table public.admin_login_attempts enable row level security;

-- Sadece service role (RLS açık, policy yok)
grant all on table public.admin_login_attempts to service_role;
grant usage, select on sequence public.admin_login_attempts_id_seq to service_role;

notify pgrst, 'reload schema';
