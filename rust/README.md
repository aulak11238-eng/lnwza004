# rust/ — แกน Rust ของ meovvverse (strangler)

บริการแยกตัวแรกที่ดึงออกจาก Node เดิมทีละชิ้น ไม่รีไรต์ทั้งระบบ
แผนภาพรวมและลำดับการย้ายอยู่ที่ [`../docs/RUST-MIGRATION.md`](../docs/RUST-MIGRATION.md)

รอบก่อน: **SQLite ถาวร** สำหรับ ledger, **auth token** (hash + เทียบคงที่เวลา),
**โหมดเงาเทียบยอด (shadow compare)** และ **idempotency ถาวรข้าม restart**

รอบสิบเพิ่มสามชิ้นตามลำดับในแผนย้าย ทุกชิ้นยังไม่เชื่อมระบบเดิม ย้อนกลับได้โดยไม่เรียกใช้:

- **โควตา AI ราย guild ตามแพ็ก** (`ai_quota.rs`) ตัวเลขแพ็กตรง `lib/aiQuota.js`
  รอบ 30 วัน หัก/คืนโทเคนได้ ส่วน router เดิมเติม: เจ้าตอบ 429 พักทันทีไม่รอครบ
  threshold และงบรายวันล้างเองเมื่อข้ามเที่ยงคืนเวลาไทย
- **ตัวตรวจสลิปเชิงโครงสร้าง** (`slip.rs`) แกะ Mini-QR + CRC16 ตรวจสี่ชั้น
  ผู้รับ/ยอด/ซ้ำ/เวลา รายงานอย่างเดียว `decidesMoney: false` เสมอ
  ระบบหลักยังเป็นคนตัดสินเงิน ต่างจาก Node จุดเดียวโดยตั้งใจ:
  ยังไม่ตั้งชื่อผู้รับร้าน = ส่งตรวจมือ ไม่ปล่อยผ่านอัตโนมัติ
- **คิวงานพื้นหลังเก็บถาวร** (`queue.rs`) SQLite ไฟล์แยกได้หรือใช้ไฟล์ร่วม
  idempotency key กันงานซ้ำ lease กัน worker ตายกลางทาง retry ถอยหลัง
  30 วิ→1 ชม. ครบครั้งไปกอง dead ให้คนดู payload ห้ามใส่ secret

## โครงสร้าง

```
rust/
  Cargo.toml            # workspace
  meovv-core/
    src/lib.rs          # รวมโมดูล
    src/ledger.rs       # double-entry ledger (สตางค์, idempotency, กระเป๋าห้ามติดลบ)
    src/store.rs        # ชั้นถาวร SQLite (rusqlite bundled) + บันทึกรายงาน shadow
    src/auth.rs         # auth token: เก็บเฉพาะ SHA-256 hash เทียบ constant-time
    src/shadow.rs       # เทียบยอดกับระบบเดิม รายงานส่วนต่าง ไม่แตะเงินจริง
    src/ai_router.rs    # AI router policy (เรียงเจ้า, circuit breaker, งบโทเคนรายวัน)
    src/ai_quota.rs     # โควตา AI ราย guild ตามแพ็ก (รอบ 30 วัน)
    src/slip.rs         # ตรวจสลิปเชิงโครงสร้างสี่ชั้น ไม่ตัดสินเงินแทนระบบหลัก
    src/queue.rs        # คิวงานพื้นหลัง SQLite (lease/backoff/dead-letter)
    src/main.rs         # binary: demo / HTTP service เมื่อเปิด feature http
```

## รัน

ต้องมี Rust stable (ติดตั้งผ่าน rustup โปรไฟล์ minimal ก็พอ)

```bash
cd rust
cargo test                    # unit test ทั้งหมด (49 ตัว)
cargo run                     # สาธิต ledger + รายชื่อเจ้า AI แล้วจบ
cargo test --features http    # เทสต์พร้อม HTTP service (axum) รวม auth/shadow/slip
```

เปิด HTTP service (ภายในเท่านั้น):

```bash
# สร้าง token สุ่มยาว ๆ เก็บใน secret store / env ของเครื่อง ห้าม commit ห้ามพิมพ์ลง log
export MEOVV_CORE_AUTH_TOKEN="$(openssl rand -hex 32)"
export MEOVV_CORE_DB="/path/to/meovv-core.db"   # ค่าเริ่มต้น meovv-core.db ใน cwd
export MEOVV_CORE_BIND="127.0.0.1:8787"          # ค่าเริ่มต้น
cargo run --features http
```

