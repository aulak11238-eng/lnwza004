import path from 'path';
import { fork } from 'child_process';

export function createBotManager(botDir, storeManager) {
  const runtime = {
    child: null,
    running: false,
    pid: null,
    botTag: null,
    botId: null,
    startedAt: null,
    lastExitCode: null,
    logs: []
  };

  function pushLog(level, line) {
    runtime.logs.push({
      ts: new Date().toISOString(),
      level,
      msg: String(line).slice(0, 500)
    });
    if (runtime.logs.length > 60) runtime.logs.shift();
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

  function stop() {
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
    const child = fork(path.join(botDir, 'index.js'), [], {
      cwd: botDir,
      silent: true,
      env: {
        ...process.env,
        WEB_URL: (process.env.WEB_URL || webOrigin || '').trim()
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
      if (msg && msg.type === 'ready') {
        runtime.botTag = msg.tag || null;
        runtime.botId = msg.id || null;
        pushLog('ok', `เชื่อมต่อ Discord สำเร็จ: ${msg.tag}`);
      }
    });
    child.on('exit', code => {
      runtime.running = false;
      runtime.child = null;
      runtime.pid = null;
      runtime.lastExitCode = code;
      pushLog(code === 0 ? 'info' : 'warn', `โปรเซสบอทหยุดทำงาน (exit ${code ?? 'signal'})`);
    });

    return { ok: true, pid: child.pid };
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
      startedAt: runtime.startedAt,
      lastExitCode: runtime.lastExitCode,
      hasToken: hasBotToken(),
      hasApiKey: Boolean(getXmApiKey()),
      hasClientId: Boolean((process.env.DISCORD_CLIENT_ID || '').trim()),
      hasDeepSeek: Boolean((process.env.TOKENROUTER_API_KEY || '').trim()),
      logs: runtime.logs.slice(-25),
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

  function sendEmbedToChannel(channelId, embeds, buttons = []) {
    if (!runtime.running || !runtime.child || !runtime.botTag) {
      return { ok: false, error: 'กรุณาเปิดบอทในแท็บ Security & Bot ให้สถานะเป็นออนไลน์ก่อนส่งการ์ด' };
    }
    try {
      runtime.child.send({
        type: 'send_studio_embed',
        channelId,
        embeds,
        buttons
      });
      pushLog('ok', `ส่งการ์ดจาก Studio ไปยังห้อง #${channelId}`);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  return {
    runtime,
    hasBotToken,
    getXmApiKey,
    start,
    stop,
    getStatusSnapshot,
    notifyWebOrder,
    grantDiscordRole,
    sendEmbedToChannel
  };
}
