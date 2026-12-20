# meovv — Discord Studio, Storefront & Bot (v2.0.0)

ระบบบริหารเซิร์ฟเวอร์และร้านค้า Discord แบบครบวงจร (Studio + Digital Storefront + Invite HUD + Discord Bot + Admin Hub v2.0)

## อัปเดตเวอร์ชัน v2.0.0
- **Smart DiscordUserPicker**: ค้นหาลูกค้า/ทีมงานได้จาก `@username`, ชื่อแสดง, เลขออเดอร์ `MV-...`, ช่องทางติดต่อ หรือ Discord ID
- **Admin Hub v2.0**: Action Queue แจ้งเตือนงานเร่งด่วน + Customer 360 + Store Ban + Bulk Retry DeCoS + Bulk Order Status + Low-Stock Alert + CSV Export แบบปลอดภัย + ล้างไฟล์อัปโหลดเก่ากว่า 30 วัน + ยืนยัน 2 ชั้นสำหรับปุ่มรีสตาร์ต/ปิดบอท
- **Server Builder Safe Undo & Cleanup**: Diff Preview ก่อน Deploy, บันทึก Deploy History ลง SQLite, เลือกลบหรือซ่อนเก็บ (`📦-archive`), และโหมด Cleanup พร้อมระบบป้องกันยศสำคัญ (`@everyone`, ยศบอท, ยศสูงกว่าบอท, ห้องสุดท้าย)
- **Security Hardening**: Security Headers (รองรับ iframe), CSRF Origin Guard, บังคับล็อกอิน Discord ก่อนอัปโหลดรูป, Rate Limiting, Schema v2 และ `/api/health` + `/api/version`
- **Resilience, SEO & PWA**: `ErrorBoundary`, `PolicyModal`, OpenGraph/Twitter Card เต็มรูปแบบ (`https://meovvverse.ai.studio`), `manifest.webmanifest`, `robots.txt` และ `sitemap.xml`

## โครงสร้างโปรเจกต์
- `src/` — React 19 + Vite 8 + Tailwind CSS v4 + TypeScript 7 (`StorePage`, `ServerBuilderPage`, `CardStudioPage`, `BotAdminPage`, `GuildShopPage`)
- `server.js` + `lib/` — Express server, Discord OAuth2 (SQLite single-use states), Store/Orders manager, TrueMoney & PromptPay/Slip verification, Rate Limiter, Security helpers, Admin Upgrade Hub, Version info, และ Bot IPC Manager
- `bot/` — บอท Discord (`discord.js` v14) รองรับสร้างเซิร์ฟเวอร์, Archive/Delete อย่างปลอดภัย, Ticket, Role Shop, Welcome Card, และคำสั่ง Slash

## Endpoints สำคัญ
- `GET /api/health` — สถานะระบบ, ฐานข้อมูล, บอท และเวอร์ชัน
- `GET /api/version` — รายละเอียดเวอร์ชันแอป, Schema, Runtime และ Changelog
- `GET /api/auth/status` — สถานะ Discord OAuth2 และ Session

## การตั้งค่า Secrets / Environment Variables
ดูรายการใน `.env.example` แล้วกำหนดค่าใน **Settings → Secrets**