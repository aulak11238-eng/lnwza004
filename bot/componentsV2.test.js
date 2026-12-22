// เทสต์ตัวแปลง Components V2 ทางตอบการกด
// อาการจริง: ซื้อยศจำลองผลขึ้นแต่ Discord บอกโต้ตอบล้มเหลว
// ต้นเหตุใบรอ deferReply ไม่มีธง V2 แก้ทับด้วยแผง V2 พังก่อน
// แล้วค่อยส่งใบใหม่ตามหลัง เทสต์นี้จำลอง discord.js ตามกติกานั้น
// รัน: node --test bot/componentsV2.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { installComponentsV2, IS_COMPONENTS_V2 } = require('./componentsV2.js');

const EPHEMERAL = 64;

// discord.js ปลอม: แก้ข้อความเดิมเป็น V2 ทั้งที่ใบเดิมไม่มีธง V2
// ปฏิเสธ 50035 เหมือน Discord จริง ใบรอที่ติดธง V2 แก้ได้
function fakeDiscord() {
  class ButtonInteraction {
    constructor({ message = null } = {}) {
      this.message = message;
      this.deferred = false;
      this.replied = false;
      this.ephemeral = false;
      this.calls = { deferReply: [], deferUpdate: 0, reply: [], editReply: [], update: [], followUp: [], deleteReply: 0 };
      this.originalFlags = null;
    }
    async deferReply(options = {}) {
      if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
      this.deferred = true;
      this.ephemeral = Boolean((options.flags || 0) & EPHEMERAL);
      this.originalFlags = options.flags || 0;
      this.calls.deferReply.push(options);
    }
    async deferUpdate() {
      if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
      this.deferred = true;
      this.calls.deferUpdate += 1;
      this.originalFlags = this.message?.flags || 0;
    }
    async reply(payload) {
      if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
      this.replied = true;
      this.originalFlags = payload.flags || 0;
      this.calls.reply.push(payload);
      return payload;
    }
    async update(payload) {
      if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
      if (((payload.flags || 0) & IS_COMPONENTS_V2) && !((this.message?.flags || 0) & IS_COMPONENTS_V2)) {
        const err = new Error('Invalid Form Body');
        err.code = 50035;
        throw err;
      }
      this.replied = true;
      this.calls.update.push(payload);
      return payload;
    }
    async editReply(payload) {
      if (!this.deferred && !this.replied) throw new Error('InteractionNotReplied');
      if (((payload.flags || 0) & IS_COMPONENTS_V2) && !(this.originalFlags & IS_COMPONENTS_V2)) {
        const err = new Error('Invalid Form Body');
        err.code = 50035;
        throw err;
      }
      if (payload.content && (this.originalFlags & IS_COMPONENTS_V2)) {
        const err = new Error('Invalid Form Body');
        err.code = 50035;
        throw err;
      }
      this.replied = true;
      this.calls.editReply.push(payload);
      return payload;
    }
    async followUp(payload) {
      if (!this.deferred && !this.replied) throw new Error('InteractionNotReplied');
      this.calls.followUp.push(payload);
      return payload;
    }
    async deleteReply() {
      this.calls.deleteReply += 1;
    }
  }
  return { ButtonInteraction };
}

const panelPayload = {
  embeds: [{ title: '👑 ซื้อยศจำลองสำเร็จ', description: 'หักเครดิตจำลอง 59' }],
  components: [{ type: 1, components: [{ type: 2, style: 1, label: 'ซื้อรอบใหม่', custom_id: 'meovv_test_role_buy_new' }] }],
  flags: EPHEMERAL
};

