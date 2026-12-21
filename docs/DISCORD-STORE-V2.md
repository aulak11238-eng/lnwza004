# ร้านค้าในแชท Discord — Components V2 (`/store`)

เฟส 3 ส่วน C: เปิดแคตตาล็อกสินค้าจริงของร้านใน Discord เลือกใส่ตะกร้า ส่งของขวัญให้เพื่อน
ใช้รหัสแนะนำ จ่ายด้วย PromptPay QR / ซองอั่งเปา TrueMoney แล้วส่งของ + ให้ยศอัตโนมัติ
หลังระบบเดิมยืนยันการชำระ

## ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `lib/discordStoreV2.js` | ตรรกะล้วน (ESM): สร้าง payload Components V2 เป็น JSON ดิบ, ตะกร้า in-memory + TTL 30 นาที, ตรวจ gift/รหัสแนะนำ, แผนชำระเงิน, `fulfillPaidOrder` (ส่งของ/ให้ยศแบบ idempotent) |
| `lib/discordStoreV2.test.js` | เทสต์: `node --test lib/discordStoreV2.test.js` |
| `bot/XM_SYSTEM/DiscordStoreV2.js` | ชั้น Discord (CJS): คำสั่ง `/store`, ตัวจัดการปุ่ม/เมนูเลือก/modal, เชื่อมระบบร้านเดิม, ledger กันส่งซ้ำ |
| `bot/index.js` | แก้เพียง 3 จุด: `require` + เพิ่ม `...DiscordStoreV2.commands` + เพิ่ม `DiscordStoreV2.Handle` ในรายการตัวจัดการ interaction |

## ข้อเท็จจริงเรื่อง library

- `discord.js` ที่ติดตั้งจริงคือ **14.28.1** (ประกาศใน `package.json` ตัวหลัก `^14.28.1`;
  `bot/package.json` ไม่มี dependency ของตัวเอง บอทใช้ `node_modules` ร่วมจาก root)
- เวอร์ชันนี้รองรับ Components V2 เต็มรูปแบบ: มี `ContainerBuilder`, `SectionBuilder`,
  `TextDisplayBuilder`, `SeparatorBuilder`, `MediaGalleryBuilder`, `ThumbnailBuilder`,
  `MessageFlags.IsComponentsV2` (32768) และ `MessageFlags.Ephemeral` (64)
- แต่ `lib/discordStoreV2.js` **ตั้งใจสร้าง payload เป็น JSON ดิบ** ไม่ import discord.js
  เพื่อให้ตรรกะเทสต์ได้โดยไม่ต้องมีบอท และส่งผ่าน REST ตรง ๆ ได้ด้วย
  (discord.js รับ raw component JSON ใน `reply`/`update`/`showModal` ได้ และ
  `new ContainerBuilder(payload.components[0])` อ่าน payload ของเรากลับได้ — ตรวจแล้วในการจำลอง)
- ทุก payload ตั้ง flag `IS_COMPONENTS_V2` และไม่ใช้ `content`/`embeds` ร่วม (Discord ห้าม)
  จำนวน component รวมทุกชั้นไม่เกิน 40 (แคตตาล็อกเต็มหน้าใช้ 26, ตะกร้าเต็มสุดไม่เกิน 40 — มีเทสต์คุม)

## โฟลว์ผู้ใช้

1. `/store` (ตัวเลือก: `ของขวัญให้` เลือกเพื่อน, `รหัสแนะนำ` ใส่รหัสเพื่อน)
   → แคตตาล็อกจาก `store.listPublicStock()` จริง แบ่งหน้าละ 5 รายการ
   (Container + Section ต่อสินค้า + ปุ่มใส่ตะกร้า + StringSelect เลือกเร็ว + ปุ่มเปลี่ยนหน้า/ตะกร้า/รหัสของฉัน)
   ข้อความทั้งหมดเป็น **ephemeral เห็นเฉพาะผู้กด**
