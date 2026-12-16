-- Self-service tenant onboarding & legacy permissive-policy cleanup
-- Drops legacy open dev policies and allows any signed-in Supabase Auth user
-- to provision/resolve their own store via security-definer RPCs.

drop policy if exists "dev anon sync access brands" on brands;
drop policy if exists "dev authenticated sync access brands" on brands;
drop policy if exists "dev anon sync access customer_credit_logs" on customer_credit_logs;
drop policy if exists "dev authenticated sync access customer_credit_logs" on customer_credit_logs;
drop policy if exists "dev anon sync access customers" on customers;
drop policy if exists "dev authenticated sync access customers" on customers;
drop policy if exists "dev anon sync access inventory_logs" on inventory_logs;
drop policy if exists "dev authenticated sync access inventory_logs" on inventory_logs;
drop policy if exists "dev anon sync access order_items" on order_items;
drop policy if exists "dev authenticated sync access order_items" on order_items;
drop policy if exists "dev anon sync access orders" on orders;
drop policy if exists "dev authenticated sync access orders" on orders;
drop policy if exists "dev anon sync access products" on products;
drop policy if exists "dev authenticated sync access products" on products;
drop policy if exists "dev anon sync access returns" on returns;
drop policy if exists "dev authenticated sync access returns" on returns;
drop policy if exists "dev anon sync access rolls" on rolls;
drop policy if exists "dev authenticated sync access rolls" on rolls;

create or replace function public.bootstrap_tenant_store(p_store_name text default null)
returns table (store_id text, store_name text, role text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_store_id text;
  v_store_name text;
  v_role text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select sm.store_id, s.name, sm.role
    into v_store_id, v_store_name, v_role
  from public.store_members sm
  join public.stores s on s.id = sm.store_id
  where sm.user_id = v_uid
  order by sm.created_at asc
  limit 1;

  if v_store_id is not null then
    return query select v_store_id, v_store_name, v_role;
    return;
  end if;

  v_store_id := 'store-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  v_store_name := coalesce(nullif(trim(p_store_name), ''), 'My Store');

  insert into public.stores (id, name, status)
  values (v_store_id, v_store_name, 'active');

  insert into public.store_members (store_id, user_id, role)
  values (v_store_id, v_uid, 'owner');

  return query select v_store_id, v_store_name, 'owner'::text;
end;
$$;

revoke all on function public.bootstrap_tenant_store(text) from public, anon;
grant execute on function public.bootstrap_tenant_store(text) to authenticated;

create or replace function public.list_my_stores()
returns table (store_id text, store_name text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select sm.store_id, s.name as store_name, sm.role
  from public.store_members sm
  join public.stores s on s.id = sm.store_id
  where sm.user_id = auth.uid()
  order by sm.created_at asc;
$$;

revoke all on function public.list_my_stores() from public, anon;
grant execute on function public.list_my_stores() to authenticated;
revoke all on function public.user_has_store_access(text) from public, anon;
grant execute on function public.user_has_store_access(text) to authenticated;
