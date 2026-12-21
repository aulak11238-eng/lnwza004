# ข้อมูลพร้อมส่ง Top.gg และ Discord App Directory — meovvverse

> เอกสารนี้เป็นชุดข้อมูลสำหรับกรอกแบบฟอร์มเท่านั้น **การส่ง listing ต้องทำด้วยบัญชีของผู้ใช้เอง**
> (เจ้าของบอท/เจ้าของแอปใน Discord Developer Portal และบัญชี Top.gg ของเจ้าของ)
> เอเจนต์ไม่ส่ง listing แทน ไม่ล็อกอินแทน และไม่กรอกข้อมูลแทนในบัญชีของผู้ใช้
>
> กติกาข้อมูล: ไม่แต่งจำนวนผู้ใช้ จำนวนเซิร์ฟเวอร์ ยอดขาย คะแนนรีวิว หรืออันดับใด ๆ
> ช่องที่ต้องใช้ตัวเลขจริงให้เว้นไว้กรอกจากข้อมูลจริง ณ วันที่ส่งเท่านั้น
> ไม่ใช้ชื่อ/ภาพ/ตัวละครที่มีลิขสิทธิ์ ไม่มีเนื้อหา K-pop ไม่สัญญารายได้ให้ร้านค้า

## 1. ข้อมูลพื้นฐาน (ใช้ร่วมกันทั้งสองแพลตฟอร์ม)

| ช่อง | ค่าที่ใช้ |
|---|---|
| ชื่อบอท / ชื่อแอป | `meovvverse` |
| เว็บไซต์ | `https://meovvverse.ai.studio` |
| หน้าร้าน | `https://meovvverse.ai.studio/store` |
| ตัวสร้างเซิร์ฟเวอร์ | `https://meovvverse.ai.studio/builder` |
| AI ผู้ช่วย | `https://meovvverse.ai.studio/ai` |
| ภาษาหลัก | ไทย (มีคำอธิบายภาษาอังกฤษในเอกสารนี้สำหรับช่องที่บังคับ) |
| ประเภท | ร้านค้า Discord + ตัวสร้างเซิร์ฟเวอร์ + AI ผู้ช่วย + เกมการ์ดแมวต้นฉบับ |
| รูปแบบคำสั่ง | Slash commands (`/`) |
| ราคา | ฟรี / Pro 149 บาทต่อ 30 วัน / Studio 399 บาทต่อ 30 วัน (เปิดเผยในคำอธิบายยาวทุกครั้ง) |
| ช่องทางจ่ายเงินของร้านผู้ใช้ | PromptPay และซองอั่งเปา TrueMoney (เงินเข้าบัญชี/วอลเล็ตของร้านโดยตรง) |
| เซิร์ฟเวอร์ซัพพอร์ต | _[กรอกลิงก์เชิญเซิร์ฟเวอร์ซัพพอร์ตจริงก่อนส่ง — ห้ามใส่ลิงก์ที่ยังไม่เปิดใช้]_ |
| นโยบายความเป็นส่วนตัว (URL สาธารณะ) | _[ยังไม่มี URL สาธารณะ — ดูเงื่อนไขก่อนส่งข้อ 5.4]_ |
| เงื่อนไขการใช้งาน (URL สาธารณะ) | _[ยังไม่มี URL สาธารณะ — ดูเงื่อนไขก่อนส่งข้อ 5.4]_ |
| จำนวนเซิร์ฟเวอร์ / ผู้ใช้ | _[กรอกจากตัวเลขจริงใน Developer Portal ณ วันที่ส่งเท่านั้น ห้ามประมาณ]_ |

### ลิงก์เชิญบอท (สิทธิ์ขั้นต่ำ ไม่ใช่ Administrator)

```
https://discord.com/oauth2/authorize?client_id=<DISCORD_CLIENT_ID>&permissions=9897014324242&scope=bot%20applications.commands
```

- แทน `<DISCORD_CLIENT_ID>` ด้วย Application ID จริงจาก Discord Developer Portal ของเจ้าของแอป
  (เอกสารนี้ไม่ใส่เลขจริงไว้ เพื่อกันการคัดลอกไปใช้ผิดแอป)
- `permissions=9897014324242` คือสิทธิ์ขั้นต่ำตามงานจริงในโค้ด (นิยามใน `lib/roleGuard.js`)
  **ไม่ใช่ Administrator (`permissions=8`)** ห้ามเปลี่ยนเป็น 8 ตอนกรอกแบบฟอร์ม
- สิทธิ์ที่ขอและเหตุผล (ใช้ตอบช่องอธิบายสิทธิ์ถ้าแพลตฟอร์มถาม):

