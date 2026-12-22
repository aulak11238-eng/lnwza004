// ค่าตั้งค่าเซิร์ฟเวอร์ชุดเดียวทุกแผง: แผงหลัก แผงจำลอง แผงขายยศ เว็บ
// เดิมแต่ละแผงรวมค่าเองคนละแบบ ค่าว่างจากโฮสต์เลยทับรายการจริง
// จนแผงหนึ่งบอกไม่มีของขาย อีกแผงโชว์ครบสามรายการ
// กติกากลางอยู่ที่นี่ที่เดียว ทั้งฝั่งเว็บ (ESM) และฝั่งบอท (CJS) ใช้ตัวเดียวกัน
//
// กติกา:
// - รายการยศ: ชุดที่มีรายการจริงชนะชุดว่างเสมอ ไม่ว่าชุดว่างมาจากไหน
//   เจ้าของลบหมดเองจริงมีเครื่องหมาย roleShopClearedAt กำกับ แยกจาก
//   ฐานว่างเพราะย้ายเครื่องหรือโฮสต์ตอบค่าว่าง
// - เบอร์รับเงิน: ค่าที่กรอกแล้วชนะค่าว่าง
// - ช่องอื่น: ค่าหลัก (โฮสต์/ฐานเว็บ) ชนะ ค่าสำรองเติมเฉพาะช่องที่ไม่มี
// - แผงขายยศที่วางอยู่คือหลักฐานสุดท้าย ฐานกับไฟล์สำเนาว่างหมด
//   อ่านรายการจากข้อความแผงเดิมกลับมาได้ ไม่ต้องให้เจ้าของตั้งใหม่

function validRoleShopItems(rawList) {
  let arr = rawList;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { arr = []; }
  }
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < arr.length && out.length < 25; i += 1) {
    const it = arr[i];
    if (!it || typeof it !== 'object') continue;
    const roleId = String(it.roleId ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    const title = String(it.title ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, 80);
    const price = Math.round((Number(it.price) || 0) * 100) / 100;
    if (!/^\d{15,22}$/.test(roleId) || !title || !Number.isFinite(price)
      || price <= 0 || price > 100000) continue;
    let id = String(it.id || `role_${roleId.slice(-6)}_${i + 1}`)
      .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    if (!id || seen.has(id)) id = `role_${roleId.slice(-6)}_${out.length + 1}`;
    seen.add(id);
    out.push({
      id,
      roleId,
      title,
      price,
      description: String(it.description ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, 120),
      durationDays: Math.min(365, Math.max(0, Math.round(Number(it.durationDays) || 0)))
    });
  }
  return out;
}

function roleShopItemsOf(settings) {
  return validRoleShopItems(settings?.roleShopItems);
}

// รวมค่าหลักกับค่าสำรอง ค่าว่างห้ามทับค่าจริงในช่องสำคัญ
function mergeGuildSettings(primary, fallback) {
  const main = primary && typeof primary === 'object' ? primary : {};
  const spare = fallback && typeof fallback === 'object' ? fallback : {};
  const merged = { ...spare, ...main };
  const mainItems = roleShopItemsOf(main);
  const spareItems = roleShopItemsOf(spare);
  // ชุดหลักมีเครื่องหมายลบเอง รายการในสำเนาเก่าห้ามฟื้นกลับ
  // แต่สำเนาที่บันทึกหลังเวลาลบและมีรายการจริง คือเจ้าของเพิ่มยศกลับ
  // มาทีหลัง เครื่องหมายลบเก่าต้องไม่กลบรายการชุดใหม่นั้น
  const clearedMs = Date.parse(String(main.roleShopClearedAt || ''));
  const spareUpdatedMs = Date.parse(String(spare.updatedAt || ''));
  const spareIsNewerThanClear = Number.isFinite(clearedMs)
    && Number.isFinite(spareUpdatedMs) && spareUpdatedMs > clearedMs;
  merged.roleShopItems = mainItems.length
    ? mainItems
    : (main.roleShopClearedAt && !spareIsNewerThanClear ? [] : spareItems);
  if (!String(main.walletPhone || '').trim() && String(spare.walletPhone || '').trim()) {
    merged.walletPhone = spare.walletPhone;
  }
  // เครื่องหมายลบเอง: ชุดที่ลบล่าสุดชนะ ใช้ตัดสินว่ากู้จากแผงเดิมได้ไหม
  const clearedAt = [main.roleShopClearedAt, spare.roleShopClearedAt]
    .map(v => String(v || ''))
    .filter(v => Number.isFinite(Date.parse(v)))
    .sort()
    .at(-1) || '';
  merged.roleShopClearedAt = merged.roleShopItems.length ? '' : clearedAt;
  return merged;
}

