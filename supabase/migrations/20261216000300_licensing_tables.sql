-- Phase 2 Commercial Licensing ledger & terminal activation tables.
-- Strict tenant isolation via forced RLS; license key signing remains server/owner-side only.

create table if not exists public.licenses (
  id text primary key,
  store_id text,
  plan text not null,
  modes text[] not null,
  max_terminals integer,
  max_staff integer,
  status text not null default 'active',
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  notes text,
  created_at timestamptz default now()
);

create table if not exists public.license_activations (
  id uuid primary key default gen_random_uuid(),
  license_id text not null references public.licenses(id) on delete cascade,
  store_id text,
  terminal_fingerprint text not null,
  hostname text,
  platform text,
  activated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (license_id, terminal_fingerprint)
);

alter table public.licenses enable row level security;
alter table public.licenses force row level security;
alter table public.license_activations enable row level security;
alter table public.license_activations force row level security;

create index if not exists licenses_store_id_idx on public.licenses (store_id);
create index if not exists license_activations_store_id_idx on public.license_activations (store_id);

drop policy if exists "licenses_member_select" on public.licenses;
create policy "licenses_member_select" on public.licenses
  for select to authenticated
  using (store_id is not null and public.user_has_store_access(store_id));

drop policy if exists "license_activations_member_select" on public.license_activations;
create policy "license_activations_member_select" on public.license_activations
  for select to authenticated
  using (store_id is not null and public.user_has_store_access(store_id));
