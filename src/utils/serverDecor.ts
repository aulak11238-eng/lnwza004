import type { Blueprint, BlueprintChannel } from '../types';

export type ServerDecorStyleId =
  | 'royal_frame'
  | 'minimal_box'
  | 'bracket_pro'
  | 'pastel_ribbon'
  | 'cyber_grid'
  | 'classic_clean';

export type RolePaletteId =
  | 'royal_rose'
  | 'cyber_neon'
  | 'matcha_cafe'
  | 'esports_crimson'
  | 'mono_obsidian';

export interface ServerDecorStyleDef {
  id: ServerDecorStyleId;
  label: string;
  sampleCat: string;
  sampleCh: string;
  catWrap: (name: string) => string;
  textPrefix: string;
  voicePrefix: string;
  roleWrap: (name: string) => string;
  dividerTemplate: (label: string) => string;
}

export interface RolePaletteDef {
  id: RolePaletteId;
  label: string;
  themeColor: string;
  colors: [string, string, string, string, string];
}

export interface PresetBlueprintEntry {
  id: string;
  category: 'shop' | 'community' | 'gaming' | 'work';
  label: string;
  summary: string;
  blueprint: Blueprint;
}

const SMALL_CAPS_MAP: Record<string, string> = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 's', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

const REVERSE_SMALL_CAPS: Record<string, string> = {
  ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ғ: 'f', ɢ: 'g', ʜ: 'h', ɪ: 'i',
  ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ǫ: 'q', ʀ: 'r',
  ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z'
};

export function toSmallCaps(text: string): string {
  return String(text || '').replace(/[A-Za-z]/g, ch => SMALL_CAPS_MAP[ch.toLowerCase()] || ch);
}

export function fromSmallCaps(text: string): string {
  return Array.from(String(text || ''))
    .map(ch => REVERSE_SMALL_CAPS[ch] || ch)
    .join('');
}

export const DECOR_STYLES: ServerDecorStyleDef[] = [
  {
    id: 'royal_frame',
    label: 'กรอบหรู 『 』 ✦',
    sampleCat: '✦ ━━ 『 ข้อมูลร้านค้า 』 ━━ ✦',
    sampleCh: '◈・ยืนยันตัวตน',
    catWrap: name => `✦ ━━ 『 ${name} 』 ━━ ✦`,
    textPrefix: '◈・',
    voicePrefix: '🔊・',
    roleWrap: name => `✦・${name}`,
    dividerTemplate: label => (label ? `─── ✦ :: ${label} :: ✦ ───` : '────────── ✦ ──────────')
  },
  {
    id: 'minimal_box',
    label: 'เส้นกล่อง ╭─〔 〕┃',
    sampleCat: '╭───〔 หน้าร้านค้า 〕───╮',
    sampleCh: '┃・รายการสินค้า',
    catWrap: name => `╭───〔 ${name} 〕───╮`,
    textPrefix: '┃・',
    voicePrefix: '🔊┃',
    roleWrap: name => `〔 ${name} 〕`,
    dividerTemplate: label => (label ? `├━━━ ${label} ━━━┤` : '├──────── ◈ ────────┤')
  },
  {
    id: 'bracket_pro',
    label: 'กรอบคม 【 】 ▸',
    sampleCat: '【 ข้อมูลแคลน 】',
    sampleCh: '▸・หาตี้ลงแรงค์',
    catWrap: name => `【 ${name} 】`,
    textPrefix: '▸・',
    voicePrefix: '🔊・',
    roleWrap: name => `[ ${name} ]`,
    dividerTemplate: label => (label ? `━━━━━ ▸ ${label} ━━━━━` : '━━━━━━━ ▸ ━━━━━━━')
  },
  {
    id: 'pastel_ribbon',
    label: 'ละมุน 「 」 ♡',
    sampleCat: '♡ · 「 ห้องนั่งชิล 」 · ♡',
    sampleCh: '˚ʚ・พูดคุยทั่วไป',
    catWrap: name => `♡ · 「 ${name} 」 · ♡`,
    textPrefix: '˚ʚ・',
    voicePrefix: '🫧・',
    roleWrap: name => `♡・${name}`,
    dividerTemplate: label => (label ? `₊˚ ── ${label} ── ₊˚` : '₊˚ ─── ♡ ─── ₊˚')
  },
  {
    id: 'cyber_grid',
    label: 'เทค // ◈ :: ›',
    sampleCat: '// ◈ :: DEV HUB',
    sampleCh: '›・changelog',
    catWrap: name => `// ◈ :: ${name}`,
    textPrefix: '›・',
    voicePrefix: '🔊 :: ',
    roleWrap: name => `◈ ${name}`,
    dividerTemplate: label => (label ? `// ── ${label} ── //` : '// ────────────── //')
  },
  {
    id: 'classic_clean',
    label: 'เรียบสะอาด (ไม่มีกรอบ)',
    sampleCat: 'ข้อมูลและกติกา',
    sampleCh: 'ยืนยันตัวตน',
    catWrap: name => name,
    textPrefix: '',
    voicePrefix: '',
    roleWrap: name => name,
    dividerTemplate: label => (label ? `--- ${label} ---` : '----------------')
  }
];

