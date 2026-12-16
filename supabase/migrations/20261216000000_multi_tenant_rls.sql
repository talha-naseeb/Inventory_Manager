-- Inventory Manager POS multi-tenant schema & strict Row Level Security (RLS)
-- Use only a publishable/anon key in the desktop app. Service-role keys must never be used.
-- Multi-store tenant isolation: authenticated users only access rows whose store_id matches public.store_members.

create table if not exists stores (
  id text primary key,
  name text not null,
  status text default 'active',
  created_at timestamptz default now()
);

create table if not exists store_members (
  store_id text not null references stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text default 'staff',
  created_at timestamptz default now(),
  primary key (store_id, user_id)
);

create table if not exists brands (
  id text primary key,
  store_id text not null default 'default',
  name text not null,
  description text,
  logo text,
  created_at timestamptz default now()
);

create table if not exists products (
  id text primary key,
  store_id text not null default 'default',
  name text not null,
  description text,
  sku text,
  brand_id text,
  category text,
  price real default 0,
  wholesale_price real default 0,
  cost_price real default 0,
  price_minor bigint default 0,
  wholesale_price_minor bigint default 0,
  cost_price_minor bigint default 0,
  image text,
  stock real default 0,
  unit text default 'item',
  meters_per_unit real default 1.0,
  hsn_code text,
  tax_rate real default 0,
  track_stock integer default 1,
  created_at timestamptz default now()
);

alter table products add column if not exists category text;
alter table products add column if not exists hsn_code text;
alter table products add column if not exists tax_rate real default 0;
alter table products add column if not exists track_stock integer default 1;
alter table products add column if not exists price_minor bigint default 0;
alter table products add column if not exists wholesale_price_minor bigint default 0;
alter table products add column if not exists cost_price_minor bigint default 0;

create table if not exists product_variants (
  id text primary key,
  store_id text not null default 'default',
  product_id text not null,
  size text,
  color text,
  sku text,
  price real not null default 0,
  price_minor bigint not null default 0,
  wholesale_price real not null default 0,
  wholesale_price_minor bigint not null default 0,
  cost_price real not null default 0,
  cost_price_minor bigint not null default 0,
  stock real not null default 0,
  created_at timestamptz default now()
);

create table if not exists customers (
  id text primary key,
  store_id text not null default 'default',
  name text not null,
  phone text,
  email text,
  address text,
  store_credit_balance real default 0,
  store_credit_balance_minor bigint default 0,
  created_at timestamptz default now()
);

alter table customers add column if not exists store_credit_balance_minor bigint default 0;

create table if not exists shifts (
  id text primary key,
  store_id text not null default 'default',
  staff_id text,
  opened_at timestamptz default now(),
  closed_at timestamptz,
  opening_cash real default 0,
  opening_cash_minor bigint default 0,
  expected_cash real default 0,
  expected_cash_minor bigint default 0,
  counted_cash real,
  counted_cash_minor bigint,
  variance real default 0,
  variance_minor bigint default 0,
  status text default 'open',
  notes text,
  created_at timestamptz default now()
);

create table if not exists cash_drawer_events (
  id text primary key,
  store_id text not null default 'default',
  shift_id text not null,
  staff_id text,
  type text not null,
  amount real default 0,
  amount_minor bigint default 0,
  reason text,
  created_at timestamptz default now()
);

create table if not exists orders (
  id text primary key,
  store_id text not null default 'default',
  customer_id text,
  customer_name text,
  subtotal real default 0,
  discount real default 0,
  tax real default 0,
  total real default 0,
  subtotal_minor bigint default 0,
  discount_minor bigint default 0,
  tax_minor bigint default 0,
  total_minor bigint default 0,
  payment_method text,
  store_credit_used real default 0,
  store_credit_used_minor bigint default 0,
  credit_balance_due real default 0,
  credit_balance_due_minor bigint default 0,
  shift_id text,
  status text default 'completed',
  staff_id text,
  original_order_id text,
  returned_items_json text,
  created_at timestamptz default now()
);

alter table orders add column if not exists subtotal_minor bigint default 0;
alter table orders add column if not exists discount_minor bigint default 0;
alter table orders add column if not exists tax_minor bigint default 0;
alter table orders add column if not exists total_minor bigint default 0;
alter table orders add column if not exists store_credit_used_minor bigint default 0;
alter table orders add column if not exists credit_balance_due real default 0;
alter table orders add column if not exists credit_balance_due_minor bigint default 0;
alter table orders add column if not exists shift_id text;

