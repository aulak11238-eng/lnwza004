// ค้นเว็บแบบไม่ใช้ API key สำหรับ meovv AI โหมดค้นเว็บ/ค้นคว้าเชิงลึก
// ใช้ DuckDuckGo HTML endpoint อ่านเฉพาะผลลัพธ์สาธารณะ ไม่ส่งข้อมูลผู้ใช้
// นอกจากคำค้นที่ตัดสั้นแล้ว แหล่งที่คืนมาต้องมี URL จริงให้อ้างอิงเสมอ
// ค้นไม่สำเร็จ = คืน sources ว่างพร้อมเหตุผล ไม่แต่งแหล่งอ้างอิง

function decodeHtml(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function unwrapDdgUrl(raw) {
  try {
    const url = new URL(raw, 'https://html.duckduckgo.com');
    const target = url.searchParams.get('uddg');
    const finalUrl = target ? decodeURIComponent(target) : url.toString();
    const parsed = new URL(finalUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.toString();
  } catch { return ''; }
}

export function parseDuckDuckGoHtml(html, limit = 6) {
  const sources = [];
  const seen = new Set();
  const blocks = String(html || '').split(/class="result[\s"]/i).slice(1);
  for (const block of blocks) {
    const link = block.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]+href="([^"]+)"[^>]+class="result__a"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const url = unwrapDdgUrl(link[1]);
    const title = decodeHtml(link[2]).slice(0, 180);
    if (!url || !title || seen.has(url)) continue;
    const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:td|div)>/i);
    seen.add(url);
    sources.push({ title, url, snippet: decodeHtml(snippetMatch?.[1] || '').slice(0, 360) });
    if (sources.length >= limit) break;
  }
  return sources;
}

export async function searchWeb(query, { deep = false, fetchImpl = fetch, timeoutMs = 9000 } = {}) {
  const cleanQuery = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!cleanQuery) return { ok: false, sources: [], reason: 'ไม่มีคำค้น' };
  const queries = deep
    ? [cleanQuery, `${cleanQuery} ข้อมูลล่าสุด`, `${cleanQuery} แหล่งอ้างอิง`]
    : [cleanQuery];
  const sources = [];
  const seen = new Set();
  let lastError = '';
  for (const q of queries) {
    try {
      const res = await fetchImpl(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=th-th`, {
        headers: { 'User-Agent': 'meovvverse-meovv-ai/1.0', Accept: 'text/html' },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) { lastError = `ค้นเว็บตอบ ${res.status}`; continue; }
      const html = await res.text();
      for (const source of parseDuckDuckGoHtml(html, deep ? 8 : 6)) {
        if (seen.has(source.url)) continue;
        seen.add(source.url);
        sources.push(source);
      }
    } catch (err) {
      lastError = err?.name === 'TimeoutError' ? 'ค้นเว็บหมดเวลา' : 'ค้นเว็บไม่สำเร็จ';
    }
    if (sources.length >= (deep ? 10 : 6)) break;
  }
  const limited = sources.slice(0, deep ? 10 : 6);
  return limited.length
    ? { ok: true, sources: limited, query: cleanQuery, deep: Boolean(deep) }
    : { ok: false, sources: [], query: cleanQuery, deep: Boolean(deep), reason: lastError || 'ไม่พบผลค้นเว็บ' };
}

export function researchPromptBlock(sources) {
  if (!Array.isArray(sources) || !sources.length) return '';
  const lines = sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.snippet}\n${s.url}`).join('\n\n');
  return `ข้อมูลจากเว็บที่ค้นมา ใช้ตอบและอ้างอิงเลขแหล่ง [1] [2] ท้ายประโยคที่มาจากแหล่งนั้น ถ้าแหล่งขัดกันให้บอกว่าขัดกัน ห้ามแต่งแหล่งเพิ่ม:\n${lines}`;
}