| สิทธิ์ | ใช้ทำอะไร |
|---|---|
| View Channel | เห็นห้องต่าง ๆ (พื้นฐาน) |
| Send Messages | โพสต์แผงร้าน ประกาศ และ Ticket |
| Embed Links | การ์ด Embed ทุกใบ |
| Attach Files | แนบไฟล์บันทึก Ticket และรูปการ์ด |
| Read Message History | อ่านประวัติแชททำบันทึก Ticket และเช็ก Ticket เดิม |
| Use External Emojis | อีโมจิจากเซิร์ฟอื่นในการ์ดที่ผู้ใช้แต่ง |
| Manage Messages | Auto-Mod ลบข้อความผิดกฎ |
| Manage Channels | สร้าง/ลบห้อง Ticket และสร้างโครงเซิร์ฟเวอร์จากแบบร่าง |
| Manage Roles | แจก/ถอดยศ (auto-role, verify, self-role, ร้านยศ, XP) |
| Kick Members | Anti-Raid เตะบัญชีอายุน้อยกว่าเกณฑ์ |
| Change Nickname | เปลี่ยนชื่อเล่นของบอทเองตามแบรนด์เซิร์ฟเวอร์ |
| Moderate Members | ยศ Staff ที่แบบร่างสร้าง และ timeout งานดูแลสมาชิก |

สิทธิ์ที่ **ไม่ขอ**: Administrator, Manage Server, Ban Members, Manage Webhooks,
Manage Nicknames, Add Reactions

## 2. คำอธิบายสั้น (Short description)

### ไทย (ใช้เมื่อแพลตฟอร์มรองรับภาษาไทย)

> บอทร้านค้า Discord ภาษาไทย เปิดร้านในแชท รับ PromptPay/TrueMoney มี Ticket ร้านยศ
> ตัวสร้างเซิร์ฟเวอร์ด้วย AI และเกมการ์ดแมวต้นฉบับ เริ่มฟรี

### English

> Thai Discord shop bot: in-chat store with PromptPay & TrueMoney payments, tickets,
> role shop, AI server builder, AI assistant, and an original cat-card game. Free to start.

## 3. คำอธิบายยาว (Long description)

### ไทย

```markdown
# meovvverse — ร้านค้า ตัวสร้างเซิร์ฟเวอร์ และ AI สำหรับ Discord ไทย

meovvverse รวมงานหลักของร้านและชุมชน Discord ไว้ในบอทตัวเดียว ไม่ต้องเชิญบอทหลายตัวมาต่อกันเอง

## ร้านค้าในแชท
- เปิดคลังสินค้าในห้องแชทด้วย /stock และแผงร้านขายยศด้วย /role_shop
- ลูกค้าจ่ายด้วย QR PromptPay ตามยอดออเดอร์ หรือซองอั่งเปา TrueMoney
  เงินเข้าบัญชี/วอลเล็ตของร้านโดยตรง meovvverse ไม่ถือเงินของร้านไว้ตรงกลาง
- ตัดสต็อกและส่งมอบสินค้าดิจิทัลอัตโนมัติเมื่อชำระครบเงื่อนไข ออเดอร์ตรวจย้อนหลังได้
- หน้าร้านบนเว็บและแผงร้านใน Discord ใช้ข้อมูลชุดเดียวกัน

## Ticket และดูแลลูกค้า
- /ticket เปิดแผงปุ่ม Ticket แยกหัวข้อ แจ้งโอน / เคลม / สอบถาม
- /close ปิดห้องพร้อมบันทึกประวัติแชทเก็บไว้ตรวจย้อนหลัง

## สร้างเซิร์ฟเวอร์ด้วย AI
- พิมพ์ไอเดียเป็นภาษาไทยที่หน้าเว็บ /builder AI ร่างหมวดหมู่ ห้อง และยศให้ตรวจก่อนสร้างจริง
- ระบบแยกของใหม่กับของซ้ำกับโครงเดิมให้ดูก่อน ไม่รื้อเซิร์ฟเวอร์เดิมโดยไม่ถาม
- มีเทมเพลตชุมชนและคลังของฟรีให้หยิบไปปรับใช้

## AI ผู้ช่วย
- /ai chat ถามตอบภาษาไทย เลือกบุคลิกและโมเดลได้
- /ai image สร้างรูปจากคำอธิบายภาษาไทย
- /ai quota เช็กโควตาคงเหลือของเซิร์ฟเวอร์
- ใช้บัญชีและโควตาชุดเดียวกับหน้าเว็บ /ai

## เกมการ์ดแมวต้นฉบับ
- รับเหรียญอุ้งเท้าฟรีทุกวัน เปิดซองสะสมการ์ดแมวต้นฉบับภาษาไทย
- อัตราการออกโปร่งใส มีการันตีระดับหายาก เก็บครบชุดรับโบนัส เทรดกับเพื่อนได้
- เหรียญอุ้งเท้าเป็นเหรียญเกมเท่านั้น แลกเป็นเงินจริงไม่ได้

## ราคา
- Free: คลังของฟรี + โควตา AI ทดลอง 5,000 โทเคน/เดือน/เซิร์ฟเวอร์
- Pro: 149 บาท/30 วัน — AI 100,000 โทเคน/เดือน ใช้ได้ 3 เซิร์ฟเวอร์
- Studio: 399 บาท/30 วัน — AI 500,000 โทเคน/เดือน ใช้ได้ 10 เซิร์ฟเวอร์

meovvverse เป็นเครื่องมือช่วยจัดร้านและดูแลเซิร์ฟเวอร์ ไม่ได้รับประกันยอดขายหรือรายได้
ลิงก์เชิญขอเฉพาะสิทธิ์ที่ใช้งานจริง ไม่ขอสิทธิ์ Administrator
```

