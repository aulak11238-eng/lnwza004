const config = require('../config.json');
const { request } = require('./XM_Client');
const { GetBanner } = require('./XM_GetCollection');

const salePrice = cost => Math.ceil(Number((cost * (1 + Number(config.ProfitPercent) / 100)).toFixed(6)));

async function SearchProducts(q) {
    const res = await request(`/api/v2/products?q=${encodeURIComponent(q)}&limit=24`);
    if (!res.ok) throw new Error(`ค้นหาสินค้าไม่ได้ (HTTP ${res.http}) ${res.message}`);
    const found = res.data?.products || [];
    const products = found.filter(p => p.available && Number(p.price) > 0);
    console.log(`[XM_API] ค้นหา "${q}" : API ส่งมา ${found.length} / เปิดขาย ${products.length}`);
    return products;
}

async function GetProduct(id) {
    const res = await request(`/api/v2/products/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(res.message);
    const product = res.data.product || res.data;
    return { ...product, banner: await GetBanner(product.collection_id, product.collection_name) };
}

module.exports = { SearchProducts, GetProduct, salePrice };