test('กดจากแผงสาธารณะเก่า ตอบรับแล้วแก้ใบรอครั้งเดียว ไม่ส่งใบตามหลัง', async () => {
  const discord = fakeDiscord();
  installComponentsV2(discord);
  const interaction = new discord.ButtonInteraction({
    message: { id: '1', flags: 0 }
  });
  await interaction.deferReply({ flags: EPHEMERAL });
  assert.ok(interaction.calls.deferReply[0].flags & IS_COMPONENTS_V2,
    'ใบรอต้องติดธง V2 ตั้งแต่ตอบรับ');
  const sent = await interaction.editReply(panelPayload);
  assert.ok(sent);
  assert.equal(interaction.calls.editReply.length, 1, 'แก้ใบเดิมครั้งเดียวสำเร็จ');
  assert.equal(interaction.calls.followUp.length, 0, 'ไม่มีใบใหม่ตามหลัง');
  assert.equal(interaction.calls.deleteReply, 0, 'ไม่ลบใบรอ');
  assert.ok(!(interaction.calls.editReply[0].flags & EPHEMERAL),
    'ธงเฉพาะคนกดไม่ติดไปตอนแก้');
});

test('แก้ใบรอด้วยข้อความธรรมดา ห่อเป็น V2 ให้ ไม่พัง', async () => {
  const discord = fakeDiscord();
  installComponentsV2(discord);
  const interaction = new discord.ButtonInteraction();
  await interaction.deferReply({ flags: EPHEMERAL });
  await interaction.editReply('เสร็จแล้ว');
  assert.equal(interaction.calls.editReply.length, 1);
  assert.ok(interaction.calls.editReply[0].flags & IS_COMPONENTS_V2);
  assert.equal(interaction.calls.followUp.length, 0);
});

test('กดบนแผงส่วนตัว V2 deferUpdate แล้วแก้ใบเดิมได้', async () => {
  const discord = fakeDiscord();
  installComponentsV2(discord);
  const interaction = new discord.ButtonInteraction({
    message: { id: '2', flags: EPHEMERAL | IS_COMPONENTS_V2 }
  });
  await interaction.deferUpdate();
  await interaction.editReply(panelPayload);
  assert.equal(interaction.calls.editReply.length, 1);
  assert.equal(interaction.calls.followUp.length, 0);
});

test('update แผงสาธารณะเก่า ตอบใบเฉพาะคนกดแทน ไม่แก้แผงเดิม', async () => {
  const discord = fakeDiscord();
  installComponentsV2(discord);
  const interaction = new discord.ButtonInteraction({
    message: { id: '3', flags: 0 }
  });
  await interaction.update(panelPayload);
  assert.equal(interaction.calls.update.length, 0);
  assert.equal(interaction.calls.reply.length, 1);
  assert.ok(interaction.calls.reply[0].flags & EPHEMERAL);
  assert.ok(interaction.calls.reply[0].flags & IS_COMPONENTS_V2);
});

// อาการเดิม: ภาพหัวแผงเป็น GIF อิโมจิ Google Noto ขยายเต็มแถบเบลอ
// ตัวแปลงกลางต้องสลับภาพใหญ่เป็นแบนเนอร์เมืองลอยฟ้า 1200×400
// อิโมจิย้ายไปรูปย่อเล็ก เครดิต CC BY 4.0 ยังอยู่ในแผงเดียวกัน
test('ภาพใหญ่เป็นอิโมจิยักษ์ถูกสลับเป็นแบนเนอร์ อิโมจิไปรูปย่อเล็ก', () => {
  const { toComponentsV2, PANEL_BANNER_URL } = require('./componentsV2.js');
  const payload = toComponentsV2({
    embeds: [{
      title: 'ร้านยศ',
      description: 'เลือกยศที่อยากได้',
      image: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif' },
      footer: { text: 'ร้านของเรา' }
    }]
  });
  const text = JSON.stringify(payload);
  assert.ok(text.includes(PANEL_BANNER_URL.replace(/&/g, '&')));
  assert.match(text, /w=1200&h=400/);
  assert.match(text, /1f451\/512\.gif/);
  assert.match(text, /CC BY 4\.0/);
  const gallery = payload.components[0].components.find(c => c.type === 12);
  assert.doesNotMatch(gallery.items[0].media.url, /notoemoji/);
  const section = payload.components[0].components.find(c => c.type === 9);
  assert.match(section.accessory.media.url, /1f451\/512\.gif$/);
  // ภาพใหญ่ของเจ้าของที่ตั้งเองคงตามเดิม ไม่ถูกสลับ
  const own = toComponentsV2({
    embeds: [{ title: 'ร้าน', image: { url: 'https://example.com/my-banner.png' } }]
  });
  assert.match(JSON.stringify(own), /example\.com\/my-banner\.png/);
});

