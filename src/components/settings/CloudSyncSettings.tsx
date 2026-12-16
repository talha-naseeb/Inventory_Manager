import React, { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import { Cloud, CheckCircle, AlertTriangle, RefreshCw, Eye, EyeOff, Zap, Database, ChevronDown, ChevronUp, LogIn, UserPlus, LogOut } from "lucide-react";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/Card";
import { cn } from "../../lib/utils";
import { useThemeStore } from "../../store/useThemeStore";

const SUPABASE_SQL = `-- Inventory Manager POS Supabase setup
-- Use only a publishable/anon key in the desktop app. Service-role keys must never be used.
-- Multi-store pilot model: users sign in with Supabase Auth, then RLS checks public.store_members.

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
  store_id text default 'default',
  name text not null,
  description text,
  logo text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists products (
  id text primary key,
  store_id text default 'default',
  name text not null,
  description text,
  sku text,
  brand_id text,
  price real default 0,
  wholesale_price real default 0,
  cost_price real default 0,
  image text,
  stock real default 0,
  unit text default 'item',
  meters_per_unit real default 1.0,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists product_variants (
  id text primary key,
  store_id text default 'default',
  product_id text not null,
  size text,
  color text,
  sku text,
  price real not null default 0,
  wholesale_price real not null default 0,
  cost_price real not null default 0,
  stock real not null default 0,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists customers (
  id text primary key,
  store_id text default 'default',
  name text not null,
  phone text,
  email text,
  address text,
  store_credit_balance real default 0,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists orders (
  id text primary key,
  store_id text default 'default',
  customer_id text,
  customer_name text,
  subtotal real default 0,
  discount real default 0,
  tax real default 0,
  total real default 0,
  payment_method text,
  store_credit_used real default 0,
  status text default 'completed',
  staff_id text,
  original_order_id text,
  returned_items_json text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists order_items (
  id text primary key,
  store_id text default 'default',
  order_id text,
  product_id text,
  name text not null,
  price real not null,
  quantity real not null,
  total real not null,
  price_type text default 'retail',
  unit text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists returns (
  id text primary key,
  store_id text default 'default',
  order_id text not null,
  replacement_order_id text,
  return_value real default 0,
  items_json text,
  status text default 'completed',
  balance_outcome text default 'none',
  amount_due real default 0,
  remaining_balance real default 0,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists rolls (
  id text primary key,
  store_id text default 'default',
  product_id text not null,
  roll_number text,
  initial_length real default 0,
  current_length real default 0,
  unit text default 'meter',
  status text default 'active',
  version integer not null default 1,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists inventory_logs (
  id text primary key,
  store_id text default 'default',
  product_id text not null,
  action_type text not null,
  quantity real not null,
  previous_stock real,
  current_stock real,
  reason text,
  staff_id text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists customer_credit_logs (
  id text primary key,
  store_id text default 'default',
  customer_id text not null,
  source_type text not null,
  source_id text,
  order_id text,
  amount real not null,
  balance_after real not null,
  note text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists order_payments (
  id text primary key,
  store_id text default 'default',
  order_id text not null,
  method text not null,
  amount real default 0,
  reference text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists shifts (
  id text primary key,
  store_id text default 'default',
  staff_id text,
  opened_at timestamptz default now(),
  closed_at timestamptz,
  opening_cash real default 0,
  expected_cash real default 0,
  counted_cash real,
  variance real default 0,
  status text default 'open',
  notes text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists cash_drawer_events (
  id text primary key,
  store_id text default 'default',
  shift_id text not null,
  staff_id text,
  type text not null,
  amount real default 0,
  reason text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists suppliers (
  id text primary key,
  store_id text default 'default',
  name text not null,
  contact_person text,
  phone text,
  email text,
  address text,
  notes text,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists purchase_orders (
  id text primary key,
  store_id text default 'default',
  supplier_id text,
  order_number text,
  reference_number text,
  status text default 'draft',
  total_amount real default 0,
  notes text,
  ordered_at timestamptz,
  received_at timestamptz,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists purchase_order_items (
  id text primary key,
  store_id text default 'default',
  purchase_order_id text not null,
  product_id text,
  name text,
  product_name text,
  sku text,
  quantity real default 0,
  cost_price real default 0,
  unit_cost real default 0,
  total_cost real default 0,
  received_quantity real default 0,
  version integer not null default 1,
  created_at timestamptz default now()
);

create table if not exists audit_logs (
  id text primary key,
  store_id text default 'default',
  staff_id text,
  action text not null,
  entity_type text,
  entity_id text,
  details_json text,
  version integer not null default 1,
  created_at timestamptz default now()
);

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

revoke all on function public.user_has_store_access(text) from public, anon;
grant execute on function public.user_has_store_access(text) to authenticated;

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

  insert into public.stores (id, name, status) values (v_store_id, v_store_name, 'active');
  insert into public.store_members (store_id, user_id, role) values (v_store_id, v_uid, 'owner');
  return query select v_store_id, v_store_name, 'owner'::text;
end;
$$;

revoke all on function public.bootstrap_tenant_store(text) from public, anon;
grant execute on function public.bootstrap_tenant_store(text) to authenticated;

alter table stores enable row level security;
alter table store_members enable row level security;
alter table products enable row level security;
alter table product_variants enable row level security;
alter table brands enable row level security;
alter table customers enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table order_payments enable row level security;
alter table returns enable row level security;
alter table rolls enable row level security;
alter table shifts enable row level security;
alter table cash_drawer_events enable row level security;
alter table inventory_logs enable row level security;
alter table customer_credit_logs enable row level security;
alter table suppliers enable row level security;
alter table purchase_orders enable row level security;
alter table purchase_order_items enable row level security;
alter table audit_logs enable row level security;

create index if not exists store_members_user_id_idx on store_members (user_id);
create index if not exists store_members_store_id_idx on store_members (store_id);
create index if not exists products_store_id_idx on products (store_id);
create index if not exists product_variants_store_id_idx on product_variants (store_id);
create index if not exists brands_store_id_idx on brands (store_id);
create index if not exists customers_store_id_idx on customers (store_id);
create index if not exists orders_store_id_idx on orders (store_id);
create index if not exists order_items_store_id_idx on order_items (store_id);
create index if not exists order_payments_store_id_idx on order_payments (store_id);
create index if not exists returns_store_id_idx on returns (store_id);
create index if not exists rolls_store_id_idx on rolls (store_id);
create index if not exists shifts_store_id_idx on shifts (store_id);
create index if not exists cash_drawer_events_store_id_idx on cash_drawer_events (store_id);
create index if not exists inventory_logs_store_id_idx on inventory_logs (store_id);
create index if not exists customer_credit_logs_store_id_idx on customer_credit_logs (store_id);
create index if not exists suppliers_store_id_idx on suppliers (store_id);
create index if not exists purchase_orders_store_id_idx on purchase_orders (store_id);
create index if not exists purchase_order_items_store_id_idx on purchase_order_items (store_id);
create index if not exists audit_logs_store_id_idx on audit_logs (store_id);

drop policy if exists "stores_member_select" on stores;
create policy "stores_member_select" on stores for select to authenticated using (public.user_has_store_access(id));
drop policy if exists "store_members_self_select" on store_members;
create policy "store_members_self_select" on store_members for select to authenticated using (user_id = auth.uid());

drop policy if exists "products_store_access" on products;
create policy "products_store_access" on products for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "product_variants_store_access" on product_variants;
create policy "product_variants_store_access" on product_variants for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "brands_store_access" on brands;
create policy "brands_store_access" on brands for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "customers_store_access" on customers;
create policy "customers_store_access" on customers for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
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
drop policy if exists "shifts_store_access" on shifts;
create policy "shifts_store_access" on shifts for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
drop policy if exists "cash_drawer_events_store_access" on cash_drawer_events;
create policy "cash_drawer_events_store_access" on cash_drawer_events for all to authenticated using (public.user_has_store_access(store_id)) with check (public.user_has_store_access(store_id));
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

-- After creating Auth users, insert one row per pilot store and member:
-- insert into stores (id, name) values ('store-a', 'Downtown Branch');
-- insert into store_members (store_id, user_id, role) values ('store-a', '<auth-user-uuid>', 'owner');`;

export const CloudSyncSettings: React.FC = () => {
  const { businessDetails } = useThemeStore();
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signin");
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [supabaseKey, setSupabaseKey] = useState("");
  const [cloudEmail, setCloudEmail] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signUpStoreName, setSignUpStoreName] = useState(businessDetails.name || "");
  const [activationStoreId, setActivationStoreId] = useState("");
  const [storeName, setStoreName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [usingDefaultServer, setUsingDefaultServer] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isConfigured, setIsConfigured] = useState(false);
  const [isActivated, setIsActivated] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    try {
      if (window.electronAPI?.sync?.getSettings) {
        const settings = await window.electronAPI.sync.getSettings();
        setSupabaseUrl(settings.url || "");
        setUsingDefaultServer(settings.usingDefaultServer ?? true);
        setIsConfigured(settings.isConfigured || false);
        setIsActivated(settings.isActivated || false);
        setIsAuthenticated(settings.isAuthenticated || false);
        setActivationStoreId(settings.storeId || "");
        setStoreName(settings.storeName || "");
        setUserEmail(settings.userEmail || "");
        setPendingCount(settings.pendingCount || 0);
      }
    } catch (err) {
      console.error("Failed to load sync settings:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const showMsg = (type: "success" | "error" | "info", text: string, duration = 5000) => {
    setMsg({ type, text });
    if (duration > 0) setTimeout(() => setMsg(null), duration);
  };

  const handleSave = async () => {
    if (!supabaseUrl.trim()) return showMsg("error", "Supabase URL is required.");
    if (!isConfigured && !supabaseKey.trim()) return showMsg("error", "Supabase publishable/anon key is required.");
    if (!supabaseUrl.startsWith("https://")) return showMsg("error", "URL must start with https://");

    setSaving(true);
    setMsg(null);
    try {
      const result = await window.electronAPI.sync.saveSettings({
        url: supabaseUrl.trim(),
        key: supabaseKey.trim(),
      });
      if (result?.success) {
        setIsConfigured(true);
        setSupabaseKey("");
        await loadSettings();
        showMsg("success", "Custom Supabase server saved.");
      } else {
        showMsg("error", result?.error || "Failed to save settings.");
      }
    } catch (err: any) {
      showMsg("error", err.message || "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleSignIn = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!cloudEmail.trim()) return showMsg("error", "Email is required.");
    if (!cloudPassword) return showMsg("error", "Password is required.");

    setActivating(true);
    setMsg(null);
    try {
      const result = await window.electronAPI.cloud.signIn({
        ...(supabaseUrl.trim() ? { url: supabaseUrl.trim() } : {}),
        ...(supabaseKey.trim() ? { key: supabaseKey.trim() } : {}),
        email: cloudEmail.trim(),
        password: cloudPassword,
        ...(activationStoreId.trim() ? { storeId: activationStoreId.trim() } : {}),
        ...(signUpStoreName.trim() ? { storeName: signUpStoreName.trim() } : {}),
      });
      if (result?.success) {
        setCloudPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
        setIsActivated(true);
        setIsAuthenticated(true);
        setActivationStoreId(result.storeId || activationStoreId.trim());
        setStoreName(result.storeName || "");
        setUserEmail(result.userEmail || cloudEmail.trim());
        setIsConfigured(true);
        setSupabaseKey("");
        await loadSettings();
        const migratedCount = result.migration?.migrated ? result.migration.totalAdopted : 0;
        const migrationNote = migratedCount > 0 ? ` — migrated ${migratedCount} offline records for cloud sync` : "";
        showMsg("success", `Cloud sync enabled for ${result.storeName || result.storeId || "your store"}${migrationNote}.`);
      } else {
        const rawErr = result?.error || "";
        const friendlyErr = /invalid login credentials/i.test(rawErr)
          ? "Invalid email or password. If you haven't created a cloud account yet, switch to Sign Up first."
          : rawErr || "Cloud sign-in failed.";
        showMsg("error", friendlyErr, 7000);
      }
    } catch (err: any) {
      showMsg("error", err.message || "Cloud sign-in failed.");
    } finally {
      setActivating(false);
    }
  };

  const handleSignUp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!cloudEmail.trim()) return showMsg("error", "Email is required.");
    if (cloudPassword.length < 6) return showMsg("error", "Password must be at least 6 characters.");
    if (cloudPassword !== confirmPassword) return showMsg("error", "Passwords do not match.");

    setActivating(true);
    setMsg(null);
    try {
      const result = await window.electronAPI.cloud.signUp({
        ...(supabaseUrl.trim() ? { url: supabaseUrl.trim() } : {}),
        ...(supabaseKey.trim() ? { key: supabaseKey.trim() } : {}),
        email: cloudEmail.trim(),
        password: cloudPassword,
        storeName: signUpStoreName.trim() || businessDetails.name || "My Store",
      });
      if (result?.success) {
        setCloudPassword("");
        setConfirmPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
        if (result.requiresEmailConfirmation) {
          setAuthTab("signin");
          showMsg("info", result.message || "Account created! Check your email to confirm, then sign in.", 8000);
        } else {
          setIsActivated(true);
          setIsAuthenticated(true);
          setActivationStoreId(result.storeId || "");
          setStoreName(result.storeName || "");
          setUserEmail(result.userEmail || cloudEmail.trim());
          setIsConfigured(true);
          setSupabaseKey("");
          await loadSettings();
          const migratedCount = result.migration?.migrated ? result.migration.totalAdopted : 0;
          const migrationNote = migratedCount > 0 ? ` — migrated ${migratedCount} offline records for cloud sync` : "";
          showMsg("success", `Account created & cloud sync enabled for ${result.storeName || "your store"}${migrationNote}.`);
        }
      } else {
        showMsg("error", result?.error || "Could not create cloud account.");
      }
    } catch (err: any) {
      showMsg("error", err.message || "Could not create cloud account.");
    } finally {
      setActivating(false);
    }
  };

  const handleSignOut = async () => {
    setActivating(true);
    setMsg(null);
    try {
      const result = await window.electronAPI.cloud.signOut();
      if (result?.success) {
        setIsAuthenticated(false);
        setUserEmail("");
        await loadSettings();
        showMsg("success", "Signed out of cloud sync. Local POS continues working offline.");
      } else {
        showMsg("error", result?.error || "Cloud sign-out failed.");
      }
    } catch (err: any) {
      showMsg("error", err.message || "Cloud sign-out failed.");
    } finally {
      setActivating(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setMsg(null);
    try {
      const result = await window.electronAPI.sync.testConnection();
      if (result?.success) {
        showMsg("success", "Connection successful! Cloud sync is healthy.");
      } else {
        showMsg("error", `Connection failed: ${result?.error || "Unknown error"}`);
      }
    } catch (err: any) {
      showMsg("error", err.message || "Test failed.");
    } finally {
      setTesting(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setMsg(null);
    try {
      await window.electronAPI.sync.trigger();
      setTimeout(async () => {
        const settings = await window.electronAPI.sync.getSettings();
        setPendingCount(settings.pendingCount || 0);
        showMsg("success", "Sync triggered. Pending queue refreshed.");
        setSyncing(false);
      }, 2000);
    } catch (err: any) {
      showMsg("error", err.message || "Sync failed.");
      setSyncing(false);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-40">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Status Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className={cn("p-2 rounded-xl", isAuthenticated && isActivated ? "bg-emerald-50 dark:bg-emerald-500/10" : "bg-slate-100 dark:bg-slate-800")}>
              <Cloud size={20} className={isAuthenticated && isActivated ? "text-emerald-600" : "text-slate-400"} />
            </div>
            <div className="flex-1">
              <CardTitle>Cloud Sync</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAuthenticated && isActivated
                  ? "Connected — your sales, inventory, and customers sync automatically"
                  : "Sign in or create an account to back up and sync your shop across devices"}
              </p>
            </div>
            <span className={cn("inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold", isActivated && isAuthenticated ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300")}>
              {isActivated && isAuthenticated ? <><CheckCircle size={12} /> Connected</> : "Offline Only"}
            </span>
          </div>
        </CardHeader>
        {isAuthenticated && isActivated && (
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                <p className="text-xs text-slate-500 font-medium">Pending Sync Items</p>
                <p className={cn("text-2xl font-black mt-1", pendingCount > 0 ? "text-amber-600" : "text-emerald-600")}>
                  {pendingCount}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">{pendingCount === 0 ? "All synced" : "waiting to sync"}</p>
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl flex flex-col justify-between">
                <p className="text-xs text-slate-500 font-medium">Synced Store</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 truncate">
                    {storeName || activationStoreId}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1 truncate">
                  {userEmail} {activationStoreId ? `· ${activationStoreId}` : ""}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              <Button variant="outline" size="sm" className="gap-2" onClick={handleTest} disabled={testing}>
                {testing ? <RefreshCw size={14} className="animate-spin" /> : <Zap size={14} />}
                Test Connection
              </Button>
              <Button size="sm" className="gap-2" onClick={handleSync} disabled={syncing}>
                {syncing ? <RefreshCw size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Sync Now
              </Button>
              <Button variant="outline" size="sm" className="gap-2 ml-auto text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" onClick={handleSignOut} disabled={activating}>
                <LogOut size={14} />
                Sign Out Cloud
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      {msg && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className={cn(
            "flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium",
            msg.type === "success" && "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30",
            msg.type === "error" && "bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30",
            msg.type === "info" && "bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-500/30",
          )}
        >
          {msg.type === "success" ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
          {msg.text}
        </motion.div>
      )}

      {/* Primary Login / Sign Up Card */}
      {!isAuthenticated && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle>{authTab === "signin" ? "Sign In to Cloud Sync" : "Create Cloud Account"}</CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  {authTab === "signin"
                    ? "Enter your email and password — your store activates automatically."
                    : "Sign up once to create your private cloud store and start syncing."}
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
                <button
                  type="button"
                  onClick={() => { setAuthTab("signin"); setShowPassword(false); setShowConfirmPassword(false); setMsg(null); }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer",
                    authTab === "signin"
                      ? "bg-white dark:bg-dark-surface text-primary shadow-sm"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200",
                  )}
                >
                  <LogIn size={13} /> Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthTab("signup"); setShowPassword(false); setShowConfirmPassword(false); setMsg(null); }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer",
                    authTab === "signup"
                      ? "bg-white dark:bg-dark-surface text-primary shadow-sm"
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200",
                  )}
                >
                  <UserPlus size={13} /> Sign Up
                </button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {authTab === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Email</label>
                  <Input
                    type="email"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                    placeholder="owner@example.com"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Password</label>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={cloudPassword}
                      onChange={(e) => setCloudPassword(e.target.value)}
                      placeholder="Your cloud password"
                      className="pr-10"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <Button type="submit" disabled={activating} className="w-full">
                  {activating ? <><RefreshCw size={16} className="animate-spin mr-2" /> Signing In...</> : "Sign In & Activate Store"}
                </Button>
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  Don&apos;t have a cloud account yet?{" "}
                  <button
                    type="button"
                    onClick={() => { setAuthTab("signup"); setShowPassword(false); setShowConfirmPassword(false); setMsg(null); }}
                    className="font-bold text-primary hover:underline cursor-pointer"
                  >
                    Create one
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Store Name</label>
                  <Input
                    type="text"
                    value={signUpStoreName}
                    onChange={(e) => setSignUpStoreName(e.target.value)}
                    placeholder="e.g. Downtown Boutique"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Email</label>
                  <Input
                    type="email"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                    placeholder="owner@example.com"
                    required
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Password</label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={cloudPassword}
                        onChange={(e) => setCloudPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Confirm Password</label>
                    <div className="relative">
                      <Input
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>
                <Button type="submit" disabled={activating} className="w-full">
                  {activating ? <><RefreshCw size={16} className="animate-spin mr-2" /> Creating Account...</> : "Create Account & Enable Sync"}
                </Button>
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  Already have a cloud account?{" "}
                  <button
                    type="button"
                    onClick={() => { setAuthTab("signin"); setShowPassword(false); setShowConfirmPassword(false); setMsg(null); }}
                    className="font-bold text-primary hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {/* Advanced: Custom Server & Self-Hosting */}
      <Card>
        <CardHeader className="py-4">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <div>
              <CardTitle className="text-base">Advanced: Custom Supabase Server &amp; Self-Hosting</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                {usingDefaultServer ? "Using built-in InventoriMan cloud server" : `Custom server: ${supabaseUrl}`}
              </p>
            </div>
            {showAdvanced ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
          </button>
        </CardHeader>
        {showAdvanced && (
          <CardContent className="space-y-5 pt-2 border-t border-slate-100 dark:border-dark-border">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Optional Store ID Override</label>
                <Input
                  value={activationStoreId}
                  onChange={(e) => setActivationStoreId(e.target.value)}
                  placeholder="Auto-resolved from your account (leave blank unless joining a specific branch)"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">Supabase Project URL</label>
                <Input
                  value={supabaseUrl}
                  onChange={(e) => setSupabaseUrl(e.target.value)}
                  placeholder="https://xxxxxxxxxxxx.supabase.co"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isConfigured ? "New publishable/anon key (leave blank to keep current)" : "Supabase publishable/anon key"}
                </label>
                <div className="relative">
                  <Input
                    type={showKey ? "text" : "password"}
                    value={supabaseKey}
                    onChange={(e) => setSupabaseKey(e.target.value)}
                    placeholder={isConfigured ? "Enter new key to update" : "sb_publishable_..."}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 px-1">Use a scoped publishable/anon key with Row Level Security policies. Service-role keys must never be used in this desktop app.</p>
              </div>
              <Button onClick={handleSave} disabled={saving} variant="outline" className="w-full">
                {saving ? <><RefreshCw size={16} className="animate-spin mr-2" /> Saving...</> : "Save Custom Server Settings"}
              </Button>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-dark-border space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Database size={18} className="text-blue-600" />
                  <div>
                    <p className="text-sm font-bold">Self-Hosted Supabase Table Setup</p>
                    <p className="text-xs text-slate-500">Only needed if you point the app to your own Supabase project</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => setShowSql(!showSql)}>
                  {showSql ? "Hide SQL" : "Show SQL"}
                </Button>
              </div>
              {showSql && (
                <div className="relative">
                  <pre className="bg-slate-900 text-emerald-400 text-xs p-4 rounded-xl overflow-auto max-h-60 font-mono leading-relaxed">
                    {SUPABASE_SQL}
                  </pre>
                  <div className="absolute top-3 right-3 flex gap-2">
                    <Button size="sm" variant="outline" className="bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700" onClick={handleCopySql}>
                      {copiedSql ? "Copied!" : "Copy SQL"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        )}
      </Card>

      {/* How it works */}
      <Card>
        <CardHeader>
          <CardTitle>How Sync Works</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {[
              { icon: "1", title: "Offline-first", desc: "All operations save to local SQLite first — the app works 100% without internet." },
              { icon: "2", title: "One-step sign in", desc: "Sign up or log in with your email and password — your cloud store isolates automatically via RLS." },
              { icon: "3", title: "Auto-sync", desc: "Every 30 seconds, pending items are pushed to Supabase and changes pull via realtime." },
              { icon: "4", title: "Retry logic", desc: "Failed items are retried up to 10 times before being marked as permanently failed." },
            ].map((item) => (
              <div key={item.icon} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  {item.icon}
                </span>
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">{item.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
