// commerce_shadow.rs — ตัวเทียบพฤติกรรมร้านในโหมดเงา (shadow parity)
//
// คำนวณซ้ำการตัดสินใจฝั่ง Node จากอินพุตชุดเดียวกัน แล้วเทียบกับผลที่ Node
// ตัดสินจริง เพื่อพิสูจน์ว่าสองฝั่งคิดตรงกันก่อนสลับเจ้าของข้อมูล
// โมดูลนี้อ่านอย่างเดียวล้วน: ไม่ตัดเงิน ไม่เปิดสิทธิ์ ไม่แตะสต็อก/คูปองจริง
// เงินจริงกับสิทธิ์จริงยังอยู่กับ Node ทั้งหมด (lib/store.js, lib/coupons.js,
// lib/orderFinalize.js, lib/storeExtensions.js) ย้อนกลับ = ไม่เรียกใช้
//
// แต่ละสายคืน Verdict รูปเดียวกัน:
// - ok: Node ควรอนุญาต/ทำสำเร็จหรือไม่
// - code: รหัสเหตุผลคงที่ไว้เทียบข้ามฝั่ง (ไม่ใช่ข้อความโชว์ผู้ใช้)
// - amount_satang / secondary_satang: ตัวเลขหลัก/รองของสายนั้น (ดูคอมเมนต์รายฟังก์ชัน)
// - status: สถานะปลายทางที่คาด เช่น สถานะออเดอร์หลังจ่าย
// - risk_flags: พฤติกรรมเดิมที่ตรงกันแต่เสี่ยง เงาต้องโชว์ให้เห็น ไม่กลบเงียบ

/// ผลคำนวณฝั่ง Rust สำหรับเทียบกับ Node
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verdict {
    pub ok: bool,
    pub code: &'static str,
    pub amount_satang: i64,
    pub secondary_satang: i64,
    pub status: String,
    pub risk_flags: Vec<&'static str>,
}

impl Verdict {
    fn reject(code: &'static str) -> Self {
        Verdict {
            ok: false,
            code,
            amount_satang: 0,
            secondary_satang: 0,
            status: String::new(),
            risk_flags: Vec::new(),
        }
    }
    fn accept(code: &'static str, amount_satang: i64, secondary_satang: i64, status: String) -> Self {
        Verdict { ok: true, code, amount_satang, secondary_satang, status, risk_flags: Vec::new() }
    }
}