// กู้รายการจากแผงเดิมได้ไหม: ต้องไม่มีเครื่องหมายลบเองที่ใหม่กว่าแผง
// เจ้าของลบหมดหลังวางแผง แผงเก่าต้องไม่ฟื้นรายการกลับมาเอง
function canRecoverFromPanel(settings, panelTimestampMs) {
  if (roleShopItemsOf(settings).length) return false;
  const clearedMs = Date.parse(String(settings?.roleShopClearedAt || ''));
  if (!Number.isFinite(clearedMs)) return true;
  const panelMs = Number(panelTimestampMs) || 0;
  return panelMs > clearedMs;
}

// เจ้าของลบยศขายหมดเองจริง ต้องมีหลักฐานว่าจอที่ส่งมาเห็นรายการ
// ชุดเดิมครบก่อนลบ ธง clearRoleShopItems อย่างเดียวไม่พอ: จอที่โหลด
// รายการไม่ครบ สลับเซิร์ฟแล้วฟอร์มยังว่าง หรือค่าเก่าค้าง ส่งธงนี้มา
// พร้อมรายการว่างได้เหมือนกัน แล้วรายการจริงหายทั้งชุดพร้อมเครื่องหมาย
// ลบที่กันการกู้จากแผงเดิมซ้ำอีกชั้น
// หลักฐานที่ใช้ได้: รหัสรายการที่จะลบตรงชุดเดิมเป๊ะ หรือเวลาบันทึก
// ล่าสุดของชุดเดิมตรงกับที่จอโหลดไป (เว็บส่งค่าทั้งชุดกลับมาเสมอ)
function isIntentionalRoleShopClear(patch, prevSettings) {
  if (!patch || patch.clearRoleShopItems !== true) return false;
  const prevItems = roleShopItemsOf(prevSettings);
  if (!prevItems.length) return true;
  const clearIds = Array.isArray(patch.clearRoleShopItemIds)
    ? patch.clearRoleShopItemIds.map(v => String(v || '').trim()).filter(Boolean)
    : [];
  if (clearIds.length) {
    const prevIds = new Set(prevItems.map(i => i.id));
    return clearIds.length === prevIds.size
      && clearIds.every(id => prevIds.has(id));
  }
  const prevUpdatedAt = String(prevSettings?.updatedAt || '').trim();
  return Boolean(prevUpdatedAt)
    && String(patch.updatedAt || '').trim() === prevUpdatedAt;
}

// ตัดสินรายการยศที่จะบันทึก: รายการว่างห้ามล้างชุดจริงเงียบ ๆ
// ไม่ว่าจะมาจากเว็บส่งว่าง แผงรีเฟรช โฮสต์ตอบว่าง หรือไฟล์สำเนาว่าง
// ลบหมดเองจริงผ่าน isIntentionalRoleShopClear เท่านั้น
function guardRoleShopItemsForSave(prevSettings, patch) {
  const prevItems = roleShopItemsOf(prevSettings);
  if (!patch || patch.roleShopItems === undefined) {
    return { items: prevItems, cleared: false };
  }
  const nextItems = validRoleShopItems(patch.roleShopItems);
  if (nextItems.length) return { items: nextItems, cleared: false };
  if (!prevItems.length) return { items: [], cleared: false };
  if (isIntentionalRoleShopClear(patch, prevSettings)) {
    return { items: [], cleared: true };
  }
  return { items: prevItems, cleared: false };
}

