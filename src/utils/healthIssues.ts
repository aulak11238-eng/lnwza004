// ผลตรวจสุขภาพเซิร์ฟจากเซิร์ฟเวอร์มาเป็นก้อนข้อมูล { level, id, title, detail, fix, action }
// ห้ามเอาไปวางลงหน้าจอตรง ๆ React จะพังทั้งหน้า (error #31)
// ตัวนี้แปลงทุกแบบที่อาจได้รับให้เป็นการ์ดข้อความล้วนก่อนแสดงเสมอ

export type HealthLevel = 'critical' | 'warn' | 'tip';

export interface HealthIssueCard {
  key: string;
  level: HealthLevel;
  levelLabel: string;
  title: string;
  detail: string;
  fix: string;
  action: string | null;
  actionLabel: string | null;
}

const LEVEL_LABEL: Record<HealthLevel, string> = {
  critical: 'ต้องแก้ด่วน',
  warn: 'ควรแก้',
  tip: 'แนะนำ'
};

const LEVEL_ORDER: Record<HealthLevel, number> = { critical: 0, warn: 1, tip: 2 };

// ปุ่มบนการ์ดพาไปจุดที่แก้เรื่องนั้นได้จริง ไม่ปล่อยให้อ่านแล้วต้องหาเอง
const ACTION_LABEL: Record<string, string> = {
  organize: 'ไปจัดหมวดหมู่ห้อง',
  decorate: 'ไปตกแต่งชื่อห้อง',
  'card-rules': 'ไปทำการ์ดกฎเซิร์ฟ',
  topics: 'ไปเขียนคำอธิบายห้อง'
};

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanLevel(value: unknown): HealthLevel {
  return value === 'critical' || value === 'warn' || value === 'tip' ? value : 'tip';
}

function toCard(raw: unknown, index: number): HealthIssueCard | null {
  if (typeof raw === 'string') {
    const title = raw.trim();
    if (!title) return null;
    return {
      key: `text-${index}-${title.slice(0, 40)}`,
      level: 'tip',
      levelLabel: LEVEL_LABEL.tip,
      title,
      detail: '',
      fix: '',
      action: null,
      actionLabel: null
    };
  }
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const title = cleanText(item.title) || cleanText(item.message) || cleanText(item.detail);
  if (!title) return null;
  const level = cleanLevel(item.level);
  const action = cleanText(item.action) || null;
  const detail = cleanText(item.detail) === title ? '' : cleanText(item.detail);
  return {
    key: `${cleanText(item.id) || 'issue'}-${index}-${title.slice(0, 40)}`,
    level,
    levelLabel: LEVEL_LABEL[level],
    title,
    detail,
    fix: cleanText(item.fix),
    action,
    actionLabel: action ? ACTION_LABEL[action] || 'ไปตั้งค่า' : null
  };
}

/**
 * รวมรายการปัญหาจากหลายแหล่ง (สุขภาพโครงสร้าง + ความปลอดภัย)
 * ตัดหัวข้อซ้ำ เรียงเรื่องด่วนขึ้นก่อน คืนการ์ดข้อความล้วนพร้อมแสดง
 */
export function normalizeHealthIssues(...lists: unknown[]): HealthIssueCard[] {
  const cards: HealthIssueCard[] = [];
  const seenTitles = new Set<string>();
  let index = 0;
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const card = toCard(raw, index++);
      if (!card) continue;
      const dedupeKey = card.title.toLowerCase();
      if (seenTitles.has(dedupeKey)) continue;
      seenTitles.add(dedupeKey);
      cards.push(card);
    }
  }
  return cards
    .map((card, order) => ({ card, order }))
    .sort((a, b) => LEVEL_ORDER[a.card.level] - LEVEL_ORDER[b.card.level] || a.order - b.order)
    .map(({ card }) => card);
}
