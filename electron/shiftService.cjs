const crypto = require("node:crypto");

const toMinor = (value) => Math.round(Number(value || 0) * 100);
const fromMinor = (value) => Number(value || 0) / 100;

class ShiftError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ShiftError";
    this.code = code;
  }
}

function mapShift(row) {
  if (!row) return null;
  return {
    id: row.id,
    storeId: row.store_id,
    staffId: row.staff_id || null,
    staffName: row.staff_name || null,
    openedAt: row.opened_at,
    closedAt: row.closed_at || null,
    openingCash: fromMinor(row.opening_cash_minor ?? toMinor(row.opening_cash)),
    expectedCash: fromMinor(row.expected_cash_minor ?? toMinor(row.expected_cash)),
    countedCash: row.counted_cash_minor !== null && row.counted_cash_minor !== undefined
      ? fromMinor(row.counted_cash_minor)
      : (row.counted_cash !== null && row.counted_cash !== undefined ? Number(row.counted_cash) : null),
    variance: fromMinor(row.variance_minor ?? toMinor(row.variance)),
    status: row.status,
    notes: row.notes || "",
  };
}

async function getActiveShift(db, storeId) {
  const row = await db.get(
    `SELECT sh.*, s.name AS staff_name
     FROM shifts sh
     LEFT JOIN staff s ON sh.staff_id = s.id
     WHERE sh.store_id = ? AND sh.status = 'open'
     ORDER BY sh.opened_at DESC
     LIMIT 1`,
    [storeId],
  );
  return mapShift(row);
}