create table if not exists order_items (
  id text primary key,
  store_id text not null default 'default',
  order_id text,
  product_id text,
  variant_id text,
  variant_label text,
  name text not null,
  price real not null,
  cost_price real default 0,
  quantity real not null,
  total real not null,
  price_minor bigint default 0,
  cost_price_minor bigint default 0,
  total_minor bigint default 0,
  discount_amount real default 0,
  discount_amount_minor bigint default 0,
  tax_rate real default 0,
  tax_amount real default 0,
  is_custom integer default 0,
  price_type text default 'retail',
  unit text,
  created_at timestamptz default now()
);

alter table order_items add column if not exists variant_id text;
alter table order_items add column if not exists variant_label text;
alter table order_items add column if not exists cost_price real default 0;
alter table order_items add column if not exists cost_price_minor bigint default 0;
alter table order_items add column if not exists price_minor bigint default 0;
alter table order_items add column if not exists total_minor bigint default 0;
alter table order_items add column if not exists discount_amount real default 0;
alter table order_items add column if not exists discount_amount_minor bigint default 0;
alter table order_items add column if not exists tax_rate real default 0;
alter table order_items add column if not exists tax_amount real default 0;
alter table order_items add column if not exists is_custom integer default 0;

create table if not exists order_payments (
  id text primary key,
  store_id text not null default 'default',
  order_id text not null,
  method text not null,
  amount real default 0,
  amount_minor bigint default 0,
  reference text,
  created_at timestamptz default now()
);

create table if not exists returns (
  id text primary key,
  store_id text not null default 'default',
  order_id text not null,
  replacement_order_id text,
  return_value real default 0,
  return_value_minor bigint default 0,
  items_json text,
  status text default 'completed',
  balance_outcome text default 'none',
  amount_due real default 0,
  remaining_balance real default 0,
  shift_id text,
  created_at timestamptz default now()
);

alter table returns add column if not exists return_value_minor bigint default 0;
alter table returns add column if not exists shift_id text;

