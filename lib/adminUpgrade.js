import { csvCell, isValidDiscordId } from './security.js';
import { hasSimulatedLabel, isSimulatedOrder } from './simulatedOrder.js';

export function createAdminUpgradeManager(db) {
  function getMetaValue(key) {
    try {
      const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(String(key));
      return row ? String(row.value || '') : '';
    } catch {
      return '';
    }
  }

  function setMetaValue(key, value) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT OR REPLACE INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)'
    ).run(String(key), String(value ?? ''), now);
  }

  function listStoreBans() {
    try {
      return db
        .prepare('SELECT discord_user_id, reason, banned_by, created_at FROM store_bans ORDER BY created_at DESC')
        .all()
        .map(r => ({
          discordUserId: String(r.discord_user_id),
          reason: String(r.reason || ''),
          bannedBy: String(r.banned_by || ''),
          createdAt: String(r.created_at || '')
        }));
    } catch {
      return [];
    }
  }

  function getStoreBan(discordUserId) {
    const uid = String(discordUserId || '').trim();
    if (!isValidDiscordId(uid)) return null;
    try {
      const row = db
        .prepare('SELECT discord_user_id, reason, banned_by, created_at FROM store_bans WHERE discord_user_id = ?')
        .get(uid);
      if (!row) return null;
      return {
        discordUserId: String(row.discord_user_id),
        reason: String(row.reason || ''),
        bannedBy: String(row.banned_by || ''),
        createdAt: String(row.created_at || '')
      };
    } catch {
      return null;
    }
  }

  function upsertStoreBan(discordUserId, reason = '', bannedBy = 'Admin') {
    const uid = String(discordUserId || '').trim();
    if (!isValidDiscordId(uid)) {
      throw new Error('ใส่ Discord User ID ให้ถูก (ตัวเลข 15–22 หลัก)');
    }
    const cleanReason = String(reason || 'ระงับการใช้ร้านชั่วคราว').trim().slice(0, 200);
    const cleanBy = String(bannedBy || 'Admin').trim().slice(0, 80);
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT OR REPLACE INTO store_bans (discord_user_id, reason, banned_by, created_at) VALUES (?, ?, ?, ?)'
    ).run(uid, cleanReason, cleanBy, createdAt);
    return { discordUserId: uid, reason: cleanReason, bannedBy: cleanBy, createdAt };
  }

  function removeStoreBan(discordUserId) {
    const uid = String(discordUserId || '').trim();
    if (!isValidDiscordId(uid)) return false;
    const res = db.prepare('DELETE FROM store_bans WHERE discord_user_id = ?').run(uid);
    return Number(res?.changes || 0) > 0;
  }

  function recordDeployHistory({ guildId, actorTag = 'Admin', items = [] }) {
    const cleanGuild = String(guildId || '').trim();
    if (!isValidDiscordId(cleanGuild)) return null;
    const cleanItems = (Array.isArray(items) ? items : [])
      .filter(i => i && isValidDiscordId(i.id) && ['category', 'channel', 'role'].includes(i.kind))
      .map(i => ({
        id: String(i.id),
        kind: i.kind,
        name: String(i.name || '').slice(0, 100),
        parentId: i.parentId && isValidDiscordId(i.parentId) ? String(i.parentId) : '',
        status: i.status === 'undone' ? 'undone' : 'active'
      }));
    if (!cleanItems.length) return null;
    const createdAt = new Date().toISOString();
    const res = db
      .prepare('INSERT INTO deploy_history (guild_id, actor_tag, items_json, created_at) VALUES (?, ?, ?, ?)')
      .run(cleanGuild, String(actorTag || 'Admin').slice(0, 80), JSON.stringify(cleanItems), createdAt);
    return {
      id: Number(res.lastInsertRowid),
      guildId: cleanGuild,
      actorTag: String(actorTag || 'Admin'),
      items: cleanItems,
      createdAt
    };
  }

  function listDeployHistory(guildId, limit = 15) {
    const cleanGuild = String(guildId || '').trim();
    if (!isValidDiscordId(cleanGuild)) return [];
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
    try {
      return db
        .prepare('SELECT id, guild_id, actor_tag, items_json, created_at FROM deploy_history WHERE guild_id = ? ORDER BY id DESC LIMIT ?')
        .all(cleanGuild, safeLimit)
        .map(row => {
          let items = [];
          try {
            const parsed = JSON.parse(row.items_json || '[]');
            if (Array.isArray(parsed)) items = parsed;
          } catch {}
          return {
            id: Number(row.id),
            guildId: String(row.guild_id),
            actorTag: String(row.actor_tag || ''),
            items,
            activeCount: items.filter(i => i.status !== 'undone').length,
            createdAt: String(row.created_at || '')
          };
        });
    } catch {
      return [];
    }
  }

  function getDeployHistoryEntry(id) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) return null;
    try {
      const row = db
        .prepare('SELECT id, guild_id, actor_tag, items_json, created_at FROM deploy_history WHERE id = ?')
        .get(numId);
      if (!row) return null;
      let items = [];
      try {
        const parsed = JSON.parse(row.items_json || '[]');
        if (Array.isArray(parsed)) items = parsed;
      } catch {}
      return {
        id: Number(row.id),
        guildId: String(row.guild_id),
        actorTag: String(row.actor_tag || ''),
        items,
        createdAt: String(row.created_at || '')
      };
    } catch {
      return null;
    }
  }

  function markDeployItemsUndone(id, undoneIds = [], mode = 'deleted') {
    const entry = getDeployHistoryEntry(id);
    if (!entry) return null;
    const set = new Set((Array.isArray(undoneIds) ? undoneIds : []).map(String));
    const statusValue = mode === 'archive' ? 'archived' : 'undone';
    const nextItems = entry.items.map(item =>
      set.has(String(item.id)) ? { ...item, status: statusValue } : item
    );
    db.prepare('UPDATE deploy_history SET items_json = ? WHERE id = ?').run(JSON.stringify(nextItems), entry.id);
    return {
      ...entry,
      items: nextItems,
      activeCount: nextItems.filter(i => i.status === 'active').length
    };
  }

  function collectKnownUsers(store, extraUsers = []) {
    const map = new Map();
    const ensure = (id) => {
      const uid = String(id || '').trim();
      if (!isValidDiscordId(uid)) return null;
      if (!map.has(uid)) {
        map.set(uid, {
          id: uid,
          username: '',
          displayName: '',
          avatarUrl: '',
          contact: '',
          balance: 0,
          ordersCount: 0,
          totalSpent: 0,
          lastOrderRef: '',
          lastSeenAt: '',
          isStaff: false,
          staffRole: '',
          storeBanned: false,
          banReason: '',
          sources: []
        });
      }
      return map.get(uid);
    };

    const touch = (rec, ts, src) => {
      if (ts && (!rec.lastSeenAt || String(ts) > rec.lastSeenAt)) rec.lastSeenAt = String(ts);
      if (src && !rec.sources.includes(src)) rec.sources.push(src);
    };

    // 1. Sessions (real Discord avatar + username + global_name)
    try {
      const rows = db.prepare('SELECT payload_json FROM discord_sessions').all();
      for (const row of rows) {
        try {
          const p = JSON.parse(row.payload_json || '{}');
          const u = p?.user;
          if (!u?.id) continue;
          const rec = ensure(u.id);
          if (!rec) continue;
          rec.username = String(u.username || rec.username);
          rec.displayName = String(u.global_name || u.username || rec.displayName);
          if (u.avatar) {
            const ext = String(u.avatar).startsWith('a_') ? 'gif' : 'png';
            rec.avatarUrl = `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${ext}?size=64`;
          }
          touch(rec, '', 'session');
        } catch {}
      }
    } catch {}

    // 2. Web orders
    try {
      const orders = store?.readWebOrders ? store.readWebOrders() : [];
      for (const o of Array.isArray(orders) ? orders : []) {
        const rec = ensure(o.discordUserId);
        if (!rec) continue;
        if (isSimulatedOrder(o)) continue;
        rec.ordersCount += 1;
        if (o.status === 'paid' || o.status === 'delivered') {
          rec.totalSpent += Number(o.paidAmount || o.price || 0);
        }
        if (!rec.lastOrderRef && o.ref) rec.lastOrderRef = String(o.ref);
        if (!rec.contact && o.contact) rec.contact = String(o.contact);
        if (!rec.displayName && o.contact) rec.displayName = String(o.contact).replace(/^@/, '');
        touch(rec, o.createdAt, 'order');
      }
    } catch {}

    // 3. Tickets
    try {
      const tRows = db.prepare('SELECT opener_id, opener_tag, created_at FROM discord_tickets ORDER BY created_at DESC LIMIT 200').all();
      for (const t of tRows) {
        const rec = ensure(t.opener_id);
        if (!rec) continue;
        if (!rec.username && t.opener_tag) rec.username = String(t.opener_tag);
        if (!rec.displayName && t.opener_tag) rec.displayName = String(t.opener_tag);
        touch(rec, t.created_at, 'ticket');
      }
    } catch {}

    // 4. Staff members
    try {
      const staff = store?.listStaffMembers ? store.listStaffMembers() : [];
      for (const s of Array.isArray(staff) ? staff : []) {
        const rec = ensure(s.discordUserId);
        if (!rec) continue;
        rec.isStaff = true;
        rec.staffRole = String(s.role || 'support');
        if (!rec.displayName && s.displayName) rec.displayName = String(s.displayName);
        touch(rec, s.createdAt, 'staff');
      }
    } catch {}

    // 5. Store bans
    for (const b of listStoreBans()) {
      const rec = ensure(b.discordUserId);
      if (!rec) continue;
      rec.storeBanned = true;
      rec.banReason = b.reason;
      touch(rec, b.createdAt, 'ban');
    }

    // 6. Extra cached Discord users (e.g., from bot guild members cache)
    for (const u of Array.isArray(extraUsers) ? extraUsers : []) {
      const rec = ensure(u?.id);
      if (!rec) continue;
      if (u.username && !rec.username) rec.username = String(u.username);
      if ((u.displayName || u.globalName) && !rec.displayName) {
        rec.displayName = String(u.displayName || u.globalName);
      }
      if (u.avatarUrl && !rec.avatarUrl) rec.avatarUrl = String(u.avatarUrl);
      touch(rec, '', 'guild');
    }

    // 6.5 Users with wallet balances in balance.json or wallet_transactions
    try {
      const balances = store?.readXmJson ? store.readXmJson('balance') : {};
      if (balances && typeof balances === 'object') {
        for (const uid of Object.keys(balances)) {
          const rec = ensure(uid);
          if (!rec) continue;
          touch(rec, '', 'wallet');
        }
      }
    } catch {}
    try {
      const txUsers = db
        .prepare('SELECT discord_user_id, MAX(created_at) AS last_at FROM wallet_transactions GROUP BY discord_user_id LIMIT 300')
        .all();
      for (const tx of txUsers) {
        const rec = ensure(tx.discord_user_id);
        if (!rec) continue;
        touch(rec, tx.last_at, 'wallet');
      }
    } catch {}

    // 7. Attach live wallet balances
    for (const rec of map.values()) {
      try {
        rec.balance = Number(store?.getUserBalance ? store.getUserBalance(rec.id) : 0);
      } catch {
        rec.balance = 0;
      }
      if (!rec.displayName) rec.displayName = rec.username || `User ${rec.id.slice(-4)}`;
    }

    return [...map.values()].sort((a, b) => {
      if (b.ordersCount !== a.ordersCount) return b.ordersCount - a.ordersCount;
      if (b.balance !== a.balance) return b.balance - a.balance;
      return String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''));
    });
  }

  function searchUsers(query, store, extraUsers = [], limit = 12) {
    const all = collectKnownUsers(store, extraUsers);
    const q = String(query || '').trim().toLowerCase();
    const safeLimit = Math.max(1, Math.min(30, Number(limit) || 12));
    if (!q) return all.slice(0, safeLimit);

    const hits = all.filter(u =>
      u.id.includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.contact.toLowerCase().includes(q) ||
      u.lastOrderRef.toLowerCase().includes(q)
    );

    if (isValidDiscordId(q) && !hits.some(u => u.id === q)) {
      hits.unshift({
        id: q,
        username: '',
        displayName: `Discord ID ···${q.slice(-6)}`,
        avatarUrl: '',
        contact: '',
        balance: Number(store?.getUserBalance ? store.getUserBalance(q) : 0),
        ordersCount: 0,
        totalSpent: 0,
        lastOrderRef: '',
        lastSeenAt: '',
        isStaff: false,
        staffRole: '',
        storeBanned: Boolean(getStoreBan(q)),
        banReason: getStoreBan(q)?.reason || '',
        sources: ['direct']
      });
    }

    return hits.slice(0, safeLimit);
  }

  function getCustomerProfile(discordUserId, store, resolvedDiscordUser = null) {
    const uid = String(discordUserId || '').trim();
    if (!isValidDiscordId(uid)) throw new Error('Discord User ID ไม่ถูกต้อง');

    const known = collectKnownUsers(store, resolvedDiscordUser ? [resolvedDiscordUser] : []).find(u => u.id === uid);
    const allOrders = store?.readWebOrders ? store.readWebOrders() : [];
    const orders = allOrders.filter(o => String(o.discordUserId || '') === uid || String(o.giftDiscordId || '') === uid);
    const transactions = store?.listWalletTransactions ? store.listWalletTransactions(uid, 50) : [];
    const savedCoupons = store?.listUserSavedCoupons ? store.listUserSavedCoupons(uid) : [];
    const roleGrants = store?.listUserRoleGrants ? store.listUserRoleGrants(uid) : [];
    const claims = store?.listWarrantyClaims ? store.listWarrantyClaims({ discordUserId: uid }) : [];
    const loyalty = store?.getUserLoyalty ? store.getUserLoyalty(uid) : null;
    const ban = getStoreBan(uid);
    const staff = store?.getStaffRecord ? store.getStaffRecord(uid) : null;
    let tickets = [];
    try {
      tickets = db
        .prepare('SELECT id, guild_id, channel_id, opener_tag, topic, status, created_at, closed_at FROM discord_tickets WHERE opener_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(uid)
        .map(t => ({
          id: Number(t.id),
          guildId: String(t.guild_id),
          channelId: String(t.channel_id),
          openerTag: String(t.opener_tag || ''),
          topic: String(t.topic || ''),
          status: String(t.status || ''),
          createdAt: String(t.created_at || ''),
          closedAt: String(t.closed_at || '')
        }));
    } catch {}

    return {
      user: {
        id: uid,
        username: resolvedDiscordUser?.username || known?.username || '',
        displayName: resolvedDiscordUser?.displayName || known?.displayName || `User ${uid.slice(-4)}`,
        avatarUrl: resolvedDiscordUser?.avatarUrl || known?.avatarUrl || '',
        contact: known?.contact || ''
      },
      balance: Number(store?.getUserBalance ? store.getUserBalance(uid) : 0),
      totalSpent: known?.totalSpent || orders.filter(o => !isSimulatedOrder(o) && (o.status === 'paid' || o.status === 'delivered')).reduce((s, o) => s + Number(o.paidAmount || o.price || 0), 0),
      loyalty,
      ban,
      staff,
      orders,
      transactions,
      savedCoupons,
      roleGrants,
      claims,
      tickets
    };
  }

  function buildActionQueue(store, lowStockThreshold = 2) {
    const orders = store?.readWebOrders ? store.readWebOrders() : [];
    const pendingSlips = orders.filter(o => !isSimulatedOrder(o) && o.status === 'pending_review').length;
    const simulatedPendingSlips = orders.filter(o => isSimulatedOrder(o) && o.status === 'pending_review').length;
    const failedAutoDeliver = orders.filter(
      o => !isSimulatedOrder(o) && o.status === 'paid' && Boolean(String(o.autoDeliverError || '').trim())
    ).length;

    const claims = store?.listWarrantyClaims ? store.listWarrantyClaims({ all: true }) : [];
    const openClaims = claims.filter(c => c.status === 'open').length;

    let openTickets = 0;
    try {
      const row = db.prepare("SELECT COUNT(*) AS cnt FROM discord_tickets WHERE status = 'open'").get();
      openTickets = Number(row?.cnt || 0);
    } catch {}

    const stock = store?.listAdminStock ? store.listAdminStock() : [];
    const outOfStockItems = [];
    const lowStockItems = [];
    for (const p of stock) {
      if (p.unlimited) continue;
      const qty = Array.isArray(p.items) ? p.items.length : 0;
      if (qty === 0) outOfStockItems.push({ id: p.id, title: p.title, qty });
      else if (qty <= lowStockThreshold) lowStockItems.push({ id: p.id, title: p.title, qty });
    }

    const activeStoreBans = listStoreBans().length;
    const lastBackupAt = getMetaValue('last_backup_at');
    const backupOverdue =
      !lastBackupAt ||
      Date.now() - Date.parse(lastBackupAt) > 7 * 24 * 60 * 60 * 1000;

    return {
      pendingSlips,
      simulatedPendingSlips,
      failedAutoDeliver,
      openClaims,
      openTickets,
      outOfStock: outOfStockItems.length,
      lowStock: lowStockItems.length,
      outOfStockItems: outOfStockItems.slice(0, 10),
      lowStockItems: lowStockItems.slice(0, 10),
      activeStoreBans,
      lastBackupAt,
      backupOverdue,
      totalUrgent: pendingSlips + failedAutoDeliver + openClaims + openTickets + outOfStockItems.length
    };
  }

  function buildOrdersCsv(store) {
    const orders = store?.readWebOrders ? store.readWebOrders() : [];
    // ตัวส่งออกเก่าเคยรวมใบจำลองใน paidAmount ตรง ๆ รวมยอดจากไฟล์แล้วปนยอดจริง
    // ตอนนี้ paidAmount คือเงินจริงเท่านั้น (ใบจำลองเป็นศูนย์) ยอดจำลองแยกคอลัมน์
    const header = [
      'ref', 'kind', 'title', 'category', 'price', 'paidAmount', 'simulatedAmount',
      'status', 'serviceStatus', 'discordUserId', 'contact', 'couponCode', 'createdAt'
    ].map(csvCell).join(',');
    const lines = orders.map(o => {
      const simulated = isSimulatedOrder(o);
      const paid = Number(o.paidAmount) || 0;
      return [
        o.ref,
        simulated ? 'จำลอง ไม่นับยอดขายจริง' : 'จริง',
        o.title, o.category, o.price,
        simulated ? 0 : paid,
        simulated ? (paid || Number(o.price) || 0) : 0,
        o.status, o.serviceStatus || '', o.discordUserId || '', o.contact || '',
        o.couponCode || '', o.createdAt
      ].map(csvCell).join(',');
    });
    return `\uFEFF${header}\n${lines.join('\n')}`;
  }

  function buildWalletCsv() {
    let rows = [];
    try {
      rows = db
        .prepare('SELECT id, discord_user_id, kind, amount, balance_after, ref, note, created_at FROM wallet_transactions ORDER BY id DESC LIMIT 2000')
        .all();
    } catch {}
    // รายการเครดิตจำลองแยกคอลัมน์ amount คือเงินจริงเท่านั้น รวมคอลัมน์นี้ไม่ปนจำลอง
    const header = ['id', 'kind', 'discordUserId', 'txKind', 'amount', 'simulatedAmount', 'balanceAfter', 'ref', 'note', 'createdAt']
      .map(csvCell).join(',');
    const lines = rows.map(r => {
      const simulated = hasSimulatedLabel(r.note) || /^TEST-/i.test(String(r.ref || ''));
      const amount = Number(r.amount) || 0;
      return [
        r.id,
        simulated ? 'จำลอง ไม่นับยอดขายจริง' : 'จริง',
        r.discord_user_id, r.kind,
        simulated ? 0 : amount,
        simulated ? amount : 0,
        r.balance_after, r.ref, r.note, r.created_at
      ].map(csvCell).join(',');
    });
    return `\uFEFF${header}\n${lines.join('\n')}`;
  }

  return {
    getMetaValue,
    setMetaValue,
    listStoreBans,
    getStoreBan,
    upsertStoreBan,
    removeStoreBan,
    recordDeployHistory,
    listDeployHistory,
    getDeployHistoryEntry,
    markDeployItemsUndone,
    searchUsers,
    getCustomerProfile,
    buildActionQueue,
    buildOrdersCsv,
    buildWalletCsv
  };
}
