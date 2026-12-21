// เทสต์ตัวโหลดค่าตั้งบอทและตัวดักพัง — ไม่ต่อ Discord ไม่ใช้กุญแจจริง
// จำลองเครื่องเผยแพร่ที่ไม่มี bot/config.json (ไฟล์นั้นไม่อยู่ใน git)
// เดิมบอทตาย MODULE_NOT_FOUND exit 1 ทันทีที่เริ่ม
// รัน: node --test bot/config.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { loadBotConfig, DEFAULT_BOT_CONFIG } = require('./config.js');
const { sanitizeErrorText, classifyFatalError, createFatalReporter } = require('./fatal.js');

function tmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-bot-config-'));
}

test('ไม่มี config.json ได้ค่าเริ่มต้นปลอดภัย เบอร์รับเงินว่างปิดการจ่าย', () => {
    const cfg = loadBotConfig({ configPath: path.join(tmpDir(), 'config.json'), env: {} });
    assert.equal(cfg.WalletPhone, '');
    assert.equal(cfg.TokenBot, '');
    assert.equal(cfg.ApiKey, '');
    assert.deepEqual(cfg.AdminID, []);
    assert.equal(cfg.Channel_Order_Admin, '');
    assert.equal(cfg.Role_Topup_ID, '');
    assert.equal(cfg.Color, DEFAULT_BOT_CONFIG.Color);
    assert.equal(cfg.ProfitPercent, DEFAULT_BOT_CONFIG.ProfitPercent);
});

test('ไฟล์ config.json เสียก็ไม่พัง ใช้ค่าเริ่มต้นแทน', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(file, '{เสีย');
    const cfg = loadBotConfig({ configPath: file, env: {} });
    assert.equal(cfg.WalletPhone, '');
    assert.equal(cfg.Color, '#e12d84');
});

test('ค่าจากที่เก็บลับทับไฟล์ และค่าผิดรูปถูกปิดเป็นค่าว่างปลอดภัย', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(file, JSON.stringify({
        TokenBot: 'from-file',
        WalletPhone: '12345',
        AdminID: ['111111111111111111', 'ไม่ใช่รหัส'],
        Channel_Order_Admin: '222222222222222222',
        ProfitPercent: 9999,
        Color: 'แดง'
    }));
    const cfg = loadBotConfig({
        configPath: file,
        env: { DISCORD_BOT_TOKEN: 'from-secret', XM_API_KEY: 'xm-secret' }
    });
    assert.equal(cfg.TokenBot, 'from-secret');
    assert.equal(cfg.ApiKey, 'xm-secret');
    // เบอร์ผิดรูปต้องว่าง ไม่ส่งซองไปเบอร์ที่เดา
    assert.equal(cfg.WalletPhone, '');
    assert.deepEqual(cfg.AdminID, ['111111111111111111']);
    assert.equal(cfg.Channel_Order_Admin, '222222222222222222');
    assert.equal(cfg.ProfitPercent, DEFAULT_BOT_CONFIG.ProfitPercent);
    assert.equal(cfg.Color, '#e12d84');
});

test('เบอร์รับเงินจากสภาพแวดล้อมใช้ได้เมื่อรูปถูกต้องเท่านั้น', () => {
    const missing = path.join(tmpDir(), 'config.json');
    assert.equal(
        loadBotConfig({ configPath: missing, env: { MEOVV_WALLET_PHONE: '0812345678' } }).WalletPhone,
        '0812345678'
    );
    assert.equal(
        loadBotConfig({ configPath: missing, env: { MEOVV_WALLET_PHONE: '999' } }).WalletPhone,
        ''
    );
});

