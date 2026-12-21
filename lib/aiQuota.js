export const AI_PLAN_PRESETS = {
  free: {
    code: 'free',
    name: 'AI ฟรี',
    monthlyTokenLimit: 5_000,
    maxOutputTokens: 350
  },
  ai_starter_50k: {
    code: 'starter',
    name: 'Starter AI (50K โทเคน/เดือน)',
    monthlyTokenLimit: 50_000,
    maxOutputTokens: 600
  },
  ai_pro_250k: {
    code: 'pro',
    name: 'Pro AI (250K โทเคน/เดือน)',
    monthlyTokenLimit: 250_000,
    maxOutputTokens: 900
  },
  ai_ultra_1m: {
    code: 'ultra',
    name: 'Ultra Flagship AI (1M โทเคน/เดือน)',
    monthlyTokenLimit: 1_000_000,
    maxOutputTokens: 1_200
  }
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// ชื่อแพ็กเก่าที่เคยบันทึกไว้ โชว์เป็นคำปัจจุบันโดยไม่แก้แถวเดิม
function displayPlanName(name) {
  return String(name || '').replaceAll('Free Trial AI', 'AI ฟรี');
}

export function estimateTokens(promptText = '', replyText = '') {
  const totalChars = String(promptText || '').length + String(replyText || '').length;
  return Math.max(10, Math.ceil(totalChars / 3));
}

export function resolvePlanFromProductId(productId) {
  const id = String(productId || '').trim();
  if (AI_PLAN_PRESETS[id] && id !== 'free') return AI_PLAN_PRESETS[id];
  return null;
}

export function extractGuildIdFromOrder(order) {
  const direct = String(order?.guildId || '').trim();
  if (/^\d{15,22}$/.test(direct)) return direct;
  const note = String(order?.note || '');
  const m = note.match(/\b(\d{17,20})\b/);
  return m ? m[1] : '';
}

export function createAiQuotaManager(db) {
  function getQuota(guildId, nowMs = Date.now()) {
    const cleanId = String(guildId || '').trim();
    const defaultReset = new Date(nowMs + THIRTY_DAYS_MS).toISOString();
    if (!/^\d{15,22}$/.test(cleanId)) {
      return {
        guildId: cleanId,
        planCode: 'free',
        planName: AI_PLAN_PRESETS.free.name,
        monthlyTokenLimit: AI_PLAN_PRESETS.free.monthlyTokenLimit,
        usedTokens: 0,
        remainingTokens: AI_PLAN_PRESETS.free.monthlyTokenLimit,
        maxOutputTokens: AI_PLAN_PRESETS.free.maxOutputTokens,
        resetAt: defaultReset
      };
    }

    let row = null;
    try {
      row = db
        .prepare('SELECT guild_id, plan_code, plan_name, monthly_token_limit, used_tokens, max_output_tokens, reset_at, updated_at FROM guild_ai_quotas WHERE guild_id = ?')
        .get(cleanId);
    } catch {}

    if (!row) {
      return {
        guildId: cleanId,
        planCode: 'free',
        planName: AI_PLAN_PRESETS.free.name,
        monthlyTokenLimit: AI_PLAN_PRESETS.free.monthlyTokenLimit,
        usedTokens: 0,
        remainingTokens: AI_PLAN_PRESETS.free.monthlyTokenLimit,
        maxOutputTokens: AI_PLAN_PRESETS.free.maxOutputTokens,
        resetAt: defaultReset
      };
    }

    let usedTokens = Number(row.used_tokens || 0);
    let resetAt = String(row.reset_at || defaultReset);
    const resetMs = Date.parse(resetAt);
    if (!Number.isFinite(resetMs) || nowMs >= resetMs) {
      usedTokens = 0;
      resetAt = new Date(nowMs + THIRTY_DAYS_MS).toISOString();
      try {
        db.prepare('UPDATE guild_ai_quotas SET used_tokens = 0, reset_at = ?, updated_at = ? WHERE guild_id = ?')
          .run(resetAt, new Date(nowMs).toISOString(), cleanId);
      } catch {}
    }

    const monthlyTokenLimit = Math.max(0, Number(row.monthly_token_limit || 0));
    return {
      guildId: cleanId,
      planCode: String(row.plan_code || 'free'),
      planName: displayPlanName(row.plan_name || AI_PLAN_PRESETS.free.name),
      monthlyTokenLimit,
      usedTokens,
      remainingTokens: Math.max(0, monthlyTokenLimit - usedTokens),
      maxOutputTokens: Math.max(200, Number(row.max_output_tokens || 350)),
      resetAt
    };
  }

  function checkQuota(guildId, nowMs = Date.now()) {
    const q = getQuota(guildId, nowMs);
    if (q.remainingTokens <= 0) {
      return {
        allowed: false,
        quota: q,
        error: `โควตา AI ประจำเดือนของเซิร์ฟเวอร์นี้เต็มแล้ว (${q.usedTokens.toLocaleString()} / ${q.monthlyTokenLimit.toLocaleString()} โทเคน) อัปเกรดแพ็ก AI เพิ่มได้ที่ /store`
      };
    }
    return { allowed: true, quota: q };
  }

  function consumeTokens(guildId, tokensUsed, nowMs = Date.now()) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return null;
    const amount = Math.max(0, Math.round(Number(tokensUsed) || 0));
    const current = getQuota(cleanId, nowMs);
    const nextUsed = current.usedTokens + amount;
    const nowIso = new Date(nowMs).toISOString();

    db.prepare(`
      INSERT INTO guild_ai_quotas
        (guild_id, plan_code, plan_name, monthly_token_limit, used_tokens, max_output_tokens, reset_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET
        used_tokens = excluded.used_tokens,
        reset_at = excluded.reset_at,
        updated_at = excluded.updated_at
    `).run(
      cleanId,
      current.planCode,
      current.planName,
      current.monthlyTokenLimit,
      nextUsed,
      current.maxOutputTokens,
      current.resetAt,
      nowIso
    );

    return getQuota(cleanId, nowMs);
  }

  // คืนโทเคนที่หักไปแล้ว (เช่น AI router เรียกทุกเจ้าไม่สำเร็จหลังจองเครดิต)
  // ลด used_tokens แต่ไม่ต่ำกว่า 0 คืน quota ล่าสุด หรือ null ถ้า guild id ใช้ไม่ได้
  function refundTokens(guildId, tokensToRefund, nowMs = Date.now()) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return null;
    const amount = Math.max(0, Math.round(Number(tokensToRefund) || 0));
    if (amount === 0) return getQuota(cleanId, nowMs);
    const current = getQuota(cleanId, nowMs);
    const nextUsed = Math.max(0, current.usedTokens - amount);
    const nowIso = new Date(nowMs).toISOString();

    db.prepare(`
      INSERT INTO guild_ai_quotas
        (guild_id, plan_code, plan_name, monthly_token_limit, used_tokens, max_output_tokens, reset_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET
        used_tokens = excluded.used_tokens,
        reset_at = excluded.reset_at,
        updated_at = excluded.updated_at
    `).run(
      cleanId,
      current.planCode,
      current.planName,
      current.monthlyTokenLimit,
      nextUsed,
      current.maxOutputTokens,
      current.resetAt,
      nowIso
    );

    return getQuota(cleanId, nowMs);
  }

  function activatePlan(guildId, planOrCustom, nowMs = Date.now()) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) {
      throw new Error('รหัสเซิร์ฟเวอร์ ไม่ถูกต้อง (ต้องเป็นตัวเลข 15–22 หลัก)');
    }
    const preset = typeof planOrCustom === 'string'
      ? (AI_PLAN_PRESETS[planOrCustom] || Object.values(AI_PLAN_PRESETS).find(p => p.code === planOrCustom))
      : null;

    const code = preset ? preset.code : String(planOrCustom?.code || 'custom').slice(0, 24);
    const name = preset ? preset.name : String(planOrCustom?.name || 'Custom AI Plan').slice(0, 80);
    const monthlyTokenLimit = preset
      ? preset.monthlyTokenLimit
      : Math.max(1000, Math.round(Number(planOrCustom?.monthlyTokenLimit) || 50_000));
    const maxOutputTokens = preset
      ? preset.maxOutputTokens
      : Math.max(200, Math.min(2000, Math.round(Number(planOrCustom?.maxOutputTokens) || 600)));

    const resetAt = new Date(nowMs + THIRTY_DAYS_MS).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    db.prepare(`
      INSERT INTO guild_ai_quotas
        (guild_id, plan_code, plan_name, monthly_token_limit, used_tokens, max_output_tokens, reset_at, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?)
      ON CONFLICT(guild_id) DO UPDATE SET
        plan_code = excluded.plan_code,
        plan_name = excluded.plan_name,
        monthly_token_limit = excluded.monthly_token_limit,
        used_tokens = 0,
        max_output_tokens = excluded.max_output_tokens,
        reset_at = excluded.reset_at,
        updated_at = excluded.updated_at
    `).run(cleanId, code, name, monthlyTokenLimit, maxOutputTokens, resetAt, nowIso);

    return getQuota(cleanId, nowMs);
  }

  function listGuildQuotas(limit = 50) {
    try {
      return db
        .prepare('SELECT guild_id, plan_code, plan_name, monthly_token_limit, used_tokens, max_output_tokens, reset_at, updated_at FROM guild_ai_quotas ORDER BY updated_at DESC LIMIT ?')
        .all(Math.max(1, Math.min(200, Number(limit) || 50)))
        .map(r => ({
          guildId: String(r.guild_id),
          planCode: String(r.plan_code),
          planName: displayPlanName(r.plan_name),
          monthlyTokenLimit: Number(r.monthly_token_limit || 0),
          usedTokens: Number(r.used_tokens || 0),
          remainingTokens: Math.max(0, Number(r.monthly_token_limit || 0) - Number(r.used_tokens || 0)),
          maxOutputTokens: Number(r.max_output_tokens || 350),
          resetAt: String(r.reset_at || ''),
          updatedAt: String(r.updated_at || '')
        }));
    } catch {
      return [];
    }
  }

  return {
    getQuota,
    checkQuota,
    consumeTokens,
    refundTokens,
    activatePlan,
    listGuildQuotas
  };
}
