const { newOrderRef } = require('../../lib/orderRef.cjs');
const store = require('./XM_Store');
const { BuyProduct, GetOrder } = require('../XM_API/XM_BuY');

const NOT_FOUND_REFUND_MS = 10 * 60 * 1000;
const busy = new Set();

function CreateOrder({ userId, username, product, price }) {
    if (!store.DeductBalance(userId, price)) return null;
    // เลขกลางชุดเดียวกับเว็บและแอดมิน ลูกค้าบอกเลขนี้แอดมินค้นเจอใบเดียวกัน
    const ref = newOrderRef();
    const order = {
        ref, userId, username, price,
        cost: Number(product.price),
        productId: product.id,
        name: product.name_th || product.name,
        typeLabel: product.type_label || product.type,
        collection: product.collection_name || '-',
        banner: product.banner,
        image: product.motion_url || product.image_url,
        createdAt: Date.now()
    };
    store.set('orders_pending', ref, order);
    return order;
}

function finish(order, status, extra = {}) {
    const current = store.read('orders_pending')[order.ref];
    if (!current) return null;
    const done = { ...current, ...extra, status, updatedAt: Date.now() };
    store.set('orders_pending', order.ref, undefined);
    if (status === 'success') store.set('orders_success', order.ref, done);
    else {
        store.AddBalance(order.userId, order.price);
        store.set('orders_failed', order.ref, done);
    }
    return done;
}

function fromApi(order, data) {
    const gifts = data?.gifts || [];
    if (data?.status === 'success' && gifts.length) return finish(order, 'success', { gifts, apiId: data.id });
    if (data?.status === 'failed' || data?.status === 'refunded') return finish(order, 'failed', { reason: data.message });
    return null;
}

async function locked(ref, task) {
    if (busy.has(ref)) return null;
    busy.add(ref);
    try { return await task(); } finally { busy.delete(ref); }
}

const SubmitOrder = order => locked(order.ref, async () => {
    const res = await BuyProduct(order.productId, order.ref);
    if (res.ok) return fromApi(order, res.data);
    if (res.http >= 400 && res.http < 500 && res.http !== 408) return finish(order, 'failed', { reason: res.message });
    return null;
});

const CheckOrder = order => locked(order.ref, async () => {
    const res = await GetOrder(order.ref);
    if (res.ok) return fromApi(order, res.data?.order || res.data);
    if (res.code === 'order_not_found' && Date.now() - order.createdAt > NOT_FOUND_REFUND_MS) {
        return finish(order, 'failed', { reason: 'ปลายทางไม่เจอออเดอร์' });
    }
    return null;
});

module.exports = { CreateOrder, SubmitOrder, CheckOrder };
