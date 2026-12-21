// plan_window.rs — ตัวคำนวณช่วงเวลาแพ็กสมาชิก ย้ายตรรกะบริสุทธิ์จาก lib/plans.js
// ต่ออายุแพ็กเดิม อัปเกรด แพ็กต่ำกว่าเข้าคิว แพ็กที่มีผลจริง วันเหลือ
// ใกล้หมดอายุ ครบกำหนดกวาด และหดวันเมื่อออเดอร์ต่ออายุถูกคืนเงิน
//
// โมดูลนี้คิดเวลาเท่านั้น ไม่เปิดสิทธิ์ ไม่แตะฐานข้อมูล ไม่ตัดสินเงิน
// ฝั่ง Node (lib/plans.js) ยังเป็นเจ้าของข้อมูลจริงทั้งหมดในเฟสนี้
// ย้อนกลับ = ไม่เรียกใช้โมดูลนี้ หรือถอดออกจาก lib.rs พฤติกรรมเดิมไม่เปลี่ยนเลย
// ก่อนสลับใช้จริงต้องวิ่งเทียบผลสองฝั่งในโหมดเงากับ subscription จริงก่อน
// ตัวเลขระยะเวลา/จำนวนเซิร์ฟเวอร์ตรง PLAN_CATALOG ฝั่ง Node เป๊ะ
// ส่วนราคาแพ็กไม่คัดลอกมาที่นี่ เพราะเงินยังตัดสินฝั่ง Node ที่เดียว

pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum PlanId {
    Free,
    Pro,
    Studio,
}

impl PlanId {
    /// ชั้นแพ็กตรง PLAN_RANK ฝั่ง Node: free 0, pro 1, studio 2
    pub fn rank(self) -> i64 {
        match self {
            PlanId::Free => 0,
            PlanId::Pro => 1,
            PlanId::Studio => 2,
        }
    }

    /// ระยะเวลาแพ็กเป็นวัน ตรง durationDays ฝั่ง Node (free ซื้อไม่ได้ = 0)
    pub fn duration_days(self) -> i64 {
        match self {
            PlanId::Free => 0,
            PlanId::Pro | PlanId::Studio => 30,
        }
    }

    /// จำนวนเซิร์ฟเวอร์ที่ถือแพ็กพร้อมกันได้ ตรง entitlements.guildLimit
    pub fn guild_limit(self) -> i64 {
        match self {
            PlanId::Free => 1,
            PlanId::Pro => 3,
            PlanId::Studio => 10,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            PlanId::Free => "free",
            PlanId::Pro => "pro",
            PlanId::Studio => "studio",
        }
    }

    /// อ่านรหัสแพ็กแบบเดียวกับ getPlan ฝั่ง Node: ตัดช่องว่าง ตัวพิมพ์เล็ก
    pub fn parse(raw: &str) -> Option<PlanId> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "free" => Some(PlanId::Free),
            "pro" => Some(PlanId::Pro),
            "studio" => Some(PlanId::Studio),
            _ => None,
        }
    }
}

/// แถวสิทธิ์หนึ่งแถวของผู้ใช้กับเซิร์ฟเวอร์เดียวกัน เวลาเป็นมิลลิวินาที
/// status เก็บเป็นข้อความตรงฐานข้อมูลเดิม เช่น active / extended / expired / revoked
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Subscription {
    pub plan: PlanId,
    pub status: String,
    pub starts_at_ms: i64,
    pub expires_at_ms: i64,
}

