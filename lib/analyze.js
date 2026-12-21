import { setupRoomKeyFromDecoratedName } from './autoSetup.js';

const P = {
  ADMIN: 8n,
  KICK: 2n,
  BAN: 4n,
  MANAGE_CHANNELS: 16n,
  MANAGE_GUILD: 32n,
  MANAGE_MESSAGES: 8192n,
  MENTION_EVERYONE: 131072n,
  MANAGE_ROLES: 268435456n,
  MANAGE_WEBHOOKS: 536870912n,
  VIEW_CHANNEL: 1024n,
  SEND_MESSAGES: 2048n,
  EMBED_LINKS: 16384n,
  READ_MESSAGE_HISTORY: 65536n,
  MODERATE_MEMBERS: 1n << 40n,
  MANAGE_GUILD_EXPRESSIONS: 1n << 30n,
  CREATE_GUILD_EXPRESSIONS: 1n << 43n
};

const KIND = { 0: 'text', 2: 'voice', 5: 'announcement', 13: 'stage', 15: 'forum', 16: 'media' };
const isThread = (t) => t === 10 || t === 11 || t === 12;

function perms(r) {
  try {
    return BigInt(r?.permissions ?? '0');
  } catch {
    return 0n;
  }
}

const has = (p, f) => (p & f) === f;

export function normalizeDiscordGuildSnapshot(raw = {}) {
  const g = raw.guild || raw;
  const guildId = String(g.id || raw.guildId || 'guild_draft');
  const guild = {
    id: guildId,
    name: String(g.name || raw.guildName || 'Discord Server'),
    approximate_member_count: Number(g.approximate_member_count ?? g.approximateMemberCount ?? g.memberCount ?? 0),
    approximate_presence_count: Number(g.approximate_presence_count ?? g.approximatePresenceCount ?? 0),
    verification_level: Number(g.verification_level ?? g.verificationLevel ?? 0),
    explicit_content_filter: Number(g.explicit_content_filter ?? g.explicitContentFilter ?? 0),
    mfa_level: Number(g.mfa_level ?? g.mfaLevel ?? 0),
    default_message_notifications: Number(g.default_message_notifications ?? g.defaultMessageNotifications ?? 0),
    rules_channel_id: g.rules_channel_id ?? g.rulesChannelId ?? null,
    premium_subscription_count: Number(g.premium_subscription_count ?? g.premiumSubscriptionCount ?? 0),
    premium_tier: Number(g.premium_tier ?? g.premiumTier ?? 0),
    features: Array.isArray(g.features) ? g.features : [],
    emojis: Array.isArray(g.emojis) ? g.emojis : []
  };

  const rawChannels = Array.isArray(raw.channels) ? raw.channels : [];
  const channels = rawChannels.map((c, idx) => ({
    id: String(c.id || `ch_${idx}`),
    name: String(c.name || ''),
    type: Number(c.type ?? 0),
    parent_id: c.parent_id ?? c.parentId ?? null,
    position: Number(c.position ?? c.rawPosition ?? idx),
    topic: c.topic ? String(c.topic) : ''
  }));

  const rawRoles = Array.isArray(raw.roles) ? raw.roles : Array.isArray(g.roles) ? g.roles : [];
  const roles = rawRoles.map((r, idx) => ({
    id: String(r.id || `role_${idx}`),
    name: String(r.name || ''),
    color: typeof r.color === 'number'
      ? r.color
      : /^#[0-9a-f]{6}$/i.test(String(r.hexColor || r.color || ''))
        ? parseInt(String(r.hexColor || r.color).slice(1), 16)
        : 0,
    position: Number(r.position ?? r.rawPosition ?? 0),
    managed: Boolean(r.managed),
    mentionable: Boolean(r.mentionable),
    permissions: String(r.permissions ?? '0'),
    memberCount: r.memberCount === null || r.memberCount === undefined
      ? null : Math.max(0, Math.floor(Number(r.memberCount) || 0))
  }));

  // ข้อมูลเสริมจากชั้นบอทสำหรับตรวจสุขภาพครบทุกจุด เดิม snapshot มีแค่
  // ห้องกับยศ ผลตรวจเลยไม่เคยเตือนแผงเก่า สิทธิ์บอท เบอร์รับเงิน หรือ
  // โหมดจำลองที่เปิดค้าง ทั้งที่เจ้าของเห็นจุดพังพวกนี้อยู่ตรงหน้า
  // เบอร์รับเงินส่งมาเป็นค่าจริง/เท็จว่าตั้งแล้วหรือยัง ไม่ส่งตัวเลขเบอร์
  const settings = raw.settings && typeof raw.settings === 'object' ? {
    walletPhoneSet: raw.settings.walletPhoneSet === true
      || /^0[689]\d{8}$/.test(String(raw.settings.walletPhone || ''))
        && raw.settings.walletPhone !== '0800000000',
    testMode: raw.settings.testMode === true,
    autoRoleId: String(raw.settings.autoRoleId || ''),
    staffRoleId: String(raw.settings.staffRoleId || '')
  } : null;
  const bot = raw.bot && typeof raw.bot === 'object' ? {
    id: String(raw.bot.id || ''),
    permissions: raw.bot.permissions === null || raw.bot.permissions === undefined
      ? null : String(raw.bot.permissions),
    highestRolePosition: raw.bot.highestRolePosition === null
      || raw.bot.highestRolePosition === undefined
      ? null : Number(raw.bot.highestRolePosition)
  } : null;
  const panels = Array.isArray(raw.panels) ? raw.panels.slice(0, 100).map(panel => ({
    channelId: String(panel?.channelId || ''),
    channelName: String(panel?.channelName || ''),
    kind: String(panel?.kind || ''),
    labelTh: String(panel?.labelTh || 'แผงระบบ'),
    stale: panel?.stale === true,
    reasonsTh: (Array.isArray(panel?.reasonsTh) ? panel.reasonsTh : [])
      .map(String).slice(0, 5),
    duplicateCount: Math.max(0, Math.floor(Number(panel?.duplicateCount) || 0))
  })) : null;
  return {
    guild, channels, roles,
    healthExtras: raw.healthExtras === true || Boolean(settings || bot || panels),
    settings, bot, panels,
    setupRoomIds: raw.setupRoomIds && typeof raw.setupRoomIds === 'object'
      ? raw.setupRoomIds : {}
  };
}

