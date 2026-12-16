# inventoriMan Master Plan

> **Living document.** This is the working copy of the product roadmap. Update it as phases complete.
> The desktop POS already exists and works: Electron, offline-first on better-sqlite3, Supabase sync per store,
> PIN roles, encrypted backups. This plan turns it into a product sellable to any kind of business.
>
> Version 1.1 — 16 December 2026. Status: Phase 0 (Capability Engine & Business Mode Picker) implemented & verified; Phase 1 (First three modes & mode-aware navigation) in progress.

## One-line summary

Build a **capability engine** first, then the **business modes** on top of it, then a **license system**
that gates those modes per buyer, then **CRM and ERP** modules, then hardening — and last, the **mobile
owner app** reading the same synced data. A clothing shop gets only clothing, a restaurant gets only the
restaurant engine, the license key controls what each buyer paid for, and the owner watches the shop
from their phone. The mobile app ships as test builds only — never published to the App Store or Play Store.

---

## 1. Executive summary

### Where you are today

The POS is a working offline-first desktop application: sales, inventory, customers, purchase orders,
receipts, roles by PIN, encrypted backup and restore. It already carries light business-mode support —
eight labels (textile, grocery, icecream, electronics, pharmacy, bakery, restaurant, general). Sync runs
over Supabase with a `store_id` on records, which is the seed of multi-tenancy.

### What was asked for

- A Settings option where the business type is selected and the whole app reflects that choice.
- A way to sell the system so a buyer only ever sees the module they paid for, while still running
  their own admin panel and their own staff.
- A mobile app so the license owner can check sales, purchases and history when away from the shop.

### The single most important idea

The app never branches on the **mode name**. It branches on **capabilities** — about twenty boolean
flags such as `variants`, `tables`, `expiry_tracking`. A mode is just a named bundle of flags. Code asks
`hasCapability('tables')`, never `if mode === 'restaurant'`. That one decision lets twelve modes,
custom hybrid modes, and license plans all share one codebase.

### Twelve modes, not eight

The eight existing labels map into twelve market modes: Fashion & Apparel; Textile & Fabric;
Grocery & Supermarket; Restaurant & Café; Bakery & Sweets (icecream folds in here); Pharmacy;
Electronics & Mobile; Jewelry; Salon, Spa & Services; Hardware & Building Material; Books, Stationery
& Gifts; and General Store as the catch-all.

---

## 2. Vision, principles and product architecture

### Vision

One codebase that becomes the business it is configured for. Today inventoriMan is a strong offline POS
for one shop. The target is a platform: the same install serves a clothing boutique, a restaurant and a
pharmacy, each seeing only its own engine, each buyer locked to what they paid for, and each owner
watching the till from their phone.

### Principles

1. **Capability-driven, not name-driven.** The capability set is the union of the selected mode and two
   hard caps: the license entitlements and the acting user's role. A feature shows only when all three
   allow it.
2. **Separation of concerns.** Registry is pure data; license service only verifies; edge function only
   signs; audit log only records.
3. **Tenant isolation throughout.** Every record carries `store_id`; RLS enforces it; mobile reads only
   its own store.
4. **Bounded rollout.** Start with three modes — clothing, grocery, restaurant — the biggest markets,
   exercising variants, expiry and tables. The other nine modes arrive later as pure data plus small
   feature modules, not rewrites.

### Commercial model

You are the vendor. You sell **plans**, not software. A plan is a list of entitlements: which modes, how
many terminals, how many staff seats, whether cloud sync and the mobile app are included, and when it
expires. The buyer is the tenant owner: full admin of their own business, staff and data. Their staff are
PIN users on terminals, invisible to you.

| Plan       | Modes        | Terminals | Staff     | Included                                     |
|------------|--------------|-----------|-----------|----------------------------------------------|
| Starter    | 1 (choice)   | 1         | 3         | Desktop POS, offline                         |
| Business   | 3            | 3         | 10        | + Cloud sync, mobile owner app               |
| Enterprise | All 12       | Unlimited | Unlimited | + Multi-branch, ERP modules, priority support |

