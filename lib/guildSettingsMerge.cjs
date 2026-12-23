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
// - รหัสห้อง/ยศและกัน raid ที่เปิดแล้ว: ค่าว่างหรือชุดเริ่มต้นที่ปิดอยู่
//   ห้ามทับค่าจริง ส่วนแอดมินปิดกัน raid เองยังเคารพตามเดิม
// - ช่องอื่น: ค่าหลัก (โฮสต์/ฐานเว็บ) ชนะ ค่าสำรองเติมเฉพาะช่องที่ไม่มี
// - แผงขายยศที่วางอยู่คือหลักฐานสุดท้าย ฐานกับไฟล์สำเนาว่างหมด
//   อ่านรายการจากข้อความแผงเดิมกลับมาได้ ไม่ต้องให้เจ้าของตั้งใหม่
// - หลักฐานว่าเคยขายแต่ราคา/ชื่อหายไปบางส่วน (บันทึกมอบยศอย่างเดียว
//   เมนูเลือกยศเหลืออยู่ หรือแผงเดิมบอกจำนวนรายการไว้) ตั้งรายการเดิม
//   กลับด้วยราคาเดิมสามขั้น 59/99/149 บาทเฉพาะเมื่อมีหลักฐานนั้นจริง
//   เซิร์ฟใหม่ทั่วไปที่ยังไม่เคยขายห้ามเดารายการให้ และเจ้าของลบหมด
//   เองจริงหลังหลักฐานชิ้นล่าสุดต้องไม่ฟื้นกลับมาทุกทาง

