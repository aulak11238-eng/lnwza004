//! meovv-core — แกน Rust ของ meovvverse (strangler fig)
//!
//! โมดูลหลัก:
//! - [`ledger`]: บัญชี double-entry อย่างง่าย (หน่วยสตางค์, idempotency key,
//!   กระเป๋าผู้ใช้ห้ามติดลบ) แทนการแก้ยอดตรง ๆ แบบ `balance.json` ใน Node เดิม
//! - [`store`]: ชั้นถาวร SQLite ของ ledger (ยอด/journal/idempotency ข้าม restart)
//! - [`auth`]: auth token จาก env เก็บเฉพาะ hash เทียบแบบคงที่เวลา
//! - [`shadow`]: โหมดเงาเทียบยอดกับระบบเดิม รายงานส่วนต่างโดยไม่แตะเงินจริง
//! - [`ai_router`]: policy การเรียงเจ้า AI + circuit breaker + งบโทเคน
//!   (ตัวเรียก HTTP จริงยังอยู่ฝั่ง Node `lib/aiRouter.js` ในเฟสนี้)
//!
//! เวลาทุกจุดรับเป็น `now_ms` จากผู้เรียก เพื่อให้เทสต์ deterministic
//! ดูแผนทั้งหมดที่ `docs/RUST-MIGRATION.md`

pub mod ai_quota;
pub mod ai_router;
pub mod auth;
pub mod ledger;
pub mod queue;
pub mod raid_guard;
pub mod role_guard;
pub mod shadow;
pub mod slip;
pub mod store;
