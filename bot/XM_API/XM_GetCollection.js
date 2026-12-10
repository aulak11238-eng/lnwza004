const { request, absolute } = require('./XM_Client');

let cache = [];
let expires = 0;

async function GetBanner(id, name) {
    if (Date.now() > expires) {
        const res = await request('/api/v2/collections');
        if (res.ok) {
            cache = res.data?.collections || [];
            expires = Date.now() + 10 * 60 * 1000;
        }
    }
    const found = cache.find(c => c.slug === id) || cache.find(c => c.name === name);
    return absolute(found?.banner);
}

module.exports = { GetBanner };
