// ตั้งยศเปิดขายให้เลยจากยศที่มีอยู่จริงในเซิร์ฟเวอร์
// กดปุ่มเดียวได้ร่างรายการที่ปลอดภัย เจ้าของตรวจราคาแล้วกดบันทึกเอง
// ไม่เดาราคาแทนจนขายจริง และไม่แตะยศทีมงาน/สิทธิ์ผู้ดูแลเด็ดขาด

export interface RoleShopRoleLike {
  id: string;
  name: string;
  dangerous?: boolean;
  managed?: boolean;
  position?: number;
  memberCount?: number;
  color?: string;
  label?: string;
}

export interface RoleShopChannelLike {
  id: string;
  name: string;
}

export interface RoleShopDraftItem {
  roleId: string;
  title: string;
  price: number;
  durationDays?: number;
  description: string;
}

// ยศที่ชื่อบอกว่าเป็นทีมงาน/ระบบ ไม่เอามาขายไม่ว่าจะปลอดภัยแค่ไหน
const STAFF_NAME = /(admin|administrator|mod(erator)?|staff|owner|team|support|bot|ผู้ดูแล|แอดมิน|ทีมงาน|เจ้าของ|สตาฟ|ม็อด)/i;
// ยศที่ชื่อบอกว่าเป็นของขาย/สมาชิกพิเศษ เลือกก่อนยศทั่วไป
const SELLABLE_NAME = /(vip|premium|plus|pro\b|elite|legend|royal|gold|diamond|member\s*\+|สมาชิกพิเศษ|พิเศษ|พรีเมียม|วีไอพี|ทอง|เพชร|ตำนาน)/i;

const PRICE_TIERS = [59, 99, 149];

export function isSellableRole(role: RoleShopRoleLike): boolean {
  const name = String(role?.name || '').trim();
  if (!role?.id || !name || name === '@everyone') return false;
  if (role.dangerous || role.managed) return false;
  if (STAFF_NAME.test(name)) return false;
  return true;
}

const normalizeRoleName = (name: string) =>
  String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

export interface RoleShopSuggestion {
  items: RoleShopDraftItem[];
  warnings: string[];
}

/**
 * ร่างรายการยศที่ขายจากยศในเซิร์ฟเวอร์ สูงสุด 3 รายการ พร้อมคำเตือน
 * ยศชื่อเดียวกันหลายใบ (เช่น สมาชิก สองใบ) หยิบใบแรกใบเดียวเท่านั้น
 * เดิมหยิบทั้งสองใบแล้วตั้งราคา 59 กับ 149 ลูกค้าเห็นชื่อเดียวกันสองราคา
 * ใบที่ข้ามจะบอกชัดว่าชื่อซ้ำกับใบไหน แยกด้วยลำดับยศ/รหัสท้าย
 */
export function suggestRoleShopItemsWithWarnings(
  roles: RoleShopRoleLike[] | null | undefined,
  existing: Array<{ roleId: string; title?: string }> | null | undefined,
  limit = 3
): RoleShopSuggestion {
  const takenIds = new Set((existing || []).map(item => String(item?.roleId || '')).filter(Boolean));
  const takenNames = new Set(
    (existing || []).map(item => normalizeRoleName(item?.title || '')).filter(Boolean)
  );
  const candidates = (roles || []).filter(role => isSellableRole(role) && !takenIds.has(role.id));
  // เรียงตามลำดับยศจากต่ำไปสูง ราคา 59/99/149 จะได้ตรงขั้นยศ
  // ไม่สลับตามลำดับที่รายการยศส่งเข้ามา ยศไม่มีลำดับคงที่เดิมไว้
  const byPosition = (a: RoleShopRoleLike, b: RoleShopRoleLike) =>
    (typeof a.position === 'number' ? a.position : Number.MAX_SAFE_INTEGER)
    - (typeof b.position === 'number' ? b.position : Number.MAX_SAFE_INTEGER);
  const ranked = [
    ...candidates.filter(role => SELLABLE_NAME.test(role.name)).sort(byPosition),
    ...candidates.filter(role => !SELLABLE_NAME.test(role.name)).sort(byPosition)
  ];
  const seenNames = new Map<string, RoleShopRoleLike>();
  const picked: RoleShopRoleLike[] = [];
  const warnings: string[] = [];
  const describe = (role: RoleShopRoleLike) => {
    const parts = [
      typeof role.position === 'number' ? `ลำดับยศ ${role.position}` : '',
      typeof role.memberCount === 'number' ? `สมาชิก ${role.memberCount} คน` : '',
      `รหัสท้าย ${String(role.id).slice(-4)}`
    ].filter(Boolean);
    return `"${role.name.trim()}" (${parts.join(' · ')})`;
  };
  for (const role of ranked) {
    const key = normalizeRoleName(role.name);
    if (takenNames.has(key)) {
      warnings.push(
        `ยศ ${describe(role)} ชื่อซ้ำกับรายการที่ขายอยู่แล้ว เลยไม่ร่างซ้ำอีกใบ ถ้าจะขายใบนี้แทน ให้ลบรายการเดิมก่อนหรือเปลี่ยนชื่อที่โชว์ให้ต่างกันชัด`
      );
      continue;
    }
    const first = seenNames.get(key);
    if (first) {
      warnings.push(
        `ยศชื่อซ้ำกัน: ${describe(first)} กับ ${describe(role)} ร่างขายให้ใบแรกใบเดียว ไม่ตั้งสองราคาให้ชื่อเดียวกัน ถ้าตั้งใจขายใบหลัง ให้เลือกเองจากช่องเลือกยศและเปลี่ยนชื่อที่โชว์ให้ต่างกัน`
      );
      continue;
    }
    seenNames.set(key, role);
    if (picked.length < Math.max(0, limit)) picked.push(role);
  }
  return {
    items: picked.map((role, idx) => ({
      roleId: role.id,
      title: role.name.trim(),
      price: PRICE_TIERS[Math.min(idx, PRICE_TIERS.length - 1)],
      durationDays: 30,
      description: 'รับยศประจำเซิร์ฟเวอร์ทันทีหลังยืนยันยอด'
    })),
    warnings
  };
}