create table if not exists rolls (
  id text primary key,
  store_id text not null default 'default',
  product_id text not null,
  roll_number text,
  initial_length real default 0,
  current_length real default 0,
  unit text default 'meter',
  status text default 'active',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists inventory_logs (
  id text primary key,
  store_id text not null default 'default',
  product_id text not null,
  action_type text not null,
  quantity real not null,
  previous_stock real,
  current_stock real,
  reason text,
  staff_id text,
  created_at timestamptz default now()
);

create table if not exists customer_credit_logs (
  id text primary key,
  store_id text not null default 'default',
  customer_id text not null,
  source_type text not null,
  source_id text,
  order_id text,
  amount real not null,
  amount_minor bigint default 0,
  balance_after real not null,
  balance_after_minor bigint default 0,
  note text,
  created_at timestamptz default now()
);

create table if not exists suppliers (
  id text primary key,
  store_id text not null default 'default',
  name text not null,
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz default now()
);

create table if not exists purchase_orders (
  id text primary key,
  store_id text not null default 'default',
  supplier_id text,
  order_number text,
  status text default 'draft',
  total_amount real default 0,
  notes text,
  ordered_at timestamptz,
  received_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists purchase_order_items (
  id text primary key,
  store_id text not null default 'default',
  purchase_order_id text not null,
  product_id text,
  product_name text,
  quantity real default 0,
  unit_cost real default 0,
  total_cost real default 0,
  received_quantity real default 0,
  created_at timestamptz default now()
);

create table if not exists audit_logs (
  id text primary key,
  store_id text not null default 'default',
  staff_id text,
  action text not null,
  entity_type text,
  entity_id text,
  details_json text,
  created_at timestamptz default now()
);

-- Security-definer helper so RLS evaluates store membership cleanly without leaking store_members rows.
create or replace function public.user_has_store_access(target_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.store_members sm
    where sm.store_id = target_store_id
      and sm.user_id = auth.uid()
  );
$$;

revoke all on function public.user_has_store_access(text) from public;
grant execute on function public.user_has_store_access(text) to authenticated;

-- Enforce RLS (including table owners) on every multi-tenant table
alter table stores enable row level security;
alter table stores force row level security;
alter table store_members enable row level security;
alter table store_members force row level security;
alter table brands enable row level security;
alter table brands force row level security;
alter table products enable row level security;
alter table products force row level security;
alter table product_variants enable row level security;
alter table product_variants force row level security;
alter table customers enable row level security;
alter table customers force row level security;
alter table shifts enable row level security;
alter table shifts force row level security;
alter table cash_drawer_events enable row level security;
alter table cash_drawer_events force row level security;
alter table orders enable row level security;
alter table orders force row level security;
alter table order_items enable row level security;
alter table order_items force row level security;
alter table order_payments enable row level security;
alter table order_payments force row level security;
alter table returns enable row level security;
alter table returns force row level security;
alter table rolls enable row level security;
alter table rolls force row level security;
alter table inventory_logs enable row level security;
alter table inventory_logs force row level security;
alter table customer_credit_logs enable row level security;
alter table customer_credit_logs force row level security;
alter table suppliers enable row level security;
alter table suppliers force row level security;
alter table purchase_orders enable row level security;
alter table purchase_orders force row level security;
alter table purchase_order_items enable row level security;
alter table purchase_order_items force row level security;
alter table audit_logs enable row level security;
alter table audit_logs force row level security;

-- Performance indexes on store_id for RLS policy predicates
create index if not exists store_members_user_id_idx on store_members (user_id);
create index if not exists store_members_store_id_idx on store_members (store_id);
create index if not exists brands_store_id_idx on brands (store_id);
create index if not exists products_store_id_idx on products (store_id);
create index if not exists product_variants_store_id_idx on product_variants (store_id);
create index if not exists customers_store_id_idx on customers (store_id);
create index if not exists shifts_store_id_idx on shifts (store_id);
create index if not exists cash_drawer_events_store_id_idx on cash_drawer_events (store_id);
create index if not exists orders_store_id_idx on orders (store_id);
create index if not exists order_items_store_id_idx on order_items (store_id);
create index if not exists order_payments_store_id_idx on order_payments (store_id);
create index if not exists returns_store_id_idx on returns (store_id);
create index if not exists rolls_store_id_idx on rolls (store_id);
create index if not exists inventory_logs_store_id_idx on inventory_logs (store_id);
create index if not exists customer_credit_logs_store_id_idx on customer_credit_logs (store_id);
create index if not exists suppliers_store_id_idx on suppliers (store_id);
create index if not exists purchase_orders_store_id_idx on purchase_orders (store_id);
create index if not exists purchase_order_items_store_id_idx on purchase_order_items (store_id);
create index if not exists audit_logs_store_id_idx on audit_logs (store_id);

-- Strict authenticated-only tenant policies
drop policy if exists "stores_member_select" on stores;
create policy "stores_member_select" on stores for select to authenticated using (public.user_has_store_access(id));
drop policy if exists "store_members_self_select" on store_members;
create policy "store_members_self_select" on store_members for select to authenticated using (user_id = auth.uid());

drop policy if exists "brands_store_access" on brands;
create policy "brands_store_access" on brands for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "products_store_access" on products;
create policy "products_store_access" on products for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "product_variants_store_access" on product_variants;
create policy "product_variants_store_access" on product_variants for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "customers_store_access" on customers;
create policy "customers_store_access" on customers for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "shifts_store_access" on shifts;
create policy "shifts_store_access" on shifts for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "cash_drawer_events_store_access" on cash_drawer_events;
create policy "cash_drawer_events_store_access" on cash_drawer_events for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "orders_store_access" on orders;
create policy "orders_store_access" on orders for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "order_items_store_access" on order_items;
create policy "order_items_store_access" on order_items for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "order_payments_store_access" on order_payments;
create policy "order_payments_store_access" on order_payments for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "returns_store_access" on returns;
create policy "returns_store_access" on returns for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "rolls_store_access" on rolls;
create policy "rolls_store_access" on rolls for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "inventory_logs_store_access" on inventory_logs;
create policy "inventory_logs_store_access" on inventory_logs for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "customer_credit_logs_store_access" on customer_credit_logs;
create policy "customer_credit_logs_store_access" on customer_credit_logs for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "suppliers_store_access" on suppliers;
create policy "suppliers_store_access" on suppliers for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "purchase_orders_store_access" on purchase_orders;
create policy "purchase_orders_store_access" on purchase_orders for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "purchase_order_items_store_access" on purchase_order_items;
create policy "purchase_order_items_store_access" on purchase_order_items for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "audit_logs_store_access" on audit_logs;
create policy "audit_logs_store_access" on audit_logs for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