/// ผลที่ Node ตัดสินจริง ส่งเข้ามาเทียบ (ช่องไหนไม่ส่ง = ไม่เทียบช่องนั้น)
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Observed {
    pub ok: Option<bool>,
    pub amount_satang: Option<i64>,
    pub secondary_satang: Option<i64>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldDiff {
    pub field: &'static str,
    pub node: String,
    pub rust: String,
}

/// เทียบผล Node กับผล Rust ทีละช่อง คืนเฉพาะช่องที่ไม่ตรง
pub fn diff_verdict(verdict: &Verdict, observed: &Observed) -> Vec<FieldDiff> {
    let mut diffs = Vec::new();
    if let Some(ok) = observed.ok {
        if ok != verdict.ok {
            diffs.push(FieldDiff { field: "ok", node: ok.to_string(), rust: verdict.ok.to_string() });
        }
    }
    if let Some(amount) = observed.amount_satang {
        if amount != verdict.amount_satang {
            diffs.push(FieldDiff {
                field: "amount_satang",
                node: amount.to_string(),
                rust: verdict.amount_satang.to_string(),
            });
        }
    }
    if let Some(secondary) = observed.secondary_satang {
        if secondary != verdict.secondary_satang {
            diffs.push(FieldDiff {
                field: "secondary_satang",
                node: secondary.to_string(),
                rust: verdict.secondary_satang.to_string(),
            });
        }
    }
    if let Some(status) = &observed.status {
        if *status != verdict.status {
            diffs.push(FieldDiff { field: "status", node: status.clone(), rust: verdict.status.clone() });
        }
    }
    diffs
}

/// Discord ID 15–22 หลัก ตรง regex ที่ Node ใช้ทุกจุดตัดสินเงิน
pub fn valid_discord_id(id: &str) -> bool {
    let id = id.trim();
    (15..=22).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

/// เพดานปรับยอดครั้งเดียว ±100,000 บาท ตรง adjustBotBalance
pub const MAX_ADJUST_SATANG: i64 = 10_000_000;

/// กระเป๋า: ปรับยอด (เติม/หัก/แอดมินแก้) ตรง adjustBotBalance ใน lib/store.js
/// amount = ยอดคงเหลือหลังปรับ, secondary = ยอดก่อนปรับ
pub fn wallet_adjust(user_id: &str, balance_satang: i64, delta_satang: i64) -> Verdict {
    if !valid_discord_id(user_id) {
        return Verdict::reject("invalid_user_id");
    }
    if delta_satang == 0 || delta_satang.abs() > MAX_ADJUST_SATANG {
        return Verdict::reject("invalid_amount");
    }
    let previous = balance_satang.max(0);
    let next = previous + delta_satang;
    if next < 0 {
        let mut v = Verdict::reject("insufficient_balance");
        v.secondary_satang = previous;
        return v;
    }
    Verdict::accept("adjusted", next, previous, String::new())
}

/// กระเป๋า: จ่ายออเดอร์ด้วยยอดกระเป๋า ตรง payOrderWithWallet ใน lib/store.js
/// ลำดับเช็กเดียวกับ Node: ด่านส่งของ/สต็อกก่อน แล้วออเดอร์ยศเซิร์ฟ แล้วตัวตน
/// แล้วคงเหลือ แล้วจึงยอดพอไหม เครดิตทดสอบถูกใช้ก่อนเสมอและทำให้ทั้งใบเป็น
/// ออเดอร์ทดสอบเมื่อแตะเครดิต TEST แม้เพียงบางส่วน
/// amount = ยอดคงเหลือที่ต้องจ่าย, secondary = เครดิตทดสอบที่ใช้,
/// status = "test" เมื่อแตะเครดิตทดสอบ ไม่งั้น "real"
#[allow(clippy::too_many_arguments)]
pub fn wallet_pay_order(
    user_id: &str,
    order_status: &str,
    order_source: &str,
    stock_ok: bool,
    price_satang: i64,
    paid_satang: i64,
    balance_satang: i64,
    test_credit_satang: i64,
) -> Verdict {
    if order_status == "delivered" || order_status == "cancelled" {
        return Verdict::reject("order_terminal");
    }
    if !stock_ok {
        return Verdict::reject("out_of_stock");
    }
    if order_source == "guild_role" {
        return Verdict::reject("guild_role_not_wallet_payable");
    }
    if !valid_discord_id(user_id) {
        return Verdict::reject("invalid_user_id");
    }
    let remaining = (price_satang - paid_satang).max(0);
    if remaining <= 0 {
        return Verdict::reject("already_paid");
    }
    if balance_satang.max(0) < remaining {
        let mut v = Verdict::reject("insufficient_balance");
        v.amount_satang = remaining;
        return v;
    }
    let test_used = remaining.min(test_credit_satang.max(0));
    let status = if test_used > 0 { "test" } else { "real" }.to_string();
    let mut v = Verdict::accept("wallet_paid", remaining, test_used, status);
    if test_used > 0 && test_used < remaining {
        // จ่ายผสมเครดิตทดสอบกับเงินจริง: Node แยกทั้งใบออกจากยอดจริง
        v.risk_flags.push("mixed_test_and_real_credit_order_excluded_from_revenue");
    }
    v
}

/// ออเดอร์: บันทึกการจ่ายหนึ่งครั้ง ตรง recordVoucherOrderPayment ใน lib/store.js
/// จ่ายเกินได้ไม่เพดาน, มัดจำ 50% งวดแรกครบแล้วยกยอดรวมเป็นราคาเต็มและค้างงวดท้าย
/// deliver_status คือสถานะหลังส่งของที่ผู้เรียกคำนวณจากสต็อก ("delivered"/"paid")
/// amount = ยอดจ่ายสะสมหลังครั้งนี้, secondary = ราคาที่ใช้เทียบหลังครั้งนี้,
/// status = สถานะออเดอร์ปลายทาง
#[allow(clippy::too_many_arguments)]
pub fn order_payment(
    order_status: &str,
    price_satang: i64,
    paid_satang: i64,
    amount_satang: i64,
    deposit_50: bool,
    deposit_paid: bool,
    full_price_satang: i64,
    deliver_status: &str,
) -> Verdict {
    if order_status == "delivered" || order_status == "cancelled" {
        return Verdict::reject("order_terminal");
    }
    let next_paid = paid_satang.max(0) + amount_satang;
    let mut next_price = price_satang;
    let mut next_status = order_status.to_string();
    if deposit_50 && !deposit_paid && next_paid >= price_satang {
        if full_price_satang > next_paid {
            next_price = full_price_satang;
            next_status = "paid".to_string();
        } else {
            next_status = deliver_status.to_string();
        }
    } else if next_paid >= next_price {
        next_status = deliver_status.to_string();
    }
    let mut v = Verdict::accept("payment_recorded", next_paid, next_price, next_status);
    if amount_satang < 0 {
        // Node ไม่กันยอดจ่ายติดลบในฟังก์ชันนี้ เงาต้องติดธงไว้ให้เห็น
        v.risk_flags.push("negative_payment_amount_not_guarded_in_node");
    }
    if next_paid > next_price && next_price > 0 {
        v.risk_flags.push("overpayment_accepted_without_cap");
    }
    v
}

/// ออเดอร์: คืนเงินเข้ากระเป๋า ตรง refundOrderToWallet ใน lib/storeExtensions.js
/// ยอดคืนใช้ paidAmount ก่อน ถ้าเป็น 0 ตกไปใช้ price (พฤติกรรม `||` เดิมของ Node)
/// amount = ยอดคืน, status = "cancelled"
pub fn refund_order(
    order_status: &str,
    already_refunded: bool,
    user_id: &str,
    paid_satang: i64,
    price_satang: i64,
) -> Verdict {
    if already_refunded {
        return Verdict::reject("already_refunded");
    }
    if order_status != "paid" && order_status != "delivered" {
        return Verdict::reject("not_paid");
    }
    if !valid_discord_id(user_id) {
        return Verdict::reject("missing_refund_target");
    }
    let base = if paid_satang != 0 { paid_satang } else { price_satang };
    let refund = base.max(0);
    if refund <= 0 {
        return Verdict::reject("nothing_to_refund");
    }
    let mut v = Verdict::accept("refunded", refund, 0, "cancelled".to_string());
    if paid_satang == 0 && price_satang > 0 {
        v.risk_flags.push("refund_amount_fell_back_to_price_when_paid_is_zero");
    }
    v
}

/// คูปองหนึ่งใบสำหรับเทียบเงา เปอร์เซ็นต์เก็บเป็นร้อยละคูณร้อย (1250 = 12.5%)
/// เพราะ Node รับส่วนลดทศนิยมสองตำแหน่ง ตัวเทียบเดิมใน commerce_guard
/// รับเปอร์เซ็นต์จำนวนเต็มเท่านั้น จุดนี้คือช่องว่างที่สายนี้ปิด
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CouponCase {
    pub percent_x100: Option<i64>,
    pub fixed_satang: Option<i64>,
    pub min_spend_satang: i64,
    pub max_discount_satang: i64,
    pub max_uses: i64,
    pub used_count: i64,
    /// จำนวนครั้งหลัง Node บวกสิทธิ์ตอนสร้างออเดอร์ ถ้าส่งมา ใช้จับเคสเกินเพดานจากแข่งกันกด
    pub used_count_after: Option<i64>,
    pub active: bool,
    pub expires_at_ms: Option<i64>,
    /// เซิร์ฟเวอร์เจ้าของคูปอง ว่าง = คูปองร้านหลัก
    pub coupon_guild_id: String,
    /// เซิร์ฟเวอร์ที่กำลังใช้คูปอง ว่าง = หน้าร้านหลัก (ตรง previewCoupon)
    pub target_guild_id: String,
}

/// คูปอง: คิดส่วนลด + การจองสิทธิ์ตอนสร้างออเดอร์
/// ตรง computeCouponDiscount + previewCoupon + การบวก used_count ใน createWebOrder
/// คูปองข้ามเซิร์ฟเวอร์ถือว่าไม่พบ, ยอดจ่ายจริงเหลืออย่างน้อย 1 บาทเมื่อราคาเกิน 1 บาท
/// amount = ส่วนลด, secondary = ยอดจ่ายจริง
pub fn coupon_claim(price_satang: i64, coupon: Option<&CouponCase>, now_ms: i64) -> Verdict {
    let price = price_satang.max(0);
    let Some(c) = coupon else {
        return Verdict::reject("coupon_not_found");
    };
    if c.coupon_guild_id.trim() != c.target_guild_id.trim() {
        return Verdict::reject("coupon_not_found");
    }
    if !c.active {
        return Verdict::reject("coupon_inactive");
    }
    if let Some(exp) = c.expires_at_ms {
        if exp < now_ms {
            return Verdict::reject("coupon_expired");
        }
    }
    if c.used_count >= c.max_uses {
        return Verdict::reject("coupon_exhausted");
    }
    if price < c.min_spend_satang {
        return Verdict::reject("coupon_below_min_spend");
    }
    let mut discount = match (c.percent_x100, c.fixed_satang) {
        (Some(px), _) => (price.saturating_mul(px) + 5_000) / 10_000,
        (None, Some(fixed)) => fixed,
        (None, None) => 0,
    };
    if c.percent_x100.is_some() && c.max_discount_satang > 0 && discount > c.max_discount_satang {
        discount = c.max_discount_satang;
    }
    let max_allowed = if price > 100 { price - 100 } else { price };
    discount = discount.clamp(0, max_allowed);
    let mut v = Verdict::accept("coupon_applied", discount, (price - discount).max(0), String::new());
    // Node บวก used_count ทันทีตอนสร้างออเดอร์ก่อนจ่าย และไม่มีจุดคืนสิทธิ์
    // เมื่อออเดอร์ถูกยกเลิก/หมดอายุ เงาติดธงทุกเคสที่จองสำเร็จให้เห็นต้นทุนนี้
    v.risk_flags.push("coupon_use_consumed_at_order_creation_before_payment");
    if let Some(after) = c.used_count_after {
        if after > c.max_uses {
            v.risk_flags.push("coupon_used_count_exceeded_max_uses_race");
        }
    }
    v
}

/// บรรทัดสินค้าในออเดอร์หนึ่งชิ้น (Node นับชิ้นละหนึ่งหน่วย ไม่มีจำนวนต่อบรรทัด)
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StockLine {
    pub product_id: String,
    /// "stock" / "decos" / "guild_role" สองอย่างหลังไม่กินสต็อกคีย์
    pub source: String,
    pub exists: bool,
    pub unlimited: bool,
    pub available: i64,
}

/// สต็อก: ด่านก่อนตัดเงิน ตรง canAutoDeliverOrder + เช็กตอนสร้างออเดอร์
/// สินค้าซ้ำรวมจำนวนก่อนเทียบ สินค้าไม่จำกัดผ่านเสมอ
/// amount = จำนวนที่ขาดมากสุด, status = รหัสสินค้าที่ขาด/หายตัวแรก
pub fn stock_check(lines: &[StockLine]) -> Verdict {
    let mut wanted: Vec<(&str, i64, &StockLine)> = Vec::new();
    for line in lines {
        if line.source == "decos" || line.source == "guild_role" {
            continue;
        }
        if let Some(entry) = wanted.iter_mut().find(|(id, _, _)| *id == line.product_id) {
            entry.1 += 1;
        } else {
            wanted.push((&line.product_id, 1, line));
        }
    }
    for (id, qty, line) in wanted {
        if !line.exists {
            let mut v = Verdict::reject("product_missing");
            v.status = id.to_string();
            return v;
        }
        if !line.unlimited && line.available < qty {
            let mut v = Verdict::reject("out_of_stock");
            v.amount_satang = qty - line.available.max(0);
            v.status = id.to_string();
            return v;
        }
    }
    Verdict::accept("stock_available", 0, 0, String::new())
}

/// สต็อก: แผนส่งของ ตรง deliverStockItemsForOrder
/// คีย์ถูกหยิบชิ้นละหนึ่ง มี decos ปนสถานะค้าง "paid" รอส่งมือ
/// ไม่มีบรรทัดส่งเลยก็ "paid" ไม่ใช่ "delivered"
/// amount = จำนวนคีย์ที่จะถูกใช้, status = สถานะปลายทาง
pub fn stock_delivery(lines: &[StockLine]) -> Verdict {
    let mut keys = 0i64;
    let mut has_decos = false;
    let mut has_line = false;
    let mut remaining: Vec<(&str, i64)> = Vec::new();
    let mut risk_flags = Vec::new();
    for line in lines {
        match line.source.as_str() {
            "decos" => has_decos = true,
            "guild_role" => has_line = true,
            _ => {
                if line.unlimited {
                    has_line = true;
                    continue;
                }
                let left = match remaining.iter_mut().find(|(id, _)| *id == line.product_id) {
                    Some(entry) => &mut entry.1,
                    None => {
                        remaining.push((&line.product_id, line.available.max(0)));
                        &mut remaining.last_mut().unwrap().1
                    }
                };
                if *left > 0 {
                    *left -= 1;
                    keys += 1;
                    has_line = true;
                } else {
                    // ด่านก่อนตัดเงินควรกันไว้แล้ว ถ้ามาถึงจุดนี้ Node เงียบ
                    // ไม่ส่งคีย์ชิ้นนั้นแต่ยังปิดออเดอร์ เงาต้องติดธง
                    risk_flags.push("delivery_stock_empty_silently_skipped_in_node");
                }
            }
        }
    }
    let status = if has_decos || !has_line { "paid" } else { "delivered" }.to_string();
    let mut v = Verdict::accept("delivery_planned", keys, 0, status);
    v.risk_flags = risk_flags;
    v
}

/// ชิ้นในออเดอร์สำหรับด่านเปิดแพ็ก ชนิดตัดสินจากแคตตาล็อกฝั่ง Node
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackItem {
    pub product_id: String,
    /// "plan" แพ็กสมาชิก / "ai_pack" แพ็ก AI ล้วน / "other" สินค้าธรรมดา
    pub kind: String,
    pub monthly_token_limit: i64,
}

/// แพ็ก: ด่านเปิดสิทธิ์หลังจ่าย ตรง finalizeOrderEntitlements ใน lib/orderFinalize.js
/// เปิดเฉพาะออเดอร์จ่ายครบ ไม่คืนเงิน ยอดจ่ายขาดได้ไม่เกิน 1 สตางค์
/// สินค้าซ้ำนับครั้งเดียว แพ็ก AI หลายใบเปิดชั้นสูงสุดใบเดียวและเปิดก่อนแพ็กสมาชิก
/// amount = จำนวนสิทธิ์ที่จะเปิด, status = รหัสสินค้าที่เปิดเรียงตามลำดับคั่นด้วยคอมมา
/// หรือเหตุผลที่ข้ามเมื่อ ok เป็น false อยู่ใน code
pub fn pack_gate(
    has_ref: bool,
    order_status: &str,
    refunded: bool,
    price_satang: i64,
    paid_satang: i64,
    items: &[PackItem],
) -> Verdict {
    if !has_ref {
        return Verdict::reject("missing_order");
    }
    if order_status != "paid" && order_status != "delivered" {
        return Verdict::reject("not_paid");
    }
    if refunded {
        return Verdict::reject("refunded");
    }
    if price_satang <= 0 || paid_satang < price_satang - 1 {
        return Verdict::reject("underpaid");
    }
    let mut seen: Vec<&str> = Vec::new();
    let mut plans: Vec<&PackItem> = Vec::new();
    let mut ai_packs: Vec<&PackItem> = Vec::new();
    for item in items {
        if item.product_id.is_empty() || seen.contains(&item.product_id.as_str()) {
            continue;
        }
        seen.push(&item.product_id);
        match item.kind.as_str() {
            "plan" => plans.push(item),
            "ai_pack" => ai_packs.push(item),
            _ => {}
        }
    }
    ai_packs.sort_by_key(|p| std::cmp::Reverse(p.monthly_token_limit));
    let mut grants: Vec<&str> = Vec::new();
    if let Some(top) = ai_packs.first() {
        grants.push(&top.product_id);
    }
    for plan in &plans {
        grants.push(&plan.product_id);
    }
    let mut v = Verdict::accept(
        "entitlements_planned",
        grants.len() as i64,
        0,
        grants.join(","),
    );
    if plans.len() > 1 {
        // Node เปิดแพ็กที่สองในออเดอร์เดียวไม่ได้เพราะ source_order_ref ชนกัน
        // ต้องเป็นงานค้างแจ้งแอดมิน ไม่ใช่เปิดสำเร็จเงียบ ๆ
        v.risk_flags.push("multi_plan_order_second_plan_needs_admin_in_node");
    }
    if ai_packs.len() > 1 {
        v.risk_flags.push("only_highest_ai_pack_granted_lower_packs_dropped");
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    const USER: &str = "123456789012345678";

    #[test]
    fn wallet_adjust_matches_node_bounds() {
        let v = wallet_adjust(USER, 20_000, -13_410);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 6_590);
        assert_eq!(v.secondary_satang, 20_000);
        assert_eq!(wallet_adjust(USER, 100, -101).code, "insufficient_balance");
        assert_eq!(wallet_adjust(USER, 0, 0).code, "invalid_amount");
        assert_eq!(wallet_adjust(USER, 0, MAX_ADJUST_SATANG + 1).code, "invalid_amount");
        assert!(wallet_adjust(USER, 0, MAX_ADJUST_SATANG).ok);
        assert_eq!(wallet_adjust("123", 0, 100).code, "invalid_user_id");
    }

    #[test]
    fn wallet_pay_order_gates_in_node_order() {
        // ออเดอร์ยศเซิร์ฟหักกระเป๋าร้านหลักไม่ได้ แม้ยอดพอ
        let v = wallet_pay_order(USER, "pending_payment", "guild_role", true, 10_000, 0, 99_000, 0);
        assert_eq!(v.code, "guild_role_not_wallet_payable");
        // สต็อกหมดมาก่อนเรื่องยอด และยังไม่ตัดเงิน
        let v = wallet_pay_order(USER, "pending_payment", "stock", false, 10_000, 0, 0, 0);
        assert_eq!(v.code, "out_of_stock");
        assert_eq!(
            wallet_pay_order(USER, "delivered", "stock", true, 10_000, 0, 99_000, 0).code,
            "order_terminal"
        );
        assert_eq!(
            wallet_pay_order(USER, "paid", "stock", true, 10_000, 10_000, 99_000, 0).code,
            "already_paid"
        );
        let v = wallet_pay_order(USER, "pending_payment", "stock", true, 10_000, 4_000, 5_999, 0);
        assert_eq!(v.code, "insufficient_balance");
        assert_eq!(v.amount_satang, 6_000);
    }

    #[test]
    fn wallet_pay_order_test_credit_marks_whole_order() {
        let v = wallet_pay_order(USER, "pending_payment", "stock", true, 13_410, 0, 20_000, 20_000);
        assert!(v.ok);
        assert_eq!(v.status, "test");
        assert_eq!(v.secondary_satang, 13_410);
        // เครดิตทดสอบบางส่วน: ทั้งใบหลุดจากยอดจริง ต้องติดธง
        let v = wallet_pay_order(USER, "pending_payment", "stock", true, 10_000, 0, 20_000, 3_000);
        assert_eq!(v.status, "test");
        assert_eq!(v.secondary_satang, 3_000);
        assert!(v.risk_flags.contains(&"mixed_test_and_real_credit_order_excluded_from_revenue"));
        let v = wallet_pay_order(USER, "pending_payment", "stock", true, 10_000, 0, 20_000, 0);
        assert_eq!(v.status, "real");
    }

    #[test]
    fn order_payment_partial_full_and_deposit() {
        let v = order_payment("pending_payment", 10_000, 0, 4_000, false, false, 10_000, "delivered");
        assert_eq!(v.status, "pending_payment");
        assert_eq!(v.amount_satang, 4_000);
        let v = order_payment("pending_payment", 10_000, 4_000, 6_000, false, false, 10_000, "delivered");
        assert_eq!(v.status, "delivered");
        // มัดจำงวดแรกครบ: ราคายกเป็นเต็ม สถานะ paid ค้างงวดท้าย
        let v = order_payment("pending_payment", 5_000, 0, 5_000, true, false, 10_000, "delivered");
        assert_eq!(v.status, "paid");
        assert_eq!(v.secondary_satang, 10_000);
        // จ่ายเกินรับได้แต่ติดธง ยอดติดลบก็ติดธง
        let v = order_payment("pending_payment", 10_000, 0, 12_000, false, false, 10_000, "delivered");
        assert!(v.risk_flags.contains(&"overpayment_accepted_without_cap"));
        let v = order_payment("pending_payment", 10_000, 5_000, -1_000, false, false, 10_000, "delivered");
        assert!(v.risk_flags.contains(&"negative_payment_amount_not_guarded_in_node"));
        assert_eq!(
            order_payment("cancelled", 10_000, 0, 10_000, false, false, 10_000, "delivered").code,
            "order_terminal"
        );
    }

    #[test]
    fn refund_order_matches_node_gate_and_fallback() {
        let v = refund_order("delivered", false, USER, 13_410, 13_410);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 13_410);
        assert_eq!(v.status, "cancelled");
        assert_eq!(refund_order("paid", true, USER, 100, 100).code, "already_refunded");
        assert_eq!(refund_order("pending_payment", false, USER, 0, 100).code, "not_paid");
        assert_eq!(refund_order("paid", false, "", 100, 100).code, "missing_refund_target");
        // paid เป็น 0 ตกไปใช้ price ตามพฤติกรรมเดิม และต้องติดธง
        let v = refund_order("paid", false, USER, 0, 9_900);
        assert_eq!(v.amount_satang, 9_900);
        assert!(v.risk_flags.contains(&"refund_amount_fell_back_to_price_when_paid_is_zero"));
    }

    fn coupon() -> CouponCase {
        CouponCase {
            percent_x100: Some(1_250), // 12.5%
            fixed_satang: None,
            min_spend_satang: 10_000,
            max_discount_satang: 0,
            max_uses: 10,
            used_count: 3,
            used_count_after: None,
            active: true,
            expires_at_ms: None,
            coupon_guild_id: String::new(),
            target_guild_id: String::new(),
        }
    }

    #[test]
    fn coupon_fractional_percent_matches_node_rounding() {
        // Node: 200 บาท ลด 12.5% = 25 บาท เหลือ 175
        let v = coupon_claim(20_000, Some(&coupon()), 0);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 2_500);
        assert_eq!(v.secondary_satang, 17_500);
        // 99.99 บาท ลด 12.5% = 12.49875 ปัดเป็น 12.50 บาท
        let mut c = coupon();
        c.min_spend_satang = 0;
        let v = coupon_claim(9_999, Some(&c), 0);
        assert_eq!(v.amount_satang, 1_250);
        assert!(v.risk_flags.contains(&"coupon_use_consumed_at_order_creation_before_payment"));
    }

    #[test]
    fn coupon_scope_expiry_and_race_flags() {
        // คูปองของเซิร์ฟเวอร์อื่นใช้ที่ร้านหลักไม่ได้ ถือว่าไม่พบ
        let mut c = coupon();
        c.coupon_guild_id = "999999999999999999".into();
        assert_eq!(coupon_claim(20_000, Some(&c), 0).code, "coupon_not_found");
        c.target_guild_id = "999999999999999999".into();
        assert!(coupon_claim(20_000, Some(&c), 0).ok);
        // หมดอายุพอดีวินาทียังใช้ได้ (Node ใช้ < ไม่ใช่ <=)
        let mut c = coupon();
        c.expires_at_ms = Some(1_000);
        assert!(coupon_claim(20_000, Some(&c), 1_000).ok);
        assert_eq!(coupon_claim(20_000, Some(&c), 1_001).code, "coupon_expired");
        // แข่งกันกดจน used_count ทะลุเพดาน ต้องติดธง
        let mut c = coupon();
        c.used_count = 9;
        c.used_count_after = Some(11);
        let v = coupon_claim(20_000, Some(&c), 0);
        assert!(v.risk_flags.contains(&"coupon_used_count_exceeded_max_uses_race"));
        // ส่วนลดคงที่ก้อนใหญ่ ยอดจ่ายจริงเหลือ 1 บาท
        let mut c = coupon();
        c.percent_x100 = None;
        c.fixed_satang = Some(50_000);
        c.min_spend_satang = 0;
        let v = coupon_claim(15_000, Some(&c), 0);
        assert_eq!(v.secondary_satang, 100);
    }

    fn line(id: &str, source: &str, available: i64) -> StockLine {
        StockLine {
            product_id: id.into(),
            source: source.into(),
            exists: true,
            unlimited: false,
            available,
        }
    }

    #[test]
    fn stock_check_counts_duplicates_and_exempts_non_stock() {
        let lines = vec![line("a", "stock", 1), line("a", "stock", 1)];
        let v = stock_check(&lines);
        assert_eq!(v.code, "out_of_stock");
        assert_eq!(v.amount_satang, 1);
        assert_eq!(v.status, "a");
        let mut unlimited = line("b", "stock", 0);
        unlimited.unlimited = true;
        let lines = vec![unlimited, line("c", "decos", 0), line("d", "guild_role", 0)];
        assert!(stock_check(&lines).ok);
        let mut missing = line("x", "stock", 5);
        missing.exists = false;
        assert_eq!(stock_check(&[missing]).code, "product_missing");
    }

    #[test]
    fn stock_delivery_plan_status_and_silent_skip_flag() {
        let lines = vec![line("a", "stock", 2), line("a", "stock", 2)];
        let v = stock_delivery(&lines);
        assert_eq!(v.amount_satang, 2);
        assert_eq!(v.status, "delivered");
        // มี decos ปน ค้าง paid รอส่งมือ แม้คีย์ส่งครบ
        let lines = vec![line("a", "stock", 1), line("c", "decos", 0)];
        assert_eq!(stock_delivery(&lines).status, "paid");
        // สต็อกหมดตอนส่ง: Node ข้ามเงียบ ไม่มีบรรทัดส่ง สถานะ paid และติดธง
        let v = stock_delivery(&[line("a", "stock", 0)]);
        assert_eq!(v.amount_satang, 0);
        assert_eq!(v.status, "paid");
        assert!(v.risk_flags.contains(&"delivery_stock_empty_silently_skipped_in_node"));
    }

    fn pack(id: &str, kind: &str, tokens: i64) -> PackItem {
        PackItem { product_id: id.into(), kind: kind.into(), monthly_token_limit: tokens }
    }

    #[test]
    fn pack_gate_matches_order_finalize_rules() {
        assert_eq!(pack_gate(false, "paid", false, 100, 100, &[]).code, "missing_order");
        assert_eq!(pack_gate(true, "pending_payment", false, 100, 100, &[]).code, "not_paid");
        assert_eq!(pack_gate(true, "paid", true, 100, 100, &[]).code, "refunded");
        // ขาดเกิน 1 สตางค์ไม่เปิด ขาดพอดี 1 สตางค์เปิดได้
        assert_eq!(pack_gate(true, "paid", false, 10_000, 9_998, &[]).code, "underpaid");
        assert!(pack_gate(true, "paid", false, 10_000, 9_999, &[]).ok);
        // แพ็ก AI เปิดชั้นสูงสุดใบเดียวก่อน แล้วแพ็กสมาชิก สินค้าซ้ำนับครั้งเดียว
        let items = vec![
            pack("ai_starter_50k", "ai_pack", 50_000),
            pack("plan_pro_30d", "plan", 0),
            pack("ai_pro_250k", "ai_pack", 250_000),
            pack("plan_pro_30d", "plan", 0),
            pack("deco_x", "other", 0),
        ];
        let v = pack_gate(true, "delivered", false, 10_000, 10_000, &items);
        assert_eq!(v.amount_satang, 2);
        assert_eq!(v.status, "ai_pro_250k,plan_pro_30d");
        assert!(v.risk_flags.contains(&"only_highest_ai_pack_granted_lower_packs_dropped"));
        // หลายแพ็กสมาชิกในใบเดียว แพ็กหลังต้องเป็นงานค้างแอดมิน
        let items = vec![pack("plan_pro_30d", "plan", 0), pack("plan_studio_30d", "plan", 0)];
        let v = pack_gate(true, "paid", false, 10_000, 10_000, &items);
        assert!(v.risk_flags.contains(&"multi_plan_order_second_plan_needs_admin_in_node"));
    }

    #[test]
    fn diff_verdict_reports_only_mismatched_fields() {
        let v = wallet_adjust(USER, 20_000, -13_410);
        let same = Observed {
            ok: Some(true),
            amount_satang: Some(6_590),
            secondary_satang: Some(20_000),
            status: Some(String::new()),
        };
        assert!(diff_verdict(&v, &same).is_empty());
        let off = Observed { ok: Some(true), amount_satang: Some(6_591), ..Default::default() };
        let diffs = diff_verdict(&v, &off);
        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].field, "amount_satang");
        assert_eq!(diffs[0].node, "6591");
        assert_eq!(diffs[0].rust, "6590");
        // ไม่ส่งช่องไหนมา ไม่เทียบช่องนั้น
        assert!(diff_verdict(&v, &Observed::default()).is_empty());
    }
}