The mobile app is deliberately a Business-plan-and-up feature: it is the upgrade hook.

### Architecture

- **Desktop (exists).** Electron, SQLite via better-sqlite3, offline-first; the local database is the
  source of truth on the terminal.
- **License service (new, small).** Issues and signs keys. Recommended: Supabase Edge Functions on the
existing project, signing key held only there. The app verifies locally with a bundled public key — no
internet needed to open the shop.
- **Sync (exists, to harden).** Delta-merge with `updated_at` and version per record, field-level
last-write-wins, dead-letter queue for conflicts.
- **Mobile (new, last).** React Native with Expo; read-only per tenant. Remote actions follow the sync upgrade.

---

## 3. The twelve business modes and capability flags

Each mode is a bundle of capability flags defined once in a registry file. Selecting a mode in Settings
applies the bundle; the POS, the product form and the navigation all re-shape themselves from the same
flags. An admin can also pick **Custom** and toggle flags individually, because real shops are hybrids
(a bakery that also does dine-in).

| Mode                        | Capability flags                                          | What changes in the app                                  |
|-----------------------------|-----------------------------------------------------------|----------------------------------------------------------|
| Fashion & Apparel           | `variants`, `barcode_labels`, `season_collections`        | Size×color matrix, variant picker at till, label printing |
| Textile & Fabric            | `fabric_measurement`, `season_collections`                 | Meters/yards, roll tracking, suit-length pricing          |
| Grocery & Supermarket       | `expiry_tracking`, `weight_pricing`, `batch_tracking`     | Mandatory expiry, scale pricing, batch stock              |
| Restaurant & Café           | `tables`, `kitchen_display`, `modifiers`, `split_bills`, `qr_ordering` | Table map, kitchen display, modifiers           |
| Bakery & Sweets             | `expiry_tracking`, `weight_pricing`, `recipes_bom`         | Weight+piece selling, short expiry, combos                |
| Pharmacy                    | `expiry_tracking`, `batch_tracking`, `prescription_records`| Batch numbers, expiry register, prescription ref          |
| Electronics & Mobile        | `serial_tracking`, `warranty_tracking`                    | Serial/IMEI capture at sale, warranty dates               |
| Jewelry                     | `gold_rate_pricing`, `weight_pricing`, `making_charges`   | Live rate entry, weight×karat pricing, making charges     |
| Salon, Spa & Services       | `appointments`, `staff_commission`, `service_packages`    | Appointment book, package balances, commissions           |
| Hardware & Building Mat.    | `bulk_units`, `quotations`                                 | Bulk unit pricing, quotation builder                     |
| Books, Stationery & Gifts   | `barcode_labels`                                          | Simple retail with bundles and labels                    |
| General Store               | (base retail set)                                         | Catch-all: standard POS, no specialization                |

**The ~20 flags:** `variants`, `fabric_measurement`, `expiry_tracking`, `batch_tracking`,
`weight_pricing`, `serial_tracking`, `warranty_tracking`, `prescription_records`, `gold_rate_pricing`,
`making_charges`, `tables`, `kitchen_display`, `modifiers`, `split_bills`, `qr_ordering`, `appointments`,
`staff_commission`, `service_packages`, `bulk_units`, `quotations`, `recipes_bom`, `barcode_labels`,
`season_collections`. The registry file is the single source of truth.

---

## 4. Mode selection, role-based access and the Settings page

### The Business Mode setting

Settings gains a **Business Mode** section: a visual card picker showing all twelve modes with icon,
name and one-line description. Selecting a card saves immediately and shows what it unlocks
("Enables: Variants, Barcode labels"). Only Owner or Admin may change the mode. Modes outside the
license show a lock icon and "Upgrade to unlock" — they cannot be selected.

### The three-layer access model

