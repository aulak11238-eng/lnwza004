const INVITE_REGEX = /(discord\.gg\/|discord\.com\/invite\/|discordapp\.com\/invite\/)/i;
const MASS_PING_REGEX = /@everyone|@here/i;

export function levelFromXp(xpInput) {
  const xp = Math.max(0, Math.floor(Number(xpInput) || 0));
  let level = 0;
  let remaining = xp;
  while (remaining >= xpForNextLevel(level)) {
    remaining -= xpForNextLevel(level);
    level += 1;
    if (level >= 200) break;
  }
  const needed = xpForNextLevel(level);
  return {
    level,
    xp,
    currentLevelXp: remaining,
    nextLevelXp: needed,
    progressPercent: needed > 0 ? Math.min(100, Math.round((remaining / needed) * 100)) : 100
  };
}

export function xpForNextLevel(level) {
  const lvl = Math.max(0, Math.floor(Number(level) || 0));
  return 100 + lvl * 60;
}

/**
 * context (ไม่บังคับ): { mentionsEveryone, canMentionEveryone, isGuildOwner, isStaff }
 * บอทส่งค่าจริงจาก Discord มาให้ กฎแท็กหมู่เป็นชั้นสำรองของ antiRaid
 * เผื่อชั้นหลักพลาดหรือโฮสต์ตอบช้า เปิดใช้พร้อม automod เลย ปิดได้ด้วย
 * settings.antiMassPing = false เจ้าของ/ทีมงาน/คนมีสิทธิ์แท็กหมู่ไม่โดนกฎนี้
 * ถ้าไม่ส่ง context มา จะเช็กจากเนื้อความเฉพาะเมื่อตั้ง antiMassPing: true ไว้ชัด ๆ
 * (กัน moderationCopilot นับคะแนนแท็กหมู่ซ้ำสองชั้น)
 */
export function checkAutoModMessage(contentInput, settings = {}, recentTimestamps = [], nowMs = Date.now(), context = null) {
  const content = String(contentInput || '');
  if (!settings || !settings.enabled) {
    return { violation: false, reason: '' };
  }
  if (settings.antiMassPing !== false) {
    const hasContext = context && typeof context === 'object'
      && context.mentionsEveryone !== undefined;
    const mentionsEveryone = hasContext
      ? Boolean(context.mentionsEveryone)
      : settings.antiMassPing === true && MASS_PING_REGEX.test(content);
    const allowed = hasContext && Boolean(
      context.canMentionEveryone || context.isGuildOwner || context.isStaff
    );
    if (mentionsEveryone && !allowed) {
      return { violation: true, rule: 'mass_ping', reason: 'แท็ก @everyone/@here ทั้งที่ไม่มีสิทธิ์แท็กหมู่' };
    }
  }
  if (settings.antiInvite && INVITE_REGEX.test(content)) {
    return { violation: true, rule: 'anti_invite', reason: 'ห้ามส่งลิงก์เชิญ Discord อื่นในห้องนี้' };
  }
  const blockedWords = Array.isArray(settings.blockedWords)
    ? settings.blockedWords.map(w => String(w || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const lower = content.toLowerCase();
  const matchedWord = blockedWords.find(w => w.length >= 2 && lower.includes(w));
  if (matchedWord) {
    return { violation: true, rule: 'bad_word', reason: 'ข้อความมีคำต้องห้ามของเซิร์ฟเวอร์' };
  }
  if (settings.antiSpam) {
    const windowMs = 6000;
    const recentCount = (Array.isArray(recentTimestamps) ? recentTimestamps : []).filter(t => nowMs - t <= windowMs).length;
    if (recentCount >= 5) {
      return { violation: true, rule: 'anti_spam', reason: 'ส่งข้อความถี่เกินไป (ระบบกันสแปม)' };
    }
  }
  return { violation: false, reason: '' };
}

export function checkAntiRaidMember(accountCreatedMs, settings = {}, nowMs = Date.now()) {
  const minDays = Math.max(0, Math.floor(Number(settings?.minAccountAgeDays) || 0));
  if (!settings?.enabled || !settings?.antiRaid || minDays <= 0) {
    return { flagged: false, ageDays: 999, minDays };
  }
  const created = Number(accountCreatedMs) || nowMs;
  const ageDays = Math.max(0, Math.floor((nowMs - created) / 86400000));
  return {
    flagged: ageDays < minDays,
    ageDays,
    minDays
  };
}

export function sanitizeSharedTemplate(kind, payload) {
  if (kind === 'blueprint') {
    const bp = payload && typeof payload === 'object' ? payload : {};
    return {
      themeColor: /^#[0-9a-fA-F]{6}$/.test(String(bp.themeColor || '')) ? bp.themeColor : '#e12d84',
      cats: (Array.isArray(bp.cats) ? bp.cats : []).slice(0, 12).map(c => ({
        name: String(c?.name || 'หมวดหมู่').slice(0, 60),
        chs: (Array.isArray(c?.chs) ? c.chs : []).slice(0, 15).map(ch => ({
          name: String(ch?.name || 'general').slice(0, 60),
          type: ch?.type === 'voice' ? 'voice' : 'text',
          access: ['public', 'member', 'staff'].includes(ch?.access) ? ch.access : 'member',
          ...(ch?.tag === 'verify' || ch?.tag === 'ticket' ? { tag: ch.tag } : {})
        }))
      })),
      roles: (Array.isArray(bp.roles) ? bp.roles : []).slice(0, 20).map(r => ({
        name: String(r?.name || 'Member').slice(0, 50),
        color: /^#[0-9a-fA-F]{6}$/.test(String(r?.color || '')) ? r.color : '#e12d84',
        perm: ['admin', 'staff', 'vip', 'member'].includes(r?.perm) ? r.perm : 'member'
      }))
    };
  }
  const card = payload && typeof payload === 'object' ? payload : {};
  return {
    accent: /^#[0-9a-fA-F]{6}$/.test(String(card.accent || '')) ? card.accent : '#e12d84',
    embeds: (Array.isArray(card.embeds) ? card.embeds : []).slice(0, 3).map(e => ({
      title: String(e?.title || '').slice(0, 200),
      description: String(e?.description || '').slice(0, 1800),
      color: /^#[0-9a-fA-F]{6}$/.test(String(e?.color || '')) ? e.color : '#e12d84',
      imageUrl: /^https?:\/\/.+|^\/(assets|banner|uploads)\/.+/.test(String(e?.imageUrl || '')) ? String(e.imageUrl).slice(0, 350) : '',
      footer: String(e?.footer || '').slice(0, 140),
      fields: Array.isArray(e?.fields)
        ? e.fields.slice(0, 8).map(f => ({ name: String(f?.name || '').slice(0, 120), value: String(f?.value || '').slice(0, 500) }))
        : []
    })),
    buttons: (Array.isArray(card.buttons) ? card.buttons : []).slice(0, 5).map(b => ({
      label: String(b?.label || 'ปุ่ม').slice(0, 60),
      action: ['link', 'ticket', 'verify', 'selfrole'].includes(b?.action) ? b.action : 'link',
      url: b?.action === 'link' && /^https?:\/\//.test(String(b?.url || '')) ? String(b.url).slice(0, 250) : '',
      topic: b?.action === 'ticket' ? String(b?.topic || 'ติดต่อสอบถาม').slice(0, 40) : '',
      roleId: ''
    }))
  };
}
