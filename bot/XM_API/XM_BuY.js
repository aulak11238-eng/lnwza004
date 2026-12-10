const { request } = require('./XM_Client');

const BuyProduct = (productId, clientRef) =>
    request('/api/v2/buy', { auth: true, body: { product_id: productId, quantity: 1, client_ref: clientRef } });

const GetOrder = ref => request(`/api/v2/orders/${encodeURIComponent(ref)}`, { auth: true });

module.exports = { BuyProduct, GetOrder };