async function openShift(db, { storeId, staffId, openingCash, notes = null }) {
  const existing = await getActiveShift(db, storeId);
  if (existing) {
    throw new ShiftError("SHIFT_ALREADY_OPEN", "A shift is already open for this store. Close it before opening a new one.");
  }
  const openingMinor = toMinor(openingCash);
  if (!Number.isSafeInteger(openingMinor) || openingMinor < 0) {
    throw new ShiftError("INVALID_AMOUNT", "Opening cash must be zero or greater");
  }
  const id = crypto.randomUUID();
  await db.transaction([
    {
      sql: `INSERT INTO shifts (id, store_id, staff_id, opening_cash, opening_cash_minor, expected_cash, expected_cash_minor, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      params: [id, storeId, staffId || null, fromMinor(openingMinor), openingMinor, fromMinor(openingMinor), openingMinor, notes || null],
    },
    {
      sql: `INSERT INTO audit_logs (id, store_id, staff_id, action, entity_type, entity_id, details_json)
            VALUES (?, ?, ?, 'shift.opened', 'shift', ?, ?)`,
      params: [crypto.randomUUID(), storeId, staffId || null, id, JSON.stringify({ openingCashMinor: openingMinor })],
    },
  ]);
  return getActiveShift(db, storeId);
}

async function addDrawerEvent(db, { storeId, staffId, shiftId, type, amount, reason = null }) {
  if (!["cash_in", "paid_out"].includes(type)) {
    throw new ShiftError("INVALID_EVENT_TYPE", "Drawer event must be cash_in or paid_out");
  }
  const amountMinor = toMinor(amount);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new ShiftError("INVALID_AMOUNT", "Amount must be greater than zero");
  }
  const shift = await db.get("SELECT id, status FROM shifts WHERE id = ? AND store_id = ?", [shiftId, storeId]);
  if (!shift) throw new ShiftError("SHIFT_NOT_FOUND", "Shift not found");
  if (shift.status !== "open") throw new ShiftError("SHIFT_CLOSED", "Cannot record drawer events on a closed shift");

  const id = crypto.randomUUID();
  await db.transaction([
    {
      sql: `INSERT INTO cash_drawer_events (id, store_id, shift_id, type, amount, amount_minor, reason, staff_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [id, storeId, shiftId, type, fromMinor(amountMinor), amountMinor, reason || null, staffId || null],
    },
    {
      sql: `INSERT INTO audit_logs (id, store_id, staff_id, action, entity_type, entity_id, details_json)
            VALUES (?, ?, ?, ?, 'shift', ?, ?)`,
      params: [crypto.randomUUID(), storeId, staffId || null, `shift.${type}`, shiftId, JSON.stringify({ eventId: id, amountMinor, reason: reason || "" })],
    },
  ]);
  return { id, shiftId, type, amount: fromMinor(amountMinor), reason: reason || "" };
}

async function getShiftSummary(db, { storeId, shiftId }) {
  const row = await db.get(
    `SELECT sh.*, s.name AS staff_name
     FROM shifts sh
     LEFT JOIN staff s ON sh.staff_id = s.id
     WHERE sh.id = ? AND sh.store_id = ?`,
    [shiftId, storeId],
  );
  if (!row) throw new ShiftError("SHIFT_NOT_FOUND", "Shift not found");

  const orderAgg = await db.get(
    `SELECT COUNT(*) AS order_count,
            COALESCE(SUM(total_minor), 0) AS total_sales_minor,
            COALESCE(SUM(discount_minor), 0) AS total_discount_minor,
            COALESCE(SUM(tax_minor), 0) AS total_tax_minor,
            COALESCE(SUM(credit_balance_due_minor), 0) AS credit_due_minor
     FROM orders
     WHERE store_id = ? AND shift_id = ?`,
    [storeId, shiftId],
  );

  // Payment breakdown prefers order_payments rows; falls back to orders.payment_method for legacy orders without payment rows.
  const paymentRows = await db.all(
    `SELECT op.method, COALESCE(SUM(op.amount_minor), 0) AS amount_minor
     FROM order_payments op
     JOIN orders o ON op.order_id = o.id
     WHERE o.store_id = ? AND o.shift_id = ?
     GROUP BY op.method`,
    [storeId, shiftId],
  );
  const legacyRows = await db.all(
    `SELECT o.payment_method AS method, COALESCE(SUM(o.total_minor), 0) AS amount_minor
     FROM orders o
     WHERE o.store_id = ? AND o.shift_id = ?
       AND NOT EXISTS (SELECT 1 FROM order_payments op WHERE op.order_id = o.id)
     GROUP BY o.payment_method`,
    [storeId, shiftId],
  );

  const byMethodMinor = { cash: 0, card: 0, bank: 0, upi: 0, credit: 0 };
  for (const r of [...paymentRows, ...legacyRows]) {
    if (r.method in byMethodMinor) byMethodMinor[r.method] += Number(r.amount_minor || 0);
  }

  // Cash refunds from standalone returns or exchanges linked to this shift
  const refundRow = await db.get(
    `SELECT COALESCE(SUM(CASE WHEN replacement_order_id IS NULL THEN return_value_minor ELSE remaining_balance_minor END), 0) AS cash_refunds_minor
     FROM returns
     WHERE store_id = ? AND shift_id = ? AND status = 'completed' AND balance_outcome = 'cash_refund'`,
    [storeId, shiftId],
  );
  const cashRefundsMinor = Number(refundRow?.cash_refunds_minor || 0);

  const events = await db.all(
    `SELECT e.id, e.type, e.amount, e.amount_minor, e.reason, e.created_at, s.name AS staff_name
     FROM cash_drawer_events e
     LEFT JOIN staff s ON e.staff_id = s.id
     WHERE e.store_id = ? AND e.shift_id = ?
     ORDER BY e.created_at ASC`,
    [storeId, shiftId],
  );

  let cashInMinor = 0;
  let paidOutMinor = 0;
  for (const ev of events) {
    const amt = ev.amount_minor ?? toMinor(ev.amount);
    if (ev.type === "cash_in") cashInMinor += amt;
    else if (ev.type === "paid_out") paidOutMinor += amt;
  }

  const openingMinor = row.opening_cash_minor ?? toMinor(row.opening_cash);
  const expectedCashMinor = openingMinor + byMethodMinor.cash - cashRefundsMinor + cashInMinor - paidOutMinor;

  return {
    shift: mapShift(row),
    orderCount: Number(orderAgg?.order_count || 0),
    totalSales: fromMinor(orderAgg?.total_sales_minor || 0),
    totalDiscount: fromMinor(orderAgg?.total_discount_minor || 0),
    totalTax: fromMinor(orderAgg?.total_tax_minor || 0),
    creditBalanceDue: fromMinor(orderAgg?.credit_due_minor || 0),
    payments: {
      cash: fromMinor(byMethodMinor.cash),
      card: fromMinor(byMethodMinor.card),
      bank: fromMinor(byMethodMinor.bank),
      upi: fromMinor(byMethodMinor.upi),
      credit: fromMinor(byMethodMinor.credit),
    },
    cashRefunds: fromMinor(cashRefundsMinor),
    cashIn: fromMinor(cashInMinor),
    paidOut: fromMinor(paidOutMinor),
    expectedCash: fromMinor(expectedCashMinor),
    expectedCashMinor,
    events: events.map((ev) => ({
      id: ev.id,
      type: ev.type,
      amount: fromMinor(ev.amount_minor ?? toMinor(ev.amount)),
      reason: ev.reason || "",
      staffName: ev.staff_name || "Staff",
      createdAt: ev.created_at,
    })),
  };
}

async function closeShift(db, { storeId, staffId, shiftId, countedCash, notes = null }) {
  const countedMinor = toMinor(countedCash);
  if (!Number.isSafeInteger(countedMinor) || countedMinor < 0) {
    throw new ShiftError("INVALID_AMOUNT", "Counted cash must be zero or greater");
  }
  const summary = await getShiftSummary(db, { storeId, shiftId });
  if (summary.shift.status !== "open") {
    throw new ShiftError("SHIFT_ALREADY_CLOSED", "Shift is already closed");
  }
  const expectedMinor = summary.expectedCashMinor;
  const varianceMinor = countedMinor - expectedMinor;

  await db.transaction([
    {
      sql: `UPDATE shifts
            SET status = 'closed',
                closed_at = CURRENT_TIMESTAMP,
                expected_cash = ?,
                expected_cash_minor = ?,
                counted_cash = ?,
                counted_cash_minor = ?,
                variance = ?,
                variance_minor = ?,
                notes = COALESCE(?, notes)
            WHERE id = ? AND store_id = ?`,
      params: [
        fromMinor(expectedMinor), expectedMinor,
        fromMinor(countedMinor), countedMinor,
        fromMinor(varianceMinor), varianceMinor,
        notes || null,
        shiftId, storeId,
      ],
    },
    {
      sql: `INSERT INTO audit_logs (id, store_id, staff_id, action, entity_type, entity_id, details_json)
            VALUES (?, ?, ?, 'shift.closed', 'shift', ?, ?)`,
      params: [
        crypto.randomUUID(), storeId, staffId || null, shiftId,
        JSON.stringify({ expectedCashMinor: expectedMinor, countedCashMinor: countedMinor, varianceMinor }),
      ],
    },
  ]);

  return getShiftSummary(db, { storeId, shiftId });
}

async function listShifts(db, { storeId, startDate = null, endDate = null, limit = 50 }) {
  let sql = `SELECT sh.*, s.name AS staff_name
             FROM shifts sh
             LEFT JOIN staff s ON sh.staff_id = s.id
             WHERE sh.store_id = ?`;
  const params = [storeId];
  if (startDate && endDate) {
    sql += " AND sh.opened_at BETWEEN ? AND ?";
    params.push(startDate, endDate);
  }
  sql += " ORDER BY sh.opened_at DESC LIMIT ?";
  params.push(limit);
  const rows = await db.all(sql, params);
  return rows.map(mapShift);
}

module.exports = {
  ShiftError,
  getActiveShift,
  openShift,
  addDrawerEvent,
  getShiftSummary,
  closeShift,
  listShifts,
};