### English

```markdown
# meovvverse — Shop, server builder, and AI for Thai Discord communities

meovvverse combines the core jobs of a Discord shop and community in a single bot,
so you do not need to stitch several bots together.

## In-chat shop
- Open your product stock in chat with /stock and a role-shop panel with /role_shop
- Customers pay with a PromptPay QR for the exact order amount, or a TrueMoney gift voucher
- Money goes directly to the shop owner's own account/wallet; meovvverse does not hold shop funds
- Stock is deducted and digital goods are delivered automatically once payment conditions are met
- The web storefront and the Discord panels share the same data

## Tickets and customer care
- /ticket posts a ticket panel with topics for payment reports, claims, and questions
- /close closes the ticket room and saves a chat transcript

## AI server builder
- Describe your server idea in Thai on the /builder page; AI drafts categories, channels, and roles
- You review the plan (including what is new vs. already present) before anything is created
- Community templates and a free library are included

## AI assistant
- /ai chat — Thai Q&A with selectable personas and models
- /ai image — generate images from a Thai description
- /ai quota — check the server's remaining AI quota
- Same account and quota as the /ai web page

## Original cat-card game
- Earn free paw coins daily and open packs of original Thai cat cards
- Transparent pull rates, a rare-or-better guarantee, set bonuses, and trading with friends
- Paw coins are game coins only and cannot be exchanged for real money

## Pricing
- Free: free library + 5,000 AI tokens/month/server trial quota
- Pro: 149 THB / 30 days — 100,000 AI tokens/month, up to 3 servers
- Studio: 399 THB / 30 days — 500,000 AI tokens/month, up to 10 servers

meovvverse is a tool for running a shop and community; it does not guarantee sales or income.
The invite link requests only the permissions actually used — never Administrator.
```

## 4. แท็กและคำสั่งหลัก

### แท็กที่แนะนำ (เลือกตามที่แพลตฟอร์มมีให้ ไม่เกินโควตาของฟอร์ม)

`shop` · `economy` · `tickets` · `ai` · `utility` · `fun` · `game` · `thai` ·
`role-shop` · `server-builder` · `moderation`

ถ้าแพลตฟอร์มไม่มีแท็ก `thai` / `role-shop` / `server-builder` ให้ข้ามไป ไม่ต้องยัดแท็กที่ไม่ตรงงานจริง

### คำสั่งหลัก (Slash commands ที่มีจริงในโค้ด)

