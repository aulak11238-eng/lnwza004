# Agent / Voice / SEA (เฟส 4–5 ส่วน D)

ต่อยอดของเดิมทั้งหมด ไม่สร้างระบบคู่ขนาน: แผนแก้เซิร์ฟใช้
`lib/aiAgent.js` (buildServerPlan/confirmServerPlan), สิทธิ์ยศใช้
`lib/roleGuard.js`, กฎดูแลชุมชนใช้ `lib/automod.js`, สรุป/ตอบใช้
`lib/aiRouter.js` (เจ้าฟรีสลับอัตโนมัติ), แพ็ก/สิทธิ์ใช้ `lib/plans.js`

## โมดูลใหม่

| ไฟล์ | หน้าที่ |
|---|---|
| `lib/serverJanitor.js` | ตรวจ snapshot เซิร์ฟเวอร์ → findings → แผนซ่อมแบบ diff → อนุมัติหนึ่งคลิก → executor ฝั่งบอททำทีละขั้น → rollback |
| `lib/moderationCopilot.js` | วิเคราะห์ข้อความแบบ deterministic เสนออย่างเดียว แอดมินอนุมัติก่อน |
| `lib/voiceThai.js` | Voice ไทย adapter เจ้าฟรี/ในเครื่องเท่านั้น ถอดเสียง/สรุปประชุม/อ่านตอบ |
| `lib/seaSku.js` | 5 ภาษา (th/en/ms/id/vi) 5 สกุลเงิน (THB/MYR/IDR/VND/USD) SKU เตรียม Premium Apps ตรวจภูมิภาคไม่มุด |
| `lib/agentSeaEndpoints.js` | เสียบ endpoint เข้า server เดิม |

## Server Janitor — แผน / diff / อนุมัติหนึ่งคลิก / ย้อนกลับ

1. บอทส่ง snapshot โครงสร้างเซิร์ฟเวอร์ (ห้อง/หมวด/ยศ ไม่มีเนื้อหาแชท)
   เข้า `auditGuildSnapshot` ได้ findings เรียงความรุนแรง
2. `buildJanitorPlan` แปลงเฉพาะงานย้อนกลับได้เป็นขั้นตอน:
   `archive_channel`, `rename_channel`, `move_channel`,
   `set_channel_topic`, `set_slowmode` ทุกขั้นมี `diff {before, after}`
   และวิธี rollback ผ่านตัวกรอง allowlist ของ aiAgent อีกชั้น
3. ปัญหาสิทธิ์อันตราย (@everyone มีสิทธิ์ผู้ดูแล, ยศแอดมินแจกกว้าง)
   เป็น finding ให้เจ้าของทำเอง ไม่กลายเป็นขั้นตอนในแผน
4. อนุมัติหนึ่งคลิก `approveJanitorPlan`: แอดมินกดปุ่มเดียวพร้อม
   `planHash` แผนต้องไม่หมดอายุ และ snapshot ปัจจุบันต้อง fingerprint
   ตรงกับตอนวางแผน ขั้นตอนเสี่ยงสองชั้นใช้หนึ่งคลิกไม่ได้
5. `applyJanitorPlan(approval, {executor})` ให้ executor ฝั่งบอททำทีละขั้น
   หยุดทันทีเมื่อขั้นใดพลาด `rollbackJanitorPlan` ย้อนกลับเรียงจากขั้นล่าสุด

เส้นแดงในโค้ด (`FORBIDDEN_JANITOR_ACTIONS`): ลบเซิร์ฟเวอร์, เปลี่ยนเจ้าของ,
แบน/เตะ (รวมแบนหมู่), แจก/ถอดยศ, ลบห้อง/ยศ/หมวด, โอนเงิน/คืนเงิน/ปรับวอลเล็ต,
ปิด automod/ระบบกันป่วน, สร้าง webhook — ถูกปฏิเสธทั้งตอนวางแผน อนุมัติ
และก่อนลงมือ แม้แผนถูกแก้ระหว่างทาง

## Moderation copilot — เสนออย่างเดียว

- `analyzeMessage` / `triageMessages`: คะแนนจากสัญญาณที่อธิบายได้
  (กฎ automod เดิม, สแกม Nitro/คริปโต/ฟิชชิง, แท็กหมู่, สแปมรัว,
  บัญชีใหม่ส่งลิงก์, ข้อมูลส่วนตัวหลุด) คำแนะนำเป็น
  none/monitor/warn/delete_message/timeout/escalate_admin
  และ `autoExecutable=false` เสมอ หลักฐานถูกปิดบังข้อมูลส่วนตัว
- `approveModerationAction`: แอดมินอนุมัติได้เฉพาะ warn / ลบข้อความ /
  timeout ไม่เกิน 60 นาที เป้าหมายเดียว ห้ามใช้กับแอดมิน/บอท
  **แบน/เตะอนุมัติผ่าน copilot ไม่ได้** ต้องทำเองใน Discord เป็นรายคน
- `explainRecommendation`: ให้ aiRouter อธิบายเหตุผลเป็นภาษาไทย
  (ส่งเฉพาะสัญญาณ + หลักฐานปิดบังแล้ว) LLM ไม่ได้ตัดสินโทษใหม่

## Voice ไทย — ฟรีได้จริง ไม่เรียกจ่ายเงิน

