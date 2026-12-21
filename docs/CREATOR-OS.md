# เครื่องมือคนทำคอนเทนต์ (รอบสี่ ส่วน C)

ระบบครีเอเตอร์แฟนด้อมไทยต้นฉบับ ต่อยอดของเดิม ไม่สร้างระบบคู่ขนาน
ตรรกะหลักอยู่ที่ `lib/creatorOs.js` (pure logic + state ในหน่วยความจำ
ซีเรียลไลซ์เป็น JSON) เทสต์ที่ `lib/creatorOs.test.js`
UI ที่ `src/components/CreatorOsPanel.tsx` (คอมโพเนนต์แยก ยังไม่ mount เข้าหน้าใหญ่
เพื่อเลี่ยงชนไฟล์ใหญ่ — mount ด้วย `<CreatorOsPanel loggedIn onRequireLogin showToast />`)

## ขอบเขตเนื้อหา

- เทมเพลต T-pop / GL / BL / งานแฟนเมด แต่งเองทั้งหมด ใช้ช่องเติม
  `{ชื่อด้อม}` `{ชื่อกิจกรรม}` เท่านั้น
- ไม่มีชื่อ/ภาพศิลปินหรือค่าย ไม่มี K-pop และไม่มี IP ที่ไม่มีสิทธิ์
  (ตรวจซ้ำด้วย `validateWorkContent` จาก `lib/community.js`)
- ทุกเทมเพลตมี `ipNoticeTh` เตือนว่าชื่อด้อม/โลโก้/รูปศิลปินเป็นของเจ้าของสิทธิ์

## 1) เทมเพลตแฟนด้อมไทยต้นฉบับ

`CREATOR_TEMPLATES` (9 ชิ้น) · `listCreatorTemplates(category)` ·
`getCreatorTemplate(id)` · `renderCreatorTemplate(id, { fandomName, eventName })`
(render ตัด `@everyone`/`@here`/ลิงก์ออกจากค่าที่ผู้ใช้เติม และปฏิเสธชื่อสาย K-pop) ·
`validateCreatorTemplateCatalog()` ตรวจแคตตาล็อกว่าไม่มี K-pop/IP/ลิงก์ภายนอก
และยศในเทมเพลตไม่มีสิทธิ์ตั้งต้น

## 2) ห้องฝากผลงานอนุมัติ

`createSubmissionRoom()` ต่อยอดห้องฝากผลงานเดิมใน `lib/community.js`:

- checklist ยืนยันสิทธิ์ 5 ข้อ (`SUBMISSION_ATTESTATIONS`) ต้องครบก่อนเข้าคิว
- สถานะ `pending → pending_second_review → approved` /
  `needs_changes → (resubmit, revision+1) → pending` / `rejected → appeal (ครั้งเดียว)`
- อนุมัติงานตัวเองไม่ได้ ปฏิเสธ/ขอแก้ไขต้องบอกเหตุผล
- งานที่ขอสิทธิ์รับรายได้ (`payoutEligibleRequested`) ต้องอนุมัติสองชั้น
  โดยผู้ตรวจสองคนต่างกัน
- กันส่งซ้ำ (ชื่อ/ลิงก์) โควตา 3 ชิ้น/คน/วัน (เวลาไทย) คิวตรวจบอกงานเกิน SLA 72 ชม.
- งานที่ยังไม่ผ่านอนุมัติ คนอื่นมองไม่เห็น รายละเอียดการตรวจเห็นเฉพาะเจ้าของ/ผู้ตรวจ
- มี audit trail ทุกการเปลี่ยนสถานะ งานอนุมัติแล้ว coordinator นำไปเผยแพร่ต่อ
  (community works / free library) โมดูลนี้ไม่โพสต์ลง Discord เอง

## 3) Payout ไทยแบบค้างจ่าย/อนุมัติ (ไม่โอนเงินจริง)

`createPayoutLedger()` — ระบบบันทึกยอดค้างจ่ายและอนุมัติเท่านั้น
**ไม่มีการโอนเงินจริงในระบบ** การโอนจริงทำภายนอกระบบโดยทีมงาน