export const ROLE_PALETTES: RolePaletteDef[] = [
  {
    id: 'royal_rose',
    label: 'Royal Rose Gold',
    themeColor: '#e12d84',
    colors: ['#fbbf24', '#e12d84', '#f472b6', '#38bdf8', '#94a3b8']
  },
  {
    id: 'cyber_neon',
    label: 'Midnight Neon',
    themeColor: '#22d3ee',
    colors: ['#f472b6', '#818cf8', '#22d3ee', '#34d399', '#64748b']
  },
  {
    id: 'matcha_cafe',
    label: 'Cozy Cafe Pastel',
    themeColor: '#f472b6',
    colors: ['#fb7185', '#fcd34d', '#6ee7b7', '#93c5fd', '#a1a1aa']
  },
  {
    id: 'esports_crimson',
    label: 'Esports Crimson',
    themeColor: '#ef4444',
    colors: ['#ef4444', '#f97316', '#38bdf8', '#eab308', '#94a3b8']
  },
  {
    id: 'mono_obsidian',
    label: 'Monochrome Obsidian',
    themeColor: '#ffffff',
    colors: ['#ffffff', '#e4e4e7', '#a1a1aa', '#71717a', '#52525b']
  }
];

const WRAP_PATTERNS: RegExp[] = [
  /^✦\s*━━\s*『\s*(.+?)\s*』\s*━━\s*✦$/,
  /^╭───〔\s*(.+?)\s*〕───╮$/,
  /^【\s*(.+?)\s*】$/,
  /^♡\s*·\s*「\s*(.+?)\s*」\s*·\s*♡$/,
  /^「\s*(.+?)\s*」$/,
  /^『\s*(.+?)\s*』$/,
  /^〔\s*(.+?)\s*〕$/,
  /^\[\s*(.+?)\s*\]$/,
  /^\/\/\s*◈\s*::\s*(.+)$/
];

const PREFIX_STRIP_RE = /^(?:[◈┃▸›•・|✦♡◈👑🛡️✨🎮📌🛒💬🔒👋⚔️🎧🌸☕🛍️💎🎫📢🔥🫧🔊📖⚙️]+[\s・:|]*)+/u;

export function isDividerChannelName(name: string): boolean {
  const s = String(name || '').trim();
  return /^([─━├\-\/₊]|───)/.test(s);
}

export function stripNameDecorations(raw: string): string {
  let text = fromSmallCaps(String(raw || '').trim());
  for (const pat of WRAP_PATTERNS) {
    const m = text.match(pat);
    if (m && m[1]) {
      text = m[1].trim();
      break;
    }
  }
  text = text.replace(PREFIX_STRIP_RE, '').trim();
  text = text.replace(/\s*[╯╮✦]+\s*$/u, '').trim();
  return text || String(raw || '').trim();
}

export function applyRolePalette(bp: Blueprint, paletteId: RolePaletteId): Blueprint {
  const palette = ROLE_PALETTES.find(p => p.id === paletteId);
  if (!palette) return bp;
  const pickColor = (perm: string, idx: number) => {
    if (perm === 'admin') return palette.colors[0];
    if (perm === 'staff') return palette.colors[1];
    if (perm === 'vip') return palette.colors[2];
    return idx % 2 === 0 ? palette.colors[3] : palette.colors[4];
  };
  return {
    ...bp,
    themeColor: palette.themeColor,
    roles: bp.roles.map((r, idx) => ({
      ...r,
      color: pickColor(r.perm, idx)
    }))
  };
}

export function applyServerDecorStyle(
  bp: Blueprint,
  styleId: ServerDecorStyleId,
  options: { smallCaps?: boolean; paletteId?: RolePaletteId } = {}
): Blueprint {
  const def = DECOR_STYLES.find(s => s.id === styleId) || DECOR_STYLES[0];
  const formatText = (clean: string) => (options.smallCaps ? toSmallCaps(clean) : clean);

  let next: Blueprint = {
    ...bp,
    cats: bp.cats.map(cat => {
      const baseCat = stripNameDecorations(cat.name);
      return {
        ...cat,
        name: def.catWrap(formatText(baseCat)),
        chs: cat.chs.map(ch => {
          if (isDividerChannelName(ch.name)) {
            const inner = String(ch.name).replace(/[─━├┤\/₊˚✦◈▸♡:\s\-]+/gu, ' ').trim();
            return { ...ch, name: def.dividerTemplate(inner ? formatText(inner) : '') };
          }
          const baseCh = stripNameDecorations(ch.name);
          const prefix = ch.type === 'voice' ? def.voicePrefix : def.textPrefix;
          return {
            ...ch,
            name: `${prefix}${formatText(baseCh)}`
          };
        })
      };
    }),
    roles: bp.roles.map(r => {
      const baseRole = stripNameDecorations(r.name);
      return {
        ...r,
        name: def.roleWrap(formatText(baseRole))
      };
    })
  };

  if (options.paletteId) {
    next = applyRolePalette(next, options.paletteId);
  }
  return next;
}

