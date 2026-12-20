# rust/ — แกน Rust ของ meovvverse (เฟส 5: strangler เริ่ม)

บริการแยกตัวแรกที่ดึงออกจาก Node เดิมทีละชิ้น ไม่รีไรต์ทั้งระบบ
แผนภาพรวมและลำดับการย้ายอยู่ที่ [`../docs/RUST-MIGRATION.md`](../docs/RUST-MIGRATION.md)

## โครงสร้าง

```
rust/
  Cargo.toml            # workspace
  meovv-core/
    src/lib.rs          # pure library ไม่มี dependency
    src/ledger.rs       # double-entry ledger (สตางค์, idempotency, กระเป๋าห้ามติดลบ)
    src/ai_router.rs    # AI router policy (เรียงเจ้า, circuit breaker, งบโทเคน)
    src/main.rs         # binary: demo พิมพ์สถานะ / HTTP service เมื่อเปิด feature http
```

## รัน

ต้องมี Rust stable (ติดตั้งผ่าน rustup โปรไฟล์ minimal ก็พอ)

```bash
cd rust
cargo test                    # unit test ของ library (15 เทสต์ ไม่ต้องโหลด dependency)
cargo run                     # สาธิต ledger + รายชื่อเจ้า AI แล้วจบ
cargo test --features http    # เทสต์พร้อมคอมไพล์ HTTP service (axum)
cargo run --features http     # HTTP ภายในที่ 127.0.0.1:8787 (เปลี่ยนด้วย MEOVV_CORE_BIND)
```

## HTTP API (feature `http` เท่านั้น)

| Method | Path | หน้าที่ |
|---|---|---|
| GET | `/health` | เช็กว่าบริการยังอยู่ |
| POST | `/v1/accounts` `{id, kind}` | เปิดบัญชี (kind: `user_wallet`/`revenue`/`clearing`/`system`) เปิดซ้ำได้ ไม่ error |
| GET | `/v1/accounts/{id}/balance` | ยอดคงเหลือหน่วยสตางค์ |
| POST | `/v1/ledger/transactions` | ลงธุรกรรม double-entry ต้องมี `idempotency_key` และ `postings[]` (`account_id`, `side` debit/credit, `amount_satang`) |
| POST | `/v1/ai/route` `{now_ms, purpose}` | รายชื่อเจ้า AI ที่ลองได้ตอนนี้ (purpose เรื่องเงิน/สลิปโดน 403) |
| POST | `/v1/ai/providers/{name}/success` | ปิดวงจรเจ้าที่กลับมาใช้ได้ |
| POST | `/v1/ai/providers/{name}/failure` `{now_ms, retry_after_ms?}` | นับความล้มเหลว เปิดวงจรเมื่อถึง threshold |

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

ส่งซ้ำด้วย key+payload เดิมจะได้ใบเสร็จเดิมพร้อม `"duplicate": true` ไม่ลงบัญชีซ้ำ

## ข้อจำกัดเฟสนี้ (ตั้งใจ)

- **เก็บข้อมูลในหน่วยความจำเท่านั้น** รีสตาร์ตแล้วหาย — ยังห้ามใช้กับเงินจริง
  ชั้นถัดไปคือฐานข้อมูลถาวร (SQLite ไฟล์เดียวพอสำหรับสเกลปัจจุบัน หรือ Postgres ถ้าโต)
- **ยังไม่มี auth** ผูก `127.0.0.1` เป็นค่าเริ่มต้น ห้ามเปิดออกอินเทอร์เน็ต
  ก่อนเชื่อม Node จริงต้องเพิ่ม shared secret หรือ mTLS
- Node เดิมยังเป็นเจ้าของข้อมูลจริงทั้งหมด (`balance.json`, `wallet_transactions`,
  `lib/aiRouter.js`) โค้ดชุดนี้ยังไม่ถูกเรียกจากระบบเดิมเลย ไม่กระทบผู้ใช้
- AI router ฝั่ง Rust เป็นแค่ policy (ตัดสินใจลำดับ/วงจร/งบ) ตัวเรียก API จริงยังอยู่ Node
