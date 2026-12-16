-- Align Supabase synced tables with version tracking and desktop sync payload columns.
-- Preserves strict store-scoped RLS and avoids any unauthenticated access.

alter table brands add column if not exists version integer not null default 1;
alter table products add column if not exists version integer not null default 1;
alter table product_variants add column if not exists version integer not null default 1;
alter table customers add column if not exists version integer not null default 1;
alter table shifts add column if not exists version integer not null default 1;
alter table cash_drawer_events add column if not exists version integer not null default 1;
alter table orders add column if not exists version integer not null default 1;
alter table order_items add column if not exists version integer not null default 1;
alter table order_payments add column if not exists version integer not null default 1;
alter table returns add column if not exists version integer not null default 1;
alter table rolls add column if not exists version integer not null default 1;
alter table inventory_logs add column if not exists version integer not null default 1;
alter table customer_credit_logs add column if not exists version integer not null default 1;
alter table suppliers add column if not exists version integer not null default 1;
alter table purchase_orders add column if not exists version integer not null default 1;
alter table purchase_order_items add column if not exists version integer not null default 1;
alter table audit_logs add column if not exists version integer not null default 1;

alter table suppliers add column if not exists contact_person text;
alter table purchase_orders add column if not exists reference_number text;
alter table purchase_order_items add column if not exists name text;
alter table purchase_order_items add column if not exists sku text;
alter table purchase_order_items add column if not exists cost_price real default 0;