export function analyzeGuild(input) {
  const { guild, channels, roles, healthExtras, settings, bot, panels } =
    normalizeDiscordGuildSnapshot(input);
  const issues = [];
  const add = (level, id, title, detail, fix, action) =>
    issues.push({ level, id, title, detail, fix, action: action || null });

  const members = guild.approximate_member_count || 0;
  const online = guild.approximate_presence_count || 0;
  const cats = channels.filter((c) => c.type === 4);
  const rooms = channels.filter((c) => c.type !== 4 && !isThread(c.type));
  const text = rooms.filter((c) => [0, 5, 15, 16].includes(c.type));
  const voice = rooms.filter((c) => [2, 13].includes(c.type));
  const everyone = roles.find((r) => r.id === guild.id);
  const ep = everyone ? perms(everyone) : 0n;

  const danger = [];
  if (has(ep, P.ADMIN)) danger.push('ผู้ดูแลระบบ');
  if (has(ep, P.MANAGE_GUILD)) danger.push('จัดการเซิร์ฟเวอร์');
  if (has(ep, P.MANAGE_ROLES)) danger.push('จัดการยศ');
  if (has(ep, P.MANAGE_CHANNELS)) danger.push('จัดการช่อง');
  if (has(ep, P.KICK) || has(ep, P.BAN)) danger.push('เตะ/แบนสมาชิก');
  if (has(ep, P.MANAGE_WEBHOOKS)) danger.push('จัดการเว็บฮุก');

  if (danger.length) {
    add(
      'critical',
      'everyone-perms',
      'สมาชิกทุกคนมีสิทธิ์อันตราย',
      `@everyone ได้สิทธิ์: ${danger.join(', ')}`,
      'ตั้งค่าเซิร์ฟ → บทบาท → @everyone แล้วปิดสิทธิ์เหล่านี้'
    );
  } else if (has(ep, P.MENTION_EVERYONE) && members > 50) {
    add(
      'warn',
      'everyone-mention',
      'ทุกคนแท็ก @everyone ได้',
      'สมาชิกคนไหนก็แท็กทั้งเซิร์ฟได้ เสี่ยงโดนสแปม',
      'ปิดสิทธิ์ "กล่าวถึง @everyone" ของ @everyone'
    );
  }

  const adminRoles = roles.filter((r) => !r.managed && r.id !== guild.id && has(perms(r), P.ADMIN));
  if (adminRoles.length > 3) {
    add(
      'warn',
      'admin-roles',
      `มียศสิทธิ์สูงสุด ${adminRoles.length} ยศ`,
      adminRoles.slice(0, 6).map((r) => r.name).join(', '),
      'เหลือยศผู้ดูแลระบบไว้ 1–2 ยศ ที่เหลือให้เฉพาะสิทธิ์ที่ใช้จริง'
    );
  }

  if ((guild.verification_level || 0) === 0) {
    add(
      members > 30 ? 'warn' : 'tip',
      'verification',
      'ยังไม่เปิดการยืนยันตัวตน',
      'ใครเข้ามาก็พิมพ์ได้ทันที รวมถึงบัญชีสแปม',
      'ตั้งค่าเซิร์ฟ → ความปลอดภัย → ตั้งระดับอย่างน้อย "ต่ำ"'
    );
  }
  if ((guild.explicit_content_filter || 0) === 0) {
    add(
      'warn',
      'content-filter',
      'ปิดตัวกรองสื่อไม่เหมาะสม',
      'รูปและไฟล์ที่ส่งในเซิร์ฟจะไม่ถูกสแกน',
      'เปิดตัวกรองสื่อสำหรับสมาชิกทุกคน'
    );
  }
  if ((guild.default_message_notifications || 0) === 0 && members > 100) {
    add(
      'tip',
      'notify',
      'แจ้งเตือนทุกข้อความเป็นค่าเริ่มต้น',
      'สมาชิกใหม่โดนแจ้งเตือนถี่ มักปิดเสียงหรือออกจากเซิร์ฟ',
      'เปลี่ยนเป็น "เฉพาะการกล่าวถึง"'
    );
  }

  const orphans = rooms.filter((c) => !c.parent_id);
  if (orphans.length > 2) {
    add(
      'tip',
      'orphans',
      `${orphans.length} ห้องไม่อยู่ในหมวดหมู่`,
      orphans.slice(0, 5).map((c) => c.name).join(', '),
      'จัดเข้าหมวดหมู่ให้เป็นระเบียบ',
      'organize'
    );
  }

  const empty = cats.filter((c) => !rooms.some((x) => x.parent_id === c.id));
  if (empty.length) {
    add(
      'tip',
      'empty-cats',
      `หมวดหมู่ว่าง ${empty.length} หมวด`,
      empty.slice(0, 5).map((c) => c.name).join(', '),
      'ย้ายห้องเข้าไป หรือลบหมวดที่ไม่ใช้'
    );
  }

  const seen = {};
  const dups = new Set();
  rooms.forEach((c) => {
    const k = String(c.name || '').toLowerCase();
    if (seen[k]) dups.add(c.name);
    seen[k] = 1;
  });
  if (dups.size) {
    add(
      'tip',
      'dup-names',
      `ชื่อห้องซ้ำ ${dups.size} ชื่อ`,
      [...dups].slice(0, 5).join(', '),
      'ตั้งชื่อให้ต่างกัน หรือกดตกแต่งชื่อห้องใหม่ทั้งเซิร์ฟ',
      'decorate'
    );
  }

  if (!guild.rules_channel_id && members > 20) {
    add(
      'tip',
      'rules',
      'ยังไม่ได้ตั้งห้องกฎ',
      'สมาชิกใหม่ไม่รู้กติกาของเซิร์ฟ',
      'สร้างห้องกฎแล้วส่งการ์ด "กฎเซิร์ฟ"',
      'card-rules'
    );
  }

  if ((guild.mfa_level || 0) === 0 && members > 100) {
    add(
      'tip',
      'mfa',
      'ทีมงานไม่ต้องเปิด 2FA',
      'ถ้าบัญชีทีมงานโดนแฮก คนร้ายลบห้องหรือแบนคนได้ทันที',
      'เปิด "ต้องใช้ 2FA สำหรับการดูแล"'
    );
  }

  if (channels.length > 450) {
    add('warn', 'channel-limit', `ห้องใกล้เต็ม (${channels.length}/500)`, '', 'รวมหรือเก็บห้องที่ไม่ใช้แล้ว');
  }
  if (roles.length > 220) {
    add('warn', 'role-limit', `ยศใกล้เต็ม (${roles.length}/250)`, '', 'ลบยศที่ไม่ใช้แล้ว');
  }

  const noTopic = text.filter((c) => c.type === 0 && !c.topic);
  if (text.length >= 5 && noTopic.length / text.length > 0.6) {
    add(
      'tip',
      'topics',
      `${noTopic.length} ห้องยังไม่มีคำอธิบาย`,
      'คำอธิบายห้องบอกสมาชิกว่าห้องนี้ไว้คุยเรื่องอะไร',
      'เขียนคำอธิบายห้องให้ชัดเจน',
      'topics'
    );
  }

  // ---------- จุดพังที่เจ้าของเห็นจริง ต้องเตือนครบทุกจุด ----------
  // ห้องระบบซ้ำคนละชื่อ (ติดต่อทีมงาน/contact-team, ห้องทีมงาน/staff,
  // แจ้งเตือนระบบ/system-alerts) เดิมตัวตรวจเทียบแค่ชื่อเป๊ะซ้ำกัน
  // ห้องพวกนี้ชื่อต่างกันเลยไม่เคยถูกเตือน ทั้งที่สมาชิกงงว่ากดห้องไหน
  const SYSTEM_ROOM_LABELS = {
    welcome: 'ห้องต้อนรับ', verify: 'ห้องยืนยันตัวตน', shop: 'ห้องหน้าร้าน',
    ticket: 'ห้องติดต่อทีมงาน', cards: 'ห้องการ์ด', staff: 'ห้องทีมงาน',
    alerts: 'ห้องแจ้งเตือนระบบ', general: 'ห้องพูดคุยทั่วไป'
  };
  const systemRoomGroups = new Map();
  for (const room of text) {
    if (/^ticket-/i.test(room.name)) continue;
    const marker = String(room.topic || '').match(/meovv:auto:([a-z][a-z0-9_-]*)/i);
    const key = marker ? marker[1].toLowerCase()
      : setupRoomKeyFromDecoratedName(room.name);
    if (!key || !SYSTEM_ROOM_LABELS[key]) continue;
    const group = systemRoomGroups.get(key) || [];
    group.push(room);
    systemRoomGroups.set(key, group);
  }
  for (const [key, group] of systemRoomGroups) {
    if (group.length < 2) continue;
    add(
      'warn',
      `dup-system-room-${key}`,
      `${SYSTEM_ROOM_LABELS[key]}ซ้ำกัน ${group.length} ห้อง`,
      group.map(room => `#${room.name}`).join(', '),
      'กดปุ่มตั้งค่าทั้งหมดในแผงหลัก ระบบเลือกห้องหลักห้องเดียว เก็บกวาดห้องซ้ำที่พิสูจน์ได้ว่าเป็นของระบบและว่างจริงให้ ห้องที่มีข้อความของสมาชิกจะเก็บห้องไว้และลบเฉพาะแผงซ้ำของบอท ถ้ายังเหลือห้องที่พิสูจน์ไม่ได้ เจ้าของตัดสินเองแล้วลบจากปุ่มลบห้อง/ยศในแผงหลัก',
      'auto-setup'
    );
  }

  // ยศชื่อซ้ำ โดยเฉพาะยศสมาชิกสองยศ เดิมผลตรวจไม่พูดถึงยศซ้ำเลย
  // สมาชิกถือยศคนละใบกันแล้วสิทธิ์ห้องเพี้ยนโดยไม่มีใครรู้ต้นเหตุ
  const roleNameGroups = new Map();
  for (const role of roles) {
    if (role.id === guild.id || role.managed) continue;
    const key = role.name.trim().toLowerCase();
    if (!key) continue;
    const group = roleNameGroups.get(key) || [];
    group.push(role);
    roleNameGroups.set(key, group);
  }
  for (const group of roleNameGroups.values()) {
    if (group.length < 2) continue;
    const detail = group.map(role => {
      const holders = role.memberCount === null
        ? 'ไม่รู้จำนวนคนถือ' : `มีคนถือ ${role.memberCount} คน`;
      return `"${role.name}" ตำแหน่ง ${role.position} (${holders})`;
    }).join(', ');
    add(
      'warn',
      'dup-role-names',
      `ชื่อยศ "${group[0].name}" ซ้ำกัน ${group.length} ยศ`,
      detail,
      'ระบบไม่ลบยศให้เองเพราะอาจมีคนถืออยู่ เจ้าของเลือกยศหลักที่ใช้จริง แล้วย้ายคนไปยศหลักก่อน จากนั้นกดปุ่มลบห้อง/ยศในแผงหลักเพื่อลบยศที่เหลือ โดยระบบจะบอกจำนวนคนถือก่อนยืนยันทุกครั้ง',
      'cleanup-roles'
    );
  }

  // ชื่อเก่าที่มีคำว่าทดสอบ ทั้งห้องและยศ ต้องเห็นในผลตรวจเสมอ
  const legacyChannels = rooms.filter(room => room.name.includes('ทดสอบ')
    && !/^ticket-/i.test(room.name));
  const legacyRoles = roles.filter(role => role.name.includes('ทดสอบ')
    && role.id !== guild.id && !role.managed);
  if (legacyChannels.length || legacyRoles.length) {
    add(
      'warn',
      'legacy-test-names',
      `ชื่อเก่ามีคำว่าทดสอบ ${legacyChannels.length + legacyRoles.length} รายการ`,
      [
        ...legacyChannels.map(room => `ห้อง #${room.name}`),
        ...legacyRoles.map(role => `ยศ "${role.name}"`)
      ].join(', '),
      'กดปุ่มตั้งค่าทั้งหมดในแผงหลัก ห้องและยศที่พิสูจน์ได้ว่าเป็นของระบบจะถูกเปลี่ยนชื่อเป็นชื่อใช้งานให้เอง ข้อความของสมาชิกและคนถือยศอยู่ครบ ของที่พิสูจน์ไม่ได้ระบบไม่แตะ เจ้าของตัดสินเองว่าจะเปลี่ยนชื่อหรือลบจากปุ่มลบห้อง/ยศ',
      'auto-setup'
    );
  }

  if (healthExtras) {
    // แผงเก่า/รูปพัง/แผงซ้ำ จากผลสแกนแผงของบอทในห้องระบบ
    const stalePanels = (panels || []).filter(panel => panel.stale || panel.duplicateCount > 0);
    if (stalePanels.length) {
      add(
        'warn',
        'stale-panels',
        `แผงเก่าหรือแผงซ้ำ ${stalePanels.length} ใบ`,
        stalePanels.map(panel => [
          `${panel.labelTh}ในห้อง #${panel.channelName || 'ห้องระบบ'}`,
          panel.reasonsTh.length ? panel.reasonsTh.join(' / ') : '',
          panel.duplicateCount ? `มีแผงซ้ำอีก ${panel.duplicateCount} ใบ` : ''
        ].filter(Boolean).join(' — ')).join('; '),
        'กดปุ่มตั้งค่าทั้งหมดในแผงหลัก ระบบแก้ข้อความแผงเดิมให้เป็นแผงปัจจุบัน รูปชัดจากทะเบียนภาพแจกฟรี และลบเฉพาะแผงซ้ำของบอทเอง ข้อความของสมาชิกไม่ถูกแตะ',
        'auto-setup'
      );
    }

    // สิทธิ์บอทขาด บอกตัวที่ขาดจริงและปุ่มที่ต้องกด ไม่บอกกว้าง ๆ
    if (bot && bot.permissions !== null) {
      let botBits = 0n;
      try { botBits = BigInt(bot.permissions); } catch { botBits = 0n; }
      const required = [
        [P.MANAGE_CHANNELS, 'จัดการห้อง (Manage Channels)'],
        [P.MANAGE_ROLES, 'จัดการยศ (Manage Roles)'],
        [P.VIEW_CHANNEL, 'เห็นห้อง (View Channel)'],
        [P.SEND_MESSAGES, 'ส่งข้อความ (Send Messages)'],
        [P.READ_MESSAGE_HISTORY, 'อ่านประวัติแชท (Read Message History)'],
        [P.EMBED_LINKS, 'ฝังการ์ด (Embed Links)'],
        [P.MANAGE_GUILD_EXPRESSIONS, 'จัดการอิโมจิ (Manage Expressions)'],
        [P.CREATE_GUILD_EXPRESSIONS, 'สร้างการแสดงความรู้สึก (Create Expressions)']
      ];
      const missing = has(botBits, P.ADMIN) ? []
        : required.filter(([flag]) => !has(botBits, flag)).map(([, label]) => label);
      if (missing.length) {
        add(
          'critical',
          'bot-permissions-missing',
          `บอทยังขาดสิทธิ์ ${missing.length} อย่าง`,
          missing.join(', '),
          'กดปุ่มตั้งค่าทั้งหมดในแผงหลัก แล้วกดปุ่มเติมสิทธิ์ให้บอทใต้ข้อความสรุป เลือกเซิร์ฟเวอร์นี้และอนุญาตสิทธิ์ตามที่ลิงก์ขอ จากนั้นกดตั้งค่าทั้งหมดอีกครั้ง ระบบใช้ห้องและแผงเดิม ไม่สร้างซ้ำ',
          'bot-permissions'
        );
      }
    }

    if (settings && !settings.walletPhoneSet) {
      add(
        'warn',
        'wallet-phone-missing',
        'ยังไม่ได้ตั้งเบอร์รับเงิน',
        'ร้านยศขายจริงและรับซองอั่งเปาไม่ได้จนกว่าจะตั้งเบอร์รับเงินของเซิร์ฟเวอร์นี้',
        'กดปุ่มตั้งเบอร์รับเงินในแผงหลัก กรอกเบอร์ครั้งเดียวแล้วบันทึก แผงร้านยศจะรีเฟรชให้เอง ไม่ต้องวางแผงใหม่',
        'wallet-phone'
      );
    }

    if (settings?.testMode) {
      add(
        'warn',
        'test-mode-on',
        'โหมดจำลองเปิดค้างอยู่',
        'สมาชิกยังลองซื้อด้วยเครดิตจำลองได้ และแผงร้านจะโชว์สถานะจำลองอยู่ตลอด',
        'ถ้าไม่ได้กำลังลองระบบ กดปุ่มปิดโหมดจำลองในแผงโหมดจำลอง แผงร้านยศทุกห้องจะรีเฟรชเป็นสถานะจริงให้เอง',
        'test-mode'
      );
    }
  }

  const weight = { critical: 25, warn: 10, tip: 3 };
  const score = Math.max(0, Math.min(100, 100 - issues.reduce((s, i) => s + weight[i.level], 0)));
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  const order = { critical: 0, warn: 1, tip: 2 };
  issues.sort((a, b) => order[a.level] - order[b.level]);

  return {
    score,
    grade,
    issues,
    stats: {
      members,
      online,
      categories: cats.length,
      text: text.length,
      voice: voice.length,
      roles: roles.filter((r) => r.id !== guild.id && !r.managed).length,
      bots: roles.filter((r) => r.managed).length,
      emojis: (guild.emojis || []).length,
      boosts: guild.premium_subscription_count || 0,
      tier: guild.premium_tier || 0,
      community: (guild.features || []).includes('COMMUNITY')
    }
  };
}