// ข้อความทุกก้อนในข้อความ Discord หนึ่งใบ: embed เดิมและแผงปุ่มแบบใหม่
// (TextDisplay ซ้อนใน Container/Section) รวมเมนูเลือกยศไว้ด้วย
function collectPanelText(message) {
  const texts = [];
  const options = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const raw = typeof node.toJSON === 'function'
      ? (() => { try { return node.toJSON(); } catch { return node; } })()
      : node;
    const customId = String(raw.customId || raw.custom_id || raw.data?.custom_id || '');
    const opts = raw.options || raw.data?.options;
    if (customId === 'meovv_roleshop_pick' && Array.isArray(opts)) {
      for (const opt of opts) {
        options.push({
          id: String(opt?.value || ''),
          label: String(opt?.label || ''),
          description: String(opt?.description || '')
        });
      }
    }
    if (typeof raw.content === 'string' && raw.content.trim()) texts.push(raw.content);
    if (typeof raw.data?.content === 'string' && raw.data.content.trim()) {
      texts.push(raw.data.content);
    }
    if (Array.isArray(raw.components)) walk(raw.components);
    if (raw.accessory) walk(raw.accessory);
  };
  walk(message?.components || []);
  for (const embed of (Array.isArray(message?.embeds) ? message.embeds : [])) {
    const raw = typeof embed?.toJSON === 'function'
      ? (() => { try { return embed.toJSON(); } catch { return embed; } })()
      : embed;
    if (raw?.description) texts.push(String(raw.description));
    for (const field of (Array.isArray(raw?.fields) ? raw.fields : [])) {
      if (field?.name) texts.push(String(field.name));
      if (field?.value) texts.push(String(field.value));
    }
  }
  if (message?.content) texts.push(String(message.content));
  return { text: texts.join('\n'), options };
}