| Layer      | Who                        | What they control                                                        |
|------------|----------------------------|--------------------------------------------------------------------------|
| 1. Vendor  | You                        | Plans, license issuance, renewal, revocation. Never sees buyer data.     |
| 2. Tenant  | Shop owner (buyer)         | Settings, mode (within license), staff, reports, backups. Cannot change plan or unlock modes. |
| 3. Staff   | Manager, salesperson, cashier | PIN logins created by the buyer. Permissions per role, enforced on every screen. |

### Role and permission matrix

| Role     | POS | Refunds | Inventory adjust | Reports         | Settings          | Staff mgmt              |
|----------|-----|---------|------------------|-----------------|-------------------|-------------------------|
| Owner    | Yes | Yes     | Yes              | Yes             | Yes               | Yes                     |
| Admin    | Yes | Yes     | Yes              | Yes             | Yes (no license)  | Yes (cannot remove owner) |
| Manager  | Yes | Yes     | Yes              | Yes             | No                | No                      |
| Cashier  | Yes | No      | No               | Own sales only  | No                | No                      |

This extends the existing `hasPermission` checks into a capability-by-role matrix. A capability only
appears when the license allows it **and** the role allows it.

---

## 5. Licensing and commercial model

### How a license works

When someone buys, you issue a license key: a signed payload such as
`{ plan: "starter", modes: ["clothing"], maxTerminals: 1, maxStaff: 3, storeId: "shop-123", expiresAt: "2027-10-05" }`.
Signed with your private key (Ed25519) — it cannot be forged or edited. The buyer pastes the key once;
the app verifies the signature locally against a bundled public key and unlocks exactly what the key says.
No internet needed to verify.

### Lifecycle

- **Issue:** you create the key in the license service; it binds to the buyer's store.
- **Activate:** each terminal registers its device fingerprint on first activation. Extra terminals beyond
  the plan are refused at activation.
- **Verify offline:** the signed key is cached locally and trusted until expiry, with a **14-day grace
  period** past expiry showing renewal warnings. Past grace, the app drops to **owner-only mode** — it
  never hard-locks mid-sale.
- **Renew / upgrade:** buyer pays, you issue a key with a new expiry; the app swaps it in.
- **Revoke / transfer:** a revoked key stops working at next verification; a transfer issues a fresh key
  for the new owner and revokes the old one.

### Anti-piracy, honestly

Signature verification stops casual copying; device fingerprinting stops one key running a chain of shops;
clock-rollback detection (highest-seen timestamp) stops expiry games. None of this stops a determined
reverse-engineer — the real protection is that a pirated copy gets no sync, no mobile app and no support.

> **Open decision D1 — license backend:** Supabase Edge Functions on the existing project (recommended:
> less to build, signing key never leaves one place) vs a small standalone Node service (more control,
> more to maintain). Gates Phase 2.

---

## 6. Security and data hardening checklist

Licensing only works if the numbers underneath are trustworthy. Items marked **BLOCKER** must land before
the relevant feature ships.

| Item                              | Status        | Notes                                                                 |
|-----------------------------------|---------------|-----------------------------------------------------------------------|
| Integer minor-unit money math     | BLOCKER       | Amounts as integers in paisa/cents; string output at the edge only.   |
| VAT / sales-tax handling          | BLOCKER       | Single documented rate per tenant; inclusive/exclusive flag.          |
| Rounding and split-bill behavior  | BLOCKER       | Round at line level; split bills must sum exactly to the total.       |
| Negative-stock guard              | BLOCKER       | Check before decrement; oversell blocked or manager override + audit. |
| Backup and restore validation     | BLOCKER       | Encrypted backup exists; add restore dry-run before licensed release. |
| PIN lockout persistence           | Next          | Lockout must survive app restart (today it is in-memory).             |
| Audit log                         | Next          | Voids, refunds, price overrides, mode/license changes — who/when/terminal. |
| Multi-admin PIN policy            | Next          | Owner PIN separate from staff PINs; no shared admin PIN.              |
| Overflow and input limits         | Next          | Quantities, discounts, string lengths validated at the service layer. |
| Dead-letter queue for sync        | Phase 3 gate  | Conflicts parked for review instead of silent overwrite.              |

