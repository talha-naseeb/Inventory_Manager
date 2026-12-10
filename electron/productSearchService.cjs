async function searchProducts(db, { search = "", category = "All", brand = "All", store_id = "default" } = {}) {
  let sql = `
    SELECT p.*, b.name as brand
    FROM products p
    LEFT JOIN brands b ON p.brand_id = b.id
    WHERE p.store_id = ?
  `;
  const params = [store_id];

  if (search) {
    sql += " AND (p.name LIKE ? OR p.sku LIKE ? OR b.name LIKE ? OR p.category LIKE ?)";
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  if (category && category !== "All") {
    sql += " AND (p.category = ? OR b.name = ?)";
    params.push(category, category);
  }

  if (brand && brand !== "All") {
    sql += " AND b.name = ?";
    params.push(brand);
  }

  sql += " ORDER BY p.name ASC LIMIT 200";
  return db.all(sql, params);
}

module.exports = {
  searchProducts,
};