export function createDividerChannel(
  styleId: ServerDecorStyleId,
  label = ''
): BlueprintChannel {
  const def = DECOR_STYLES.find(s => s.id === styleId) || DECOR_STYLES[0];
  return {
    name: def.dividerTemplate(label.trim()),
    type: 'text',
    access: 'member',
    tag: '',
    topic: 'เส้นคั่นหมวดหมู่ตกแต่งแถบห้อง'
  };
}

export const CURATED_SERVER_BLUEPRINTS: PresetBlueprintEntry[] = [
  {
    id: 'luxury_shop',
    category: 'shop',
    label: 'ร้านค้าพรีเมียม & ตั๋วสั่งซื้อ',
    summary: '5 หมวด · 12 ห้อง · 5 ยศ — กรอบ 『 』 พร้อม verify, ticket, เครดิตลูกค้า และห้องบันทึกยอดขาย',
    blueprint: {
      themeColor: '#e12d84',
      cats: [
        {
          name: '✦ ━━ 『 ᴡᴇʟᴄᴏᴍᴇ & ʀᴜʟᴇs 』 ━━ ✦',
          chs: [
            { name: '◈・กฎกติการ้านค้า', type: 'text', access: 'public', tag: '', topic: 'อ่านกติกาการซื้อขาย การรับประกันสินค้า และเงื่อนไขก่อนสั่งซื้อ' },
            { name: '◈・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify', topic: 'กดปุ่มยืนยันตัวตนเพื่อเปิดดูรายการสินค้าและห้องเปิด Ticket' },
            { name: '◈・ประกาศอัปเดตสต็อก', type: 'text', access: 'public', tag: '', topic: 'แจ้งเตือนสินค้าเข้าใหม่ โปรโมชั่น Flash Sale และคูปองส่วนลด' }
          ]
        },
        {
          name: '✦ ━━ 『 sʜᴏᴘ & sᴛᴏᴄᴋ 』 ━━ ✦',
          chs: [
            { name: '◈・รายการสินค้าทั้งหมด', type: 'text', access: 'member', tag: '', topic: 'ตรวจสอบราคาและรายละเอียดแพ็กเกจทั้งหมดของทางร้าน' },
            { name: '◈・โปรโมชั่น-ғʟᴀsʜ-sᴀʟᴇ', type: 'text', access: 'member', tag: '', topic: 'รวมดีลพิเศษและโค้ดส่วนลดประจำสัปดาห์' },
            { name: '◈・วิธีชำระเงิน-เติมเครดิต', type: 'text', access: 'member', tag: '', topic: 'PromptPay QR · ซองอั่งเปา TrueMoney · ระบบ Wallet อัตโนมัติ' }
          ]
        },
        {
          name: '✦ ━━ 『 ᴛɪᴄᴋᴇᴛ & ᴠᴏᴜᴄʜ 』 ━━ ✦',
          chs: [
            { name: '◈・เปิดตั๋วสั่งซื้อ-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket', topic: 'กดเปิด Ticket เพื่อติดต่อแอดมิน แจ้งโอนเงิน หรือเคลมสินค้าประกัน' },
            { name: '◈・รีวิวเครดิตร้าน-ᴠᴏᴜᴄʜ', type: 'text', access: 'member', tag: '', topic: 'รวมรีวิวจากผู้ซื้อจริงที่รับสินค้าเรียบร้อยแล้ว' }
          ]
        },
        {
          name: '✦ ━━ 『 ᴄᴏᴍᴍᴜɴɪᴛʏ 』 ━━ ✦',
          chs: [
            { name: '◈・พูดคุยลูกค้าทั่วไป', type: 'text', access: 'member', tag: '' },
            { name: '🔊・นั่งคุยสอบถาม', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '✦ ━━ 『 sᴛᴀғғ ʜǫ 』 ━━ ✦',
          chs: [
            { name: '◈・แจ้งเตือนออเดอร์-ᴏʀᴅᴇʀs', type: 'text', access: 'staff', tag: '', topic: 'ล็อกรายการคำสั่งซื้อและการตรวจสอบสลิปอัตโนมัติ' },
            { name: '◈・บันทึกแชท-ᴛɪᴄᴋᴇᴛ-ʟᴏɢs', type: 'text', access: 'staff', tag: '', topic: 'เก็บไฟล์ประวัติแชทเมื่อปิดห้อง Ticket' }
          ]
        }
      ],
      roles: [
        { name: '✦・Owner', color: '#fbbf24', perm: 'admin' },
        { name: '✦・Admin & Support', color: '#38bdf8', perm: 'staff' },
        { name: '✦・VIP Member', color: '#e12d84', perm: 'vip' },
        { name: '✦・Verified Buyer', color: '#f472b6', perm: 'vip' },
        { name: '✦・Member', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'cozy_cafe',
    category: 'community',
    label: 'คอมมูนิตี้คาเฟ่ & นั่งชิล',
    summary: '4 หมวด · 13 ห้อง · 5 ยศ — สไตล์ละมุน 「 」 เหมาะกับสายคุยเล่น ฟังเพลง ดูหนัง และทำกิจกรรม',
    blueprint: {
      themeColor: '#f472b6',
      cats: [
        {
          name: '♡ · 「 ʟᴏʙʙʏ & ᴡᴇʟᴄᴏᴍᴇ 」 · ♡',
          chs: [
            { name: '˚ʚ・กฎระเบียบคาเฟ่', type: 'text', access: 'public', tag: '', topic: 'อยู่ร่วมกันอย่างสุภาพ เคารพซึ่งกันและกัน' },
            { name: '˚ʚ・รับบัตรเข้าคาเฟ่-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify', topic: 'กดยืนยันตัวตนเพื่อปลดล็อกห้องแชททั้งหมด' },
            { name: '˚ʚ・แนะนำตัวสมาชิกใหม่', type: 'text', access: 'member', tag: '', topic: 'พิมพ์ชื่อเล่น สไตล์ที่ชอบ และทักทายเพื่อนใหม่' }
          ]
        },
        {
          name: '♡ · 「 ᴄᴀғᴇ ʟᴏᴜɴɢᴇ 」 · ♡',
          chs: [
            { name: '˚ʚ・ห้องแชทหลัก', type: 'text', access: 'member', tag: '' },
            { name: '˚ʚ・มีมและรูปภาพ', type: 'text', access: 'member', tag: '' },
            { name: '˚ʚ・แนะนำเพลง-ᴘʟᴀʏʟɪsᴛ', type: 'text', access: 'member', tag: '' },
            { name: '˚ʚ・ติดต่อผู้ดูแล-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket', topic: 'แจ้งปัญหา สมัครสตาฟ หรือขอความช่วยเหลือ' }
          ]
        },
        {
          name: '♡ · 「 ᴠᴏɪᴄᴇ ᴛᴀʙʟᴇs 」 · ♡',
          chs: [
            { name: '🫧・โต๊ะกาแฟ 01', type: 'voice', access: 'member', tag: '' },
            { name: '🫧・โต๊ะกาแฟ 02', type: 'voice', access: 'member', tag: '' },
            { name: '🫧・โรงหนังดูดึก', type: 'voice', access: 'member', tag: '' },
            { name: '🫧・ห้องฟังเพลง-ʟᴏғɪ', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '♡ · 「 sᴛᴀғғ ᴅᴇsᴋ 」 · ♡',
          chs: [
            { name: '˚ʚ・ห้องประชุมทีมงาน', type: 'text', access: 'staff', tag: '' },
            { name: '˚ʚ・mod-audit-logs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '♡・Cafe Owner', color: '#fb7185', perm: 'admin' },
        { name: '♡・Barista Mod', color: '#fcd34d', perm: 'staff' },
        { name: '♡・VIP Regular', color: '#6ee7b7', perm: 'vip' },
        { name: '♡・Server Booster', color: '#93c5fd', perm: 'vip' },
        { name: '♡・Cafe Guest', color: '#a1a1aa', perm: 'member' }
      ]
    }
  },
  {
    id: 'esports_clan',
    category: 'gaming',
    label: 'แคลนเกม & Esports 5v5',
    summary: '4 หมวด · 13 ห้อง · 5 ยศ — กรอบคม 【 】 จัดห้อง Scrim, LFG, ห้องเสียง Squad และโค้ชทีม',
    blueprint: {
      themeColor: '#ef4444',
      cats: [
        {
          name: '【 ʜᴇᴀᴅǫᴜᴀʀᴛᴇʀs 】',
          chs: [
            { name: '▸・ยืนยันเข้าแคลน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify', topic: 'กดยืนยันตัวตนเพื่อเข้าสู่ห้องหาตี้และลงซ้อมวอร์' },
            { name: '▸・ตารางแข่ง-sᴄʀɪᴍ-ɴᴏᴛɪᴄᴇ', type: 'text', access: 'member', tag: '', topic: 'ประกาศนัดซ้อมทีมและรายการทัวร์นาเมนต์' },
            { name: '▸・สมัครเข้าทีม-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket', topic: 'เปิด Ticket ส่งโปรไฟล์ Rank เพื่อเทสต์เข้าทีมหลัก' }
          ]
        },
        {
          name: '【 ᴍᴀᴛᴄʜᴍᴀᴋɪɴɢ & ᴄʟɪᴘs 】',
          chs: [
            { name: '▸・หาตี้ลงแรงค์-ʟғɢ', type: 'text', access: 'member', tag: '', topic: 'แจ้ง Rank, Role และจำนวนคนที่ขาด' },
            { name: '▸・ไฮไลต์-ʜɪɢʜʟɪɢʜᴛs', type: 'text', access: 'member', tag: '' },
            { name: '▸・แชร์ตั้งค่า-ᴄʀᴏssʜᴀɪʀs', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '【 ᴠᴏɪᴄᴇ ʟᴏʙʙʏ 】',
          chs: [
            { name: '🔊・Main Comms 01', type: 'voice', access: 'member', tag: '' },
            { name: '🔊・Squad Alpha 5v5', type: 'voice', access: 'member', tag: '' },
            { name: '🔊・Squad Bravo 5v5', type: 'voice', access: 'member', tag: '' },
            { name: '🔊・Duo / Chill', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '【 ᴄᴏᴀᴄʜ & sᴛᴀғғ 】',
          chs: [
            { name: '▸・ห้องวางแผนโค้ช', type: 'text', access: 'staff', tag: '' },
            { name: '▸・admin-logs', type: 'text', access: 'staff', tag: '' },
            { name: '🔊・Coach Review Room', type: 'voice', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '[ Team Owner ]', color: '#ef4444', perm: 'admin' },
        { name: '[ Coach / Captain ]', color: '#f97316', perm: 'staff' },
        { name: '[ Pro Roster ]', color: '#eab308', perm: 'vip' },
        { name: '[ Academy ]', color: '#38bdf8', perm: 'vip' },
        { name: '[ Clan Member ]', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'creator_studio',
    category: 'community',
    label: 'ครีเอเตอร์ & สตรีมเมอร์',
    summary: '4 หมวด · 12 ห้อง · 5 ยศ — ห้องแจ้งไลฟ์สด Fan Art แชทสมาชิก Sub/Membership และมอดูเลเตอร์',
    blueprint: {
      themeColor: '#a855f7',
      cats: [
        {
          name: '╭───〔 ɪɴғᴏ & ʟɪᴠᴇ 〕───╮',
          chs: [
            { name: '┃・กฎช่องและคอมมู', type: 'text', access: 'public', tag: '' },
            { name: '┃・ยืนยันตัวตน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
            { name: '┃・แจ้งเตือนไลฟ์สด-ɢᴏ-ʟɪᴠᴇ', type: 'text', access: 'public', tag: '', topic: 'แจ้งเตือนเมื่อเปิดสตรีมหรืออัปโหลดคลิปใหม่' },
            { name: '┃・ตารางสตรีมประจำสัปดาห์', type: 'text', access: 'public', tag: '' }
          ]
        },
        {
          name: '╭───〔 ғᴀɴ ᴢᴏɴᴇ 〕───╮',
          chs: [
            { name: '┃・คุยหลังสตรีม', type: 'text', access: 'member', tag: '' },
            { name: '┃・ส่งงาน-ғᴀɴ-ᴀʀᴛ', type: 'text', access: 'member', tag: '' },
            { name: '┃・คลิปตลกและมีมช่อง', type: 'text', access: 'member', tag: '' },
            { name: '┃・ติดต่องาน-สปอนเซอร์', type: 'text', access: 'member', tag: 'ticket', topic: 'กดเปิด Ticket สำหรับงานโฆษณาหรือ Collab' }
          ]
        },
        {
          name: '╭───〔 sᴜʙ & ᴠᴏɪᴄᴇ 〕───╮',
          chs: [
            { name: '🔊┃ห้องเล่นเกมกับคนดู', type: 'voice', access: 'member', tag: '' },
            { name: '🔊┃ห้องจัดกิจกรรม-Q&A', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '╭───〔 ᴍᴏᴅᴇʀᴀᴛᴏʀs 〕───╮',
          chs: [
            { name: '┃・mod-chat', type: 'text', access: 'staff', tag: '' },
            { name: '┃・stream-logs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '〔 Creator 〕', color: '#fbbf24', perm: 'admin' },
        { name: '〔 Stream Mod 〕', color: '#38bdf8', perm: 'staff' },
        { name: '〔 VIP / Sponsor 〕', color: '#e12d84', perm: 'vip' },
        { name: '〔 Subscriber 〕', color: '#c084fc', perm: 'vip' },
        { name: '〔 Follower 〕', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'fivem_roleplay',
    category: 'gaming',
    label: 'เซิร์ฟ Roleplay (FiveM / Town)',
    summary: '4 หมวด · 12 ห้อง · 5 ยศ — โครงเมือง RP ตรวจ Whitelist แจ้งประกาศเมือง หน่วยงาน และสภา',
    blueprint: {
      themeColor: '#38bdf8',
      cats: [
        {
          name: '// ◈ :: ᴄɪᴛʏ ɪᴍᴍɪɢʀᴀᴛɪᴏɴ',
          chs: [
            { name: '›・กฎเมืองและข้อบังคับ', type: 'text', access: 'public', tag: '', topic: 'กฎ RP พื้นฐาน การยิง การอุ้ม และบทลงโทษ' },
            { name: '›・รับบัตรประชาชน-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
            { name: '›・สอบเข้าเมือง-ᴡʜɪᴛᴇʟɪsᴛ', type: 'text', access: 'public', tag: 'ticket', topic: 'กดเปิด Ticket เพื่อนัดสัมภาษณ์หรือแก้ปัญหาเข้าเมือง' }
          ]
        },
        {
          name: '// ◈ :: ᴄɪᴛʏ ʜᴀʟʟ',
          chs: [
            { name: '›・ประกาศนายก-ᴘᴀᴛᴄʜ', type: 'text', access: 'member', tag: '' },
            { name: '›・กระดานซื้อขายในเมือง', type: 'text', access: 'member', tag: '' },
            { name: '›・รูปภาพและเรื่องราว-ʀᴘ', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '// ◈ :: ᴅᴇᴘᴀʀᴛᴍᴇɴᴛs & ᴠᴏɪᴄᴇ',
          chs: [
            { name: '›・ประกาศรับสมัคร-หมอ-ตำรวจ', type: 'text', access: 'member', tag: '' },
            { name: '🔊 :: ศาลากลางเมือง', type: 'voice', access: 'member', tag: '' },
            { name: '🔊 :: สอบเข้าเมือง 1', type: 'voice', access: 'member', tag: '' },
            { name: '🔊 :: รอทีมงานช่วยเหลือ', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '// ◈ :: ᴄɪᴛʏ ᴄᴏᴜɴᴄɪʟ',
          chs: [
            { name: '›・บันทึกแบน-เคสผู้เล่น', type: 'text', access: 'staff', tag: '' },
            { name: '›・dev-server-logs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '◈ Mayor / Founder', color: '#fbbf24', perm: 'admin' },
        { name: '◈ City Staff', color: '#38bdf8', perm: 'staff' },
        { name: '◈ Police / EMS Lead', color: '#22d3ee', perm: 'staff' },
        { name: '◈ Gang Boss / VIP', color: '#e12d84', perm: 'vip' },
        { name: '◈ Whitelisted Citizen', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'middleman_market',
    category: 'shop',
    label: 'ตลาดกลางซื้อขาย & ตัวกลาง',
    summary: '4 หมวด · 10 ห้อง · 4 ยศ — มีห้องตรวจคนโกง-แบล็กลิสต์ คิวตัวกลาง ตั๋วปลอดภัย และห้องเครดิต',
    blueprint: {
      themeColor: '#10b981',
      cats: [
        {
          name: '【 ตลาดกลาง & ความปลอดภัย 】',
          chs: [
            { name: '▸・กฎการซื้อขาย-ตัวกลาง', type: 'text', access: 'public', tag: '', topic: 'ห้ามซื้อขายนอกระบบตัวกลางโดยเด็ดขาด' },
            { name: '▸・ยืนยันพ่อค้า-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
            { name: '▸・เช็กบัญชีคนโกง-ʙʟᴀᴄᴋʟɪsᴛ', type: 'text', access: 'public', tag: '', topic: 'รวมรายชื่อและเลขบัญชีต้องห้ามเพื่อป้องกันมิจฉาชีพ' }
          ]
        },
        {
          name: '【 กระดานซื้อขาย 】',
          chs: [
            { name: '▸・ห้องลงขายไอดี-ของเกม', type: 'text', access: 'member', tag: '' },
            { name: '▸・ห้องตั้งรับซื้อ', type: 'text', access: 'member', tag: '' },
            { name: '▸・จ้างฟาร์มและบริการ', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '【 ᴍɪᴅᴅʟᴇᴍᴀɴ ᴛɪᴄᴋᴇᴛ 】',
          chs: [
            { name: '▸・เรียกตัวกลาง-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket', topic: 'กดเปิดห้องแชท 3 ฝ่ายระหว่างผู้ซื้อ ผู้ขาย และตัวกลาง' },
            { name: '▸・เครดิตการส่งมอบสำเร็จ', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '【 ᴠᴏɪᴄᴇ & ᴀᴜᴅɪᴛ 】',
          chs: [
            { name: '🔊・ห้องเจรจาซื้อขาย 1', type: 'voice', access: 'member', tag: '' },
            { name: '▸・หลักฐานเคสตัวกลาง-ʟᴏɢs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '[ เจ้าของตลาดกลาง ]', color: '#fbbf24', perm: 'admin' },
        { name: '[ ตัวกลางประจำ ]', color: '#10b981', perm: 'staff' },
        { name: '[ พ่อค้ายืนยันตัวตน ]', color: '#38bdf8', perm: 'vip' },
        { name: '[ ผู้ซื้อ-ผู้ขาย ]', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'dev_bot_hub',
    category: 'work',
    label: 'สตูดิโอบอท & Dev Hub',
    summary: '4 หมวด · 12 ห้อง · 4 ยศ — สายเขียนโค้ด มีห้องเอกสาร แจ้งบั๊ก ขอความช่วยเหลือเรื่องโค้ด และดูแลระบบ',
    blueprint: {
      themeColor: '#22d3ee',
      cats: [
        {
          name: '// ◈ :: ᴅᴏᴄs & ʀᴇʟᴇᴀsᴇs',
          chs: [
            { name: '›・welcome-and-verify', type: 'text', access: 'public', tag: 'verify' },
            { name: '›・changelog-อัปเดตเวอร์ชัน', type: 'text', access: 'public', tag: '', topic: 'บันทึกการอัปเดตแพตช์และฟีเจอร์ใหม่' },
            { name: '›・api-docs-คู่มือใช้งาน', type: 'text', access: 'member', tag: '' },
            { name: '›・server-status-สถานะบอท', type: 'text', access: 'public', tag: '' }
          ]
        },
        {
          name: '// ◈ :: sᴜᴘᴘᴏʀᴛ & ᴄᴏᴅᴇ',
          chs: [
            { name: '›・ถามตอบปัญหาโค้ด', type: 'text', access: 'member', tag: '' },
            { name: '›・แจ้งบั๊ก-และเสนอไอเดีย', type: 'text', access: 'member', tag: '' },
            { name: '›・เปิดตั๋วติดตั้งบอท-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket' },
            { name: '›・อวดผลงาน-sʜᴏᴡᴄᴀsᴇ', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '// ◈ :: ᴠᴏɪᴄᴇ & ᴘᴀɪʀɪɴɢ',
          chs: [
            { name: '🔊 :: Pair Programming 01', type: 'voice', access: 'member', tag: '' },
            { name: '🔊 :: Tech Talk Stage', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '// ◈ :: sᴛᴀғғ & ᴅᴇᴠᴏᴘs',
          chs: [
            { name: '›・deploy-webhook-alerts', type: 'text', access: 'staff', tag: '' },
            { name: '›・staff-admin-logs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '◈ Lead Maintainer', color: '#22d3ee', perm: 'admin' },
        { name: '◈ Core Contributor', color: '#818cf8', perm: 'staff' },
        { name: '◈ Pro Sponsor', color: '#f472b6', perm: 'vip' },
        { name: '◈ Developer', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'study_cowork',
    category: 'work',
    label: 'กลุ่มติวหนังสือ & Focus Room',
    summary: '4 หมวด · 9 ห้อง · 4 ยศ — จัดห้องเงียบ Pomodoro No-Mic แชร์ชีทสรุป และพี่เลี้ยงติว',
    blueprint: {
      themeColor: '#34d399',
      cats: [
        {
          name: '╭───〔 ɢᴜɪᴅᴇ & ᴠᴇʀɪғʏ 〕───╮',
          chs: [
            { name: '┃・กติกาการอ่านหนังสือร่วมกัน', type: 'text', access: 'public', tag: '' },
            { name: '┃・ลงทะเบียนเข้าห้องเรียน', type: 'text', access: 'public', tag: 'verify' }
          ]
        },
        {
          name: '╭───〔 ɴᴏᴛᴇs & ǫ&ᴀ 〕───╮',
          chs: [
            { name: '┃・คลังชีทสรุปและไฟล์เรียน', type: 'text', access: 'member', tag: '' },
            { name: '┃・ถามโจทย์การบ้าน', type: 'text', access: 'member', tag: '' },
            { name: '┃・ปรึกษารุ่นพี่-ᴛɪᴄᴋᴇᴛ', type: 'text', access: 'member', tag: 'ticket' }
          ]
        },
        {
          name: '╭───〔 ғᴏᴄᴜs ᴠᴏɪᴄᴇ 〕───╮',
          chs: [
            { name: '🔊┃Focus Silent (ห้ามเปิดไมค์)', type: 'voice', access: 'member', tag: '' },
            { name: '🔊┃Pomodoro 25/5', type: 'voice', access: 'member', tag: '' },
            { name: '🔊┃ห้องติวกลุ่มย่อย', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '╭───〔 ᴍᴇɴᴛᴏʀs 〕───╮',
          chs: [
            { name: '┃・mentor-logs', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '〔 Head Tutor 〕', color: '#fbbf24', perm: 'admin' },
        { name: '〔 Mentor 〕', color: '#34d399', perm: 'staff' },
        { name: '〔 Top Streak 〕', color: '#38bdf8', perm: 'vip' },
        { name: '〔 Student 〕', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'mmorpg_raid',
    category: 'gaming',
    label: 'กิลด์ MMORPG & Raid Boss',
    summary: '4 หมวด · 10 ห้อง · 4 ยศ — ห้องจัด Build ตัวละคร ตารางบอส แบ่งปาร์ตี้ Raid 3 ทีม และนายกอง',
    blueprint: {
      themeColor: '#f59e0b',
      cats: [
        {
          name: '✦ ━━ 『 ɢᴜɪʟᴅ ʜᴀʟʟ 』 ━━ ✦',
          chs: [
            { name: '◈・กฎกิลด์และการแบ่ง-ʟᴏᴏᴛ', type: 'text', access: 'public', tag: '' },
            { name: '◈・รับยศสมาชิกกิลด์', type: 'text', access: 'public', tag: 'verify' },
            { name: '◈・ตารางลงบอสประจำสัปดาห์', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '✦ ━━ 『 ʙᴜɪʟᴅs & ᴘᴀʀᴛʏ 』 ━━ ✦',
          chs: [
            { name: '◈・แชร์สายสกิล-ʙᴜɪʟᴅs', type: 'text', access: 'member', tag: '' },
            { name: '◈・หาตี้ลงดันเจี้ยน', type: 'text', access: 'member', tag: '' },
            { name: '◈・แจ้งลากิจ-สมัครเข้ากิลด์', type: 'text', access: 'member', tag: 'ticket' }
          ]
        },
        {
          name: '✦ ━━ 『 ʀᴀɪᴅ ᴄᴏᴍᴍs 』 ━━ ✦',
          chs: [
            { name: '🔊・Guild Tavern', type: 'voice', access: 'member', tag: '' },
            { name: '🔊・Raid Party A', type: 'voice', access: 'member', tag: '' },
            { name: '🔊・Raid Party B', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '✦ ━━ 『 ᴏғғɪᴄᴇʀs 』 ━━ ✦',
          chs: [
            { name: '◈・officer-council', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '✦・Guild Master', color: '#fbbf24', perm: 'admin' },
        { name: '✦・Officer', color: '#f97316', perm: 'staff' },
        { name: '✦・Raid Core', color: '#e12d84', perm: 'vip' },
        { name: '✦・Adventurer', color: '#94a3b8', perm: 'member' }
      ]
    }
  },
  {
    id: 'private_friends',
    category: 'community',
    label: 'เซิร์ฟแก๊งเพื่อนส่วนตัว',
    summary: '4 หมวด · 7 ห้อง · 3 ยศ — กระชับ คลีน น่ารัก ครบทั้งห้องคุย มีม แชร์จอ และนัดเล่นเกม',
    blueprint: {
      themeColor: '#818cf8',
      cats: [
        {
          name: '♡ · 「 ʜᴏᴍᴇ 」 · ♡',
          chs: [
            { name: '˚ʚ・ห้องรับแขก-ᴠᴇʀɪғʏ', type: 'text', access: 'public', tag: 'verify' },
            { name: '˚ʚ・ปักหมุดรูปตลก', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '♡ · 「 ʜᴀɴɢᴏᴜᴛ 」 · ♡',
          chs: [
            { name: '˚ʚ・คุยเรื่อยเปื่อย', type: 'text', access: 'member', tag: '' },
            { name: '˚ʚ・ชวนเล่นเกมวันนี้', type: 'text', access: 'member', tag: '' }
          ]
        },
        {
          name: '♡ · 「 ᴄʜɪʟʟ ᴠᴏɪᴄᴇ 」 · ♡',
          chs: [
            { name: '🫧・นั่งคุยเปิดกล้อง', type: 'voice', access: 'member', tag: '' },
            { name: '🫧・แชร์จอดูหนัง', type: 'voice', access: 'member', tag: '' }
          ]
        },
        {
          name: '♡ · 「 sᴇᴄʀᴇᴛ 」 · ♡',
          chs: [
            { name: '˚ʚ・log-เซิร์ฟ', type: 'text', access: 'staff', tag: '' }
          ]
        }
      ],
      roles: [
        { name: '♡・หัวหน้าแก๊ง', color: '#fbbf24', perm: 'admin' },
        { name: '♡・เพื่อนซี้', color: '#818cf8', perm: 'vip' },
        { name: '♡・ชาวแก๊ง', color: '#94a3b8', perm: 'member' }
      ]
    }
  }
];
