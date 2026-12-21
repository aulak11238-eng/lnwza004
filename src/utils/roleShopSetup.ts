// ตั้งยศเปิดขายให้เลยจากยศที่มีอยู่จริงในเซิร์ฟเวอร์
// กดปุ่มเดียวได้ร่างรายการที่ปลอดภัย เจ้าของตรวจราคาแล้วกดบันทึกเอง
// ไม่เดาราคาแทนจนขายจริง และไม่แตะยศทีมงาน/สิทธิ์ผู้ดูแลเด็ดขาด

export interface RoleShopRoleLike {
  id: string;
  name: string;
  dangerous?: boolean;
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
  if (role.dangerous) return false;
  if (STAFF_NAME.test(name)) return false;
  return true;
}

/**
 * ร่างรายการยศที่ขายจากยศในเซิร์ฟเวอร์ สูงสุด 3 รายการ
 * เรียงยศชื่อขายได้ก่อน แล้วตามลำดับที่เซิร์ฟเวอร์ส่งมา (ยศสูงอยู่ก่อน)
 * ข้ามยศที่อยู่ในรายการเดิมแล้ว กดซ้ำจึงไม่สร้างรายการซ้ำ
 */
export function suggestRoleShopItems(
  roles: RoleShopRoleLike[] | null | undefined,
  existing: Array<{ roleId: string }> | null | undefined,
  limit = 3
): RoleShopDraftItem[] {
  const taken = new Set((existing || []).map(item => String(item?.roleId || '')).filter(Boolean));
  const candidates = (roles || []).filter(role => isSellableRole(role) && !taken.has(role.id));
  const ranked = [
    ...candidates.filter(role => SELLABLE_NAME.test(role.name)),
    ...candidates.filter(role => !SELLABLE_NAME.test(role.name))
  ];
  return ranked.slice(0, Math.max(0, limit)).map((role, idx) => ({
    roleId: role.id,
    title: role.name.trim(),
    price: PRICE_TIERS[Math.min(idx, PRICE_TIERS.length - 1)],
    durationDays: 30,
    description: 'รับยศประจำเซิร์ฟเวอร์ทันทีหลังยืนยันยอด'
  }));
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
    if (!String(item.title || '').trim()) issues.push(`${label} ยังไม่มีชื่อที่โชว์ให้ลูกค้า`);
    const price = Number(item.price);
    if (!Number.isFinite(price) || price <= 0) {
      issues.push(`${label} ราคาต้องมากกว่า 0 บาท`);
    } else if (price > 100000) {
      issues.push(`${label} ราคาสูงผิดปกติ ตรวจตัวเลขอีกครั้งก่อนบันทึก`);
    }
  });
  return issues;
}