export function analyzeSecurity(input) {
  const { guild, roles } = normalizeDiscordGuildSnapshot(input);
  const members = guild.approximate_member_count || 0;
  const items = [];
  const passed = [];
  const check = (ok, level, title, detail, fix) => {
    if (ok) passed.push(title);
    else items.push({ level, title, detail, fix });
  };

  const everyone = roles.find((r) => r.id === guild.id);
  const ep = everyone ? perms(everyone) : 0n;
  const bad = [];
  if (has(ep, P.ADMIN)) bad.push('ผู้ดูแลระบบ');
  if (has(ep, P.MANAGE_GUILD)) bad.push('จัดการเซิร์ฟเวอร์');
  if (has(ep, P.MANAGE_ROLES)) bad.push('จัดการยศ');
  if (has(ep, P.MANAGE_CHANNELS)) bad.push('จัดการช่อง');
  if (has(ep, P.KICK) || has(ep, P.BAN)) bad.push('เตะ/แบน');
  if (has(ep, P.MANAGE_WEBHOOKS)) bad.push('จัดการเว็บฮุก');

  check(
    !bad.length,
    'critical',
    'สมาชิกทั่วไป (@everyone) ไม่มีสิทธิ์อันตราย',
    `ตอนนี้ทุกคนมี: ${bad.join(', ')}`,
    'เซิร์ฟ → บทบาท → @everyone → ปิดสิทธิ์เหล่านี้'
  );
  check(
    !has(ep, P.MENTION_EVERYONE) || members < 50,
    'warn',
    'จำกัดการแท็ก @everyone',
    'ทุกคนแท็กทั้งเซิร์ฟได้ เสี่ยงสแปม/ลิงก์หลอก',
    'ปิด "กล่าวถึง @everyone" ของ @everyone'
  );

  const human = roles.filter((r) => !r.managed && r.id !== guild.id);
  const admins = human.filter((r) => has(perms(r), P.ADMIN));
  check(
    admins.length <= 2,
    'warn',
    'ยศผู้ดูแลระบบมีน้อย (ไม่เกิน 2 ยศ)',
    `มี ${admins.length} ยศ: ${admins.slice(0, 5).map((r) => r.name).join(', ')}`,
    'ลดให้เหลือ 1–2 ยศ ที่เหลือให้เฉพาะสิทธิ์ที่ใช้จริง'
  );
  check(
    !admins.some((r) => r.mentionable),
    'warn',
    'ยศผู้ดูแลระบบไม่เปิดให้ใครแท็ก',
    'ยศแอดมินที่แท็กได้ ทำให้คนร้ายรู้เป้าหมายและตามกวนได้',
    'ปิด "อนุญาตให้ทุกคนกล่าวถึงยศนี้"'
  );

  const botAdmins = roles.filter((r) => r.managed && has(perms(r), P.ADMIN));
  check(
    botAdmins.length <= 1,
    'tip',
    'บอทที่มีสิทธิ์ผู้ดูแลระบบมีน้อย',
    `มีบอท/แอปที่ได้สิทธิ์สูงสุด ${botAdmins.length} ตัว`,
    'ให้บอทเฉพาะสิทธิ์ที่ต้องใช้ ไม่ใช่ผู้ดูแลระบบ'
  );

  const power = human.filter(
    (r) => (perms(r) & (P.KICK | P.BAN | P.MANAGE_CHANNELS | P.MANAGE_GUILD | P.MANAGE_ROLES | P.MANAGE_WEBHOOKS)) !== 0n
  );
  check(
    power.length <= 6,
    'tip',
    'สิทธิ์จัดการกระจุกอยู่ในไม่กี่ยศ',
    `${power.length} ยศมีสิทธิ์จัดการ/เตะ/แบน`,
    'รวมยศที่สิทธิ์ซ้ำกัน'
  );

  check(
    (guild.verification_level || 0) >= 1 || members < 30,
    members > 100 ? 'critical' : 'warn',
    'เปิดการยืนยันตัวตนสมาชิกใหม่',
    'บัญชีสแปมพิมพ์ได้ทันทีที่เข้ามา',
    'ตั้งค่าเซิร์ฟ → ความปลอดภัย → ระดับอย่างน้อย "ต่ำ" (แนะนำ "ปานกลาง")'
  );
  check(
    (guild.explicit_content_filter || 0) >= 1,
    'warn',
    'เปิดตัวกรองสื่อไม่เหมาะสม',
    'รูป/ไฟล์ไม่ถูกสแกน',
    'เปิดตัวกรองสำหรับสมาชิกทุกคน'
  );
  check(
    (guild.mfa_level || 0) >= 1,
    members > 100 ? 'warn' : 'tip',
    'ทีมงานต้องเปิด 2FA',
    'ถ้าบัญชีทีมงานโดนแฮก คนร้ายลบห้อง/แบนคนได้ทันที',
    'เปิด "ต้องใช้ 2FA สำหรับการดูแล"'
  );
  check(
    Boolean(guild.rules_channel_id) || members < 20,
    'tip',
    'มีห้องกฎเซิร์ฟ',
    'สมาชิกใหม่ไม่รู้กติกา ทำให้จัดการผู้ละเมิดยาก',
    'สร้างห้องกฎและตั้งเป็น "ห้องกฎ" ในชุมชน'
  );

  const weight = { critical: 30, warn: 12, tip: 4 };
  const score = Math.max(0, Math.min(100, 100 - items.reduce((n, i) => n + weight[i.level], 0)));
  const order = { critical: 0, warn: 1, tip: 2 };
  items.sort((a, b) => order[a.level] - order[b.level]);
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

  return { score, grade, items, passed };
}