const ROLE_SHOP_PRICE_TIERS = [59, 99, 149];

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
  const mainUpdatedMs = Date.parse(String(main.updatedAt || ''));
  const spareIsNewerThanClear = Number.isFinite(clearedMs)
    && Number.isFinite(spareUpdatedMs) && spareUpdatedMs > clearedMs;
  // เครื่องหมายลบอยู่ฝั่งสำรองและใหม่กว่าชุดหลักที่ยังมีรายการ
  // คือเจ้าของลบหมดเองบนอีกเครื่อง รายการชุดเก่าห้ามฟื้นกลับ
  const spareClearedMs = Date.parse(String(spare.roleShopClearedAt || ''));
  const spareClearIsNewest = !spareItems.length
    && Number.isFinite(spareClearedMs)
    && Number.isFinite(mainUpdatedMs) && spareClearedMs > mainUpdatedMs
    && (!Number.isFinite(clearedMs) || spareClearedMs >= clearedMs);
  // ชุดหลักเหลือรายการบางส่วนเพราะฐานแยกเครื่อง แต่สำรองมีครบกว่า
  // และบันทึกทีหลัง ใช้ชุดสำรองทั้งชุด เดิมชุดหลักชนะเสมอ รายการ
  // เลยค้างเหลือใบเดียวไม่กลับมาสามใบ ชุดหลักใหม่กว่าคือเจ้าของ
  // ลบบางรายการเองจริง ชุดหลักชนะตามเดิม
  const spareIsNewerAndFuller = spareItems.length > mainItems.length
    && Number.isFinite(spareUpdatedMs)
    && (!Number.isFinite(mainUpdatedMs) || spareUpdatedMs > mainUpdatedMs)
    && !spareClearIsNewest;
  merged.roleShopItems = spareClearIsNewest
    ? []
    : spareIsNewerAndFuller
      ? spareItems
      : mainItems.length
        ? mainItems
        : (main.roleShopClearedAt && !spareIsNewerThanClear ? [] : spareItems);
  if (!String(main.walletPhone || '').trim() && String(spare.walletPhone || '').trim()) {
    merged.walletPhone = spare.walletPhone;
  }
  // รหัสห้อง/ยศที่ตัวติดตั้งตั้งให้แล้ว ค่าว่างจากโฮสต์อีกเครื่องหรือ
  // ฐานที่ยังไม่เคยบันทึกชุดนี้ ห้ามทับค่าจริงในสำเนา เดิมปกป้องแค่
  // รายการยศกับเบอร์รับเงิน แผงหลักเลยถอยจากพร้อมใช้ครบแปดเหลือหก
  // ตั๋วบอกยังไม่มีหมวดห้องทั้งที่แผงวางอยู่ และกัน raid บอกปิดอยู่
  // ค่าหลักที่ตั้งจริงยังชนะสำเนาเสมอ เปลี่ยนห้องหรือยศเองไม่โดนย้อน
  for (const key of [
    'setupTemplateId', 'autoRoleId', 'staffRoleId', 'customerRoleId',
    'ticketCategoryId', 'ticketLogChannelId', 'welcomeChannelId',
    'paymentLogChannelId'
  ]) {
    if (!String(main[key] || '').trim() && String(spare[key] || '').trim()) {
      merged[key] = spare[key];
    }
  }
  // กัน raid ชุดหลักเป็นค่าเริ่มต้นที่ยังไม่เคยตั้ง (ปิดอยู่และไม่มีห้อง
  // แจ้งเตือน) แต่สำเนาเปิดไว้พร้อมห้องแจ้งเตือน ใช้ชุดสำเนาทั้งชุด
  // แอดมินปิดเองจริงชุดหลักยังมีห้องแจ้งเตือนเดิมกำกับอยู่ ต้องเคารพ
  // การปิดนั้น ไม่เปิดกลับเอง ส่วนชุดหลักเปิดอยู่แต่ห้องแจ้งเตือนว่าง
  // เติมห้องเดิมจากสำเนาให้ แผงหลักจะได้ไม่ค้างรอตั้งค่าทั้งที่เปิดแล้ว
  const mainAutomod = main.automod && typeof main.automod === 'object' ? main.automod : null;
  const spareAutomod = spare.automod && typeof spare.automod === 'object' ? spare.automod : null;
  const automodOn = automod => Boolean(automod
    && (automod.enabled || automod.antiRaid || automod.antiRaidEnabled));
  if (spareAutomod && automodOn(spareAutomod)
    && (!mainAutomod
      || (!automodOn(mainAutomod)
        && !String(mainAutomod.logChannelId || '').trim()))) {
    merged.automod = { ...spareAutomod };
  } else if (mainAutomod && automodOn(mainAutomod)
    && !String(mainAutomod.logChannelId || '').trim()
    && String(spareAutomod?.logChannelId || '').trim()) {
    merged.automod = { ...mainAutomod, logChannelId: spareAutomod.logChannelId };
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

// หลักฐานเมนูเลือกยศหรือจำนวนรายการบนแผงเดิมใช้กติกาเวลาเดียวกัน
// เดิมทางนี้เห็นเครื่องหมายลบเมื่อไรก็ห้ามตลอดไป เครื่องหมายเก่า
// ที่ค้างจากรอบก่อนเลยกลบหลักฐานบนแผงที่แก้ทีหลังจนรายการ
// ไม่กลับมาสักที ทั้งที่บรรทัดรายการบนแผงใบเดียวกันกู้ได้
// แผงที่ยังโชว์เมนูหลังเวลาลบแปลว่ารายการกลับมาขายอีกจริง
// ส่วนเจ้าของลบหลังวางแผง เวลาแผงเก่ากว่าเครื่องหมาย กู้ไม่ได้ตามเดิม
const canSeedFromPanelEvidence = canRecoverFromPanel;

// อ่านประวัติห้องหาแผงเดิมแบบไล่หน้า ลึกเท่าตัวแก้แผงประจำห้อง
// เดิมตัวกู้อ่านแค่ 50 ข้อความล่าสุด แผงในห้องหน้าร้านที่คุยกันเยอะ
// จมลึกกว่านั้นและปักหมุดไม่ติด ตัวกู้เลยสรุปว่าไม่มีหลักฐาน
// จากนั้นตัวรีเฟรชที่สแกนลึก 500 ข้อความแก้แผงใบนั้นเป็นว่าง
// หลักฐานชุดสุดท้ายหาย รายการค้างศูนย์ซ้ำทุกรุ่นที่เผยแพร่
// คืนแผงที่เจอเรียงใหม่สุดก่อน พร้อมบอกว่าอ่านห้องได้จริงไหม
// ผู้เรียกจะได้ไม่จำผลว่างจากรอบที่อ่านห้องไม่ได้ไปกันรอบหน้า
async function fetchPanelCandidateMessages(channel, isPanelMessage, maxPages = 5) {
  const candidates = [];
  if (!channel?.messages?.fetch || typeof isPanelMessage !== 'function') {
    return { candidates, readAny: false };
  }
  const seen = new Set();
  const collect = collection => {
    if (!collection) return 0;
    let added = 0;
    const values = typeof collection.values === 'function'
      ? collection.values()
      : (Array.isArray(collection) ? collection : []);
    for (const message of values) {
      if (!message?.id || seen.has(String(message.id))) continue;
      seen.add(String(message.id));
      added += 1;
      let isPanel = false;
      try { isPanel = Boolean(isPanelMessage(message)); } catch {}
      if (isPanel) candidates.push(message);
    }
    return added;
  };
  let before;
  let readAny = false;
  const pages = Math.max(1, Math.min(10, Math.floor(Number(maxPages) || 5)));
  for (let page = 0; page < pages; page += 1) {
    const batch = await channel.messages
      .fetch({ limit: 100, ...(before ? { before } : {}) })
      .catch(() => null);
    if (!batch) break;
    readAny = true;
    const added = collect(batch);
    const values = typeof batch.values === 'function' ? [...batch.values()] : [];
    const oldest = values.at(-1);
    const size = Number(batch.size ?? values.length) || 0;
    if (!oldest || size < 100 || added === 0) break;
    before = oldest.id;
  }
  if (typeof channel.messages.fetchPinned === 'function') {
    const pinned = await channel.messages.fetchPinned().catch(() => null);
    if (pinned) {
      readAny = true;
      collect(pinned);
    }
  }
  candidates.sort((a, b) =>
    (Number(b.createdTimestamp) || 0) - (Number(a.createdTimestamp) || 0));
  return { candidates, readAny };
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
// ที่มีราคาจากใบอื่นได้ และถ้าไม่มีใบไหนมีราคาเลย หลักฐานมอบยศ
// จริงยังพอให้ตั้งรายการเดิมกลับด้วยราคาเดิมสามขั้นข้างล่าง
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
    // ออเดอร์จำลองเก็บชื่อพร้อมป้ายจำลองติดท้าย กู้กลับเป็นรายการ
    // ขายจริงชื่อต้องเป็นชื่อยศเดิม ไม่พกป้ายจำลองไปโชว์บนแผงขาย
    const evidenceTitle = String(row.title || '').trim()
      .replace(/\s*\(จำลอง\)\s*$/, '').trim();
    if (price > 0) {
      // ใบที่มีราคาล่าสุดคือค่าขายล่าสุด ชื่อ/อายุจากใบเดียวกันชนะ
      prev.price = price;
      if (String(row.itemId || '').trim()) prev.id = String(row.itemId).trim();
      if (evidenceTitle) prev.title = evidenceTitle;
      prev.durationDays = Math.min(365,
        Math.max(0, Math.round(Number(row.durationDays) || 0)));
    } else {
      if (!prev.title && evidenceTitle) {
        prev.title = evidenceTitle;
      }
      if (!prev.durationDays && Number(row.durationDays) > 0) {
        prev.durationDays = Math.min(365, Math.round(Number(row.durationDays)));
      }
    }
    prev.lastAtMs = Math.max(prev.lastAtMs, row.atMs);
    byRole.set(roleId, prev);
  }
  const evidenced = [...byRole.values()]
    .filter(item => item.title)
    .sort((a, b) => a.firstAtMs - b.firstAtMs);
  // ยศที่มีหลักฐานว่าเคยมอบ/ขายจริงแต่ราคาไม่เหลืออยู่ในหลักฐาน
  // (บันทึกมอบยศอย่างเดียว ออเดอร์รุ่นเก่าไม่มีช่องราคา) ตั้งราคา
  // เดิมสามขั้นตามลำดับรายการ 59/99/149 บาท อายุเดิมจากหลักฐาน
  // ไม่มีอายุในหลักฐานใช้ 30 วันแบบร่างรายการเดิม ไม่ทิ้งให้เหลือศูนย์
  // ทั้งที่พิสูจน์ได้ว่าเคยขาย ยศที่มีราคาจริงใช้ราคาเดิมเสมอ
  let seededCount = 0;
  const restored = evidenced.map((item, index) => {
    if (item.price > 0) return item;
    seededCount += 1;
    return {
      ...item,
      price: ROLE_SHOP_PRICE_TIERS[Math.min(index, ROLE_SHOP_PRICE_TIERS.length - 1)],
      durationDays: item.durationDays > 0 ? item.durationDays : 30
    };
  });
  return {
    items: validRoleShopItems(restored),
    seededCount,
    latestAtMs: evidenced.reduce((max, item) => Math.max(max, item.lastAtMs), 0)
  };
}