| คำสั่ง | ทำอะไร | ใครใช้ |
|---|---|---|
| `/meovv` | เปิดเว็บ meovvverse หน้าร้าน และลิงก์เชิญบอท | ทุกคน |
| `/stock` | เปิดคลังสต็อกสินค้า/บริการในแชท | ทุกคน |
| `/role_shop` | ส่งแผงร้านขายยศของเซิร์ฟเวอร์ลงห้องแชท | แอดมิน |
| `/setup_shop` | ตั้งค่า/ดูเบอร์รับเงิน TrueMoney และห้องแจ้งเตือนของเซิร์ฟเวอร์ | แอดมิน |
| `/ticket` | ส่งแผงปุ่มเปิด Ticket ลงห้องแชท | แอดมิน |
| `/close` | ปิด Ticket บันทึกประวัติแชท และลบห้อง | ทีมงาน/เจ้าของ Ticket |
| `/rank` | ดูเลเวลและ XP ของตัวเองหรือสมาชิกที่เลือก | ทุกคน |
| `/leaderboard` | ดูอันดับเลเวลและ XP สูงสุดของเซิร์ฟเวอร์ | ทุกคน |
| `/ai chat` | คุยกับ AI เลือกบุคลิกและโมเดลได้ | ทุกคน |
| `/ai image` | ให้ AI สร้างรูปจากคำอธิบาย | ทุกคน |
| `/ai quota` | ดูโควตา AI คงเหลือของเซิร์ฟเวอร์ | ทุกคน |
| `/add_point` | จัดการแต้ม/เงินลูกค้า | แอดมิน |
| `/check money api` | ตรวจสอบยอดเงิน API คงเหลือ | แอดมิน |

ห้ามใส่คำสั่งที่ยังไม่มีจริงใน listing แม้จะอยู่ในแผนพัฒนา

## 5. เงื่อนไขที่ต้องตรวจก่อนส่ง (Pre-submit checklist)

> เงื่อนไขของ Top.gg และ Discord App Directory เปลี่ยนได้ **ต้องเปิดอ่านเงื่อนไขล่าสุด
> บนหน้าเว็บทางการของแต่ละแพลตฟอร์มในวันที่ส่งจริง** รายการด้านล่างคือจุดที่ต้องตรวจ
> ไม่ใช่คำยืนยันว่าแพลตฟอร์มจะอนุมัติ

### 5.1 สถานะบอทและแอป

- [ ] บอทออนไลน์และตอบคำสั่งหลักได้จริงในเซิร์ฟเวอร์ใช้งาน (ลอง `/meovv`, `/stock`, `/ai quota`)
- [ ] แอปตั้งเป็น Public ใน Discord Developer Portal (ถ้าแพลตฟอร์มบังคับ)
- [ ] ตรวจเกณฑ์การยืนยันตัวตน/จำนวนเซิร์ฟเวอร์ขั้นต่ำของ Discord App Directory จากหน้าทางการ
      ถ้ายังไม่ถึงเกณฑ์ ให้รอจนถึงเกณฑ์จริง ห้ามปั่นจำนวนเซิร์ฟเวอร์
- [ ] ชื่อ รูปโปรไฟล์ และคำอธิบายของแอปใน Developer Portal ตรงกับ listing ที่จะส่ง
- [ ] ไม่มีชื่อ ภาพ หรือข้อความที่ละเมิดลิขสิทธิ์ในชื่อแอป รูป และคำอธิบาย

### 5.2 ลิงก์และสิทธิ์

- [ ] ลิงก์เชิญใช้ `permissions=9897014324242` และ `scope=bot%20applications.commands`
      (ไม่ใช่ Administrator) และแทน Application ID จริงแล้ว
- [ ] ตรวจลิงก์เชิญในเซิร์ฟเวอร์ใช้งานที่ไม่มีบอทอยู่ เชิญเข้าได้และคำสั่งขึ้นครบ
- [ ] ลิงก์เว็บไซต์ `/store` `/builder` `/ai` เปิดได้จริงจากภายนอก ไม่ติดหน้าเข้าสู่ระบบก่อนเห็นเนื้อหา
- [ ] ลิงก์เซิร์ฟเวอร์ซัพพอร์ตเปิดใช้จริง มีห้องกฎและห้องช่วยเหลือ และลิงก์ไม่หมดอายุ

### 5.3 เนื้อหา listing

- [ ] คำอธิบายสั้น/ยาวคัดลอกจากเอกสารนี้ และตรวจราคาอีกครั้งว่า Free / 149 / 399 ยังตรงหน้าร้าน
- [ ] เปิดเผยชัดว่ามีแพ็กเสียเงิน และเหรียญเกมแลกเงินจริงไม่ได้
- [ ] ไม่มีตัวเลขผู้ใช้ เซิร์ฟเวอร์ ยอดขาย คะแนน หรืออันดับที่ไม่มีหลักฐานจริง
- [ ] ไม่มีคำสัญญารายได้หรือคำโฆษณาเกินจริง เช่น "ขายดีแน่นอน" "อันดับหนึ่ง"
- [ ] คำสั่งใน listing ตรงกับคำสั่งที่มีจริงในโค้ด (ตารางข้อ 4)

### 5.4 ช่องว่างที่รู้อยู่แล้ว ต้องปิดก่อนส่ง

