const config = require('../config.json');
const BASE = 'https://api-decos.xiaomei-cn.xyz';

function getApiKey() {
    const envKey = (process.env.XM_API_KEY || '').trim();
    if (envKey) return envKey;
    const cfgKey = String(config.ApiKey || '').trim();
    if (cfgKey && !cfgKey.includes('ใส่คีย์')) return cfgKey;
    return '';
}

async function request(path, { body, auth } = {}) {
    try {
        const apiKey = getApiKey();
        if (auth && !apiKey) {
            return { http: 401, ok: false, message: 'ยังไม่ได้ตั้งค่า XM_API_KEY' };
        }
        const res = await fetch(BASE + path, {
            method: body ? 'POST' : 'GET',
            headers: {
                ...(auth && { 'X-API-Key': apiKey }),
                ...(body && { 'Content-Type': 'application/json' })
            },
            body: body && JSON.stringify(body),
            signal: AbortSignal.timeout(body ? 60000 : 15000)
        });
        const json = await res.json().catch(() => null);
        return {
            http: res.status,
            ok: res.ok && json?.status === 'success',
            data: json?.data,
            code: json?.error?.code,
            message: json?.error?.message || `API HTTP ${res.status}`
        };
    } catch (error) {
        return { http: 0, ok: false, message: error.message };
    }
}

const absolute = url => (!url ? null : url.startsWith('http') ? url : BASE + url);

module.exports = { request, absolute, getApiKey };