// กู้จากหลักฐานออเดอร์ได้ไหม กติกาเดียวกับแผงเดิม: เจ้าของลบหมดเอง
// หลังออเดอร์ใบล่าสุด หลักฐานเก่าห้ามฟื้นรายการกลับมา
const canRecoverFromEvidence = canRecoverFromPanel;

// หลักฐานจากแผงเดิมที่ข้อความรายการโดนแก้เป็นว่างไปแล้ว แต่เมนู
// เลือกยศหรือช่องจำนวนรายการยังเหลืออยู่ เมนูบอกชื่อกับราคาเดิม
// ช่องจำนวนบอกว่าเคยมีกี่รายการ ใช้ตั้งรายการเดิมกลับคู่กับยศจริง
// ในเซิร์ฟเวอร์ แผงว่างล้วนของเซิร์ฟใหม่ไม่มีหลักฐานสองอย่างนี้
// จึงไม่ถูกเดารายการให้
function parseRoleShopPanelEvidence(message) {
  const { text, options } = collectPanelText(message);
  const parsedOptions = options
    .map(opt => {
      const match = String(opt.label || '')
        .match(/^(.*?)\s*\(([\d,]+(?:\.\d+)?)\s*฿\)\s*$/);
      return {
        id: String(opt.id || ''),
        title: String(match ? match[1] : opt.label || '').trim(),
        price: match ? Number(match[2].replace(/,/g, '')) : 0,
        description: String(opt.description || '').trim()
      };
    })
    .filter(opt => opt.title);
  const countMatch = String(text || '')
    .match(/จำนวนยศที่เปิดขาย[\s\S]{0,40}?`?\s*(\d+)\s*รายการ/);
  return {
    options: parsedOptions,
    declaredCount: countMatch ? Math.min(25, Number(countMatch[1]) || 0) : 0
  };
}

const SEED_STAFF_NAME = /(admin|administrator|mod(erator)?|staff|owner|team|support|bot|ผู้ดูแล|แอดมิน|ทีมงาน|เจ้าของ|สตาฟ|ม็อด)/i;
const SEED_SELLABLE_NAME = /(vip|premium|plus|pro\b|elite|legend|royal|gold|diamond|member\s*\+|สมาชิกพิเศษ|พิเศษ|พรีเมียม|วีไอพี|ทอง|เพชร|ตำนาน)/i;

// ตั้งรายการเดิมกลับจากหลักฐานบนแผงเดิมคู่กับยศจริงในเซิร์ฟเวอร์
// เมนูเดิมมีชื่อ/ราคา จับคู่ยศชื่อเดียวกันเป๊ะก่อน ราคาเดิมชนะ
// ไม่มีเมนูแต่แผงเดิมบอกจำนวนรายการไว้ เลือกยศสมาชิกปลอดภัย
// สูงสุดสามใบด้วยราคาเดิม 59/99/149 บาท อายุ 30 วันแบบร่างเดิม
// ไม่มีหลักฐานเลยคืนว่าง เซิร์ฟใหม่ทั่วไปไม่ถูกเดารายการให้
// ชื่อในเมนูเดิมตรงยศจริงเป๊ะคือหลักฐานว่าเจ้าของเคยตั้งขายใบนั้น
// คืนรายการครบแม้ยศตอนนี้ติดเงื่อนไขสิทธิ์หรือชื่อแนวทีมงาน
// ชั้นขายจริงยังกันไว้ตอนซื้อและแผงบอกเหตุผล เจ้าของแก้แล้วขายต่อได้
// เดิมตัดใบติดเงื่อนไขทิ้งตอนกู้ รายการสามใบเลยกลับมาไม่ครบ
// ส่วนทางเดาจากจำนวนอย่างเดียวเลือกเฉพาะยศปลอดภัยเหมือนเดิม
// ยศที่ระบบจัดการและ @everyone ไม่คืนทั้งสองทาง
function seedRoleShopItemsFromPanelEvidence(evidence, guildRoles) {
  const options = Array.isArray(evidence?.options) ? evidence.options : [];
  const declaredCount = Math.min(25, Math.max(0, Number(evidence?.declaredCount) || 0));
  if (!options.length && declaredCount <= 0) return [];
  const allRoles = (Array.isArray(guildRoles) ? guildRoles : [])
    .filter(role => role && /^\d{15,22}$/.test(String(role.id || ''))
      && String(role.name || '').trim()
      && String(role.name).trim() !== '@everyone'
      && role.managed !== true);
  const roles = allRoles
    .filter(role => role.dangerous !== true
      && !SEED_STAFF_NAME.test(String(role.name)));
  if (!allRoles.length) return [];
  const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (options.length) {
    const byName = new Map();
    for (const role of allRoles) {
      const key = normalize(role.name);
      if (!byName.has(key)) byName.set(key, role);
    }
    const matched = options
      .map((opt, index) => {
        const role = byName.get(normalize(opt.title));
        if (!role) return null;
        return {
          id: String(opt.id || ''),
          roleId: String(role.id),
          title: String(opt.title).trim(),
          price: Number(opt.price) > 0
            ? Number(opt.price)
            : ROLE_SHOP_PRICE_TIERS[Math.min(index, ROLE_SHOP_PRICE_TIERS.length - 1)],
          description: '',
          durationDays: 30
        };
      })
      .filter(Boolean);
    if (matched.length) return validRoleShopItems(matched);
    // เมนูเดิมจับคู่ยศชื่อเดียวกันไม่ได้สักใบ แต่ยังเป็นหลักฐานว่า
    // เคยขาย ตกไปทางเลือกยศปลอดภัยตามจำนวนในเมนูแทน
  }
  if (!roles.length) return [];
  const wanted = Math.min(3, options.length || declaredCount);
  const ranked = [
    ...roles.filter(role => SEED_SELLABLE_NAME.test(String(role.name))),
    ...roles.filter(role => !SEED_SELLABLE_NAME.test(String(role.name)))
  ];
  const seenNames = new Set();
  const picked = [];
  for (const role of ranked) {
    const key = normalize(role.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    picked.push(role);
    if (picked.length >= wanted) break;
  }
  return validRoleShopItems(picked.map((role, index) => ({
    roleId: String(role.id),
    title: String(role.name).trim(),
    price: ROLE_SHOP_PRICE_TIERS[Math.min(index, ROLE_SHOP_PRICE_TIERS.length - 1)],
    description: '',
    durationDays: 30
  })));
}

module.exports = {
  validRoleShopItems,
  roleShopItemsOf,
  mergeGuildSettings,
  canRecoverFromPanel,
  canSeedFromPanelEvidence,
  fetchPanelCandidateMessages,
  canRecoverFromEvidence,
  roleShopItemsFromEvidence,
  isIntentionalRoleShopClear,
  guardRoleShopItemsForSave,
  parseRoleShopPanelMessage,
  parseRoleShopPanelEvidence,
  seedRoleShopItemsFromPanelEvidence,
  ROLE_SHOP_PRICE_TIERS
};
