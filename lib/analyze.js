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
  MODERATE_MEMBERS: 1n << 40n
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
    permissions: String(r.permissions ?? '0')
  }));

  return { guild, channels, roles };
}

export function analyzeGuild(input) {
  const { guild, channels, roles } = normalizeDiscordGuildSnapshot(input);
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