วงจร: `creditEarnings` (พักยอดตาม `holdDays` ค่าเริ่มต้น 7 วัน) →
`requestPayout` (จองยอด FIFO, ขั้นต่ำ ฿100, ครั้งละไม่เกิน ฿5,000,
เดือนละไม่เกิน ฿20,000) → `reviewPayout` approve =
`approved_pending_transfer` (อนุมัติแล้ว รอโอนภายนอก ยังไม่ถือว่าจ่าย) →
`markPaidManual` ยืนยันว่าโอนภายนอกแล้วด้วยมือ (ต้องยืนยัน
`attestedTransferredOutsideSystem: true`)

- ไม่เก็บเลขบัญชี/เบอร์พร้อมเพย์ดิบ เก็บเฉพาะป้ายปิดบัง เช่น `พร้อมเพย์ •••1234`
  ข้อความที่มีตัวเลขต่อเนื่อง 9 หลักขึ้นไปถูกปฏิเสธ (`raw_financial_data_forbidden`)
- ต้องยินยอม PDPA ก่อนลงทะเบียนปลายทางรับเงิน และยืนยันอายุ 18+ ก่อนเบิก
  (ยังไม่ยืนยัน = พักการเบิกให้ทีมงานตรวจเอกสารภายนอกระบบ)
- อนุมัติ/ยืนยันโอนให้ตัวเองไม่ได้ ปฏิเสธ/ยกเลิกคืนยอดจอง
- `clawback` ดึงยอดคืนตามลำดับ: พร้อมใช้ → พักอยู่ → ยอดจองในคำขอเบิก
  (ลดยอดคำขอและถอยกลับไปตรวจใหม่) → ส่วนที่จ่ายไปแล้วเป็นหนี้
  หักจากรายได้รอบถัดไปอัตโนมัติ ทุกขั้น idempotent ด้วย `idempotencyKey`

## 4) Affiliate ขั้นสูง

`evaluateAdvancedAffiliate()` ต่อยอด `lib/affiliate.js` (กันซื้อตัวเอง
วงจรแนะนำ เพดานต่อออเดอร์/วัน/เดือน/ผู้ซื้อ กฎเดิมครบ):

- อัตรา = max(อัตราตั้งต้น, tier ตัวแทน, พื้นตามแพ็ก `lib/plans.js`) เพดาน 30%
- เพดานเสริม: ต่อผู้ซื้อตลอดชีพ (ค่าเริ่มต้น ฿1,000) และเพดานแคมเปญ
- สัญญาณทุจริตระดับ hold = พักค่าคอมมิชชันไว้ตรวจมือ (`fraud_hold`, ยังไม่เครดิต)
  ระดับ block = ตัดสิทธิ์รายการนั้น
- ผลประเมินเป็น `previewOnly` เสมอ การเครดิตยอดจริงต้องทำฝั่งเซิร์ฟเวอร์
  จากออเดอร์ที่ชำระแล้วเท่านั้น
- `planAffiliateClawback()` วางแผนดึงคืนตามสัดส่วนยอดคืนเงิน
  (คืนบางส่วน = ดึงคืนบางส่วน) และ `applyAffiliateClawbackPlan()`
  หักเข้า payout ledger แบบ idempotent
- `buildAffiliateDisclosureTh()` ข้อความเปิดเผยลิงก์ตัวแทน และ
  `validateAffiliateCopy()` ตรวจคำอ้างรายได้การันตี อ้างช่องทางทางการของศิลปิน
  ส่วนลดเกินจริง และลิงก์ที่ไม่มีคำเปิดเผย

## 5) Giveaway Compliance Kit

`evaluateGiveawayCompliance(input)` ตรวจก่อนเปิดแคมเปญ แยก `block` / `warn`:

- อายุ: ไม่กำหนดอายุขั้นต่ำ, ต่ำกว่า 13 ปี (กฎแพลตฟอร์ม), รางวัลเงินสด/มูลค่าสูง
  เปิดให้ผู้เยาว์, กำหนดกลุ่มเป้าหมายเป็นผู้เยาว์สำหรับรางวัลเสี่ยง
