import path from 'path';
import crypto from 'crypto';
import { fork } from 'child_process';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

export function createBotManager(botDir, storeManager) {
  const runtime = {
    child: null,
    running: false,
    pid: null,
    botTag: null,
    botId: null,
    membersIntent: null,
    startedAt: null,
    lastExitCode: null,
    manualStop: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    lastWebOrigin: '',
    guilds: [],
    logs: []
  };

  const pendingRpc = new Map();
  const deployJobs = new Map();

  function pushLog(level, line) {
    runtime.logs.push({
      ts: new Date().toISOString(),
      level,
      msg: String(line).slice(0, 500)
    });
    if (runtime.logs.length > 80) runtime.logs.shift();
  }

  function hasBotToken() {
    if ((process.env.DISCORD_BOT_TOKEN || '').trim()) return true;
    const cfg = storeManager.readBotConfigRaw();
    return Boolean(cfg.TokenBot && !String(cfg.TokenBot).includes('ใส่โทเคน'));
  }

  function getXmApiKey() {
    const envKey = (process.env.XM_API_KEY || '').trim();
    if (envKey) return envKey;
    const cfg = storeManager.readBotConfigRaw();
    const cfgKey = String(cfg.ApiKey || '').trim();
    return cfgKey && !cfgKey.includes('ใส่คีย์') ? cfgKey : '';
  }

  function clearReconnectTimer() {
    if (runtime.reconnectTimer) {
      clearTimeout(runtime.reconnectTimer);
      runtime.reconnectTimer = null;
    }
  }

  function stop() {
    runtime.manualStop = true;
    clearReconnectTimer();
    return new Promise(resolve => {
      if (!runtime.child || !runtime.running) {
        runtime.running = false;
        runtime.child = null;
        runtime.pid = null;
        runtime.botTag = null;
        return resolve(false);
      }
      const proc = runtime.child;
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch {}
        resolve(true);
      }, 2500);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve(true);
      });
      try { proc.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(false); }
    });
  }

  function start(webOrigin) {
    if (runtime.running && runtime.child) {
      return { ok: true, alreadyRunning: true, pid: runtime.pid };
    }
    if (!hasBotToken()) {
      pushLog('warn', 'ยังไม่ได้ตั้งค่า DISCORD_BOT_TOKEN ใน Secrets / Environment');
      return { ok: false, error: 'ยังไม่ได้ตั้งค่า DISCORD_BOT_TOKEN ใน Settings → Secrets' };
    }
    runtime.manualStop = false;
    clearReconnectTimer();
    if (webOrigin) runtime.lastWebOrigin = webOrigin;

    const child = fork(path.join(botDir, 'index.js'), [], {
      cwd: botDir,
      silent: true,
      env: {
        ...process.env,
        WEB_URL: (process.env.WEB_URL || runtime.lastWebOrigin || '').trim()
      }
    });
    runtime.child = child;
    runtime.running = true;
    runtime.pid = child.pid;
    runtime.botTag = null;
    runtime.startedAt = new Date().toISOString();
    runtime.lastExitCode = null;
    pushLog('info', `เริ่มการทำงานบอท (PID ${child.pid})...`);

    child.stdout?.on('data', chunk => {
      String(chunk).split(/\r?\n/).filter(Boolean).forEach(l => pushLog('ok', l));
    });
    child.stderr?.on('data', chunk => {
      String(chunk).split(/\r?\n/).filter(Boolean).forEach(l => pushLog('err', l));
    });

    child.on('message', msg => {
      if (!msg) return;
      if (msg.type === 'ready') {
        runtime.botTag = msg.tag || null;
        runtime.botId = msg.id || null;
        runtime.membersIntent = Boolean(msg.membersIntent);
        runtime.reconnectAttempts = 0;
        if (Array.isArray(msg.guilds)) runtime.guilds = msg.guilds;
        pushLog('ok', `เชื่อมต่อ Discord สำเร็จ: ${msg.tag} (${runtime.guilds.length} เซิร์ฟ)`);
      } else if (msg.type === 'guilds_update' && Array.isArray(msg.guilds)) {
        runtime.guilds = msg.guilds;
      } else if (msg.type === 'ticket_opened') {
        try {
          storeManager.recordTicketOpen(msg);
          pushLog('info', `เปิด Ticket ใหม่โดย ${msg.openerTag} (${msg.topic})`);
        } catch {}
      } else if (msg.type === 'ticket_closed') {
        try {
          storeManager.recordTicketClosed(msg.channelId);
          pushLog('info', `ปิดห้อง Ticket #${msg.channelId} แล้ว`);
        } catch {}
      } else if (msg.type === 'deploy_progress' && msg.jobId) {
        const job = deployJobs.get(msg.jobId);
        if (job) {
          job.step = msg.step;
          job.total = msg.total;
          job.logs.push(String(msg.message || ''));
          if (job.logs.length > 40) job.logs.shift();
        }
      } else if (msg.type === 'rpc_result' && msg.requestId) {
        const waiter = pendingRpc.get(msg.requestId);
        if (waiter) {
          clearTimeout(waiter.timer);
          pendingRpc.delete(msg.requestId);
          waiter.resolve(msg);
        }
      }
    });

    child.on('exit', code => {
      runtime.running = false;
      runtime.child = null;
      runtime.pid = null;
      runtime.lastExitCode = code;
      for (const [reqId, waiter] of pendingRpc.entries()) {
        clearTimeout(waiter.timer);
        pendingRpc.delete(reqId);
        waiter.resolve({ ok: false, error: 'โปรเซสบอทหยุดทำงานระหว่างประมวลผล' });
      }
      pushLog(code === 0 ? 'info' : 'warn', `โปรเซสบอทหยุดทำงาน (exit ${code ?? 'signal'})`);

      if (!runtime.manualStop && hasBotToken() && runtime.reconnectAttempts < 5) {
        runtime.reconnectAttempts += 1;
        const delayMs = Math.min(30000, 3000 * Math.pow(2, runtime.reconnectAttempts - 1));
        pushLog('info', `กำลังเชื่อมต่อบอทใหม่อัตโนมัติใน ${Math.round(delayMs / 1000)} วินาที (ครั้งที่ ${runtime.reconnectAttempts}/5)...`);
        runtime.reconnectTimer = setTimeout(() => {
          start(runtime.lastWebOrigin);
        }, delayMs);
      }
    });

    return { ok: true, pid: child.pid };
  }

  function bootAutoStart(defaultOrigin = '') {
    if (hasBotToken()) {
      const origin = (process.env.APP_URL || process.env.WEB_URL || defaultOrigin || '').trim();
      start(origin);
    }
  }

  function callBotRpc(type, payload = {}, timeoutMs = 15000) {
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      return Promise.resolve({ ok: false, error: 'กรุณาให้บอทออนไลน์ก่อนใช้งานคำสั่งนี้' });
    }
    const requestId = crypto.randomBytes(8).toString('hex');
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingRpc.delete(requestId);
        resolve({ ok: false, error: 'บอทตอบสนองช้ากว่ากำหนด (Timeout)' });
      }, timeoutMs);
      pendingRpc.set(requestId, { resolve, timer });
      try {
        runtime.child.send({ type, requestId, ...payload });
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(requestId);
        resolve({ ok: false, error: err.message });
      }
    });
  }

  async function inspectGuildResources(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'Guild ID ไม่ถูกต้อง' };

    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('inspect_guild', { guildId: cleanId }, 10000);
      if (res.ok) return res;
    }

    // Fallback via Discord Bot REST API if child process is starting or stopped
    const token = String(process.env.DISCORD_BOT_TOKEN || '').trim();
    if (!token) return { ok: false, error: 'บอทออฟไลน์และยังไม่มี DISCORD_BOT_TOKEN' };
    try {
      const [chRes, roleRes] = await Promise.all([
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/channels`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/roles`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        })
      ]);
      if (!chRes.ok || !roleRes.ok) {
        return { ok: false, error: 'บอทยังไม่ได้เข้าเซิร์ฟเวอร์นี้ หรือไม่มีสิทธิ์อ่านข้อมูลห้อง/ยศ' };
      }
      const chList = await chRes.json();
      const roleList = await roleRes.json();
      const categories = chList.filter(c => c.type === 4).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name }));
      const textChannels = chList.filter(c => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name, parentId: c.parent_id || '' }));
      const voiceChannels = chList.filter(c => c.type === 2).sort((a, b) => a.position - b.position).map(c => ({ id: c.id, name: c.name, parentId: c.parent_id || '' }));
      const roles = roleList
        .filter(r => r.id !== cleanId && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map(r => ({
          id: r.id,
          name: r.name,
          color: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : '#949ba4'
        }));
      return { ok: true, categories, textChannels, voiceChannels, roles };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function inspectGuildHealth(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'Guild ID ไม่ถูกต้อง' };

    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('inspect_guild_health', { guildId: cleanId }, 10000);
      if (res.ok && res.guild) return res;
    }

    const token = String(process.env.DISCORD_BOT_TOKEN || '').trim();
    if (!token) return { ok: false, error: 'บอทออฟไลน์และยังไม่มี DISCORD_BOT_TOKEN' };
    try {
      const [gRes, chRes, roleRes] = await Promise.all([
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}?with_counts=true`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/channels`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${cleanId}/roles`, {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(7000)
        })
      ]);
      if (!gRes.ok || !chRes.ok || !roleRes.ok) {
        return { ok: false, error: 'บอทยังไม่ได้เข้าเซิร์ฟเวอร์นี้ หรือไม่มีสิทธิ์อ่านข้อมูลเซิร์ฟเวอร์' };
      }
      const [guild, channels, roles] = await Promise.all([gRes.json(), chRes.json(), roleRes.json()]);
      return { ok: true, guild, channels, roles };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function backupGuildToBlueprint(guildId) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'Guild ID ไม่ถูกต้อง' };
    return callBotRpc('backup_guild', { guildId: cleanId }, 12000);
  }

  function startDeployBlueprintJob(guildId, blueprint) {
    const cleanId = String(guildId || '').trim();
    if (!/^\d{15,22}$/.test(cleanId)) return { ok: false, error: 'กรุณาเลือกเซิร์ฟเวอร์ปลายทาง' };
    if (!runtime.running || !runtime.botTag) {
      return { ok: false, error: 'บอทยังออฟไลน์ กรุณาเปิดบอทก่อนสร้างเซิร์ฟเวอร์' };
    }
    const jobId = 'dep_' + crypto.randomBytes(4).toString('hex');
    const job = {
      jobId,
      guildId: cleanId,
      status: 'running',
      step: 0,
      total: (blueprint?.cats?.length || 0) + (blueprint?.roles?.length || 0) + 1,
      logs: ['เริ่มต้นสร้างหมวดหมู่ ห้อง และยศตาม Blueprint...'],
      summary: null,
      error: ''
    };
    deployJobs.set(jobId, job);
    if (deployJobs.size > 30) {
      const oldest = deployJobs.keys().next().value;
      if (oldest) deployJobs.delete(oldest);
    }

    callBotRpc('deploy_blueprint', { jobId, guildId: cleanId, blueprint }, 60000).then(res => {
      if (res.ok) {
        job.status = 'completed';
        job.step = job.total;
        job.summary = res.summary;
        pushLog('ok', `สร้างเซิร์ฟเวอร์ ${res.guildName || cleanId} สำเร็จ`);
      } else {
        job.status = 'failed';
        job.error = res.error || 'สร้างเซิร์ฟเวอร์ไม่สำเร็จ';
        job.logs.push(`❌ ${job.error}`);
      }
    });

    return { ok: true, job };
  }

  function getDeployJob(jobId) {
    return deployJobs.get(String(jobId || '')) || null;
  }

  async function sendWelcomeTest(guildId, settings, userId = '') {
    return callBotRpc('send_welcome_test', { guildId, settings, userId }, 10000);
  }

  function getStatusSnapshot() {
    const balances = storeManager.readXmJson('balance');
    const pending = storeManager.readXmJson('orders_pending');
    const success = storeManager.readXmJson('orders_success');
    const failed = storeManager.readXmJson('orders_failed');
    const webOrders = storeManager.readWebOrders();

    const webRevenue = webOrders
      .filter(o => o.status === 'paid' || o.status === 'delivered')
      .reduce((sum, o) => sum + (Number(o.paidAmount) || Number(o.price) || 0), 0);

    return {
      ok: true,
      running: runtime.running,
      pid: runtime.pid,
      botTag: runtime.botTag,
      botId: runtime.botId,
      membersIntent: runtime.membersIntent,
      guilds: runtime.guilds,
      startedAt: runtime.startedAt,
      lastExitCode: runtime.lastExitCode,
      hasToken: hasBotToken(),
      hasApiKey: Boolean(getXmApiKey()),
      hasClientId: Boolean((process.env.DISCORD_CLIENT_ID || '').trim()),
      hasClientSecret: Boolean((process.env.DISCORD_CLIENT_SECRET || '').trim()),
      hasDeepSeek: Boolean((process.env.TOKENROUTER_API_KEY || '').trim()),
      logs: runtime.logs.slice(-30),
      stats: {
        users: Object.keys(balances).length,
        pending: Object.keys(pending).length,
        success: Object.keys(success).length,
        failed: Object.keys(failed).length,
        webOrders: webOrders.length,
        webRevenue: Math.round(webRevenue * 100) / 100
      }
    };
  }

  function notifyWebOrder(order, headline = 'อัปเดตออเดอร์จาก /store') {
    pushLog('info', `${headline}: ${order.ref} (${order.title} · ฿${order.price}) [${order.status}]`);
    const cfg = storeManager.readBotConfigRaw();
    const channelId = String(cfg.Channel_Order_Admin || '').trim();
    if (!channelId || !runtime.running || !runtime.child) return false;
    try {
      runtime.child.send({
        type: 'web_order_notify',
        channelId,
        embed: {
          title: `🛍️ ${headline}`,
          color: cfg.Color || '#e12d84',
          ref: order.ref,
          item: order.title,
          price: order.price,
          paidAmount: Number(order.paidAmount || 0),
          contact: order.contact,
          discordUserId: order.discordUserId || '',
          deliveredItem: order.deliveredItem || '',
          status: order.status
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function grantDiscordRole(userId, roleId, reason = '') {
    const cleanUser = String(userId || '').trim();
    const cleanRole = String(roleId || '').trim();
    if (!/^\d{15,22}$/.test(cleanUser) || !/^\d{15,22}$/.test(cleanRole)) {
      return { ok: false, reason: 'ข้อมูล Discord User ID หรือ Role ID ไม่ถูกต้อง' };
    }
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      pushLog('warn', `รอเปิดบอทเพื่อมอบยศ ${cleanRole} ให้ผู้ใช้ ${cleanUser}`);
      return { ok: false, reason: 'บอทยังออฟไลน์' };
    }
    try {
      runtime.child.send({
        type: 'grant_role',
        userId: cleanUser,
        roleId: cleanRole,
        reason: String(reason || '').slice(0, 120)
      });
      pushLog('info', `ส่งคำสั่งมอบยศ ${cleanRole} → ผู้ใช้ ${cleanUser}`);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }

  async function sendEmbedToChannel(channelId, embeds, buttons = []) {
    return callBotRpc('send_studio_embed', { channelId, embeds, buttons }, 10000);
  }

  async function closeTicketChannel(channelId, actorTag = 'Studio Admin') {
    const cleanCh = String(channelId || '').replace(/[^0-9]/g, '');
    if (!/^\d{15,22}$/.test(cleanCh)) return { ok: false, error: 'Channel ID ไม่ถูกต้อง' };
    if (runtime.running && runtime.botTag) {
      const res = await callBotRpc('close_ticket', { channelId: cleanCh, actorTag }, 10000);
      if (res.ok) {
        storeManager.recordTicketClosed(cleanCh);
        pushLog('info', `ปิด Ticket #${cleanCh} ผ่านแดชบอร์ด (${actorTag})`);
        return res;
      }
    }
    storeManager.recordTicketClosed(cleanCh);
    pushLog('info', `บันทึกสถานะปิด Ticket #${cleanCh} แล้ว`);
    return { ok: true, localOnly: true };
  }

  return {
    runtime,
    hasBotToken,
    getXmApiKey,
    start,
    stop,
    bootAutoStart,
    inspectGuildResources,
    inspectGuildHealth,
    backupGuildToBlueprint,
    startDeployBlueprintJob,
    getDeployJob,
    sendWelcomeTest,
    getStatusSnapshot,
    notifyWebOrder,
    grantDiscordRole,
    sendEmbedToChannel,
    closeTicketChannel
  };
}