env ทั้งหมด:

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `MEOVV_CORE_BIND` | `127.0.0.1:8787` | ที่อยู่ฟัง HTTP |
| `MEOVV_CORE_DB` | `meovv-core.db` | ไฟล์ SQLite (`:memory:` = ชั่วคราว เทสต์เท่านั้น) |
| `MEOVV_CORE_AUTH_TOKEN` | ไม่ตั้ง | shared secret ระหว่าง Node กับบริการนี้ (ขั้นต่ำ 16 ตัวอักษร) |

กติกา auth:

- ตั้ง token ไว้: ทุก endpoint `/v1/*` ต้องส่ง header `Authorization: Bearer <token>`
  (หรือ `X-Meovv-Token: <token>`) ไม่มี/ผิด = `401` ส่วน `/health` เปิดเสมอ
- ไม่ตั้ง token: อนุญาตเฉพาะ bind loopback (bind ออกเครือข่ายจะปฏิเสธตั้งแต่เปิด)
  endpoint เดิมใช้ได้เพื่อพัฒนาในเครื่อง แต่ **shadow compare กับ slip check
  ปิดตาย `503`** เพราะเปิดให้เฉพาะผู้มี auth เท่านั้น
- token เก็บในหน่วยความจำเฉพาะรูป SHA-256 hash และเทียบแบบคงที่เวลา
  (constant-time) ไม่มีการพิมพ์ token ลง log

## ความถาวร (SQLite)

- ไฟล์เดียว WAL + `synchronous=FULL` ตาราง `accounts`, `transactions`
  (`idempotency_key` UNIQUE + fingerprint), `postings`, `receipt_balances`,
  `shadow_runs`, `shadow_diffs`
- กติกาบัญชีอยู่ที่ `ledger.rs` แหล่งเดียว: ลองลงบนสำเนาก่อน ผ่านจึงเขียน DB
  ในทรานแซกชันเดียว เขียนพลาด = สถานะเดิมไม่เปลี่ยน
- **idempotency ข้าม restart**: ส่งธุรกรรมเดิมซ้ำหลังรีสตาร์ตได้ใบเสร็จเดิม
  พร้อม `"duplicate": true` ไม่ลงบัญชีซ้ำ key เดิมแต่ payload ต่าง = `409`
- ไฟล์ `.db` ถูก gitignore ไว้ ห้าม commit ฐานข้อมูลจริง

## HTTP API (feature `http` เท่านั้น)

| Method | Path | หน้าที่ |
|---|---|---|
| GET | `/health` | เช็กว่าบริการยังอยู่ (ไม่ต้อง auth) |
| POST | `/v1/accounts` `{id, kind}` | เปิดบัญชี (kind: `user_wallet`/`revenue`/`clearing`/`system`) เปิดซ้ำได้ ไม่ error |
| GET | `/v1/accounts/{id}/balance` | ยอดคงเหลือหน่วยสตางค์ |
| POST | `/v1/ledger/transactions` | ลงธุรกรรม double-entry ต้องมี `idempotency_key` และ `postings[]` (`account_id`, `side` debit/credit, `amount_satang`) |
| POST | `/v1/shadow/compare` | **เฉพาะผู้มี auth** เทียบยอดระบบเดิมกับ ledger รายงานส่วนต่าง ไม่แตะเงินจริง |
| POST | `/v1/shadow/commerce` | **เฉพาะผู้มี auth** เทียบพฤติกรรมกระเป๋า/ออเดอร์/คูปอง/สต็อก/แพ็กกับผลตัดสินฝั่ง Node สูงสุด 200 เคส ไม่เขียนสถานะ ผลมี `decidesMoney: false` เสมอ ตัวเชื่อมฝั่ง Node คือ `lib/rustShadow.js` ปิดเป็นค่าเริ่มต้น |
| GET | `/v1/shadow/runs/{run_id}` | **เฉพาะผู้มี auth** อ่านรายงานเทียบยอดรอบที่บันทึกไว้ |
| POST | `/v1/ai/route` `{now_ms, purpose}` | รายชื่อเจ้า AI ที่ลองได้ตอนนี้ (purpose เรื่องเงิน/สลิปโดน 403) |
| POST | `/v1/ai/providers/{name}/success` | ปิดวงจรเจ้าที่กลับมาใช้ได้ |
| POST | `/v1/ai/providers/{name}/failure` `{now_ms, retry_after_ms?, status?}` | นับความล้มเหลว เปิดวงจรเมื่อถึง threshold หรือทันทีเมื่อ status 429 |
| POST | `/v1/slip/check` | **เฉพาะผู้มี auth** ตรวจสลิปเชิงโครงสร้างสี่ชั้น ส่ง `raw_qr` มาแกะยอด/เลขอ้างอิงให้ได้ ผลมี `decidesMoney: false` เสมอ |