- [ ] **นโยบายความเป็นส่วนตัวและเงื่อนไขการใช้งานยังเป็นหน้าต่างในเว็บ (PolicyModal)
      ไม่มี URL สาธารณะแยก** — ถ้าแพลตฟอร์มบังคับใส่ URL ต้องทำหน้า `/privacy` และ `/terms`
      ที่เปิดอ่านได้โดยไม่ต้องเข้าสู่ระบบก่อน แล้วจึงกรอกลิงก์จริง
- [ ] เซิร์ฟเวอร์ซัพพอร์ตอย่างเป็นทางการ: ยืนยันลิงก์เชิญจริงก่อนกรอก
- [ ] อีเมล/ช่องทางติดต่อเจ้าของแอปสำหรับแพลตฟอร์ม: ใช้ช่องทางที่เจ้าของดูแลจริง

### 5.5 หลังส่ง

- [ ] บันทึกวันที่ส่ง แพลตฟอร์ม และสถานะการตรวจไว้ในเอกสารภายใน
- [ ] ถ้าถูกปฏิเสธ อ่านเหตุผลจากแพลตฟอร์ม แก้ตามเหตุผลจริง แล้วค่อยส่งใหม่
      ไม่ส่งซ้ำทันทีโดยไม่แก้อะไร
- [ ] เมื่อ listing ผ่านแล้ว ค่อยนำลิงก์ listing ไปใส่เว็บ/ประกาศ และอัปเดตคำอธิบาย
      ทุกครั้งที่ราคา คำสั่ง หรือสิทธิ์บอทเปลี่ยน

## 6. ภาพหน้าจอที่ต้องถ่าย (Screenshot checklist)

ถ่ายจากระบบจริงเท่านั้น ห้ามทำภาพจำลองที่แสดงตัวเลขผู้ใช้/ยอดขายที่ไม่มีจริง
ปิดหรือเบลอข้อมูลส่วนตัวทุกภาพ: ชื่อผู้ใช้จริง เลขบัญชี เบอร์โทร ยอดเงินจริง และโทเค็นทุกชนิด
ใช้เซิร์ฟเวอร์ใช้งานและบัญชีใช้งานในการถ่าย

- [ ] 1. แผงร้านในแชทจากคำสั่ง `/stock` เห็นสินค้าและราคา
- [ ] 2. แผงร้านขายยศจากคำสั่ง `/role_shop`
- [ ] 3. หน้าจ่ายเงิน PromptPay QR ของออเดอร์จำลอง (เบลอชื่อบัญชี/เลขอ้างอิง)
- [ ] 4. แผงปุ่ม Ticket จากคำสั่ง `/ticket` และห้อง Ticket ที่เปิดแล้ว
- [ ] 5. หน้าเว็บ `/builder` ขณะพิมพ์ไอเดียและแบบร่างโครงเซิร์ฟเวอร์ที่ AI ร่างให้
- [ ] 6. หน้าเว็บ `/store` เห็นสินค้าและแพ็กเกจ Free / Pro 149 / Studio 399
- [ ] 7. คำสั่ง `/ai chat` ตอบภาษาไทยในแชท และ `/ai quota` แสดงโควตาคงเหลือ
- [ ] 8. เกมการ์ดแมว: เปิดซองได้การ์ดหายาก และหน้าคลังการ์ด/ชุดการ์ด
- [ ] 9. `/rank` และ `/leaderboard` แสดงเลเวล XP ในเซิร์ฟเวอร์ใช้งาน
- [ ] 10. ภาพปก/แบนเนอร์แบรนด์ meovvverse ขนาดตามที่แพลตฟอร์มกำหนด (ตรวจขนาดล่าสุดในฟอร์ม)

ก่อนอัปโหลดทุกภาพ ตรวจซ้ำว่าไม่มีข้อมูลส่วนตัวหลุด ไม่มีตัวเลขแต่ง และภาพตรงกับฟีเจอร์ปัจจุบัน

## 7. ใครเป็นผู้ส่ง

- **ผู้ใช้ (เจ้าของแอป) เป็นผู้ส่งเอง** ด้วยบัญชี Discord และบัญชี Top.gg ของตัวเอง
- เอเจนต์เตรียมข้อมูล ตรวจทานข้อความ และช่วยแก้ตามเหตุผลปฏิเสธได้
  แต่ไม่ล็อกอิน ไม่กดส่ง และไม่รับรหัสผ่าน/โทเค็นเพื่อไปส่งแทน
- ถ้าแพลตฟอร์มขอการยืนยันตัวตนหรือเอกสารเพิ่มเติม เจ้าของบัญชีเป็นผู้ดำเนินการเอง