export function extractStructure(input) {
  const { guild, channels, roles } = normalizeDiscordGuildSnapshot(input);
  const isRoom = (c) => c.type !== 4 && !isThread(c.type);
  const byParent = (id) => channels
    .filter((c) => isRoom(c) && (c.parent_id || null) === id)
    .sort((a, b) => a.position - b.position)
    .map((c) => ({ id: c.id, name: c.name, kind: KIND[c.type] || 'other', topic: c.topic || '' }));

  return {
    name: guild.name,
    community: (guild.features || []).includes('COMMUNITY'),
    uncategorized: byParent(null),
    categories: channels
      .filter((c) => c.type === 4)
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name, channels: byParent(c.id) })),
    roles: roles
      .filter((r) => r.id !== guild.id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name, color: r.color ? '#' + r.color.toString(16).padStart(6, '0') : '' }))
  };
}

export function analyzeBlueprint(blueprint = {}) {
  const cats = Array.isArray(blueprint.cats) ? blueprint.cats : [];
  const rawRoles = Array.isArray(blueprint.roles) ? blueprint.roles : [];
  const guildId = 'blueprint_guild';
  const channels = [];
  let rulesChannelId = null;

  cats.forEach((cat, ci) => {
    const catId = `cat_${ci}`;
    channels.push({ id: catId, name: String(cat?.name || `หมวดหมู่ ${ci + 1}`), type: 4, parent_id: null, position: ci });
    const chs = Array.isArray(cat?.chs) ? cat.chs : [];
    chs.forEach((ch, chi) => {
      const chId = `ch_${ci}_${chi}`;
      const chName = String(ch?.name || `room-${chi + 1}`);
      if (!rulesChannelId && /rules|กฎ|กติกา/i.test(chName)) {
        rulesChannelId = chId;
      }
      channels.push({
        id: chId,
        name: chName,
        type: ch?.type === 'voice' ? 2 : 0,
        parent_id: catId,
        position: chi,
        topic: String(ch?.topic || ch?.tag || '')
      });
    });
  });

  const roles = [
    { id: guildId, name: '@everyone', permissions: '0', managed: false, mentionable: false, position: 0 },
    ...rawRoles.map((r, ri) => {
      const perm = r?.perm === 'admin'
        ? String(P.ADMIN)
        : r?.perm === 'staff'
          ? String(P.MANAGE_MESSAGES | P.MODERATE_MEMBERS)
          : '0';
      return {
        id: `role_${ri}`,
        name: String(r?.name || `Role ${ri + 1}`),
        color: /^#[0-9a-f]{6}$/i.test(String(r?.color || '')) ? parseInt(r.color.slice(1), 16) : 0,
        permissions: perm,
        managed: false,
        mentionable: false,
        position: rawRoles.length - ri
      };
    })
  ];

  const snapshot = {
    guild: {
      id: guildId,
      name: String(blueprint.sourceGuildName || 'แบบร่างเซิร์ฟเวอร์'),
      approximate_member_count: 50,
      verification_level: 1,
      explicit_content_filter: 1,
      mfa_level: 1,
      default_message_notifications: 1,
      rules_channel_id: rulesChannelId,
      features: ['COMMUNITY']
    },
    channels,
    roles
  };

  const health = analyzeGuild(snapshot);
  const security = analyzeSecurity(snapshot);

  // เช็กเพิ่มเฉพาะแบบร่าง: ห้องกฎ ห้องยืนยันตัวตน ห้องบันทึกทีมงาน
  const roomNames = channels.filter((c) => c.type !== 4).map((c) => c.name.toLowerCase());
  if (!roomNames.length) {
    health.issues.unshift({
      level: 'critical',
      id: 'bp-empty',
      title: 'แบบร่างยังว่างเปล่า',
      detail: 'ยังไม่มีห้องเลยสักห้อง คะแนนสูงไม่ได้แปลว่าพร้อมใช้',
      fix: 'เพิ่มหมวดหมู่และห้องแรกก่อน แล้วค่อยตรวจอีกครั้ง',
      action: 'add-room'
    });
  }
  const hasRules = roomNames.some((n) => /rule|กฎ|กติกา/.test(n));
  const hasLogs = roomNames.some((n) => /log|บันทึก|ตรวจ/.test(n));
  const hasVerify = roomNames.some((n) => /verify|ยืนยัน/.test(n)) || cats.some((c) => (c.chs || []).some((x) => x.tag === 'verify'));

  if (!hasRules) {
    health.issues.push({
      level: 'tip',
      id: 'bp-rules',
      title: 'ยังไม่มีห้องกฎในแบบร่าง',
      detail: 'สมาชิกใหม่ควรมีห้องกฎให้อ่านก่อนเข้าแชท',
      fix: 'เพิ่มห้อง #rules ในหมวดต้อนรับ',
      action: 'add-rules'
    });
  }
  if (!hasVerify) {
    health.issues.push({
      level: 'tip',
      id: 'bp-verify',
      title: 'ยังไม่มีห้องยืนยันตัวตน',
      detail: 'ช่วยคัดกรองบอทสแปมก่อนเข้าถึงห้องหลัก',
      fix: 'เพิ่มห้อง #verify พร้อมปุ่มรับยศสมาชิก',
      action: 'add-verify'
    });
  }
  if (!hasLogs) {
    health.issues.push({
      level: 'tip',
      id: 'bp-logs',
      title: 'ยังไม่มีห้องบันทึกทีมงาน (Logs)',
      detail: 'ควรมีห้องเก็บประวัติการสั่งซื้อและการดูแลเซิร์ฟสำหรับทีมงาน',
      fix: 'เพิ่มห้อง #admin-logs แบบจำกัดสิทธิ์ทีมงาน',
      action: 'add-logs'
    });
  }

  // คะแนนต้องนับข้อที่เพิ่งเติมเข้าไปด้วย ไม่งั้นแบบร่างเปล่าได้เกรด A
  const weight = { critical: 25, warn: 10, tip: 3 };
  health.score = roomNames.length
    ? Math.max(0, Math.min(100, 100 - health.issues.reduce((s, i) => s + (weight[i.level] || 0), 0)))
    : 0;
  health.grade = health.score >= 90 ? 'A' : health.score >= 75 ? 'B' : health.score >= 60 ? 'C' : health.score >= 40 ? 'D' : 'F';
  if (!roomNames.length) {
    security.score = 0;
    security.grade = 'F';
  }

  return { health, security, structure: extractStructure(snapshot) };
}

