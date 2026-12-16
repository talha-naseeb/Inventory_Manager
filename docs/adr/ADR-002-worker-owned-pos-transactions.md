# ADR-002: Worker-owned POS transactions

**Status:** Accepted for Phase 2 implementation  
**Date:** 2026-08-19

## Context

Checkout, returns, and exchanges currently accept prices and totals calculated by the renderer. Their validation reads and writes are split across asynchronous calls, stock can be clamped to zero, and sync records are written after the financial transaction. A crash, retry, concurrent request, or manipulated renderer can therefore create incorrect money, stock, or incomplete history.

## Decision

The SQLite worker is the only authority for financial transactions. A named domain command runs one synchronous Better-SQLite3 transaction that:

1. checks the request idempotency key;
2. loads products, original order items, prior returns, customer credit, and tax settings from SQLite;
3. validates quantities, price tier, payment method, discounts, tax intent, return allowance, and stock;
4. calculates every monetary value in integer minor units;
5. writes the business record, item rows, stock changes, inventory ledger, audit record, sync outbox, and idempotency result;
6. commits all records together or rolls all records back.

The renderer sends intent only: product id, quantity, retail/wholesale price tier, discount rule, tax toggle, payment method, customer, and stable request id. Renderer price and total fields are ignored. Existing decimal columns remain compatibility mirrors for reports and cloud payloads while new integer columns are authoritative.

## Rules

- Quantities must be finite, positive, no greater than 1,000,000, and use at most three decimal places so measured products remain supported.
- Payment methods and balance outcomes use fixed allowlists.
- Stock is never clamped; insufficient stock rejects the complete transaction.
- Refund credit comes from the original order-item unit values, never the current product price or renderer.
- Prior returns are counted inside the same transaction to prevent duplicate or excessive returns.
- A repeated request id returns the saved result without changing stock or creating another outbox entry.
- Expected domain failures carry stable error codes suitable for an inline recovery message.

## Consequences

Financial commands must enter through the worker domain API, not generic arrays of SQL operations. Product writes must maintain minor-unit price columns. Receipts must use the authoritative command result. Tests can execute the same domain command against in-memory SQLite, including rollback and idempotency cases.
