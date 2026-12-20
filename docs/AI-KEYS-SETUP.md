# ตั้งค่า key ให้ meovv AI ตอบได้จริง (AI Studio Secrets)

หน้า `/ai` โชว์เฉพาะโมเดลที่ใช้ได้จริงบนเซิร์ฟเวอร์ที่เผยแพร่
ถ้ายังไม่ตั้ง key เจ้าไหนเลย แชทจะตอบไม่ได้และรายชื่อโมเดลว่าง
ตั้งอย่างน้อยหนึ่งเจ้าใน **Google AI Studio → แอป lnwza004 → Secrets**
แล้วกด Publish/Republish ใหม่ ค่า key ใส่ใน Secrets เท่านั้น
ห้ามส่งค่า key ในแชต ห้าม commit ลง GitHub

## ตัวแปรที่ต้องตั้ง (ชื่ออย่างเดียว)

เลือกเจ้าที่มี key อยู่แล้ว ตั้งหลายเจ้าจะสลับสำรองอัตโนมัติเมื่อเจ้าแรกพัง/โควตาหมด

| เจ้า | ตัวแปรใน Secrets | หมายเหตุ |
|---|---|---|
| Gemini | `GEMINI_API_KEY` | ตัวหลักภาษาไทย แนะนำตั้งก่อน ใน AI Studio ต้องเลือก key ของตัวเองให้ตัวแปรนี้ ไม่ใช่ปล่อย "No key selected" |
| Groq | `GROQ_API_KEY` | เร็ว โควตาฟรีจำกัดต่อวัน |
| OpenRouter | `OPENROUTER_API_KEY` | โมเดล `:free` |
| Z.ai GLM Flash | `ZAI_API_KEY` | Flash ฟรี |
| Cloudflare Workers AI | `CLOUDFLARE_AI_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` | ต้องครบทั้งคู่ ใช้สร้างรูปไม่มีลายน้ำเจ้าฟรีด้วย |
| TokenRouter | `TOKENROUTER_API_KEY` | ตัวกลาง เงื่อนไขขายต่อยังไม่ยืนยัน ใช้แชทฟรีได้ ปิดขายโมเดลตัวกลางไว้ |

ตัวแปรเสริม (ไม่ตั้งก็ได้ มีค่าเริ่มต้น): `GEMINI_MODEL`, `GROQ_MODEL`,
`OPENROUTER_MODEL`, `ZAI_MODEL`, `CLOUDFLARE_AI_MODEL`,
`TOKENROUTER_MODEL`, `TOKENROUTER_BASE_URL`, `AI_PROVIDER_ORDER`

## สร้างรูป

- ไม่ตั้งอะไรเลย: ใช้ Pollinations เจ้าฟรี ไม่ต้องใช้ key **อาจมีลายน้ำ**
  และล้มเป็นครั้งคราว (ระบบลองซ้ำให้หนึ่งครั้ง)
- ไม่มีลายน้ำเจ้าฟรี: ตั้ง `CLOUDFLARE_AI_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`
  (เสริม `CLOUDFLARE_IMAGE_MODEL`)
- เจ้าของตัวเองแบบ OpenAI-compatible: `MEOVV_AI_IMAGE_BASE_URL` +
  `MEOVV_AI_IMAGE_API_KEY` + `MEOVV_AI_IMAGE_MODEL`
- ปิดเจ้าฟรี: `MEOVV_AI_IMAGE_POLLINATIONS=off`

## ตรวจหลังเผยแพร่

1. เปิด `https://meovvverse.ai.studio/ai` หัวข้อต้องบอกจำนวน
   "โมเดลใช้ได้จริง" ตรงกับเจ้าที่ตั้ง key
2. ส่งแชทไทยสั้น ๆ ทั้งแบบแขกและล็อกอิน ต้องได้คำตอบ
   โควตาหักเฉพาะเมื่อสำเร็จ
3. สั่งสร้างรูป "แมวขาวน่ารัก" ต้องได้แมวเป็นตัวเอก ไม่ใช่คน
4. ถ้ายังตอบไม่ได้ เปิด `/api/meovv-ai/catalog` ดู `configuredProviders`,
   `missingEnv` (ชื่อตัวแปรที่ขาด ไม่มีค่า key) และ `setupNoteTh`

## แชทตอบไม่ได้ ดูจากรหัสสาเหตุ

คำตอบที่ล้มเหลวมี `code` และ `results[].attempts` บอกเจ้าและสถานะที่เจอ
ไม่มีค่า key ในนั้น

- `provider_auth` กุญแจใช้ไม่ได้ ตรวจ `TOKENROUTER_API_KEY` ว่าเป็นกุญแจจริง
  ไม่ใช่ค่าตัวอย่างหรือกุญแจที่ถูกยกเลิก หรือตั้ง `GEMINI_API_KEY` เพิ่ม
- `provider_model` ชื่อโมเดลผิด ตรวจ `TOKENROUTER_MODEL`
  หรือปล่อยว่างให้ใช้รุ่นฟรีค่าเริ่มต้น ระบบลองรุ่นฟรีตัวอื่นให้เองก่อนยอมแพ้
- `provider_rate_limit` ชนเพดานฟรี รอหรือตั้งกุญแจเจ้าเพิ่ม
- `provider_timeout` เจ้าตอบช้าเกินเวลา

ตัวสำรองไม่ใช้กุญแจตอนนี้คือ Kilo Gateway (โมเดลฟรี เพดานราว 200 ครั้ง/ชม./IP)
ตามด้วย OVHcloud (2 ครั้ง/นาที/โมเดล ระบบสลับหลายโมเดลให้เอง)
ปิดรายเจ้าได้ด้วย `MEOVV_AI_TEXT_KILO=off` / `MEOVV_AI_TEXT_OVH=off`
ข้อควรระวัง: โมเดลฟรีของ Kilo อาจเก็บข้อความไปฝึกโมเดล ระบบจึงใช้เป็น
ตัวสำรองท้ายแถวเท่านั้น และอย่าส่งข้อมูลลับผ่านแชทอยู่แล้ว
Pollinations ปิดทางไม่ใช้กุญแจไปแล้ว ปลายทางเดิมตอบ 400 ทุกโมเดล
ระบบจึงปิดไว้เป็นค่าเริ่มต้น เปิดเองได้ด้วย `MEOVV_AI_TEXT_POLLINATIONS=on`
ถ้ากุญแจเจ้าหลักใช้ได้ แชทจะไม่ตกไปเจ้าฟรีเลย ตั้งกุญแจจริงอย่างน้อยหนึ่งเจ้าเสมอ

หน้า /ai โชว์เลขรุ่นโค้ดบนเซิร์ฟเวอร์ไว้ข้างชื่อ meovv AI เทียบกับ /status ได้
ถ้าเลขไม่ตรงกับรุ่นล่าสุด แปลว่าโค้ดที่เผยแพร่ยังไม่ใช่ตัวล่าสุด