// --- โครงเซิร์ฟต้องตามประโยคที่ผู้ใช้พิมพ์ -----------------------------------
// เดิม prompt กลาง ๆ ส่งให้โมเดลเดาเอง ผู้ใช้พิมพ์ชื่อห้องไว้ชัดแต่ได้ห้องอื่น
// แทน ส่วนนี้ดึง "คำที่พิมพ์จริง" ออกมาก่อน แล้วใช้ตรวจ/เติมโครงที่ได้กลับมา
// ให้ห้อง หมวด ยศ ที่ขออยู่ครบตามคำเดิม ไม่ใช่แค่หวังว่าโมเดลจะทำตาม

const THEME_COLOR_WORDS = [
  [/สีทอง|โทนทอง|\bgold\b/i, '#f0b232'],
  [/สีฟ้า|โทนฟ้า|สีน้ำเงิน|\bcyan\b|\bblue\b/i, '#38bdf8'],
  [/สีชมพู|โทนชมพู|\bpink\b/i, '#e12d84'],
  [/สีม่วง|โทนม่วง|\bpurple\b|\bviolet\b/i, '#8b5cf6'],
  [/สีเขียว|โทนเขียว|\bgreen\b/i, '#22c55e'],
  [/สีแดง|โทนแดง|\bred\b/i, '#ef4444'],
  [/สีส้ม|โทนส้ม|\borange\b/i, '#f59e0b'],
  [/สีดำ|โทนดำ|\bblack\b/i, '#27272a']
];

