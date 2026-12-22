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
  merged.roleShopItems = mainItems.length
    ? mainItems
    : (main.roleShopClearedAt ? [] : spareItems);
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
  if (!items.length) return [];
  // ผูกรหัสเมนูเดิมตามลำดับ ชื่อในตัวเลือกต้องตรงกันก่อนถึงใช้รหัสนั้น
  const withIds = items.map((item, index) => {
    const opt = options[index];
    const optTitle = opt ? opt.label.replace(/\s*\([\d,]+(?:\.\d+)?฿\)\s*$/, '').trim() : '';
    return { ...item, id: opt && optTitle === item.title ? opt.id : '' };
  });
  return validRoleShopItems(withIds);
}

module.exports = {
  validRoleShopItems,
  roleShopItemsOf,
  mergeGuildSettings,
  canRecoverFromPanel,
  parseRoleShopPanelMessage
};
