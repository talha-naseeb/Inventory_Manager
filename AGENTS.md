# InventoriMan Project Rules

These rules apply across all coding agents and contributors working in this repository.

## 1. Controlling Roadmaps & Scope

- Read `docs/IMPLEMENTATION_PLAN.md` (sequential remediation & manual acceptance gates) and `MASTER_PLAN.md` (capability-driven multi-vertical platform) before planning or editing features.
- Keep work scoped to the active phase and preserve unrelated user changes.
- Do not mark a phase complete until automated checks pass AND the owner signs off on the manual acceptance checklist.

## 2. Capability Engine (Never Branch on Mode Name)

- Never branch on a business mode name (`mode === 'restaurant'`, `businessType === 'textile'`). Always check `hasCapability('<flag>')` from `src/hooks/useBusinessMode.ts`.
- Keep `src/config/businessModes.ts` as the single source of truth for modes and capabilities.
- Keep `BUSINESS_MODE_IDS` and `CAPABILITY_IDS` in `electron/applicationIpc.cjs` in exact parity with `src/config/businessModes.ts` (enforced by `tests/businessModes.test.cjs`).

## 3. Electron Security Boundary & Domain Integrity

- Never expose a generic IPC `invoke` bridge or raw SQL/query/execute access to the renderer (`src/`).
- Register every IPC handler via `electron/ipcRouter.cjs` with strict `assertExactKeys(...)` payload validation and derive `storeId` and `staffId` exclusively from the main-process session.
- Keep all checkout, return, exchange, and stock mutations inside worker-owned `electron/posTransactionDomain.cjs` using integer minor-unit (`*_minor`) math and atomic SQLite transactions.
- Never embed Supabase `service_role` or secret keys in renderer code or `VITE_*` variables; enforce multi-tenant isolation via `store_id` + Supabase RLS (`public.user_has_store_access(store_id)`).

## 4. UI & Responsive Quality

- Follow the Mandatory UI & Responsive-Design Standard in `docs/IMPLEMENTATION_PLAN.md` (WCAG 2.1 AA contrast, keyboard navigation, light & dark mode parity, and zero horizontal overflow across 360px–1440px viewports).

## 5. Verification & Git Workflow

- Run `npm run release:check` (`check:electron`, `lint`, `typecheck`, `test`, `build`, `test:electron-smoke`) before opening a PR. Never weaken, skip, or delete tests to get a green build.
- Never push directly to `main`. All changes land via Pull Request with a passing `Validate desktop application` CI check.