// คำต่อท้ายประโยคขอร้อง ไม่ใช่ส่วนหนึ่งของชื่อห้อง
const NAME_SUFFIX_RE = /(ให้หน่อย|ให้ด้วย|ด้วยครับ|ด้วยค่ะ|ด้วยนะ|หน่อยครับ|หน่อยค่ะ|หน่อย|ครับ|ค่ะ|นะครับ|นะค่ะ|นะ|เลย|ด้วย|ที)$/;
const NAME_STOPWORDS = new Set([
  '', 'นี้', 'นั้น', 'อะไร', 'ไหน', 'เสียง', 'ข้อความ', 'แชท', 'คุยเสียง',
  'ให้', 'สำหรับ', 'ทั้งหมด', 'ใหม่', 'เดิม', 'อื่น', 'อื่นๆ', 'ต่าง', 'ๆ'
]);

function cleanRequestedName(raw) {
  let name = String(raw || '')
    .replace(/^[\s:：\-–—•·#]+/, '')
    .replace(/[\s,，.。;；!！?？]+$/, '')
    .trim();
  // ตัดคำขอร้องท้ายชื่อซ้ำ ๆ เช่น "ประกาศให้หน่อยครับ"
  for (let i = 0; i < 3; i += 1) {
    const next = name.replace(NAME_SUFFIX_RE, '').trim();
    if (next === name) break;
    name = next;
  }
  name = name.replace(/\s+/g, ' ').slice(0, 56).trim();
  if (name.length < 2 || NAME_STOPWORDS.has(name)) return '';
  if (/^\d+$/.test(name)) return '';
  return name;
}

// เทียบชื่อแบบไม่สนของตกแต่ง: ตัดอิโมจิ/สัญลักษณ์/ช่องว่าง/ขีด เหลือตัวอักษรจริง
export function normalizeBlueprintName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[\s\-_・·|/\\[\]{}()【】『』「」✦◈▸♡˚ʚ━╭╮╰╯〔〕#@]+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function nameMatches(requested, actual) {
  const want = normalizeBlueprintName(requested);
  const got = normalizeBlueprintName(actual);
  return Boolean(want && got && (got.includes(want) || want.includes(got)));
}

export function extractBlueprintRequests(promptText) {
  const original = String(promptText || '').slice(0, 2000);
  let text = ` ${original.replace(/\s+/g, ' ')} `;
  const channels = [];
  const categories = [];
  const roles = [];
  const forbidden = [];
  const seen = new Set();
  const push = (list, item) => {
    const name = cleanRequestedName(item?.name ?? item);
    if (!name) return;
    const key = `${list === channels ? 'ch' : list === categories ? 'cat' : list === roles ? 'role' : 'no'}:${normalizeBlueprintName(name)}`;
    if (seen.has(key)) return;
    // "ห้องของเพื่อน" กับ "ของเพื่อน" คือห้องเดียวกันที่ตัวดึงเห็นสองรอบ
    const norm = normalizeBlueprintName(name);
    const dup = list.some(item => {
      const other = normalizeBlueprintName(item?.name ?? item);
      // เทียบหลัง normalize เพราะสระ/วรรณยุกต์ถูกตัดออกทั้งสองฝั่ง
      return ['ห้อง', 'หมวด', 'ยศ'].some(prefix => {
        const p = normalizeBlueprintName(prefix);
        return other === `${p}${norm}` || norm === `${p}${other}`;
      });
    });
    if (dup) return;
    seen.add(key);
    if (list === channels) channels.push({ name, type: item?.type === 'voice' ? 'voice' : 'text' });
    else list.push(name);
  };

  // สิ่งที่ไม่เอา ต้องแยกออกก่อน ไม่งั้นจะถูกดึงเป็นห้องที่ขอไปด้วย
  text = text.replace(
    /(?:ไม่เอา|ไม่ต้องมี|ไม่ต้องการ|ห้ามมี|ตัดออก|เอาออก)\s*(ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)?\s*(?:ชื่อ)?\s*["“”'‘’«]?([^\s,，;；]+)["“”'‘’»]?/g,
    (_m, _kind, name) => {
      push(forbidden, String(name || '').replace(/^ห้อง/, ''));
      return ' ';
    }
  );

  // ชื่อในเครื่องหมายคำพูดคือชื่อเป๊ะ ๆ ที่ผู้ใช้ตั้งใจพิมพ์ ดูบริบทข้างหน้าว่าเป็นอะไร
  // ดึงแล้วลบช่วงนั้นออก กันตัวดึงด้านล่างหยิบคำในชื่อไปเป็นห้องอีกห้อง
  text = text.replace(/["“”'‘’«]([^"“”'‘’»]{2,56})["“”'‘’»]/g, (whole, name, offset) => {
    const before = text.slice(Math.max(0, offset - 24), offset);
    if (/หมวด/.test(before)) push(categories, name);
    else if (/ยศ/.test(before)) push(roles, name);
    else push(channels, { name, type: /เสียง|voice/i.test(before) ? 'voice' : 'text' });
    return ' ';
  });

  // รายการหลังเครื่องหมาย : เช่น "ห้อง: ประกาศ, โปรโมชัน และเปิดตั๋ว"
  text = text.replace(/(ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)\s*(?:ชื่อ)?\s*[:：]\s*([^\n.;；]+)/g, (_whole, kind, list) => {
    for (const part of list.split(/\s*(?:,|，|、|\/|และ|กับ)\s*/)) {
      // ชิ้นท้ายรายการอาจเป็นคำขอแยก เช่น "และห้องเสียงชื่อ ห้องฟังเพลง"
      const named = part.match(/^(ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)\s*ชื่อ\s*(.+)$/);
      if (named) {
        if (named[1] === 'ห้องเสียง') push(channels, { name: named[2], type: 'voice' });
        else if (named[1] === 'ห้อง') push(channels, { name: named[2], type: 'text' });
        else if (named[1] === 'ยศ') push(roles, named[2]);
        else push(categories, named[2]);
        continue;
      }
      const name = part.replace(/^(?:ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)\s*/, '');
      if (kind === 'ห้องเสียง') push(channels, { name, type: 'voice' });
      else if (kind === 'ห้อง') push(channels, { name, type: 'text' });
      else if (kind === 'ยศ') push(roles, name);
      else push(categories, name);
    }
    return ' ';
  });

  // "ห้องชื่อ X" / "หมวดชื่อ X" / "ยศชื่อ X" ชื่อยาวมีช่องว่างได้จนถึงตัวคั่น
  for (const m of text.matchAll(/(ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)\s*ชื่อ\s*["“”'‘’«]?([^,，;；\n]+?)(?=\s+(?:(?:และ|กับ)\s*)?(?:ห้องเสียง|ห้อง|หมวดหมู่|หมวด|ยศ)|\s+(?:สี|โทน)\S+|[,，;；]|$)/g)) {
    const kind = m[1];
    const name = m[2].replace(/["“”'‘’»]\s*$/, '');
    // ชื่ออยู่ในคำพูดที่ดึงไปแล้ว เหลือแค่คำเชื่อมไปห้องถัดไป ไม่ใช่ชื่อห้อง
    if (/^(กับ|และ)\s*(ห้อง|หมวด|ยศ)/.test(name.trim())) continue;
    if (kind === 'ห้องเสียง') push(channels, { name, type: 'voice' });
    else if (kind === 'ห้อง') push(channels, { name, type: 'text' });
    else if (kind === 'ยศ') push(roles, name);
    else push(categories, name);
  }

  // "ห้องประกาศ" "ห้องขายของ" คำติดหลังห้องคือชื่อที่พิมพ์มา
  for (const m of text.matchAll(/ห้อง(?!เสียง|ข้อความ|แชทเสียง|ชื่อ)([ก-๙A-Za-z][ก-๙A-Za-z0-9\-_]{1,40})/g)) {
    push(channels, { name: m[1], type: 'text' });
  }
  for (const m of text.matchAll(/(?:หมวดหมู่|หมวด)(?!ชื่อ)([ก-๙A-Za-z][ก-๙A-Za-z0-9\-_]{1,40})/g)) {
    push(categories, m[1]);
  }
  for (const m of text.matchAll(/ยศ(?!ชื่อ)([ก-๙A-Za-z][ก-๙A-Za-z0-9\-_]{1,40})/g)) {
    push(roles, m[1]);
  }

  // จำนวนห้องเสียงที่ขอ เช่น "ห้องเสียง 3 ห้อง" / "3 ห้องเสียง"
  let voiceCount = channels.filter(c => c.type === 'voice').length;
  const voiceNum = text.match(/(?:ห้องเสียง|voice|vc)\s*(\d{1,2})\s*(?:ห้อง)?|(\d{1,2})\s*(?:ห้องเสียง|ห้องพูดคุยเสียง|voice)/i);
  if (voiceNum) voiceCount = Math.max(voiceCount, Math.min(10, Number(voiceNum[1] || voiceNum[2]) || 0));
  else if (/ห้องเสียง|ห้องพูดคุยเสียง|\bvoice\b|\bvc\b/i.test(text)) voiceCount = Math.max(voiceCount, 1);

  const theme = THEME_COLOR_WORDS.find(([re]) => re.test(text));
  return {
    channels: channels.slice(0, 25),
    categories: categories.slice(0, 10),
    roles: roles.slice(0, 10),
    forbidden: forbidden.slice(0, 10),
    voiceCount,
    themeColor: theme ? theme[1] : ''
  };
}

// ข้อความแนบไปกับคำสั่งโมเดล บอกชื่อที่ต้องมีเป๊ะ ๆ ไม่ให้โมเดลเปลี่ยนคำเอง
export function blueprintPromptSystemBlock(promptText) {
  const req = extractBlueprintRequests(promptText);
  const lines = [
    'ผู้ใช้พิมพ์ขอไว้เอง ต้องทำตามคำที่พิมพ์จริง ห้ามเปลี่ยน แปล ย่อ หรือแทนชื่อที่ผู้ใช้ระบุด้วยชื่ออื่น ตกแต่งสัญลักษณ์รอบชื่อได้ แต่คำเดิมต้องอยู่ครบในชื่อ'
  ];
  if (req.channels.length) {
    lines.push(`ห้องที่ต้องมีครบ: ${req.channels.map(c => `"${c.name}" (${c.type === 'voice' ? 'ห้องเสียง' : 'ห้องข้อความ'})`).join(', ')}`);
  }
  if (req.categories.length) lines.push(`หมวดที่ต้องมีครบ: ${req.categories.map(n => `"${n}"`).join(', ')}`);
  if (req.roles.length) lines.push(`ยศที่ต้องมีครบ: ${req.roles.map(n => `"${n}"`).join(', ')}`);
  if (req.voiceCount) lines.push(`ห้องเสียงต้องมีอย่างน้อย ${req.voiceCount} ห้อง (type: "voice")`);
  if (req.forbidden.length) lines.push(`ห้ามมีสิ่งเหล่านี้เด็ดขาด: ${req.forbidden.map(n => `"${n}"`).join(', ')}`);
  if (req.themeColor) lines.push(`สีหลักของเซิร์ฟใช้ ${req.themeColor}`);
  lines.push('ถ้าผู้ใช้ไม่ได้ระบุชื่อห้องไว้เลย ค่อยออกแบบชื่อให้เข้ากับแนวเซิร์ฟที่พิมพ์มา');
  return lines.join('\n');
}

export function checkBlueprintMatchesPrompt(blueprint, promptText) {
  const req = extractBlueprintRequests(promptText);
  const cats = Array.isArray(blueprint?.cats) ? blueprint.cats : [];
  const rooms = cats.flatMap(c => (Array.isArray(c?.chs) ? c.chs : []));
  const roleNames = (Array.isArray(blueprint?.roles) ? blueprint.roles : []).map(r => String(r?.name || ''));
  const missingChannels = req.channels.filter(c => !rooms.some(r => nameMatches(c.name, r?.name)));
  const missingCategories = req.categories.filter(n => !cats.some(c => nameMatches(n, c?.name)));
  const missingRoles = req.roles.filter(n => !roleNames.some(r => nameMatches(n, r)));
  const forbiddenPresent = req.forbidden.filter(n => rooms.some(r => nameMatches(n, r?.name)));
  const voiceActual = rooms.filter(r => r?.type === 'voice').length;
  const voiceOk = voiceActual >= req.voiceCount;
  return {
    ok: !missingChannels.length && !missingCategories.length && !missingRoles.length
      && !forbiddenPresent.length && voiceOk,
    requested: req,
    missingChannels: missingChannels.map(c => c.name),
    missingCategories,
    missingRoles,
    forbiddenPresent,
    voice: { requested: req.voiceCount, actual: voiceActual }
  };
}

// เติม/ตัดโครงที่ได้กลับมาให้ตรงคำขอจริง ใช้ได้ทั้งโครงจากโมเดลและโครงสำรอง
// ห้องที่ขาดจะถูกเพิ่มด้วยชื่อเป๊ะตามที่พิมพ์ ไม่แต่งชื่อใหม่แทน
export function enforcePromptOnBlueprint(blueprint, promptText) {
  const req = extractBlueprintRequests(promptText);
  const before = checkBlueprintMatchesPrompt(blueprint, promptText);
  const cats = (Array.isArray(blueprint?.cats) ? blueprint.cats : []).map(c => ({
    ...c,
    name: String(c?.name || 'หมวดหมู่').slice(0, 56),
    chs: (Array.isArray(c?.chs) ? c.chs : []).map(ch => ({ ...ch }))
  }));
  const roles = (Array.isArray(blueprint?.roles) ? blueprint.roles : []).map(r => ({ ...r }));

  if (req.forbidden.length) {
    for (const cat of cats) {
      cat.chs = cat.chs.filter(ch => !req.forbidden.some(n => nameMatches(n, ch?.name)));
    }
  }

  for (const name of before.missingCategories) {
    if (cats.length < 10) cats.push({ name, chs: [] });
  }
  if (!cats.length) cats.push({ name: req.categories[0] || 'ทั่วไป', chs: [] });

  const homeCat = () =>
    cats.find(c => req.categories.some(n => nameMatches(n, c.name)))
    || cats.find(c => !/staff|admin|ทีมงาน|หลังร้าน/i.test(c.name))
    || cats[0];

  for (const want of req.channels) {
    const exists = cats.some(c => c.chs.some(ch => nameMatches(want.name, ch?.name)));
    if (exists) continue;
    const cat = homeCat();
    if (cat.chs.length >= 25) continue;
    cat.chs.push({
      name: want.name,
      type: want.type,
      access: /ทีมงาน|แอดมิน|admin|staff|log|บันทึก/i.test(want.name) ? 'staff' : 'member'
    });
  }

  let voiceActual = cats.reduce((n, c) => n + c.chs.filter(ch => ch?.type === 'voice').length, 0);
  while (voiceActual < req.voiceCount) {
    const cat = homeCat();
    if (cat.chs.length >= 25) break;
    voiceActual += 1;
    cat.chs.push({ name: `ห้องพูดคุยเสียง ${String(voiceActual).padStart(2, '0')}`, type: 'voice', access: 'member' });
  }

  for (const name of before.missingRoles) {
    if (roles.length < 12) {
      roles.push({ name, color: req.themeColor || blueprint?.themeColor || '#e12d84', perm: 'member' });
    }
  }

  const out = {
    ...(blueprint && typeof blueprint === 'object' ? blueprint : {}),
    themeColor: req.themeColor || blueprint?.themeColor || '#e12d84',
    cats,
    roles
  };
  out.promptMatch = checkBlueprintMatchesPrompt(out, promptText);
  return out;
}