// อ่านรายการยศจากแผงขายยศที่วางอยู่ รูปแบบบรรทัดจาก RoleShopPanel:
// **1. ชื่อยศ** — <@&รหัสยศ>
// 　`฿ราคา` · อายุ N วัน   (หรือ · ถาวร)
// 　↳ คำอธิบาย (ถ้ามี)
// รหัสตัวเลือกในเมนูเดิมเก็บไว้ใช้ต่อ ปุ่มเมนูเก่ากดแล้วเจอรายการเดิม
function parseRoleShopPanelMessage(message) {
  const { text, options } = collectPanelText(message);
  if (!text) return [];
  const lineRe = /\*\*\d+\.\s*([^*]+?)\*\*\s*—\s*<@&(\d{15,22})>\s*\n\s*`฿([\d,]+(?:\.\d+)?)`\s*·\s*(?:อายุ\s*(\d+)\s*วัน|ถาวร)(?:\s*\n\s*↳\s*([^\n]+))?/g;
  const items = [];
  for (const match of text.matchAll(lineRe)) {
    const title = String(match[1] || '').trim();
    const roleId = String(match[2] || '');
    const price = Number(String(match[3] || '').replace(/,/g, ''));
    const durationDays = match[4] ? Number(match[4]) : 0;
    const description = String(match[5] || '').trim();
    if (!title || !roleId || !(price > 0)) continue;
    items.push({ title, roleId, price, durationDays, description });
  }
  if (!items.length) {
    // แผงรุ่นเก่ารูปแบบราคา/อายุไม่ตรงบรรทัดปัจจุบันเป๊ะ ๆ แต่ยังมีชื่อ
    // แท็กยศ และราคาอยู่ใกล้กัน อ่านแบบหลวมเป็นทางสำรอง จะได้กู้
    // รายการจากแผงที่วางค้างข้ามรุ่นได้ ไม่ต้องให้เจ้าของตั้งใหม่
    const looseRe = /\*\*(?:\d+\.\s*)?([^*]+?)\*\*[^\n<]*<@&(\d{15,22})>([^\n]*)/g;
    const lines = text.split('\n');
    for (const match of text.matchAll(looseRe)) {
      const title = String(match[1] || '').trim();
      const roleId = String(match[2] || '');
      // ราคาอาจอยู่บรรทัดถัดไป แต่บรรทัดถัดไปที่เป็นรายการใหม่ห้ามกิน
      const lineIndex = text.slice(0, match.index).split('\n').length - 1;
      const nextLine = lines[lineIndex + 1] || '';
      const tail = String(match[3] || '')
        + (/^\s*(?:`|↳|฿)/.test(nextLine) ? `\n${nextLine}` : '');
      const priceMatch = tail.match(/฿\s*([\d,]+(?:\.\d+)?)/)
        || tail.match(/([\d,]+(?:\.\d+)?)\s*(?:บาท|฿)/);
      const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : 0;
      if (!title || !roleId || !(price > 0)) continue;
      const durMatch = tail.match(/อายุ\s*(\d+)\s*วัน/);
      const descMatch = tail.match(/↳\s*([^\n]+)/);
      items.push({
        title,
        roleId,
        price,
        durationDays: durMatch ? Number(durMatch[1]) : 0,
        description: descMatch ? descMatch[1].trim() : ''
      });
    }
  }
  if (!items.length) return [];
  // ผูกรหัสเมนูเดิมตามลำดับ ชื่อในตัวเลือกต้องตรงกันก่อนถึงใช้รหัสนั้น
  const withIds = items.map((item, index) => {
    const opt = options[index];
    const optTitle = opt ? opt.label.replace(/\s*\([\d,]+(?:\.\d+)?฿\)\s*$/, '').trim() : '';
    return { ...item, id: opt && optTitle === item.title ? opt.id : '' };
  });
  return validRoleShopItems(withIds);
}

// รวมหลักฐานออเดอร์เดิมให้เป็นรายการยศขาย: แผงเดิมโดนแก้เป็นว่าง
// ไปแล้ว ออเดอร์ที่จ่าย/มอบยศไปจริงยังบอกได้ว่าขายยศไหน ชื่ออะไร
// ราคาเท่าไร อายุเท่าไร แถวหลักฐานหนึ่งแถวคือ
// { itemId, roleId, title, price, durationDays, atMs }
// ยศเดียวกันหลายใบ ใช้ใบล่าสุดที่มีราคาเป็นค่าปัจจุบัน ลำดับรายการ
// เรียงตามใบแรกที่เจอยศนั้น ร้านจะได้เรียงเหมือนเดิม
// แถวที่ไม่มีราคา (เช่นบันทึกมอบยศอย่างเดียว) เติมชื่อ/อายุให้ยศ
// ที่มีราคาจากใบอื่นได้ แต่สร้างรายการขายเองไม่ได้
function roleShopItemsFromEvidence(rows) {
  const byRole = new Map();
  const sorted = (Array.isArray(rows) ? rows : [])
    .filter(row => row && typeof row === 'object')
    .map(row => ({ ...row, atMs: Number(row.atMs) || 0 }))
    .sort((a, b) => a.atMs - b.atMs);
  for (const row of sorted) {
    const roleId = String(row.roleId ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    if (!/^\d{15,22}$/.test(roleId)) continue;
    const price = Math.round((Number(row.price) || 0) * 100) / 100;
    const prev = byRole.get(roleId) || {
      id: '', roleId, title: '', price: 0, description: '',
      durationDays: 0, firstAtMs: row.atMs, lastAtMs: row.atMs
    };
    if (price > 0) {
      // ใบที่มีราคาล่าสุดคือค่าขายล่าสุด ชื่อ/อายุจากใบเดียวกันชนะ
      prev.price = price;
      if (String(row.itemId || '').trim()) prev.id = String(row.itemId).trim();
      if (String(row.title || '').trim()) prev.title = String(row.title).trim();
      prev.durationDays = Math.min(365,
        Math.max(0, Math.round(Number(row.durationDays) || 0)));
    } else {
      if (!prev.title && String(row.title || '').trim()) {
        prev.title = String(row.title).trim();
      }
      if (!prev.durationDays && Number(row.durationDays) > 0) {
        prev.durationDays = Math.min(365, Math.round(Number(row.durationDays)));
      }
    }
    prev.lastAtMs = Math.max(prev.lastAtMs, row.atMs);
    byRole.set(roleId, prev);
  }
  const priced = [...byRole.values()]
    .filter(item => item.price > 0 && item.title)
    .sort((a, b) => a.firstAtMs - b.firstAtMs);
  return {
    items: validRoleShopItems(priced),
    latestAtMs: priced.reduce((max, item) => Math.max(max, item.lastAtMs), 0)
  };
}

// กู้จากหลักฐานออเดอร์ได้ไหม กติกาเดียวกับแผงเดิม: เจ้าของลบหมดเอง
// หลังออเดอร์ใบล่าสุด หลักฐานเก่าห้ามฟื้นรายการกลับมา
const canRecoverFromEvidence = canRecoverFromPanel;

module.exports = {
  validRoleShopItems,
  roleShopItemsOf,
  mergeGuildSettings,
  canRecoverFromPanel,
  canRecoverFromEvidence,
  roleShopItemsFromEvidence,
  isIntentionalRoleShopClear,
  guardRoleShopItemsForSave,
  parseRoleShopPanelMessage
};
