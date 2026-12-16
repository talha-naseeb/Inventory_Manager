async function searchProducts(db, { search = "", category = "All", brand = "All", store_id = "default", limit = 200, offset = 0 } = {}) {
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const trimmedSearch = String(search || "").trim();

  let sql = `
    SELECT p.*, b.name as brand,
      (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.store_id = p.store_id) AS variant_count
    FROM products p
    LEFT JOIN brands b ON p.brand_id = b.id
    WHERE p.store_id = ?
  `;
  const params = [store_id];

  if (trimmedSearch) {
    sql += " AND (p.sku = ? COLLATE NOCASE OR p.name LIKE ? OR p.sku LIKE ? OR b.name LIKE ? OR p.category LIKE ? OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.store_id = p.store_id AND (pv.sku = ? COLLATE NOCASE OR pv.sku LIKE ?)))";
    params.push(trimmedSearch, `%${trimmedSearch}%`, `%${trimmedSearch}%`, `%${trimmedSearch}%`, `%${trimmedSearch}%`, trimmedSearch, `%${trimmedSearch}%`);
  }

  if (category && category !== "All") {
    sql += " AND (p.category = ? OR b.name = ?)";
    params.push(category, category);
  }

  if (brand && brand !== "All") {
    sql += " AND b.name = ?";
    params.push(brand);
  }

  if (trimmedSearch) {
    sql += " ORDER BY CASE WHEN p.sku = ? COLLATE NOCASE THEN 0 WHEN p.sku LIKE ? THEN 1 ELSE 2 END, p.name COLLATE NOCASE ASC LIMIT ? OFFSET ?";
    params.push(trimmedSearch, `${trimmedSearch}%`, safeLimit, safeOffset);
  } else {
    sql += " ORDER BY p.name COLLATE NOCASE ASC LIMIT ? OFFSET ?";
    params.push(safeLimit, safeOffset);
  }

  return db.all(sql, params);
}

module.exports = {
  searchProducts,
};