**Caution (unverified):** a note exists suggesting sale data, including item prices, may leak to
unregistered shops through the sync path. Not verified — treat as a prompt for the tenant-isolation
test in §11, not a confirmed defect. Do not ship multi-tenant sync until that test passes.

---

## 7. Phase 0 — Foundation: the capability engine (Weeks 1–2)

**Goal:** the app can describe itself. Flipping flags reshapes the POS, with no license and no new modes yet.

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 0.1 | Capability registry           | One file listing all ~20 flags with name, description and dependencies (e.g. `kitchen_display` requires `tables`). |
| 0.2 | `hasCapability(name)` hook    | Returns license-allowed AND mode-enabled AND role-permitted. Every screen migrates to it. |
| 0.3 | Settings: Business Mode picker| Card picker for 12 modes + Custom; saves to settings store; shows unlocked features.   |
| 0.4 | Conditional POS + product form| Product form shows only fields its flags need; POS switches picker type by flag.       |
| 0.5 | Dev override panel            | Internal-only screen to toggle flags for testing; compiled out of release builds.      |

**Exit criteria:** switching modes in Settings visibly reshapes POS and product form; no screen checks
the mode name directly; existing textile flows unchanged with the textile bundle on.

## Phase 1 — First three modes (Weeks 3–6)

**Goal:** three sellable engines. Clothing exercises variants; grocery exercises expiry and weight;
restaurant exercises tables and modifiers.

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 1.1 | Clothing: variant engine      | Size×color matrix, variant-level stock and price, variant picker at till, barcode labels. |
| 1.2 | Grocery: expiry and weight    | Mandatory expiry on perishables, batch stock, scale/weight pricing, expiry report.     |
| 1.3 | Restaurant: tables + modifiers| Table map, open bills per table, item modifiers, split bills; kitchen display (read-only). |
| 1.4 | Mode-aware navigation         | Menu items appear only when their capability is on.                                    |

**Exit criteria:** three demo shops (one per mode) complete a full day — open, sell, refund, close —
each seeing only its own engine.

---

## 8. Phase 2 — Licensing, plans and tenant isolation (Weeks 7–10)

**Goal:** sellable. A buyer pastes a key and sees only what they paid for — offline.

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 2.1 | License service (gated by D1) | Issue, sign, renew, revoke keys; signing key server-side only.                         |
| 2.2 | Client-side verification      | Public key bundled; signature checked on startup and mode change.                       |
| 2.3 | Plan-gated mode picker        | Out-of-plan modes locked with upgrade prompt; terminal/staff caps enforced.            |
| 2.4 | Expiry and grace              | 14-day grace with warnings; then owner-only mode; never blocks an in-progress sale.    |
| 2.5 | Tenant isolation on sync      | `store_id` on every synced record; Supabase RLS per tenant; isolation test must pass.  |

**Exit criteria:** Starter (clothing-only) cannot reach restaurant features by any path; tampered key
rejected; two tenants' data never cross.

## Phase 3 — Sync upgrade (Weeks 11–13)

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 3.1 | SKUID equivalence rule (D2)   | One-page note: how two terminals agree two records are the same product.               |
| 3.2 | Delta-merge sync              | `updated_at` + version; field-level last-write-wins.                                   |
| 3.3 | Dead-letter queue             | Conflicts parked with a review screen instead of silent overwrite.                     |
| 3.4 | Sync freshness stamp          | "Last synced 2 hours ago" recorded and exposed — the mobile app displays it verbatim. |

**Exit criteria:** two terminals selling offline for a day merge cleanly; a deliberate conflict lands in
the dead-letter queue, not the stock count.

## Phase 4 — CRM and ERP modules (Weeks 14–19)

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 4.1 | CRM core                      | Segments, loyalty points, and **khata** (customer credit balances).                    |
| 4.2 | Purchasing and suppliers      | Suppliers, quotations, purchase orders → goods-received.                               |
| 4.3 | Multi-branch transfer         | Stock transfer between stores of one tenant via `store_id`.                            |
| 4.4 | Lite ledger                   | Expenses, daily cash reconciliation, end-of-day close.                                 |
| 4.5 | HR lite                       | Shifts, attendance, payroll summary, staff commission.                                 |