export function suggestRoleShopItems(
  roles: RoleShopRoleLike[] | null | undefined,
  existing: Array<{ roleId: string; title?: string }> | null | undefined,
  limit = 3
): RoleShopDraftItem[] {
  return suggestRoleShopItemsWithWarnings(roles, existing, limit).items;
}

/**
 * เลือกห้องส่งแผงขายยศให้เฉพาะเมื่อชื่อห้องบอกชัดว่าเป็นห้องร้าน/ขายยศ
 * ไม่เดาห้องมั่ว ถ้าไม่มีห้องชื่อตรง คืนค่าว่างให้เจ้าของเลือกเอง
 */
export function pickRoleShopPanelChannel(
  channels: RoleShopChannelLike[] | null | undefined
): string {
  const list = channels || [];
  const strong = list.find(c => /(ขายยศ|ร้านยศ|role[-_ ]?shop)/i.test(c.name));
  if (strong) return strong.id;
  const shop = list.find(c => /(ร้านค้า|หน้าร้าน|shop|store)/i.test(c.name));
  return shop ? shop.id : '';
}

/** ตรวจร่างรายการก่อนบันทึก คืนข้อความไทยทีละจุดที่ต้องแก้ ว่างคือผ่าน */
export function validateRoleShopDraft(
  items: RoleShopDraftItem[] | null | undefined,
  roles: RoleShopRoleLike[] | null | undefined
): string[] {
  const issues: string[] = [];
  const list = items || [];
  const roleById = new Map((roles || []).map(role => [role.id, role]));
  const seen = new Set<string>();
  const seenTitles = new Map<string, number>();
  const seenRoleNames = new Map<string, number>();
  list.forEach((item, idx) => {
    const label = `รายการที่ ${idx + 1}`;
    if (!item.roleId) {
      issues.push(`${label} ยังไม่ได้เลือกยศ`);
      return;
    }
    if (seen.has(item.roleId)) issues.push(`${label} เลือกยศซ้ำกับรายการก่อนหน้า`);
    seen.add(item.roleId);
    const role = roleById.get(item.roleId);
    if (roles && roles.length > 0 && !role) {
      issues.push(`${label} ยศที่เลือกไม่อยู่ในเซิร์ฟเวอร์นี้แล้ว เลือกใหม่ก่อนบันทึก`);
    } else if (role?.dangerous) {
      issues.push(`${label} เป็นยศสิทธิ์ผู้ดูแล ห้ามขาย เปลี่ยนเป็นยศสมาชิกธรรมดา`);
    }
    const titleKey = normalizeRoleName(item.title || '');
    if (!titleKey) {
      issues.push(`${label} ยังไม่มีชื่อที่โชว์ให้ลูกค้า`);
    } else if (seenTitles.has(titleKey)) {
      issues.push(
        `${label} ชื่อที่โชว์ซ้ำกับรายการที่ ${(seenTitles.get(titleKey) || 0) + 1} ลูกค้าจะเห็นชื่อเดียวกันสองราคา เปลี่ยนชื่อให้ต่างกันชัดหรือลบรายการหนึ่งออก`
      );
    } else {
      seenTitles.set(titleKey, idx);
    }
    if (role) {
      const roleNameKey = normalizeRoleName(role.name);
      const earlier = seenRoleNames.get(roleNameKey);
      if (earlier !== undefined && list[earlier]?.roleId !== item.roleId) {
        issues.push(
          `${label} เป็นยศชื่อเดียวกับรายการที่ ${earlier + 1} แต่คนละใบ (รหัสท้าย ${String(item.roleId).slice(-4)}) เช็กในช่องเลือกยศว่าใบไหนคือใบที่ตั้งใจขาย แล้วลบอีกใบออก`
        );
      } else if (earlier === undefined) {
        seenRoleNames.set(roleNameKey, idx);
      }
    }
    const price = Number(item.price);
    if (!Number.isFinite(price) || price <= 0) {
      issues.push(`${label} ราคาต้องมากกว่า 0 บาท`);
    } else if (price > 100000) {
      issues.push(`${label} ราคาสูงผิดปกติ ตรวจตัวเลขอีกครั้งก่อนบันทึก`);
    }
  });
  return issues;
}
