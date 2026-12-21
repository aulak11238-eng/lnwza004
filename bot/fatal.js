// ตัวดักความพังระดับโปรเซสของบอท — ติดตั้งก่อนโหลดโมดูลอื่นใน
// bot/index.js เพราะถ้าไฟล์ระบบหายหรือโหลดพังตั้งแต่ต้น บอทจะตาย
// exit 1 เงียบ ๆ โฮสต์เห็นแค่ข้อความทั่วไป ไม่รู้สาเหตุ ตัวนี้ส่ง
// สาเหตุภาษาไทยสั้น ๆ ที่ตัดรหัสลับออกแล้วไปให้โฮสต์ก่อนปิดตัว
// รูปแบบตัดรหัสลับต้องตรงกับ sanitizeBotErrorText ใน lib/botLogin.js

function sanitizeErrorText(raw) {
    return String(raw ?? '')
        // กุญแจบอท Discord รูปแบบสามท่อนคั่นจุด
        .replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}/g, '[ตัดกุญแจออก]')
        .replace(/\b(Bot|Bearer)\s+\S+/gi, '$1 [ตัดกุญแจออก]')
        .replace(/\b(token|api[-_ ]?key|secret|password)\s*[:=]\s*\S+/gi, '$1=[ตัดออก]')
        // สายอักขระยาวผิดปกติที่เหลือ ถือว่าเป็นรหัสลับไว้ก่อน
        .replace(/[A-Za-z0-9_-]{40,}/g, '[ตัดออก]')
        .replace(/\s+/g, ' ')
        .trim();
}

function classifyFatalError(err) {
    const message = String(err?.message || err || '');
    const code = String(err?.code || '');
    if (code === 'MODULE_NOT_FOUND' || /cannot find module/i.test(message)) {
        const named = message.match(/cannot find module\s+['"]([^'"]+)['"]/i);
        const moduleName = named ? sanitizeErrorText(named[1]).slice(0, 80) : '';
        return {
            kind: 'module_missing',
            fatal: true,
            messageTh: `บอทเริ่มไม่ได้ ไฟล์ระบบที่ต้องใช้หายไปบนเครื่องเผยแพร่${moduleName ? ` (${moduleName})` : ''} เผยแพร่รุ่นล่าสุดอีกครั้งแล้วกดลองเชื่อมใหม่ ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะแก้`
        };
    }
    if (/ไม่พบ DISCORD_BOT_TOKEN/.test(message)) {
        return {
            kind: 'token_missing',
            fatal: true,
            messageTh: 'ยังไม่ได้ตั้งกุญแจบอท ใส่ค่าในที่เก็บลับของเซิร์ฟเวอร์ (ชื่อ DISCORD_BOT_TOKEN) แล้วกดลองเชื่อมใหม่ ห้ามวางกุญแจในแชตหรือไฟล์ ปุ่มใน Discord จะยังไม่ตอบจนกว่าจะตั้ง'
        };
    }
    if (/invalid token|token.*invalid|an invalid token was provided/i.test(message) || code === 'TokenInvalid') {
        return {
            kind: 'token',
            fatal: true,
            messageTh: 'กุญแจบอทใช้ไม่ได้ Discord ปฏิเสธการล็อกอิน เปลี่ยนกุญแจใหม่ในที่เก็บลับของเซิร์ฟเวอร์ (ชื่อ DISCORD_BOT_TOKEN) แล้วกดลองเชื่อมใหม่ ห้ามวางกุญแจในแชตหรือไฟล์'
        };
    }
    const detail = sanitizeErrorText(message.split('\n')[0]).slice(0, 160);
    return {
        kind: 'crash',
        fatal: false,
        messageTh: `บอทพังกลางทาง${detail ? ` (${detail})` : ''} ระบบเว้นระยะแล้วเชื่อมใหม่ให้เอง ถ้าพังซ้ำจุดเดิมให้กดลองเชื่อมใหม่ในหน้าสถานะบอท`
    };
}

// คืนฟังก์ชันรายงาน ใช้ทั้งตัวดักอัตโนมัติและจุดที่บอทรู้เองว่าเริ่มไม่ได้
// fatal = ลองซ้ำเองไม่ช่วย ส่งชนิด fatal รหัสออก 2 โฮสต์หยุดวนรอคนแก้
// ไม่ fatal = ส่ง login_failed รหัสออก 1 โฮสต์เว้นระยะแล้วเชื่อมใหม่เอง
function createFatalReporter({
    send = typeof process.send === 'function' ? msg => process.send(msg) : null,
    exit = code => process.exit(code),
    log = (...args) => console.error(...args),
    delayMs = 300
} = {}) {
    let reported = false;
    return function reportFatal(err) {
        if (reported) return null;
        reported = true;
        const classified = classifyFatalError(err);
        log('บอทหยุดทำงาน:', classified.messageTh);
        if (send) {
            try {
                send({
                    type: classified.fatal ? 'fatal' : 'login_failed',
                    kind: classified.kind,
                    fatal: classified.fatal,
                    messageTh: classified.messageTh
                });
            } catch {}
        }
        // รอแป๊บเดียวให้ข้อความถึงโฮสต์ก่อนปิดตัว ไม่ unref เพราะถ้า
        // พังตั้งแต่เริ่มโหลด อาจไม่มีอะไรค้างวงจรเหตุการณ์ไว้เลย
        // โปรเซสจะปิดรหัส 0 ก่อนข้อความสาเหตุได้ส่ง
        setTimeout(() => exit(classified.fatal ? 2 : 1), delayMs);
        return classified;
    };
}

function installFatalHandlers(options = {}) {
    const reportFatal = createFatalReporter(options);
    process.on('uncaughtException', reportFatal);
    process.on('unhandledRejection', reportFatal);
    return reportFatal;
}

module.exports = { sanitizeErrorText, classifyFatalError, createFatalReporter, installFatalHandlers };
