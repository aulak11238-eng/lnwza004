// ใครเห็นหลังบ้านร้านได้บ้าง ใช้เกณฑ์เดียวทั้งแถบบน เมนูข้าง และตัวหน้า
// แขกกับลูกค้าทั่วไปต้องไม่เห็นโครงหลังบ้าน เมนูแอดมิน หรือช่องรหัสผ่านเลย
// เห็นได้เฉพาะเจ้าของร้าน ทีมงานที่มีสิทธิ์ หรือคนที่ปลดล็อกไว้แล้วในเครื่องนี้

export interface AdminAuthLike {
  authenticated?: boolean;
  isAdmin?: boolean;
  isOwner?: boolean;
  permissions?: string[];
}

export function canSeeOwnerArea(auth: AdminAuthLike | null | undefined, adminUnlocked: boolean): boolean {
  if (adminUnlocked) return true;
  if (!auth?.authenticated) return false;
  return Boolean(auth.isAdmin || auth.isOwner || (auth.permissions && auth.permissions.length > 0));
}

export interface AdminNavGate {
  /** ส่วนนี้ต้องเป็นเจ้าของร้านเท่านั้น */
  ownerOnly?: boolean;
  /** ส่วนนี้ต้องมีสิทธิ์ทีมงานตัวนี้ (เจ้าของร้านผ่านเสมอ) */
  perm?: string;
}

export function canSeeAdminSection(
  gate: AdminNavGate,
  isOwner: boolean,
  permissions: string[]
): boolean {
  if (gate.ownerOnly) return isOwner;
  if (gate.perm) return isOwner || permissions.includes(gate.perm);
  return true;
}

// ---- ตัวช่วยแสดงผลหลังบ้าน: ค้นเมนู ตัดรายการซ้ำ และแปลงคำภายในเป็นไทย ----
// ค่าที่ส่งให้ระบบ (รหัสแพ็ก รหัสสินค้า เส้นทางภาพ) ยังใช้ค่าเดิมทุกอย่าง
// ตรงนี้แปลงเฉพาะข้อความที่คนเห็นเท่านั้น

