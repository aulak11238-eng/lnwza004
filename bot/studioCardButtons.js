// ปุ่มใต้การ์ดจากหน้าแต่งการ์ด: Discord ไม่รับข้อความที่มีรหัสปุ่มซ้ำกัน
// ทั้งข้อความจะส่งไม่ผ่านเลยสักปุ่ม การ์ดใบหนึ่งมีปุ่มเปิดตั๋ว ยืนยันตัวตน
// หรือรับยศยศเดียวกันหลายปุ่มได้ จึงต้องเติมเลขท้ายให้รหัสไม่ซ้ำกัน
// เลขท้ายใช้รูป :dup2 ไม่ใช่ :2 เฉย ๆ เพราะตัวรับบางตัวอ่านค่าหลัง
// เครื่องหมาย : เป็นรหัสยศหรือหัวข้อตั๋ว เลขเปล่าจะถูกอ่านเป็นค่าจริง
// แล้วปุ่มใบที่สองเป็นต้นไปจะพังเงียบ ๆ ทั้งที่ข้อความส่งผ่านแล้ว
function createUniqueCustomId() {
    const used = new Set();
    return rawId => {
        const base = String(rawId || '').slice(0, 100);
        if (!used.has(base)) {
            used.add(base);
            return base;
        }
        for (let n = 2; n < 100; n += 1) {
            const suffix = `:dup${n}`;
            const candidate = `${base.slice(0, 100 - suffix.length)}${suffix}`;
            if (!used.has(candidate)) {
                used.add(candidate);
                return candidate;
            }
        }
        return base;
    };
}

// ถอดเลขท้ายกันซ้ำออกก่อนตัวรับปุ่มอ่านค่า ปุ่มชนิดเดียวกันใบที่สอง
// เป็นต้นไปจะได้ทำงานเหมือนใบแรกเป๊ะ ทั้งปุ่มการ์ดและปุ่มแผงอื่นที่
// ตัวกลางเติมเลขท้ายให้ รองรับเลขท้ายรูปเก่า :2 ของการ์ดรุ่นก่อนด้วย
// เฉพาะปุ่มการ์ดสามชนิดที่รู้รูปแบบค่าแน่นอน จะได้ไม่ตัดค่าจริงทิ้ง
function stripDuplicateButtonSuffix(customId) {
    const id = String(customId || '');
    const dup = id.match(/^(.*):dup\d+$/);
    if (dup) return dup[1];
    // รุ่นเก่าเติม :2 ต่อท้ายตรง ๆ ค่าจริงอยู่ช่องที่สองเสมอ
    // meovv_verify:2 / meovv_verify:<ยศ>:2 / meovv_selfrole:<ยศ>:2
    // meovv_ticket_open:<หัวข้อ>:2 หัวข้อถูกตัดเครื่องหมายคั่นออกแล้ว
    if (/^meovv_verify:\d{1,3}$/.test(id)) return 'meovv_verify';
    const legacy = id.match(/^(meovv_(?:verify|selfrole|ticket_open):[^:]+):\d{1,3}$/);
    if (legacy) return legacy[1];
    return id;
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

module.exports = { createUniqueCustomId, studioButtonCustomId, stripDuplicateButtonSuffix };