ปิดเป็นค่าเริ่มต้น เปิดด้วย env เท่านั้น allowlist เจ้า/โมเดลฟรี:

- ถอดเสียง: `groq_whisper` (โควตาฟรี ใช้ `GROQ_API_KEY` เดิม),
  `cloudflare_whisper` (โควตาฟรีรายวัน ใช้ token เดิม),
  `gemini` (free tier ใช้ `GEMINI_API_KEY` เดิม),
  `whisper_cpp_local` (รันในเครื่อง ไม่มีค่า API)
- อ่านเสียง: `piper_local` (ในเครื่อง), `cloudflare_melotts` (โควตาฟรี)
- เจ้า/โมเดลนอก allowlist = ปฏิเสธ ไม่มีเส้นทางจ่ายเงินให้เปิด
  โควตาฟรีหมด (429) = หยุดและแจ้ง ไม่สลับไปเจ้าจ่ายเงียบ ๆ
- ต้องยืนยันความยินยอมบันทึกเสียงก่อนถอดทุกครั้ง ไม่เก็บไฟล์เสียง
  (`deleteAfterTranscribe=true`) จำกัดครั้งละ 180 วินาที / 10 MB
- สรุปประชุม `summarizeVoiceTranscript` ใช้ aiRouter เดิม
  ปิดบังข้อมูลส่วนตัวก่อนเข้า LLM และหลังออก

env (ชื่ออย่างเดียว ค่าใส่ในเครื่องเซิร์ฟเวอร์เท่านั้น):

```
VOICE_ENABLED=
VOICE_STT_PROVIDER=
VOICE_STT_MODEL=
VOICE_TTS_PROVIDER=
VOICE_TTS_MODEL=
VOICE_WHISPER_CPP_BIN=
VOICE_WHISPER_CPP_MODEL=
VOICE_PIPER_BIN=
VOICE_PIPER_MODEL=
PREMIUM_APPS_COUNTRIES=
```

## ขยาย SEA + SKU Premium Apps

- SKU คงที่ชี้แพ็กเดิม: `meovvverse.pro.30d` → `plan_pro_30d`,
  `meovvverse.studio.30d` → `plan_studio_30d`
  entitlement ชุดเดียวกับ `lib/plans.js` ไม่ว่าซื้อช่องทางไหน
  (`validateSkuMapping` กัน SKU กำพร้า)
- ราคาฐานเป็นบาทจาก plans ราคาสกุลอื่นเป็นราคาแสดงผลโดยประมาณ
  คำนวณจากอัตราแลกเปลี่ยนที่ส่งมาพร้อมแหล่ง/เวลา (`fxRates/fxAsOf/fxSource`)
  ไม่มีข้อมูลอัตรา = แสดงราคาบาทแทน ไม่เดาราคา
- ตรวจภูมิภาคไม่มุด `checkRegionEligibility`: ประเทศที่แจ้ง/ชำระเงิน/IP
  ขัดกัน = หยุดให้ตรวจ (`region_mismatch`) ไม่แนะนำ VPN/เปลี่ยนภูมิภาค
- Premium Apps ยังไม่เปิดไทย: ค่าเริ่มต้นขายผ่านร้านเดิม
  (`direct_checkout`) เมื่อ Discord เปิดประเทศใดจริง ค่อยใส่รหัสประเทศ
  ใน `PREMIUM_APPS_COUNTRIES` แล้ว SKU เดิมสลับเป็น `premium_apps` ทันที
- `mapPremiumEntitlement` แปลสิทธิ์ที่ Discord ยืนยันแล้ว (active +
  entitlement id + ยังไม่หมดอายุ) ให้ coordinator เปิดสิทธิ์ผ่าน
  plans เดิมแบบ idempotent โมดูลนี้ไม่รับเงินและไม่เปิดสิทธิ์เอง

## Endpoint (เสียบ 2 บรรทัดใน server.js)

```js
import { registerAgentSeaEndpoints } from './lib/agentSeaEndpoints.js';
registerAgentSeaEndpoints(app, {
  guardAdmin: (req, res, guildId) => requireAdminOrGuildManager(req, res, guildId),
  router: aiRouter,
  env: process.env
});
```

- `POST /api/admin/agent/janitor/audit|plan|approve`
- `POST /api/admin/agent/moderation/triage|approve`
- `GET /api/admin/agent/voice/status`, `POST /api/admin/agent/voice/summarize`
- `GET /api/sea/catalog?country=MY&lang=ms`, `POST /api/sea/region-check`

endpoint แอดมินอยู่ใต้ `/api/admin/*` เพื่อได้ CSRF Origin guard เดิม
ไม่มี `guardAdmin` = โยน error ไม่ mount แบบไม่มีตัวตรวจสิทธิ์
ไม่มี endpoint ลงมือทำ Discord/เงิน และไม่รับอัปโหลดไฟล์เสียงผ่านเว็บ
executor ฝั่งบอทเป็นผู้ลงมือจริงหลังตรวจซ้ำ พร้อมบันทึก audit

## เทสต์

```
node --test lib/serverJanitor.test.js lib/moderationCopilot.test.js \
  lib/voiceThai.test.js lib/seaSku.test.js lib/agentSeaEndpoints.test.js
```

เทสต์ทั้งหมดใช้ mock ไม่เรียก API/Discord จริง ไม่แตะ secret