/** ตัดรายการซ้ำตาม id เก็บตัวแรกที่เจอ (ห้อง/ยศจาก Discord บางทีส่งซ้ำมา) */
export function dedupeById<T extends { id: string }>(items: T[] | null | undefined): T[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = String(item?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export interface AdminNavSearchItem {
  id: string;
  label: string;
  keywords: string;
  tab: string;
}

function normalizeSearchText(text: string): string {
  return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * ค้นเมนูแอดมินจากทุกแท็บที่ผู้ใช้มีสิทธิ์เห็น (รายการที่ส่งเข้ามาต้องกรองสิทธิ์แล้ว)
 * คำค้นอย่าง "สินค้า" หรือ "สต็อก" ต้องเจอเมนูสินค้าและสต็อกคีย์
 * แม้ตอนนี้จะอยู่แท็บตั้งค่าเซิร์ฟก็ตาม ผลลัพธ์ตัดซ้ำตามแท็บ+id
 */
export function searchAdminNavItems<T extends AdminNavSearchItem>(items: T[], query: string): T[] {
  const q = normalizeSearchText(query);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = `${item.tab}:${item.id}`;
    if (seen.has(key)) continue;
    if (q && !normalizeSearchText(`${item.label} ${item.keywords}`).includes(q)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export interface CustomerSearchLike {
  id: string;
  username?: string;
  displayName?: string;
  contact?: string;
  lastOrderRef?: string;
}

/**
 * ผลค้นลูกค้าต้องตรงกับคำค้นจริงเท่านั้น กันรายชื่อไม่เกี่ยวโผล่แล้วหาย
 * ค้นด้วยชื่อผู้ใช้ ชื่อแสดง ช่องทางติดต่อ รหัสบัญชี หรือเลขออเดอร์ล่าสุด
 */
export function customerMatchesQuery(user: CustomerSearchLike, query: string): boolean {
  const q = normalizeSearchText(query).replace(/^@/, '');
  if (!q) return false;
  const fields = [user.username, user.displayName, user.contact, user.id, user.lastOrderRef];
  return fields.some(field => normalizeSearchText(String(field || '')).replace(/^@/, '').includes(q));
}

export interface RoleShopItemLike {
  id?: string;
  roleId: string;
  title?: string;
  price?: number;
  durationDays?: number;
}

/**
 * ขั้นตอนเปิดขายยศจะถือว่าเสร็จก็ต่อเมื่อเลือกยศแล้วและบันทึกจริง
 * คือรายการในฟอร์มต้องตรงกับชุดที่บันทึกไว้ล่าสุดทุกช่อง
 * แค่กดเพิ่มรายการหรือเลือกยศค้างไว้ยังไม่นับ
 */
export function isRoleShopStepReady(
  savedItems: RoleShopItemLike[] | null | undefined,
  currentItems: RoleShopItemLike[] | null | undefined
): boolean {
  const saved = (savedItems || []).filter(item => String(item?.roleId || '').trim());
  const current = currentItems || [];
  if (saved.length === 0 || current.length !== saved.length) return false;
  return saved.every((item, idx) => {
    const now = current[idx];
    return (
      String(now?.roleId || '') === String(item.roleId || '') &&
      String(now?.title || '') === String(item.title || '') &&
      Number(now?.price || 0) === Number(item.price || 0) &&
      Number(now?.durationDays || 0) === Number(item.durationDays || 0)
    );
  });
}

/**
 * โหลดหลังบ้านครั้งแรกแล้วข้อมูลว่างผิดปกติหรือไม่ ใช้ตัดสินใจลองโหลดซ้ำอีกครั้งเดียว
 * ว่างทุกอย่างพร้อมกัน (ออเดอร์ คูปอง สินค้า สรุปยอด) ทั้งที่ปลดล็อกแล้ว
 * มักเป็นจังหวะข้อมูลยังมาไม่ถึง ไม่ใช่ร้านว่างจริง
 */
export function isSuspiciouslyEmptyOwnerLoad(snapshot: {
  authenticated: boolean;
  orders: number;
  coupons: number;
  stock: number;
  hasAnalytics: boolean;
  botStatusKnown: boolean;
}): boolean {
  if (!snapshot.authenticated) return false;
  if (!snapshot.botStatusKnown) return true;
  return snapshot.orders === 0 && snapshot.coupons === 0 && snapshot.stock === 0 && !snapshot.hasAnalytics;
}

const INTERNAL_TEXT_THAI: [RegExp, string][] = [
  [/Owner Full Access/gi, 'เจ้าของร้าน (สิทธิ์เต็ม)'],
  [/Retry DeCoS/gi, 'ลองส่งกรอบโปรไฟล์ซ้ำ'],
  [/Customer 360/gi, 'ข้อมูลลูกค้า'],
  [/Action Queue/gi, 'คิวงานเร่งด่วน'],
  [/Audit Logs?/gi, 'บันทึกการทำงาน'],
  [/\bRBAC\b/gi, 'สิทธิ์ตามบทบาท'],
  [/admin_login_failed/gi, 'เข้าสู่ระบบหลังบ้านไม่สำเร็จ'],
  [/admin_unlock_failed/gi, 'ปลดล็อกหลังบ้านไม่สำเร็จ'],
  [/admin_unlock/gi, 'ปลดล็อกหลังบ้าน'],
  [/user_login/gi, 'ลูกค้าเข้าสู่ระบบ'],
  [/mystery_chest/gi, 'เปิดหีบสมบัติ'],
  [/plan_studio_30d/gi, 'แพ็กสตูดิโอ 30 วัน'],
  [/plan_pro_30d/gi, 'แพ็กโปร 30 วัน'],
  [/ai_ultra_1m/gi, 'แพ็ก AI ใหญ่สุด'],
  [/ai_pro_250k/gi, 'แพ็ก AI โปร'],
  [/ai_starter_50k/gi, 'แพ็ก AI เริ่มต้น'],
  [/\/banner\/aurora\.svg/gi, 'ภาพปกสำเร็จรูป (แสงเหนือ)'],
  [/\/banner\/cosmos\.svg/gi, 'ภาพปกสำเร็จรูป (อวกาศ)']
];

/** แปลงข้อความภายในที่หลุดมาแสดงให้เป็นไทยธรรมชาติ โดยไม่แตะค่าที่ส่งระบบ */
export function thaiInternalText(text: string | null | undefined): string {
  let out = String(text || '');
  for (const [pattern, replacement] of INTERNAL_TEXT_THAI) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const STAFF_ROLE_THAI: Record<string, string> = {
  owner: 'เจ้าของร้าน',
  'owner full access': 'เจ้าของร้าน (สิทธิ์เต็ม)',
  manager: 'ผู้จัดการ',
  cashier: 'คนตรวจสลิปและเคลม',
  support: 'คนดูแลลูกค้า',
  staff: 'ทีมงาน',
  none: 'ไม่มีสิทธิ์'
};

export function thaiStaffRole(role: string | null | undefined): string {
  const key = String(role || '').trim().toLowerCase();
  return STAFF_ROLE_THAI[key] || thaiInternalText(String(role || ''));
}

const STAFF_PERM_THAI: Record<string, string> = {
  orders: 'จัดการออเดอร์',
  stock: 'จัดการสินค้าและสต็อก',
  coupons: 'จัดการคูปอง',
  tickets: 'จัดการตั๋วช่วยเหลือ',
  claims: 'จัดการเคลมประกัน',
  refunds: 'คืนเงินเข้ากระเป๋าเงิน'
};

export function thaiStaffPerm(perm: string): string {
  return STAFF_PERM_THAI[String(perm || '').trim()] || thaiInternalText(perm);
}

/** ชื่อเรียกภาพจากเส้นทางที่เก็บไว้ ไม่โชว์เส้นทางดิบให้ผู้ใช้เห็น */
export function imagePathLabel(path: string | null | undefined): string {
  const value = String(path || '').trim();
  if (!value) return 'ยังไม่ได้เลือกรูป';
  const known = thaiInternalText(value);
  if (known !== value) return known;
  if (/^https?:\/\//i.test(value)) return 'รูปจากลิงก์ภายนอก';
  if (value.startsWith('/uploads/') || value.startsWith('uploads/')) return 'รูปที่อัปโหลดไว้';
  if (value.startsWith('/banner/')) return 'ภาพปกสำเร็จรูปของร้าน';
  return 'รูปที่ตั้งไว้';
}

/** ชื่อเรียกสินค้าจากรหัสภายใน คืนค่าว่างถ้าเป็นรหัสทั่วไป (ให้ใช้ชื่อสินค้าแทน) */
export function productCodeLabel(code: string | null | undefined): string {
  const value = String(code || '').trim();
  if (!value) return '';
  const known = thaiInternalText(value);
  return known !== value ? known : '';
}

/** โชว์รหัสยาวแบบย่อท้าย 4 ตัว ไม่วางเลขเต็มบนหน้าจอ */
export function shortIdLabel(id: string | null | undefined): string {
  const value = String(id || '').trim();
  if (!value) return '';
  return value.length > 6 ? `#${value.slice(-4)}` : value;
}