**Module gating:** every module is gated by capability and plan, like everything else.

---

## 9. Phase 5 — Security hardening gates (Weeks 8, 14, 20 — recurring)

Hardening is not one phase-end task; it gates three moments: before licensing ships (money items),
before sync opens to multi-tenant (isolation), and before mobile (auth). The checklist in §6 is worked
at each gate; nothing passes a gate with a BLOCKER open.

## Phase 6 — Mobile owner app (Weeks 20–26)

**Goal:** the owner watches the shop from the phone. React Native (Expo), one codebase for iOS and
Android. Authentication is the license: the buyer signs in with the account tied to their license key,
and the app shows only their store.

| #   | Task                          | Detail                                                                                 |
|-----|-------------------------------|----------------------------------------------------------------------------------------|
| 6.1 | License sign-in               | Supabase Auth account linked to the license; app refuses unlicensed/expired-past-grace accounts. |
| 6.2 | Read-only dashboard           | Today's sales, transactions, hourly chart, top products, low-stock alerts — from synced Supabase data only. |
| 6.3 | History views                 | Sales and purchase history, inventory snapshot, staff sales view — same numbers as POS reports. |
| 6.4 | Push notifications            | End-of-day summary nightly; big refunds/voids as they happen; low stock; terminal offline. |
| 6.5 | Remote actions (later)        | Approve refund / approve purchase order from the phone. Starts only after Phase 3 sync ships. |

**Honesty rule (shown in the app):** the POS is offline-first, so the phone shows what has synced.
Every screen displays "Last synced HH:MM" from the Phase 3 freshness stamp. The app never implies live
data it does not have.

### Distribution: test builds only, no stores

Per decision: **no App Store, no Play Store publication.** Android ships as a signed APK shared directly
with buyers for sideloaded testing. iOS ships as an internal/ad-hoc build via Expo EAS shared with
registered test devices (Apple limits ad-hoc to 100 devices/year — ample for testing). When a build
proves itself, the same code can go to the stores later with no rewrite — but that decision is deferred,
not assumed.

---

## 10. Roadmap summary

| Phase | Weeks     | Outcome                              | Exit gate                                      |
|-------|-----------|--------------------------------------|------------------------------------------------|
| 0     | 1–2       | Capability engine + mode picker      | Mode switch reshapes app; no name checks       |
| 1     | 3–6       | Clothing, grocery, restaurant        | Three demo shops complete a full day           |
| 2     | 7–10      | Sellable plans, offline keys         | Locked modes unreachable; isolation passes     |
| 3     | 11–13     | Delta-merge, dead-letter queue       | Offline day merges cleanly                     |
| 4     | 14–19     | Khata, suppliers, ledger, HR lite    | Module-gated by capability and plan            |
| 5     | 8, 14, 20 | Hardening sign-off                   | No BLOCKER open at any gate                    |
| 6     | 20–26     | Owner mobile app (test builds)       | Numbers match POS; freshness shown             |

### Risks and mitigations

| Risk                                   | Mitigation                                                        |
|----------------------------------------|-------------------------------------------------------------------|
| Variant explosion slows clothing POS   | Cap variants per product; test with a 500-variant catalog in Phase 1. |
| Offline sync conflicts corrupt stock   | Delta-merge + dead-letter queue (Phase 3) before multi-terminal sales. |
| License bypass by editing local files  | Signature verification only; piracy cost accepted — no sync, no mobile, no support. |
| iOS ad-hoc 100-device cap surprises    | Track registered devices from the first build; store submission stays a documented fallback. |
| Scope creep across 12 modes            | Three modes first; the registry makes later modes data, not projects. |

---

## 11. Task verification protocol

Every task closes the same way. **A task is not done when the code is written; it is done when all four
checks pass and the Acceptance Log (Appendix A) is filled in.**