// รุ่น 2.58.3: แผงหลายระบบยังส่งอิโมจิยักษ์หรือภาพเมืองจริงเทาหม่น
// เป็นภาพใหญ่มา ตัวแปลงกลางต้องสลับเป็นภาพแสงเหนือดาวประจำระบบนั้น
// จากรหัสปุ่ม ไม่ใช่ภาพหลักใบเดียวกันทุกแผง ไม่งั้นตัวตรวจแผงเก่า
// จะสั่งรีเฟรชวนไม่จบเพราะภาพไม่ตรงประจำระบบ
test('2.58.3 ตัวแปลงกลางสลับภาพเก่าเป็นภาพประจำระบบจากรหัสปุ่ม', () => {
  const { toComponentsV2 } = require('./componentsV2.js');
  const galleryOf = payload => payload.components[0].components
    .find(c => c.type === 12).items[0].media.url;
  const verify = toComponentsV2({
    embeds: [{ title: 'ยืนยันตัวตน',
      image: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f512/512.gif' } }],
    components: [{ type: 1, components: [{ type: 2, custom_id: 'meovv_verify', label: 'ยืนยัน' }] }]
  });
  assert.match(galleryOf(verify), /15048752/, 'แผงยืนยันตัวตนต้องได้แสงเหนือ auroraLake');
  const ticket = toComponentsV2({
    embeds: [{ title: 'ติดต่อทีมงาน',
      image: { url: 'https://images.pexels.com/photos/32339581/pexels-photo-32339581/free-photo-of-dramatic-skyline-view-of-bangkok-cityscape.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop' } }],
    components: [{ type: 1, components: [{ type: 2, custom_id: 'meovv_ticket_open', label: 'เปิดตั๋ว' }] }]
  });
  assert.match(galleryOf(ticket), /6185081/, 'แผงตั๋วค้างเมืองจริงต้องได้หอนาฬิกาดาว clockStars');
  assert.doesNotMatch(galleryOf(ticket), /32339581/);
  const roleShop = toComponentsV2({
    embeds: [{ title: 'ร้านยศ',
      image: { url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif' } }],
    components: [{ type: 1, components: [
      { type: 2, custom_id: 'meovv_guild_bal', label: 'เช็กยอด' },
      { type: 2, custom_id: 'meovv_test_panel', label: 'จำลอง' }
    ] }]
  });
  assert.match(galleryOf(roleShop), /Colorful_aurora_borealis/, 'ร้านยศโหมดจำลองต้องได้ภาพร้านยศ ไม่ใช่ภาพจำลอง');
});

// รุ่น 2.58.5: แผงต้อนรับ ยืนยัน ติดต่อ การ์ด และห้องใช้งานค้างภาพ
// แมวกรุงเทพฯ (30728872) ใบเดียวกันและไม่มีเครดิตภาพหัว เพราะตัวแปลง
// สลับเฉพาะภาพเลิกใช้ชุดเดิมและเติมเฉพาะเครดิตอิโมจิ ต้องสลับเป็นภาพ
// แฟนตาซีแสงเหนือประจำแผงคนละภาพ พร้อมเครดิตชื่อภาพ ผู้สร้าง สิทธิ์
test('2.58.5 แผงค้างภาพกรุงเทพฯ ได้ภาพแสงเหนือคนละภาพพร้อมเครดิต', () => {
  const { toComponentsV2, IS_COMPONENTS_V2: V2 } = require('./componentsV2.js');
  const bangkokCat = 'https://images.pexels.com/photos/30728872/pexels-photo-30728872/free-photo-of-street-cat-walking-at-night-in-bangkok.jpeg?auto=compress&cs=tinysrgb&w=1200&h=400&fit=crop';
  const cases = [
    ['welcome', 'meovv_welcome_info', /Lofoten/, /Johannes Groll \(CC0 1\.0\)/],
    ['verify', 'meovv_verify', /15048752/, /stein egil liland \(Pexels License\)/],
    ['ticket', 'meovv_ticket_open', /6185081/, /John Fernald \(Pexels License\)/],
    ['cards', 'cc_open', /32961169/, /Zelch Csaba \(Pexels License\)/],
    ['cleanup', 'gc:open', /Aleks_Dahlberg/, /Aleks Dahlberg \(CC0 1\.0\)/]
  ];
  const urls = new Set();
  for (const [kind, customId, imageRe, creditRe] of cases) {
    const payload = toComponentsV2({
      embeds: [{ title: kind, image: { url: bangkokCat },
        footer: { text: 'อิโมจิเคลื่อนไหวโดย Google (Noto Animated Emoji) สัญญาอนุญาต CC BY 4.0' } }],
      components: [{ type: 1, components: [{ type: 2, custom_id: customId, label: 'เปิด' }] }]
    });
    const gallery = payload.components[0].components.find(c => c.type === 12);
    assert.match(gallery.items[0].media.url, imageRe, kind);
    assert.doesNotMatch(gallery.items[0].media.url, /30728872/, kind);
    urls.add(gallery.items[0].media.url);
    assert.match(JSON.stringify(payload), creditRe, `${kind} ต้องมีเครดิตภาพหัว`);
    assert.match(JSON.stringify(payload), /ภาพหัว /, kind);
  }
  assert.equal(urls.size, cases.length, 'ภาพหัวห้าแผงต้องคนละภาพ');

  // แผง V2 สำเร็จรูปค้างภาพกรุงเทพฯ ก็สลับและเติมเครดิตครั้งเดียว
  const direct = {
    flags: V2,
    components: [{ type: 17, components: [
      { type: 12, items: [{ media: { url: bangkokCat } }] },
      { type: 10, content: 'ยืนยันตัวตน' },
      { type: 1, components: [{ type: 2, custom_id: 'meovv_verify', label: 'ยืนยัน' }] }
    ] }]
  };
  toComponentsV2(direct);
  toComponentsV2(direct);
  const directText = JSON.stringify(direct);
  assert.doesNotMatch(directText, /30728872/);
  assert.equal(directText.split('ภาพหัว Aurora Borealis on Night Sky').length - 1, 1,
    'เครดิตภาพหัวต้องไม่ซ้ำเมื่อส่งซ้ำ');

  // ภาพเจ้าของนอกทะเบียนคงเดิมและไม่แต่งเครดิตให้
  const owner = toComponentsV2({
    embeds: [{ title: 'ยืนยันตัวตน', image: { url: 'https://example.com/my-banner.png' } }],
    components: [{ type: 1, components: [{ type: 2, custom_id: 'meovv_verify', label: 'ยืนยัน' }] }]
  });
  assert.match(JSON.stringify(owner), /example\.com\/my-banner\.png/);
  assert.doesNotMatch(JSON.stringify(owner), /ภาพหัว /);

  // ปุ่มเปิดซองส่วนตัวไม่ใช่แผงการ์ด ไม่โดนภาพหัวแผงแปะไป
  const personal = toComponentsV2({
    embeds: [{ title: 'เปิดซอง' }],
    components: [{ type: 1, components: [{ type: 2, custom_id: 'cc_open:123456789012345678', label: 'เปิดอีกซอง' }] }]
  });
  assert.doesNotMatch(JSON.stringify(personal), /32961169/);
});
