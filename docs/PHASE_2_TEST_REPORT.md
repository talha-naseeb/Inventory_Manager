# Phase 2 — POS, Payments, Returns, Exchanges, and Stock Integrity Test Report

**Date:** 2026-12-16  
**Version:** `0.1.0`  
**Branch:** `main` (merged via PR #1 from `feat/pos-hold-split-shifts`)  
**Status:** Automated gate passed — awaiting owner manual sign-off

## Implemented scope

- Moved POS checkout, returns, and exchanges into the worker-owned domain module (`electron/posTransactionDomain.cjs`) with atomic SQLite transactions.
- Enforced authoritative server-side pricing from SQLite and integer minor-unit (`*_minor`) money math across orders, order items, payments, refunds, and customer credit balances.
- Made checkout, return, and exchange operations idempotent via `transaction_requests` and prevented negative/insufficient stock oversells and duplicate/excessive returns.
- Added POS operational workflows: hold carts, custom sales, split/partial payments with bank/payment references, line-item discounts, tax exemption flags, and cash drawer shifts with Z-Report summary modal (`electron/shiftService.cjs`).
- Added order-item cost price tracking (`018_order_item_cost_price`) for net profit and margin reporting, and deducted returns/refunds across Dashboard, Brand Performance, Sales Trend, Top Products, and Staff Sales.
- Added granular role permission sets (`019_permission_sets`), Wi-Fi phone scanner (`electron/phoneScannerService.cjs`), USB barcode gun + fast quantity scan, large-inventory database indexes (`020_large_inventory_indexes`), combined POS/Inventory filters, and UI/dark-mode refinements.

## Automated evidence

The complete project gate passed on `v0.1.0`:

```text
npm run release:check
```

| Check | Result |
|---|---|
| Electron syntax (`check:electron`) | Passed — 29 `.cjs` files |
| ESLint (`lint`) | Passed — 0 errors |
| TypeScript (`typecheck`) | Passed — 0 errors |
| Node unit/integration/security tests (`test`) | Passed — 74/74 |
| Vite production build (`build`) | Passed |
| Electron startup smoke (`test:electron-smoke`) | Passed — isolated temporary database |

## Owner manual acceptance checklist

Use a safe test database or backup current data first, then start the app with `npm run dev:electron`.

- [ ] Complete cash, card, bank, and split/partial sales and verify receipt totals and payment references.
- [ ] Apply cart discounts, line discounts, and taxes; verify net totals and profit/margin calculations in Reports.
- [ ] Attempt an out-of-stock sale and confirm it is rejected cleanly without clamping stock negative.
- [ ] Open a cash drawer shift, record cash-in / paid-out events, close the shift, and verify the Z-Report modal.
- [ ] Process partial and full refunds and verify stock restoration and refund deductions across Dashboard and Reports.
- [ ] Process both exchange balance outcomes (extra paid and cash refund / store credit).
- [ ] Hold and resume a cart, test USB/Wi-Fi scanning, and restart the app to confirm persisted state.
