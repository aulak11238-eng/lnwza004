const DEFAULT_BASE_URL = 'https://api.tokenrouter.com/v1';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1017-free';

function resolveCompletionsUrl(rawBase) {
    const clean = String(rawBase || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    if (/\/chat\/completions$/i.test(clean)) return clean;
    if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`;
    return `${clean}/v1/chat/completions`;
}

async function askDeepSeek(prompt, systemPrompt, options = {}) {
    const apiKey = (process.env.TOKENROUTER_API_KEY || '').trim();
    const endpoint = resolveCompletionsUrl(process.env.TOKENROUTER_BASE_URL || DEFAULT_BASE_URL);
    const model = (process.env.TOKENROUTER_MODEL || DEFAULT_MODEL).trim();
    const maxTokens = Math.max(150, Math.min(1600, Number(options?.maxTokens) || 600));

    if (!apiKey) {
        return { ok: false, fallback: true, tokensUsed: 0, content: 'ยังไม่ได้ตั้งค่า TOKENROUTER_API_KEY ใน Settings → Secrets (จึงแสดงคำตอบอัตโนมัติแทน)' };
    }
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model,
                messages: [
                    { role: 'system', content: systemPrompt || 'คุณคือผู้ช่วยร้านค้า Discord meovv & XM Gift ตอบภาษาไทยสั้น กระชับ ชัดเจน' },
                    { role: 'user', content: String(prompt || '').slice(0, 1200) }
                ],
                temperature: 0.6,
                max_tokens: maxTokens
            }),
            signal: AbortSignal.timeout(15000)
        });
        const json = await res.json().catch(() => null);
        const text = json?.choices?.[0]?.message?.content;
        if (!res.ok || !text) {
            return { ok: false, fallback: true, tokensUsed: 0, content: 'โมเดลฟรีกำลังหนาแน่นชั่วคราว กรุณาลองใหม่อีกครั้งหรือใช้คำสั่ง /gifts และ /stock ได้ตามปกติครับ' };
        }
        const reported = Number(json?.usage?.total_tokens || 0);
        const tokensUsed = reported > 0 ? reported : Math.max(10, Math.ceil((String(prompt || '').length + String(text).length) / 3));
        return { ok: true, content: String(text).trim(), tokensUsed };
    } catch {
        return { ok: false, fallback: true, tokensUsed: 0, content: 'เชื่อมต่อ TokenRouter DeepSeek ไม่สำเร็จชั่วคราว สามารถใช้ /gifts, /stock หรือหน้าเว็บ Studio ได้ตามปกติครับ' };
    }
}

module.exports = { askDeepSeek };