- พื้นที่: ไม่ระบุพื้นที่, เปิดนอกประเทศไทย
- รางวัล: หมวดต้องห้าม (บัญชี/โทเคน/พนัน/แอลกอฮอล์ ฯลฯ), เงินสด,
  มูลค่าสูงแต่ไม่มีหลักฐานรางวัล, สาย K-pop
- การสุ่ม: บังคับชวนเพื่อน/บูสต์เซิร์ฟ (ผิดกฎ Discord),
  ซื้อเพื่อลุ้นสุ่มแต่ยังไม่ตรวจใบอนุญาตชิงโชค (block),
  วิธีสุ่มตรวจซ้ำไม่ได้, ไม่มี hash ผูกมัด seed
- เอกสาร: เวลาเริ่ม-จบ, วันประกาศผล, ระยะเวลารับรางวัล, ผู้จัด/ช่องทางติดต่อ,
  เงื่อนไขฉบับเต็ม
- PDPA: เก็บข้อมูลส่วนบุคคลโดยไม่มีวัตถุประสงค์/คำยินยอม (block),
  ไม่กำหนดระยะเวลาเก็บ, เก็บนานเกิน 1 ปี, เก็บข้อมูลอ่อนไหว

`buildGiveawayTermsTh(input)` สร้างร่างเงื่อนไขภาษาไทยให้ตรวจทานก่อนใช้จริง

> ผลตรวจเป็นเช็กลิสต์เตือนเพื่อช่วยตรวจทาน **ไม่ใช่คำปรึกษากฎหมาย**
> และไม่รับรองว่าแคมเปญชอบด้วยกฎหมาย กรณีรางวัลมูลค่าสูง มีการซื้อเพื่อลุ้นรางวัล
> หรือผู้เข้าร่วมเป็นผู้เยาว์ ควรปรึกษาผู้เชี่ยวชาญด้านกฎหมายไทยก่อนเปิดจริง

## Endpoint (server.js)

State เก็บในตาราง `creator_os_state` (รูปแบบเดียวกับ `community_state`)
การเขียนทุกครั้งตรวจ trusted origin เมื่อมี cookie

| Method | Path | สิทธิ์ |
|---|---|---|
| GET | `/api/creator-os/overview?planId=` | สาธารณะ |
| GET | `/api/creator-os/templates?category=` | สาธารณะ |
| GET | `/api/creator-os/templates/:id?fandomName=&eventName=` | สาธารณะ |
| POST | `/api/creator-os/compliance/check` | สาธารณะ (rate limit) |
| GET | `/api/creator-os/submissions` | สาธารณะ (เฉพาะ approved) |
| GET | `/api/creator-os/submissions?scope=mine` | ล็อกอิน Discord |
| GET | `/api/creator-os/submissions?scope=queue` | เจ้าของร้านที่ปลดล็อกแล้ว |
| POST | `/api/creator-os/submissions` | ล็อกอิน Discord |
| POST | `/api/creator-os/submissions/:id/moderate` | เจ้าของร้าน |
| POST | `/api/creator-os/submissions/:id/resubmit` | เจ้าของผลงาน |
| POST | `/api/creator-os/submissions/:id/appeal` | เจ้าของผลงาน |
| GET | `/api/creator-os/payout/me` | ล็อกอิน Discord |
| POST | `/api/creator-os/payout/profile` | ล็อกอิน Discord (ป้ายปิดบังเท่านั้น) |
| POST | `/api/creator-os/payout/request` | ล็อกอิน Discord |
| POST | `/api/creator-os/payout/:id/review` | เจ้าของร้าน (`approve`/`reject`/`start_review`/`mark_paid_manual`) |
| POST | `/api/creator-os/affiliate/evaluate` | ล็อกอิน Discord (preview เท่านั้น ไม่เครดิตยอด) |

หมายเหตุ: ยังไม่มี endpoint เครดิตรายได้เข้า payout ledger จากภายนอก
โดยตั้งใจ — การเครดิตยอดจริงต้องผูกกับออเดอร์ที่ชำระแล้วฝั่งเซิร์ฟเวอร์
(coordinator เรียก `payoutLedger.creditEarnings` ภายใน) ไม่รับยอดจากผู้ใช้

## เทสต์

```bash
node --test lib/creatorOs.test.js
node --check server.js
npx tsc --noEmit
```