2. ตะกร้า: ดูรายการ ลดจำนวน ล้างตะกร้า เลือกผู้รับของขวัญจาก UserSelect ใส่รหัสแนะนำผ่าน modal
   เพดาน 8 ชนิด / 15 ชิ้นต่อออเดอร์ (ตรงเพดาน `createWebOrder`) หมดอายุใน 30 นาที
   ปุ่มทุกปุ่มฝัง `ownerId` ไว้ใน `custom_id` (`dsv2:<action>:<ownerId>:<arg>`) คนอื่นกดแทนไม่ได้
3. สร้างออเดอร์: `store.createWebOrder(...)` คิดราคา/ส่วนลด/สต็อกฝั่งเซิร์ฟเวอร์ทั้งหมด
   (แชทไม่ส่งราคาไปเอง) ได้เลขออเดอร์จริงในระบบเดียวกับเว็บ
4. หน้าจ่ายเงิน (ephemeral เฉพาะผู้ซื้อ): PromptPay QR แนบเป็นรูป (`attachment://promptpay-qr.png`
   ใน MediaGallery) สร้างจาก `buildPromptPayPayload(เบอร์รับเงินร้าน, ยอดค้าง)` เดิม
   พร้อมข้อความ payload สำรอง และคำแนะนำซองอั่งเปา TrueMoney (โชว์เบอร์แบบปิดบางส่วน)
5. จ่ายเงิน — บอทไม่ตัดสินยอดเอง ใช้เส้นทางเดิมเป๊ะ ๆ กับเว็บ:
   - **สลิป PromptPay**: modal รับข้อความ QR บนสลิป → `verifySlipViaApi` → `store.payOrderWithSlip`
     ถ้ายืนยันกับธนาคารอัตโนมัติไม่ได้ ออเดอร์เข้า `pending_review` รอแอดมินตรวจ **ยังไม่ส่งของ**
   - **ซองอั่งเปา**: ตรวจ `canAutoDeliverOrder` ก่อนแตะเงิน → `redeemTrueMoneyVoucher`
     (รับซองเข้าบัญชีร้านจริง) → `store.recordVoucherOrderPayment`
     จ่ายไม่ครบยอด = รับบางส่วนและเปิดหน้าจ่ายส่วนที่ค้างต่อ
   - กันกดซ้ำ: ล็อกต่อออเดอร์ระหว่างตรวจ + cooldown 5 วินาทีต่อผู้ใช้ + ตรวจเจ้าของออเดอร์/บัญชีถูกระงับร้าน (`adminUpgrade.getStoreBan`) ก่อนจ่าย
6. ส่งของ/ให้ยศ: เฉพาะออเดอร์ที่ระบบเดิมยืนยัน `paid`/`delivered` และไม่ถูกคืนเงิน
   ผ่าน `fulfillPaidOrder` — DM ของที่ส่งมอบให้ **ผู้รับ** (เพื่อนถ้าเป็นของขวัญ ไม่ใช่ผู้ซื้อ)
   และให้ยศตาม `roleId` ของสินค้าในเซิร์ฟเวอร์ที่สั่งซื้อ โดยตรวจ `lib/roleGuard.js` ทุกครั้ง
   (ยศ Administrator/ManageRoles/@everyone/managed ถูกบล็อกและแจ้งใน log + หน้าสถานะ)
   กันส่งซ้ำด้วย ledger `bot/XM_DATA/discord_store_v2.db` (ไฟล์ `*.db` อยู่ใน `.gitignore` แล้ว)
   บันทึกเฉพาะตอนสำเร็จ พลาดแล้วกด "เช็กสถานะ" เพื่อลองใหม่ได้โดยไม่ส่งซ้ำของที่สำเร็จแล้ว
7. ของขวัญ: ผู้ซื้อเห็นแค่สถานะ ไม่เห็นคีย์/โค้ดของเพื่อน (แสดงเฉพาะผู้รับในข้อความ ephemeral/DM)
   ห้ามส่งให้ตัวเองหรือบอท
8. ตัวแทน: ปุ่ม "รหัสแนะนำของฉัน" ใช้ `store.getOrCreateReferralProfile` เดิม
   ใส่รหัสเพื่อนตรวจรูปแบบ + กันซื้อตัวเอง + กันวงจรแนะนำ (`lib/affiliate.js` + `store.resolveReferrerByCode`)
   ค่าคอมมิชชันจ่ายโดยระบบเดิมหลังออเดอร์ชำระสำเร็จ (เครดิตกระเป๋าเว็บ)