impl Subscription {
    fn is_active(&self) -> bool {
        self.status == "active"
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StackMode {
    New,
    Extend,
    Upgrade,
    Queued,
}

impl StackMode {
    pub fn as_str(self) -> &'static str {
        match self {
            StackMode::New => "new",
            StackMode::Extend => "extend",
            StackMode::Upgrade => "upgrade",
            StackMode::Queued => "queued",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StackedWindow {
    pub mode: StackMode,
    pub starts_at_ms: i64,
    pub expires_at_ms: i64,
    /// ตำแหน่งแถวเดิมที่ต้องขยายวันหมดอายุ เฉพาะโหมด Extend
    /// ฝั่ง Node คืนตัวแถวเอง ที่นี่คืนตำแหน่งในรายการที่ผู้เรียกส่งเข้ามา
    pub extend_target_index: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanWindowError {
    pub code: &'static str,
    pub reason_th: &'static str,
}

/// คำนวณช่วงเวลาเริ่ม/หมดอายุของการซื้อใหม่ ตรง computeStackedWindow ฝั่ง Node
/// - แพ็กเดิมยังไม่หมดอายุ: ต่อจากวันหมดอายุเดิม ไม่เสียวันที่เหลือ
/// - มีแพ็กสูงกว่าอยู่: แพ็กต่ำกว่าเข้าคิว เริ่มนับเมื่อแพ็กสูงกว่าหมดอายุ
/// - มีแพ็กต่ำกว่าอยู่: อัปเกรดเริ่มทันที แพ็กเดิมเดินเวลาต่อแต่ถูกบังไว้
/// หมายเหตุตรงของเดิม: แถว active ที่ยังไม่ถึงวันเริ่ม (เข้าคิวไว้) ก็นับเป็น
/// แพ็กที่มีอยู่ในการซ้อนครั้งถัดไป เพราะฝั่ง Node กรองแค่ status กับวันหมดอายุ
pub fn compute_stacked_window(
    existing: &[Subscription],
    plan: PlanId,
    now_ms: i64,
) -> Result<StackedWindow, PlanWindowError> {
    if plan.duration_days() <= 0 {
        return Err(PlanWindowError {
            code: "invalid_plan",
            reason_th: "แพ็กนี้ซื้อไม่ได้",
        });
    }
    let duration_ms = plan.duration_days() * DAY_MS;

    // แถว active ที่ยังไม่หมดอายุ เรียงวันหมดอายุน้อยไปมากแบบเดียวกับฝั่ง Node
    let mut active: Vec<(usize, &Subscription)> = existing
        .iter()
        .enumerate()
        .filter(|(_, s)| s.is_active() && s.expires_at_ms > now_ms)
        .collect();
    active.sort_by_key(|(_, s)| s.expires_at_ms);

    // ต่ออายุ: ขยายแถวแพ็กเดิมที่หมดอายุช้าที่สุด ไม่สร้างแถวซ้อน
    if let Some((index, target)) = active.iter().rev().find(|(_, s)| s.plan == plan) {
        return Ok(StackedWindow {
            mode: StackMode::Extend,
            starts_at_ms: target.starts_at_ms,
            expires_at_ms: target.expires_at_ms.saturating_add(duration_ms),
            extend_target_index: Some(*index),
        });
    }

    // แพ็กต่ำกว่าเข้าคิวหลังแพ็กสูงกว่าที่หมดอายุช้าที่สุด ไม่เสียวันทิ้ง
    let higher_latest_expiry = active
        .iter()
        .filter(|(_, s)| s.plan.rank() > plan.rank())
        .map(|(_, s)| s.expires_at_ms)
        .max();
    if let Some(starts_at_ms) = higher_latest_expiry {
        return Ok(StackedWindow {
            mode: StackMode::Queued,
            starts_at_ms,
            expires_at_ms: starts_at_ms.saturating_add(duration_ms),
            extend_target_index: None,
        });
    }

    let has_lower = active.iter().any(|(_, s)| s.plan.rank() < plan.rank());
    Ok(StackedWindow {
        mode: if has_lower {
            StackMode::Upgrade
        } else {
            StackMode::New
        },
        starts_at_ms: now_ms,
        expires_at_ms: now_ms.saturating_add(duration_ms),
        extend_target_index: None,
    })
}

/// แพ็กที่มีผลจริง ณ เวลานี้ ตรง effectivePlanFromSubscriptions ฝั่ง Node
/// ชั้นสูงสุดที่เริ่มแล้วและยังไม่หมดอายุ ชั้นเท่ากันเอาตัวหมดอายุช้ากว่า
/// คืนตำแหน่งในรายการที่ส่งเข้ามา ไม่มีแพ็กจ่ายเงินคืน None (ฝั่ง Node ตกกลับ Free)
pub fn effective_plan_index(subscriptions: &[Subscription], now_ms: i64) -> Option<usize> {
    subscriptions
        .iter()
        .enumerate()
        .filter(|(_, s)| {
            s.is_active() && s.starts_at_ms <= now_ms && s.expires_at_ms > now_ms
        })
        .max_by(|(_, a), (_, b)| {
            a.plan
                .rank()
                .cmp(&b.plan.rank())
                .then(a.expires_at_ms.cmp(&b.expires_at_ms))
        })
        .map(|(index, _)| index)
}

/// วันเหลือแบบปัดขึ้น ตรง daysLeft ใน getEffectivePlan ฝั่ง Node
/// เหลือไม่ถึงวันก็ยังนับเป็น 1 วัน หมดแล้วเป็น 0
pub fn days_left(expires_at_ms: i64, now_ms: i64) -> i64 {
    let remaining = expires_at_ms.saturating_sub(now_ms);
    if remaining <= 0 {
        return 0;
    }
    (remaining + DAY_MS - 1) / DAY_MS
}

/// แถวนี้ใกล้หมดอายุภายในจำนวนวันที่กำหนดไหม ตรง listExpiringSoon ฝั่ง Node
/// เฉพาะแถว active ที่เริ่มแล้ว ยังไม่หมด และหมดภายในกรอบเตือน
/// จำนวนวัน 0 ใช้ค่าเดิม 3 วัน ค่าติดลบถูกยกเป็น 1 วัน แบบเดียวกับฝั่ง Node
pub fn expiring_soon(sub: &Subscription, days: i64, now_ms: i64) -> bool {
    let window_days = if days == 0 { 3 } else { days.max(1) };
    let until_ms = now_ms.saturating_add(window_days.saturating_mul(DAY_MS));
    sub.is_active()
        && sub.starts_at_ms <= now_ms
        && sub.expires_at_ms > now_ms
        && sub.expires_at_ms <= until_ms
}

/// แถวนี้ครบกำหนดกวาดเป็นหมดอายุหรือยัง ตรง expireSweep ฝั่ง Node
/// หมดอายุพอดีวินาทีนี้ก็นับว่าหมดแล้ว
pub fn expire_due(sub: &Subscription, now_ms: i64) -> bool {
    sub.is_active() && sub.expires_at_ms <= now_ms
}

/// วันหมดอายุใหม่ของแถวหลักเมื่อออเดอร์ต่ออายุถูกคืนเงิน
/// ตรง revokeByOrderRef ฝั่ง Node: หดกลับเท่าช่วงที่ออเดอร์นั้นเคยเพิ่ม
/// แต่ไม่หดต่ำกว่าเวลาปัจจุบัน ส่วนแถวประวัติสถานะ extended เป็นคนละเรื่อง
pub fn shrunk_expiry_after_revoke(
    main_expires_at_ms: i64,
    extension_starts_at_ms: i64,
    extension_expires_at_ms: i64,
    now_ms: i64,
) -> i64 {
    let added_ms = extension_expires_at_ms.saturating_sub(extension_starts_at_ms);
    if added_ms <= 0 {
        return main_expires_at_ms;
    }
    now_ms.max(main_expires_at_ms.saturating_sub(added_ms))
}

/// เปิดแพ็กในเซิร์ฟเวอร์นี้ได้ไหมเมื่อนับเพดานจำนวนเซิร์ฟเวอร์
/// ตรงเงื่อนไข guild_limit ใน activateFromOrder ฝั่ง Node
/// เซิร์ฟเวอร์เดิมที่มีแพ็ก active อยู่แล้วต่ออายุได้เสมอ ไม่นับเป็นเซิร์ฟใหม่
pub fn guild_slot_allowed(plan: PlanId, has_active_here: bool, active_guild_count: i64) -> bool {
    has_active_here || active_guild_count < plan.guild_limit()
}

/// หลังเปิดสิทธิ์แล้วต้องไปตั้งโควตา AI ต่อไหม ตรง aiQuotaPending ฝั่ง Node
/// ต่ออายุไม่รีเซ็ตโควตากลางรอบ แพ็กเข้าคิวรอถึงวันเริ่มก่อน
pub fn ai_quota_pending(mode: StackMode, starts_at_ms: i64, now_ms: i64) -> bool {
    mode != StackMode::Extend && starts_at_ms <= now_ms
}

#[cfg(test)]
mod tests {
    use super::*;

    // เวลาเริ่มเดียวกับ lib/plans.test.js ฝั่ง Node
    const T0: i64 = 1_797_786_000_000; // 2026-12-21T00:00:00+07:00
    const DAY: i64 = DAY_MS;

    fn sub(plan: PlanId, status: &str, starts_at_ms: i64, expires_at_ms: i64) -> Subscription {
        Subscription {
            plan,
            status: status.to_string(),
            starts_at_ms,
            expires_at_ms,
        }
    }

    #[test]
    fn stacked_window_matches_node_pure_cases() {
        // เคสเดียวกับเทสต์ pure ใน lib/plans.test.js
        let existing = vec![sub(PlanId::Pro, "active", T0, T0 + 30 * DAY)];
        assert_eq!(
            compute_stacked_window(&existing, PlanId::Pro, T0 + DAY)
                .unwrap()
                .mode,
            StackMode::Extend
        );
        assert_eq!(
            compute_stacked_window(&existing, PlanId::Studio, T0 + DAY)
                .unwrap()
                .mode,
            StackMode::Upgrade
        );
        assert_eq!(
            compute_stacked_window(&[], PlanId::Pro, T0).unwrap().mode,
            StackMode::New
        );
        assert_eq!(effective_plan_index(&existing, T0 + 31 * DAY), None);
        assert_eq!(effective_plan_index(&existing, T0 + DAY), Some(0));
    }

    #[test]
    fn extend_keeps_remaining_days_and_targets_latest_expiry() {
        let existing = vec![
            sub(PlanId::Pro, "active", T0, T0 + 10 * DAY),
            sub(PlanId::Pro, "active", T0, T0 + 30 * DAY),
            // แถวประวัติการต่ออายุไม่นับเป็นแถวหลัก
            sub(PlanId::Pro, "extended", T0 + 30 * DAY, T0 + 60 * DAY),
        ];
        let w = compute_stacked_window(&existing, PlanId::Pro, T0 + DAY).unwrap();
        assert_eq!(w.mode, StackMode::Extend);
        assert_eq!(w.extend_target_index, Some(1));
        assert_eq!(w.starts_at_ms, T0);
        assert_eq!(w.expires_at_ms, T0 + 60 * DAY);
        // ต่ออายุไม่ตั้งโควตา AI ใหม่กลางรอบ
        assert!(!ai_quota_pending(w.mode, w.starts_at_ms, T0 + DAY));
    }

    #[test]
    fn lower_plan_queues_behind_higher_plan() {
        let existing = vec![sub(PlanId::Studio, "active", T0, T0 + 30 * DAY)];
        let w = compute_stacked_window(&existing, PlanId::Pro, T0 + DAY).unwrap();
        assert_eq!(w.mode, StackMode::Queued);
        assert_eq!(w.starts_at_ms, T0 + 30 * DAY);
        assert_eq!(w.expires_at_ms, T0 + 60 * DAY);
        assert_eq!(w.extend_target_index, None);
        // ยังไม่ถึงวันเริ่ม โควตา AI ยังไม่ต้องตั้ง
        assert!(!ai_quota_pending(w.mode, w.starts_at_ms, T0 + DAY));
        assert!(ai_quota_pending(w.mode, w.starts_at_ms, T0 + 30 * DAY));
    }

    #[test]
    fn upgrade_starts_now_and_effective_picks_highest_live() {
        let existing = vec![
            sub(PlanId::Pro, "active", T0, T0 + 30 * DAY),
            sub(PlanId::Studio, "active", T0 + DAY, T0 + 31 * DAY),
        ];
        let w = compute_stacked_window(&existing[..1], PlanId::Studio, T0 + DAY).unwrap();
        assert_eq!(w.mode, StackMode::Upgrade);
        assert_eq!(w.starts_at_ms, T0 + DAY);
        assert_eq!(w.expires_at_ms, T0 + 31 * DAY);
        // Studio หมดก่อน Pro ยังเหลือ สิทธิ์จริงกลับไป Pro
        assert_eq!(effective_plan_index(&existing, T0 + 2 * DAY), Some(1));
        assert_eq!(effective_plan_index(&existing, T0 + 31 * DAY), None);
        let longer_pro = vec![
            sub(PlanId::Studio, "active", T0, T0 + 30 * DAY),
            sub(PlanId::Pro, "active", T0, T0 + 90 * DAY),
        ];
        assert_eq!(effective_plan_index(&longer_pro, T0 + 31 * DAY), Some(1));
    }

    #[test]
    fn expired_or_free_never_stacks() {
        // ซื้อใหม่หลังหมดอายุเริ่มนับจากวันนี้ ไม่ต่อจากของเก่า ตรงเทสต์ฝั่ง Node
        let existing = vec![sub(PlanId::Pro, "active", T0, T0 + 30 * DAY)];
        let w = compute_stacked_window(&existing, PlanId::Pro, T0 + 40 * DAY).unwrap();
        assert_eq!(w.mode, StackMode::New);
        assert_eq!(w.expires_at_ms, T0 + 70 * DAY);
        // หมดอายุพอดีตอนนี้ก็นับว่าหมดแล้วทั้งสองฝั่ง
        let w = compute_stacked_window(&existing, PlanId::Pro, T0 + 30 * DAY).unwrap();
        assert_eq!(w.mode, StackMode::New);
        assert!(expire_due(&existing[0], T0 + 30 * DAY));
        assert!(!expire_due(&existing[0], T0 + 30 * DAY - 1));
        // แพ็กฟรีซื้อไม่ได้ รหัสแปลกอ่านไม่ออก
        let err = compute_stacked_window(&[], PlanId::Free, T0).unwrap_err();
        assert_eq!(err.code, "invalid_plan");
        assert_eq!(PlanId::parse(" Pro "), Some(PlanId::Pro));
        assert_eq!(PlanId::parse("gold"), None);
    }

    #[test]
    fn days_left_and_expiring_soon_match_node() {
        assert_eq!(days_left(T0 + 30 * DAY, T0), 30);
        assert_eq!(days_left(T0 + DAY / 2, T0), 1);
        assert_eq!(days_left(T0, T0), 0);
        assert_eq!(days_left(T0 - DAY, T0), 0);
        // เตือนล่วงหน้า 3 วัน: เหลือ 2 วันเตือน เหลือ 10 วันยังไม่เตือน
        let s = sub(PlanId::Pro, "active", T0, T0 + 30 * DAY);
        assert!(expiring_soon(&s, 3, T0 + 28 * DAY));
        assert!(!expiring_soon(&s, 3, T0 + 20 * DAY));
        // แพ็กเข้าคิวที่ยังไม่เริ่มไม่เตือน แม้วันหมดอายุอยู่ในกรอบ
        let queued = sub(PlanId::Pro, "active", T0 + 30 * DAY, T0 + 32 * DAY);
        assert!(!expiring_soon(&queued, 3, T0 + 30 * DAY - 1));
        // จำนวนวัน 0 ใช้ค่าเดิม 3 วันแบบฝั่ง Node
        assert!(expiring_soon(&s, 0, T0 + 28 * DAY));
    }

    #[test]
    fn revoke_shrinks_extension_but_not_below_now() {
        // แถวหลักหมด T0+60 ออเดอร์ต่ออายุเคยเพิ่มช่วง T0+30 ถึง T0+60
        assert_eq!(
            shrunk_expiry_after_revoke(T0 + 60 * DAY, T0 + 30 * DAY, T0 + 60 * DAY, T0 + DAY),
            T0 + 30 * DAY
        );
        // หดแล้วต่ำกว่าปัจจุบัน ให้หยุดที่ปัจจุบัน
        assert_eq!(
            shrunk_expiry_after_revoke(T0 + 35 * DAY, T0 + 30 * DAY, T0 + 60 * DAY, T0 + 20 * DAY),
            T0 + 20 * DAY
        );
        // ช่วงต่ออายุไม่ถูกต้อง ไม่แตะวันหมดอายุเดิม
        assert_eq!(
            shrunk_expiry_after_revoke(T0 + 60 * DAY, T0 + 60 * DAY, T0 + 30 * DAY, T0),
            T0 + 60 * DAY
        );
    }

    #[test]
    fn guild_limit_blocks_new_guild_but_not_renewal() {
        // Pro ถือได้ 3 เซิร์ฟเวอร์พร้อมกัน ตรงเทสต์ guildLimit ฝั่ง Node
        assert!(guild_slot_allowed(PlanId::Pro, false, 2));
        assert!(!guild_slot_allowed(PlanId::Pro, false, 3));
        assert!(guild_slot_allowed(PlanId::Pro, true, 3));
        assert!(guild_slot_allowed(PlanId::Studio, false, 9));
        assert!(!guild_slot_allowed(PlanId::Studio, false, 10));
    }
}
