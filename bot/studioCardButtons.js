// ปุ่มใต้การ์ดจากหน้าแต่งการ์ด: Discord ไม่รับข้อความที่มีรหัสปุ่มซ้ำกัน
// ทั้งข้อความจะส่งไม่ผ่านเลยสักปุ่ม การ์ดใบหนึ่งมีปุ่มเปิดตั๋ว ยืนยันตัวตน
// หรือรับยศยศเดียวกันหลายปุ่มได้ จึงต้องเติมเลขท้ายให้รหัสไม่ซ้ำกัน
// ตัวรับปุ่มอ่านค่าแรกหลังเครื่องหมาย : อยู่แล้ว เลขท้ายจึงไม่เปลี่ยนงานเดิม
function createUniqueCustomId() {
    const used = new Set();
    return rawId => {
        const base = String(rawId || '').slice(0, 100);
        if (!used.has(base)) {
            used.add(base);
            return base;
        }
        for (let n = 2; n < 100; n += 1) {
            const suffix = `:${n}`;
            const candidate = `${base.slice(0, 100 - suffix.length)}${suffix}`;
            if (!used.has(candidate)) {
                used.add(candidate);
                return candidate;
            }
        }
        return base;
    };
}

function studioButtonCustomId(button, uniqueCustomId) {
    const roleId = /^\d{15,22}$/.test(String(button?.roleId || '').trim())
        ? String(button.roleId).trim()
        : '';
    if (button?.action === 'verify') {
        return uniqueCustomId(roleId ? `meovv_verify:${roleId}` : 'meovv_verify');
    }
    if (button?.action === 'selfrole') {
        return roleId ? uniqueCustomId(`meovv_selfrole:${roleId}`) : '';
    }
    if (button?.action === 'ticket') {
        const topic = String(button.topic || 'ติดต่อสอบถาม')
            .replace(/:/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 40) || 'ติดต่อสอบถาม';
        return uniqueCustomId(`meovv_ticket_open:${topic}`);
    }
    return '';
}

module.exports = { createUniqueCustomId, studioButtonCustomId };
