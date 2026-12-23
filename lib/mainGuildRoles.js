// mainGuildRoles.js — ยศในเซิร์ฟเวอร์หลักของร้านที่ลูกค้าได้หลังจ่ายครบ
// กติกาเดียวใช้ทั้งเว็บและ Discord: สินค้าทุกชิ้นได้ยศลูกค้า (ถ้าตั้งไว้)
// แพ็ก Pro/Studio ได้ยศแพ็กของตัวเองเพิ่ม สินค้าที่ผูก roleId ไว้ได้ยศนั้น
// ค่าตั้งมาจาก config ร้าน (MainGuildId / Role_Customer_ID / Role_Plan*_ID)
// ไม่ตั้งเซิร์ฟหลักหรือยศ = ไม่มีรายการ ไม่เดาเซิร์ฟแทนเจ้าของเด็ดขาด

const DISCORD_ID_RE = /^\d{15,22}$/;

function cleanId(value) {
  const id = String(value || '').replace(/[^0-9]/g, '');
  return DISCORD_ID_RE.test(id) ? id : '';
}

export function mainGuildConfig(cfg = {}) {
  return {
    guildId: cleanId(cfg.MainGuildId),
    customerRoleId: cleanId(cfg.Role_Customer_ID),
    planProRoleId: cleanId(cfg.Role_PlanPro_ID),
    planStudioRoleId: cleanId(cfg.Role_PlanStudio_ID)
  };
}

// รายการยศเซิร์ฟหลักของออเดอร์ใบนี้ [{ roleId, title, durationDays }]
// ออเดอร์ร้านยศประจำเซิร์ฟอื่น: ยศของเซิร์ฟนั้นจัดการแยกต่างหาก
// ตรงนี้คืนเฉพาะยศลูกค้า/แพ็กของเซิร์ฟหลัก ไม่หยิบ roleId ของเซิร์ฟอื่นมา
// includeProductRoles=false เมื่อปลายทางสิทธิ์ไม่ใช่เซิร์ฟหลัก: ยศสินค้าไปลง
// เซิร์ฟปลายทางที่ผู้ซื้อเลือก ตรงนี้เหลือเฉพาะยศลูกค้า/ยศแพ็กของเซิร์ฟหลัก
export function mainGuildRoleEntries(order, cfg = {}, { includeProductRoles = true } = {}) {
  const { guildId, customerRoleId, planProRoleId, planStudioRoleId } = mainGuildConfig(cfg);
  if (!guildId || !order) return [];
  const entries = new Map();
  const add = (roleId, title, durationDays = 0) => {
    const id = cleanId(roleId);
    if (!id || id === guildId) return;
    const prev = entries.get(id);
    entries.set(id, {
      roleId: id,
      title: title || prev?.title || order.title || 'ลูกค้า meovvverse',
      durationDays: Math.max(Number(prev?.durationDays) || 0, Number(durationDays) || 0)
    });
  };

  if (customerRoleId) add(customerRoleId, 'ลูกค้า meovvverse', 0);

  const items = Array.isArray(order.items) && order.items.length
    ? order.items
    : [{ productId: order.productId, roleId: order.roleId, title: order.title }];
  const isGuildRoleOrder = order.source === 'guild_role';
  for (const item of items) {
    const productId = String(item?.productId || '');
    if (productId === 'plan_pro_30d' && planProRoleId) add(planProRoleId, 'แพ็ก Pro', 30);
    if (productId === 'plan_studio_30d' && planStudioRoleId) add(planStudioRoleId, 'แพ็ก Studio', 30);
    // ยศที่ผูกกับสินค้าร้านหลักเท่านั้น ออเดอร์ยศเซิร์ฟอื่นยศเป็นของเซิร์ฟนั้น
    if (includeProductRoles && !isGuildRoleOrder && item?.roleId) {
      add(item.roleId, item.title || order.title, Number(item.durationDays) || 0);
    }
  }
  if (includeProductRoles && !isGuildRoleOrder && order.roleId) add(order.roleId, order.title, 0);
  return [...entries.values()];
}

export function mainGuildRoleIds(order, cfg = {}) {
  return mainGuildRoleEntries(order, cfg).map(e => e.roleId);
}

// ยศที่ผูกกับสินค้าในออเดอร์ รวมใบหลักกับรายการย่อย ตัดซ้ำ เอาอายุยาวสุด
export function productRoleEntries(order) {
  const entries = new Map();
  const add = (roleId, title, durationDays = 0) => {
    const id = cleanId(roleId);
    if (!id) return;
    const prev = entries.get(id);
    entries.set(id, {
      roleId: id,
      title: title || prev?.title || order?.title || 'ยศสินค้า',
      durationDays: Math.max(Number(prev?.durationDays) || 0, Number(durationDays) || 0)
    });
  };
  for (const item of Array.isArray(order?.items) ? order.items : []) {
    if (item?.roleId) add(item.roleId, item.title || order?.title, item.durationDays);
  }
  if (order?.roleId) add(order.roleId, order.title, 0);
  return [...entries.values()];
}

// แผนมอบยศทั้งใบ: ยศสินค้าลงเซิร์ฟปลายทางที่บันทึกในออเดอร์
// ยศลูกค้าและยศแพ็กลงเซิร์ฟหลักเสมอ ปลายทางคือเซิร์ฟหลักหรือไม่ได้ระบุ
// ปลายทางไว้ ยศสินค้าลงเซิร์ฟหลักตามเดิม ไม่เดาเซิร์ฟอื่นแทน
export function planOrderRoleGrants(order, cfg = {}, destinationGuildId = '') {
  const { guildId: mainGuildId } = mainGuildConfig(cfg);
  const destination = cleanId(destinationGuildId);
  const productToDestination = Boolean(destination && destination !== mainGuildId);
  const plan = [];
  const seen = new Set();
  const push = (guildId, entry, mainGuild, kind) => {
    const gid = cleanId(guildId);
    if (!gid || !entry?.roleId) return;
    const key = `${gid}:${entry.roleId}`;
    if (seen.has(key)) return;
    seen.add(key);
    plan.push({ guildId: gid, ...entry, mainGuild: Boolean(mainGuild), kind });
  };
  if (productToDestination) {
    for (const entry of productRoleEntries(order)) push(destination, entry, false, 'product');
  }
  for (const entry of mainGuildRoleEntries(order, cfg, { includeProductRoles: !productToDestination })) {
    push(mainGuildId, entry, true, 'main');
  }
  return plan;
}
