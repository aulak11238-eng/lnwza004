//! meovv-core — แกน Rust เฟสแรกของ meovvverse (strangler fig)
//!
//! สองโมดูล pure ไม่มี I/O ไม่มี dependency ใน library:
//! - [`ledger`]: บัญชี double-entry อย่างง่าย (หน่วยสตางค์, idempotency key,
//!   กระเป๋าผู้ใช้ห้ามติดลบ) แทนการแก้ยอดตรง ๆ แบบ `balance.json` ใน Node เดิม
//! - [`ai_router`]: policy การเรียงเจ้า AI + circuit breaker + งบโทเคน
//!   (ตัวเรียก HTTP จริงยังอยู่ฝั่ง Node `lib/aiRouter.js` ในเฟสนี้)
//!
//! เวลาทุกจุดรับเป็น `now_ms` จากผู้เรียก เพื่อให้เทสต์ deterministic
//! และไม่ผูกกับนาฬิกาจริง การเก็บข้อมูลถาวร (SQLite/Postgres) เป็นชั้นถัดไป
//! ดูแผนทั้งหมดที่ `docs/RUST-MIGRATION.md`

pub mod ai_router;
pub mod ledger;
