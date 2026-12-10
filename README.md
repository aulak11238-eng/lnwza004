# meovv — Discord Studio, Storefront & Bot

ระบบบริหารเซิร์ฟเวอร์และร้านค้า Discord แบบครบวงจร (Studio + Digital Storefront + Invite HUD + Discord Bot)

## โครงสร้างโปรเจกต์
- `/` (`index (1).html`) — **Discord Studio**: ออกแบบโครงสร้างเซิร์ฟเวอร์ (พร้อม AI DeepSeek V4.1 Flash), แต่งการ์ด Embed, สร้างอิโมจิ `.GIF`, แบนเนอร์, หน้า Bio, จัดการสต็อกดิจิทัล, และควบคุมบอทจริง
- `/store` (`store.html`) — **Web Storefront**: หน้าร้านค้าสต็อกดิจิทัล & ยศ VIP, ค้นหากรอบโปรไฟล์ XM DeCoS, ชำระเงินด้วยซองอั่งเปา TrueMoney อัตโนมัติ 24 ชม., เช็กออเดอร์ `MV-XXXXXX`, และผู้ช่วย AI
- `/invite` (`index (2).html`) — **Invite HUD**: หน้าเชิญบอท `lnwzameovv₊˚⊹` พร้อมตัวอย่างคำสั่ง `/meovv`, `/gifts`, `/stock`, `/ai`
- `server.js` + `lib/` — Express server, Authentication (`scryptSync` + Bearer token), Store/Orders manager, TrueMoney Voucher verifier, TokenRouter AI client, Rate Limiter, และ Bot IPC Manager
- `bot/` — บอท Discord (`discord.js` v14) รองรับคำสั่ง `/meovv`, `/gifts`, `/stock`, `/ai`, `/add_point`, `/check`

## การตั้งค่า Secrets / Environment Variables
ดูรายการใน `.env.example` แล้วกำหนดค่าใน **Settings → Secrets**:
- `DISCORD_BOT_TOKEN` — Token ของบอท Discord
- `DISCORD_CLIENT_ID` — Application Client ID สำหรับสร้างลิงก์เชิญบอท OAuth2
- `XM_API_KEY` — API Key จาก `api-decos.xiaomei-cn.xyz`
- `TOKENROUTER_API_KEY` — API Key จาก TokenRouter สำหรับโมเดล `deepseek/deepseek-v4.1-flash-1017-free`
- `ADMIN_PASSCODE` — รหัสผ่านปลดล็อกหน้า **Security & Bot** (หากไม่ระบุ สามารถตั้งครั้งแรกผ่านหน้าเว็บได้)
- `WEB_URL` — URL จริงของเว็บสำหรับปุ่มลิงก์และรูป `.GIF` ของบอท