const { request } = require('./XM_Client');

async function GetApiBalance() {
    const res = await request('/api/v2/balance', { auth: true });
    if (!res.ok) return null;
    return res.data?.balance ?? res.data?.user?.balance ?? null;
}

module.exports = { GetApiBalance };