ตัวอย่างลงธุรกรรมเติมเงิน 100 บาท:

```json
{
  "idempotency_key": "voucher:<รหัสอ้างอิงซอง>",
  "memo": "เติมเงินซองอั่งเปา",
  "created_at_ms": 0,
  "postings": [
    { "account_id": "clearing:topup", "side": "debit",  "amount_satang": 10000 },
    { "account_id": "wallet:<discordUserId>", "side": "credit", "amount_satang": 10000 }
  ]
}
```

## โหมดเงาเทียบยอด (shadow compare)

ใช้พิสูจน์ว่า ledger ฝั่ง Rust ตรงกับระบบเดิมก่อนสลับเจ้าของข้อมูลจริง
ส่ง snapshot ยอดจากระบบเดิม (เช่นแปลงจาก `balance.json` เป็นสตางค์) เข้ามา
บริการจะเทียบและบันทึกเฉพาะรายงาน ไม่แก้ยอด ไม่ลงบัญชี ไม่แตะเงินจริง

```bash
curl -X POST http://127.0.0.1:8787/v1/shadow/compare \
  -H "Authorization: Bearer $MEOVV_CORE_AUTH_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "source": "node-balance.json",
    "now_ms": 0,
    "include_ledger_only": false,
    "balances": [
      { "account_id": "wallet:<discordUserId>", "balance_satang": 7450 }
    ]
  }'
```

ตอบกลับ: `matched`, `mismatched`, `clean`, `totalAbsDiffSatang`, `runId` และ
`diffs[]` (`accountId`, `status` = `mismatch`/`missing_in_ledger`/`missing_in_legacy`,
`legacySatang`, `ledgerSatang`, `diffSatang` = ledger − legacy)
`include_ledger_only: true` จะรายงานบัญชีที่ ledger มีแต่ snapshot ไม่ได้ส่งมาด้วย
(ค่าเริ่มต้นปิด เพราะ snapshot เดิมมักมีเฉพาะกระเป๋าผู้ใช้)

## ข้อจำกัดเฟสนี้ (ตั้งใจ)

- Node เดิมยังเป็นเจ้าของข้อมูลจริงทั้งหมด (`balance.json`, `wallet_transactions`,
  `lib/aiRouter.js`) โค้ดชุดนี้ยังไม่ถูกเรียกจากระบบเดิมเลย ไม่กระทบผู้ใช้
  การเชื่อมจริงเริ่มจาก shadow compare จนยอดตรงต่อเนื่องก่อน
- ยังไม่มี backup/rotation ของไฟล์ SQLite และยังเป็นบริการเดี่ยว
  (single-writer) เหมาะกับสเกลปัจจุบัน ถ้าโตค่อยพิจารณา Postgres
- AI router ฝั่ง Rust เป็นแค่ policy (ตัดสินใจลำดับ/วงจร/งบ) ตัวเรียก API จริงยังอยู่ Node
- โควตาแพ็ก guild กับทะเบียนสลิปซ้ำยังอยู่ในหน่วยความจำ รีสตาร์ตแล้วหาย
  ชั้นเก็บถาวรทำเมื่อเริ่มเทียบผลกับ Node จริง (คิวงานเก็บถาวรแล้ว)
- ตัวตรวจสลิปไม่ยืนยันเงินเข้ากับธนาคารเอง ต้องใช้ผล API ธนาคารจากระบบหลัก
  (`api_verified`) ประกอบ และถึงผ่านครบก็แค่บอกว่าโครงสร้างสอดคล้อง