1. **Manual acceptance steps.** Written before the task starts, as a short script a person can follow:
   "switch to Restaurant mode, open POS, confirm table map appears and variant picker does not." The
   tester follows it on a real build, not from memory.
2. **Automated regression script.** Each capability and license rule gets a scripted check (unit or
e2e) added to the suite, so later phases cannot silently break earlier ones. A phase cannot close with
a red suite.
3. **Tenant-isolation check.** For anything touching sync, licenses or mobile: create two tenants, act
   as tenant A, and prove no path — UI, API or direct query — returns tenant B's data. This also settles
   the unverified price-leak note in §6.
4. **Acceptance Log entry.** Task ID, tester, date, build number, result, one line of evidence. No log
   entry, no closure.

### Open decisions

| ID | Decision                                                        | Gates   | Recommendation |
|----|-----------------------------------------------------------------|---------|---------------|
| D1 | License backend: Supabase Edge Functions vs standalone Node     | Phase 2 | Supabase — one less system to run |
| D2 | SKUID equivalence: how two terminals agree two records are the same product | Phase 3 | Decide in a one-page note before 3.2 starts |

### 90-day calendar

| Days  | Work                                                              |
|-------|-------------------------------------------------------------------|
| 1–14  | Phase 0: capability engine, mode picker                           |
| 15–42 | Phase 1: clothing, grocery, restaurant                            |
| 43–70 | Phase 2: licensing and isolation (hardening gate 1 at day ~56)    |
| 71–90 | Phase 3: sync upgrade; mobile design starts on paper               |

CRM/ERP (Phase 4), remaining hardening gates and the mobile build continue past day 90 per §10.

---

## Appendix A — Acceptance Log (template)

Copy this table per task. One row per verification run; a failed run stays in the log, it is not deleted.

| Field                              | Entry |
|------------------------------------|-------|
| Task ID                            | Phase 0 (0.1–0.5) — Capability engine & mode picker |
| Build number                       | 0.1.0 |
| Tester                             | Automated (`npm run release:check`) |
| Date                               | 2026-12-16 |
| Manual acceptance steps run        | Settings Business Mode picker + Custom toggles + Dev capability override panel |
| Regression script result           | Passed — 74/74 tests, lint, typecheck, build, Electron smoke |
| Tenant-isolation check (if appl.)  | N/A |
| Result (pass / fail)               | pass |
| Evidence (one line)                | `src/config/businessModes.ts`, `src/hooks/useBusinessMode.ts`, `SystemSettings.tsx`, and `CapabilityDevPanel.tsx` verified on `v0.1.0` |

## Appendix B — Capability flag registry (quick reference)

`variants`, `fabric_measurement`, `expiry_tracking`, `batch_tracking`, `weight_pricing`,
`serial_tracking`, `warranty_tracking`, `prescription_records`, `gold_rate_pricing`, `making_charges`,
`tables`, `kitchen_display`, `modifiers`, `split_bills`, `qr_ordering`, `appointments`,
`staff_commission`, `service_packages`, `bulk_units`, `quotations`, `recipes_bom`, `barcode_labels`,
`season_collections`

The registry file is the single source of truth; this list is a snapshot for review.

## Appendix C — Glossary

| Term              | Meaning                                                                                  |
|-------------------|------------------------------------------------------------------------------------------|
| Capability        | A boolean feature flag (e.g. `tables`) that code checks via `hasCapability`.              |
| Mode              | A named bundle of capabilities a buyer selects in Settings (e.g. Restaurant & Café).     |
| Plan              | A commercial bundle you sell: modes, terminal count, staff seats, expiry.                 |
| License key       | A signed payload proving a plan; verified offline in the app.                             |
| Tenant            | One buyer (one business); all their data carries their `store_id`.                       |
| Terminal          | One device running the desktop POS, registered against the license.                      |
| Khata             | Customer credit ledger — a running balance a shop lets a regular customer carry.         |
| Dead-letter queue | Holding area for sync conflicts awaiting human review.                                   |