Hook สำหรับระบบเดิม: `DiscordStoreV2.onOrderPaid(libs, interaction, order)` เรียกซ้ำได้ปลอดภัย
(idempotent) ใช้ตอนจ่ายในแชทและตอนกดเช็กสถานะ

## การเชื่อมข้อมูล

ชั้นบอทเปิด `createStoreManager(rootDir, botDir)` ตัวเดียวกับเว็บ (SQLite `bot/XM_DATA/meovv.db`
โหมด WAL) จึงเห็นแคตตาล็อก/ออเดอร์ชุดเดียวกันทันที ไม่ต้องแก้ `server.js` และไม่ต้องเพิ่ม IPC
ถ้าโหลดระบบร้านไม่สำเร็จ ร้านในแชทจะปิดเฉพาะตัวเอง (ตอบ ephemeral) ระบบอื่นของบอทยังทำงานปกติ
ตามรูปแบบ CatCards

## ข้อจำกัดที่รู้ตัว (ตามจริง)

- **ยังไม่ได้ลองกดกับ Discord จริง** (ไม่มีการจ่ายเงินจริง/แตะเซิร์ฟเวอร์จริงในงานนี้)
  ตรวจด้วยการจำลอง interaction กับสำเนา repo + DB ชั่วคราวครบโฟลว์
  (/store → ตะกร้า → gift → checkout + QR → สถานะ → modal → รหัสแนะนำ → จ่ายสำเร็จจำลอง →
  ให้ยศ/DM ผู้รับ → เรียกซ้ำไม่ซ้ำ → ยศแอดมินถูกบล็อก) และเทสต์หน่วย 15 เคส
  จุดที่ควรลองบนเซิร์ฟเวอร์ใช้งานก่อนใช้จริง: การแสดง MediaGallery จากไฟล์แนบในข้อความ ephemeral,
  UserSelect ใน Container, และการ `update` ข้อความ Components V2
- สลิปในแชทรับเป็น **ข้อความ QR บนสลิป** เท่านั้น (modal แนบรูปไม่ได้)
  ถ้ามีแต่รูปสลิป ให้ใช้ปุ่มลิงก์ไปจ่าย/แนบรูปบนเว็บร้านแทน (ต้องตั้ง `WEB_URL`)
- สินค้าแพ็ก AI/แผนสมาชิก/บริการที่ต้องเปิดสิทธิ์ฝั่งเว็บ (`finalizePaidOrderDelivery` ใน `server.js`)
  ถ้าจ่ายผ่านแชทจะได้ของ/ยศตาม `deliveredItem` แต่การเปิดโควตา AI อัตโนมัติฝั่งเว็บยังไม่ถูกเรียก
  เพราะงานนี้ห้ามแก้ `server.js` — ควรต่อ hook ฝั่งเซิร์ฟเวอร์ในรอบถัดไป หรือให้แอดมินยืนยันเปิดสิทธิ์
- ยศแถมให้เฉพาะในเซิร์ฟเวอร์ที่กด `/store` ถ้า `roleId` ของสินค้าไม่อยู่ในเซิร์ฟเวอร์นั้น
  จะรายงาน "ยังให้ไม่ได้" และลองใหม่ได้จากปุ่มเช็กสถานะ
- ตะกร้าเก็บในหน่วยความจำ (TTL 30 นาที) รีสตาร์ทบอทแล้วตะกร้าหาย แต่ออเดอร์ที่สร้างแล้วไม่หาย
- เบอร์รับเงินใช้ `WalletPhone` จากตั้งค่าร้านเดิม ถ้ายังเป็นค่า placeholder จะปิดปุ่มจ่ายและแจ้งผู้ใช้
- หมวดสินค้าผิดกฎ Discord (nitro/account/token/member_boost/followers/selfbot ฯลฯ)
  ถูกตัดออกจากแคตตาล็อกในแชทเสมอ ไม่ขายของผิดกฎ Discord / ไม่มีเนื้อหา K-pop