// คัดลอกเฉพาะไฟล์ .js ของบอทไปโฟลเดอร์ชั่วคราวโดยไม่มี config.json
// เหมือนเครื่องเผยแพร่ที่ได้แค่โค้ดจาก git
function copyBotWithoutConfig() {
    const root = tmpDir();
    const botSrc = __dirname;
    const botDst = path.join(root, 'bot');
    const walk = dir => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const src = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name === 'XM_DATA') continue;
                walk(src);
            } else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) {
                const dst = path.join(botDst, path.relative(botSrc, src));
                fs.mkdirSync(path.dirname(dst), { recursive: true });
                fs.copyFileSync(src, dst);
            }
        }
    };
    walk(botSrc);
    assert.equal(fs.existsSync(path.join(botDst, 'config.json')), false);
    fs.symlinkSync(path.join(botSrc, '..', 'node_modules'), path.join(root, 'node_modules'));
    fs.symlinkSync(path.join(botSrc, '..', 'lib'), path.join(root, 'lib'));
    fs.mkdirSync(path.join(root, 'data'));
    return { root, botDst };
}

test('ไม่มี config.json โมดูลบอททุกตัวโหลดผ่าน ไม่ตาย MODULE_NOT_FOUND', async () => {
    const { root, botDst } = copyBotWithoutConfig();
    const script = `
        const fs = require('fs'), path = require('path');
        let ok = 0;
        for (const d of ['XM_SYSTEM', 'XM_API', 'XM_EM']) {
            for (const f of fs.readdirSync(path.join(process.argv[1], d)).filter(x => x.endsWith('.js'))) {
                require(path.join(process.argv[1], d, f)); ok++;
            }
        }
        const c = require(path.join(process.argv[1], 'config.js'));
        console.log(JSON.stringify({ ok, wallet: c.WalletPhone }));
    `;
    const { execFile } = require('node:child_process');
    const out = await new Promise((resolve, reject) => {
        execFile(process.execPath, ['-e', script, botDst], {
            env: { ...process.env, MEOVV_XM_DATA_DIR: path.join(root, 'data') }
        }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
    });
    const parsed = JSON.parse(out.trim().split('\n').at(-1));
    assert.ok(parsed.ok >= 20, `โหลดได้ ${parsed.ok} โมดูล`);
    assert.equal(parsed.wallet, '');
});

test('ไม่มี config.json และไม่มีกุญแจ index บอกสาเหตุให้โฮสต์แล้วออก 2 ไม่ตายเงียบ 1', async () => {
    const { root, botDst } = copyBotWithoutConfig();
    const env = { ...process.env, MEOVV_XM_DATA_DIR: path.join(root, 'data') };
    delete env.DISCORD_BOT_TOKEN;
    const child = fork(path.join(botDst, 'index.js'), [], { silent: true, env });
    let stderr = '';
    child.stderr.on('data', c => { stderr += c; });
    const messages = [];
    child.on('message', m => messages.push(m));
    const code = await new Promise(resolve => child.on('exit', resolve));
    assert.equal(code, 2, stderr);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].type, 'fatal');
    assert.equal(messages[0].kind, 'token_missing');
    assert.match(messages[0].messageTh, /DISCORD_BOT_TOKEN/);
    assert.doesNotMatch(stderr, /Cannot find module/);
});

test('ตัวดักพังแยกชนิดถูก ตัดกุญแจออก และส่งข้อความให้โฮสต์ก่อนออก', async () => {
    const missing = classifyFatalError(Object.assign(
        new Error("Cannot find module './config.json'"), { code: 'MODULE_NOT_FOUND' }
    ));
    assert.equal(missing.fatal, true);
    assert.match(missing.messageTh, /config\.json/);

    const fakeToken = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(30)}`;
    const crash = classifyFatalError(new Error(`พังตอนใช้ ${fakeToken}`));
    assert.equal(crash.fatal, false);
    assert.doesNotMatch(crash.messageTh, new RegExp(fakeToken));
    assert.doesNotMatch(sanitizeErrorText(`Bot ${fakeToken}`), new RegExp(fakeToken));

    const sent = [];
    const exits = [];
    const report = createFatalReporter({
        send: m => sent.push(m),
        exit: c => exits.push(c),
        log: () => {},
        delayMs: 1
    });
    report(new Error('เน็ตสะดุดกลางทาง'));
    report(new Error('พังซ้ำไม่ส่งซ้ำ'));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, 'login_failed');
    assert.deepEqual(exits, [1]);
});
