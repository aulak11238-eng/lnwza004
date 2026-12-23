// มอบยศในเซิร์ฟเวอร์หลักของร้านหลังจ่ายสำเร็จ ใช้ร่วมกันทุกทางซื้อใน Discord
// กันมอบซ้ำ: มียศอยู่แล้วข้ามเลย / ยศสิทธิ์ผู้ดูแล ยศระบบ @everyone ไม่มอบ
// ยศสูงกว่าหรือเท่ายศบอทไม่มอบ บอกเหตุผลกลับไปให้โชว์ลูกค้า/แอดมินตรง ๆ
const DANGEROUS = (1n << 3n) | (1n << 28n) | (1n << 4n) | (1n << 5n) | (1n << 2n) | (1n << 1n) | (1n << 29n);
const ID_RE = /^\d{15,22}$/;

async function grantRolesInGuild(client, guildId, userId, roleEntries, reason = '') {
    const result = { granted: [], already: [], pending: [], blocked: [], guildName: '' };
    const cleanGuild = String(guildId || '').trim();
    const cleanUser = String(userId || '').trim();
    if (!ID_RE.test(cleanGuild) || !ID_RE.test(cleanUser) || !roleEntries?.length) return result;
    const guild = client.guilds.cache.get(cleanGuild)
        || await client.guilds.fetch(cleanGuild).catch(() => null);
    if (!guild) {
        for (const e of roleEntries) result.pending.push({ roleId: e.roleId, reason: 'บอทยังเข้าเซิร์ฟหลักไม่ได้' });
        return result;
    }
    result.guildName = guild.name || '';
    const member = guild.members.cache.get(cleanUser)
        || await guild.members.fetch(cleanUser).catch(() => null);
    if (!member) {
        for (const e of roleEntries) {
            result.pending.push({ roleId: e.roleId, title: e.title, reason: 'ผู้รับยังไม่ได้อยู่ในเซิร์ฟหลัก เข้าเซิร์ฟหลักก่อนแล้วกดเช็กสถานะออเดอร์อีกที' });
        }
        return result;
    }
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const botHighest = Number(me?.roles?.highest?.position);
    for (const entry of roleEntries) {
        const roleId = String(entry.roleId || '').trim();
        if (!ID_RE.test(roleId)) continue;
        if (member.roles.cache.has(roleId)) { result.already.push(roleId); continue; }
        const role = guild.roles.cache.get(roleId)
            || await guild.roles.fetch(roleId).catch(() => null);
        if (!role) { result.pending.push({ roleId, title: entry.title, reason: 'ไม่พบยศนี้ในเซิร์ฟหลักแล้ว' }); continue; }
        let bits = 0n;
        try { bits = BigInt(role.permissions?.bitfield ?? role.permissions ?? 0); } catch {}
        if (role.id === guild.id || role.managed || (bits & DANGEROUS) !== 0n) {
            result.blocked.push({ roleId, title: entry.title, reason: `ยศ ${role.name} มีสิทธิ์ผู้ดูแลหรือเป็นยศระบบ มอบอัตโนมัติไม่ได้` });
            continue;
        }
        if (!Number.isFinite(botHighest) || Number(role.position) >= botHighest) {
            result.blocked.push({ roleId, title: entry.title, reason: `ยศ ${role.name} อยู่สูงกว่ายศบอท แอดมินต้องลากยศบอทขึ้นเหนือยศนี้ก่อน` });
            continue;
        }
        try {
            await member.roles.add(role, String(reason || 'meovvverse order').slice(0, 120));
            result.granted.push(roleId);
        } catch (err) {
            result.pending.push({ roleId, title: entry.title, reason: String(err?.message || 'มอบยศไม่สำเร็จ').slice(0, 160) });
        }
    }
    return result;
}

// ยศเซิร์ฟหลักของออเดอร์ ใช้กติกาเดียวกับเว็บ (lib/mainGuildRoles.js)
async function grantMainGuildRolesForOrder(client, cfg, order, userId, reason = '', options = {}) {
    const { mainGuildConfig, mainGuildRoleEntries } = await import('../../lib/mainGuildRoles.js');
    const { guildId } = mainGuildConfig(cfg || {});
    const entries = mainGuildRoleEntries(order, cfg || {}, options);
    if (!guildId || !entries.length) return { granted: [], already: [], pending: [], blocked: [], guildName: '', entries: [] };
    const out = await grantRolesInGuild(client, guildId, userId, entries, reason);
    return { ...out, entries, guildId };
}

module.exports = { grantRolesInGuild, grantMainGuildRolesForOrder };
