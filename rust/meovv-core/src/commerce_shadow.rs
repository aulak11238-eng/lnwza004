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

/// สรุปผลเทียบแยกสาย อ่านอย่างเดียว ไม่ตัดสินเงิน
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomainSummary {
    pub domain: String,
    pub total: usize,
    pub matched: usize,
    pub mismatched: usize,
    pub zero_diff: bool,
    pub risk_flags: Vec<String>,
}

pub fn summarize_by_domain(cases: &[(String, bool, Vec<String>)]) -> Vec<DomainSummary> {
    let mut out: Vec<DomainSummary> = Vec::new();
    for (domain, clean, flags) in cases {
        let entry = match out.iter_mut().find(|e| &e.domain == domain) {
            Some(e) => e,
            None => {
                out.push(DomainSummary {
                    domain: domain.clone(), total: 0, matched: 0, mismatched: 0,
                    zero_diff: true, risk_flags: Vec::new(),
                });
                out.last_mut().expect("just pushed")
            }
        };
        entry.total += 1;
        if *clean { entry.matched += 1; } else { entry.mismatched += 1; }
        entry.zero_diff = entry.mismatched == 0;
        for f in flags {
            if !entry.risk_flags.contains(f) { entry.risk_flags.push(f.clone()); }
        }
    }
    out.sort_by(|a, b| a.domain.cmp(&b.domain));
    out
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
/// แล้วคงเหลือ แล้วจึงยอดพอไหม เครดิตจำลองถูกใช้ก่อนเสมอและทำให้ทั้งใบเป็น
/// ออเดอร์จำลองเมื่อแตะเครดิต TEST แม้เพียงบางส่วน
/// amount = ยอดคงเหลือที่ต้องจ่าย, secondary = เครดิตจำลองที่ใช้,
/// status = "test" เมื่อแตะเครดิตจำลอง ไม่งั้น "real"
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
        // จ่ายผสมเครดิตจำลองกับเงินจริง: Node แยกทั้งใบออกจากยอดจริง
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
    /// สิทธิ์ที่เผาแล้วตอนจ่ายสำเร็จเท่านั้น (รุ่น 2.20)
    pub used_count: i64,
    /// สิทธิ์ที่ออเดอร์รอจ่ายจองค้างไว้ นับรวมกับที่ใช้แล้วกันแย่งสิทธิ์สุดท้าย
    pub reserved_count: i64,
    /// จำนวนครั้งหลังเผา ถ้าส่งมา ใช้จับเคส used_count ทะลุเพดาน
    pub used_count_after: Option<i64>,
    pub active: bool,
    pub expires_at_ms: Option<i64>,
    /// เซิร์ฟเวอร์เจ้าของคูปอง ว่าง = คูปองร้านหลัก
    pub coupon_guild_id: String,
    /// เซิร์ฟเวอร์ที่กำลังใช้คูปอง ว่าง = หน้าร้านหลัก (ตรง previewCoupon)
    pub target_guild_id: String,
}

/// คูปอง: คิดส่วนลด + ด่านสิทธิ์ตอนสร้างออเดอร์
/// ตรง computeCouponDiscount + previewCoupon ในรุ่น 2.20 สร้างออเดอร์แค่จองสิทธิ์
/// ยังไม่เผา เผาตอนจ่ายสำเร็จเท่านั้น (ดู coupon_reservation) ยกเลิก/หมดอายุคืนสิทธิ์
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
    if c.used_count.max(0) + c.reserved_count.max(0) >= c.max_uses {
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
    // รุ่น 2.20 จองสิทธิ์ไว้ก่อน เผาตอนจ่ายสำเร็จ ยกเลิก/หมดอายุคืนสิทธิ์
    // ธงเดิมที่ว่าเผาตั้งแต่สร้างออเดอร์ใช้ไม่ได้แล้ว เงาต้องไม่รายงานผิด
    if c.reserved_count > 0 {
        v.risk_flags.push("coupon_rights_held_by_unpaid_reservations");
    }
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
    /// คีย์ทั้งหมดในคลัง
    pub available: i64,
    /// คีย์ที่ออเดอร์รอจ่ายอื่นจองไว้ (รุ่น 2.20 สต็อกแหล่งเดียว)
    pub reserved: i64,
}

/// สต็อก: ด่านก่อนตัดเงิน ตรง canAutoDeliverOrder + เช็กตอนสร้างออเดอร์
/// สินค้าซ้ำรวมจำนวนก่อนเทียบ สินค้าไม่จำกัดผ่านเสมอ
/// ของที่ขายได้จริงคือคีย์ในคลังลบที่ออเดอร์รอจ่ายอื่นจองไว้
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
        let sellable = line.available.max(0) - line.reserved.max(0);
        if !line.unlimited && sellable < qty {
            let mut v = Verdict::reject("out_of_stock");
            v.amount_satang = qty - sellable.max(0);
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


// ---------------------------------------------------------------------------
// สายที่เพิ่มตามจุดคำนวณรุ่น 2.20: กระเป๋า SQLite คีย์กันซ้ำ การจอง/เผาคูปอง
// ออเดอร์ยศประจำเซิร์ฟ ส่วนลดชุด/VIP มัดจำงานบริการ ออเดอร์หมดอายุ และซองการ์ด
// ทุกสายอ่านอย่างเดียวเหมือนเดิม ไม่ตัดเงิน ไม่เปิดสิทธิ์ ไม่แตะของจริง
// ---------------------------------------------------------------------------

/// กระเป๋า SQLite: ปรับยอดพร้อมคีย์กันซ้ำ ตรง applyDelta ใน lib/walletLedger.cjs
/// คีย์เดิม+ผู้ใช้/จำนวนเดิม คืนผลเดิมไม่ปรับซ้ำ คีย์เดิมแต่ต่างกันคือชนกัน
/// ต่างจาก wallet_adjust ตรงชั้นนี้ไม่มีเพดาน ±100,000 บาท (เพดานอยู่ชั้น adjustBotBalance)
/// amount = ยอดคงเหลือหลังรายการ (เคสซ้ำคือยอดปัจจุบัน) secondary = ยอดก่อนรายการเดิม
/// status = "applied" / "duplicate"
#[allow(clippy::too_many_arguments)]
pub fn wallet_ledger_delta(
    user_id: &str,
    balance_satang: i64,
    delta_satang: i64,
    existing_same_user: bool,
    existing_delta_satang: Option<i64>,
    existing_balance_after_satang: i64,
) -> Verdict {
    if !valid_discord_id(user_id) {
        return Verdict::reject("invalid_user_id");
    }
    if delta_satang == 0 {
        return Verdict::reject("invalid_amount");
    }
    if let Some(existing_delta) = existing_delta_satang {
        if !existing_same_user || existing_delta != delta_satang {
            return Verdict::reject("wallet_idempotency_conflict");
        }
        return Verdict::accept(
            "duplicate",
            balance_satang.max(0),
            existing_balance_after_satang - delta_satang,
            "duplicate".to_string(),
        );
    }
    let previous = balance_satang.max(0);
    let next = previous + delta_satang;
    if next < 0 {
        let mut v = Verdict::reject("insufficient_balance");
        v.secondary_satang = previous;
        return v;
    }
    let mut v = Verdict::accept("applied", next, previous, "applied".to_string());
    if delta_satang.abs() > MAX_ADJUST_SATANG {
        // ชั้น ledger ไม่กันยอดก้อนใหญ่ ผู้เรียกต้องผ่านเพดานชั้นบนก่อนเสมอ
        v.risk_flags.push("ledger_delta_above_adjust_cap_no_cap_in_ledger_layer");
    }
    v
}

/// กระเป๋า: กระทบยอดบัญชีกับผลรวมประวัติ ตรง reconciliation ใน lib/walletLedger.cjs
/// amount = ส่วนต่าง (ยอดบัญชี - ผลรวมประวัติ) secondary = ผลรวมประวัติ
pub fn wallet_reconciliation(balance_satang: i64, ledger_total_satang: i64) -> Verdict {
    let diff = balance_satang - ledger_total_satang;
    if diff == 0 {
        Verdict::accept("reconciled", 0, ledger_total_satang, "ok".to_string())
    } else {
        let mut v = Verdict::reject("reconciliation_diff");
        v.amount_satang = diff;
        v.secondary_satang = ledger_total_satang;
        v.status = "diff".to_string();
        v.risk_flags.push("balance_differs_from_ledger_history_needs_admin_check");
        v
    }
}

/// คูปอง: เปลี่ยนสถานะการจอง ตรง burnCouponForOrder / releaseOrderReservations
/// action "burn" เผาตอนจ่ายสำเร็จครั้งเดียว กดซ้ำไม่เผาซ้ำ
/// action "release" คืนการจองเมื่อยกเลิก/หมดอายุ คูปองที่เผาแล้วไม่คืนสิทธิ์
/// ออเดอร์รุ่นเก่าไม่มีแถวจองและเผาตั้งแต่สร้าง คืน used_count ให้ยกเว้นรหัส VIP_
/// ok = สถานะเปลี่ยนจริงหรือไม่ amount = used_count หลังเปลี่ยน status = สถานะแถวจองปลายทาง
#[allow(clippy::too_many_arguments)]
pub fn coupon_reservation(
    action: &str,
    row_status: &str,
    row_code: &str,
    used_count: i64,
    legacy_restore: bool,
    order_coupon_code: &str,
) -> Verdict {
    let used = used_count.max(0);
    match action {
        "burn" => {
            if row_status == "reserved" && !row_code.trim().is_empty() {
                Verdict::accept("coupon_burned", used + 1, used, "burned".to_string())
            } else {
                let mut v = Verdict::reject("coupon_not_burned");
                v.amount_satang = used;
                v.status = row_status.to_string();
                v
            }
        }
        "release" => {
            if row_status == "reserved" {
                Verdict::accept("coupon_released", used, used, "released".to_string())
            } else if row_status.is_empty()
                && legacy_restore
                && !order_coupon_code.trim().is_empty()
                && !order_coupon_code.starts_with("VIP_")
            {
                Verdict::accept(
                    "legacy_coupon_restored",
                    (used - 1).max(0),
                    used,
                    "legacy_restored".to_string(),
                )
            } else {
                let mut v = Verdict::reject("coupon_not_released");
                v.amount_satang = used;
                v.status = row_status.to_string();
                if row_status == "burned" {
                    v.risk_flags.push("burned_coupon_not_restored_on_release_refund_is_separate");
                }
                v
            }
        }
        _ => Verdict::reject("unknown_coupon_action"),
    }
}

/// ออเดอร์: คีย์กันสร้างซ้ำ ตรง normalizeOrderIdempotencyKey + findIdempotentOrder
/// ไม่ส่งคีย์คือพฤติกรรมเดิม ส่งมาแต่รูปแบบผิดปฏิเสธ คีย์เดิม+คำขอเดิมคืนใบเดิม
/// existing_fingerprint_match: None = ไม่เคยใช้คีย์นี้ Some(true/false) = คำขอเดิม/ต่าง
/// status = "create_new" / "duplicate"
pub fn order_create_idempotency(
    key: &str,
    existing_fingerprint_match: Option<bool>,
    existing_order_found: bool,
) -> Verdict {
    let key = key.trim();
    if key.is_empty() {
        return Verdict::accept("create_new", 0, 0, "create_new".to_string());
    }
    let valid = (16..=128).contains(&key.len())
        && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !valid {
        return Verdict::reject("idempotency_key_invalid");
    }
    match existing_fingerprint_match {
        None => Verdict::accept("create_new", 0, 0, "create_new".to_string()),
        Some(true) if existing_order_found => {
            Verdict::accept("duplicate", 0, 0, "duplicate".to_string())
        }
        Some(_) => Verdict::reject("idempotency_conflict"),
    }
}

/// ออเดอร์ยศประจำเซิร์ฟ: ด่านสร้างใบ ตรง createGuildRoleOrderInner
/// จ่ายเข้าเบอร์ของเซิร์ฟโดยตรง หักกระเป๋าร้านหลักไม่ได้ (ดู wallet_pay_order)
/// คูปองต้องเป็นของเซิร์ฟนั้นและแค่จองสิทธิ์ไว้ เผาตอนจ่ายสำเร็จ
/// amount = ยอดจ่ายจริง secondary = ส่วนลด status = "pending_payment"
#[allow(clippy::too_many_arguments)]
pub fn guild_role_order(
    guild_id: &str,
    role_id: &str,
    contact_present: bool,
    discord_user_id: &str,
    role_item_exists: bool,
    price_satang: i64,
    duration_days: i64,
    coupon: Option<&CouponCase>,
    now_ms: i64,
    guild_test_mode: bool,
) -> Verdict {
    if !valid_discord_id(guild_id) || !valid_discord_id(role_id) {
        return Verdict::reject("invalid_guild_or_role_id");
    }
    if !contact_present {
        return Verdict::reject("missing_contact");
    }
    if !discord_user_id.trim().is_empty() && !valid_discord_id(discord_user_id) {
        return Verdict::reject("invalid_user_id");
    }
    if !role_item_exists || price_satang <= 0 {
        return Verdict::reject("role_item_not_found");
    }
    let (final_price, discount) = match coupon {
        Some(c) => {
            // ขอบเขตคูปองผูกกับเซิร์ฟของออเดอร์เสมอ ไม่เชื่อ target ที่ผู้เรียกส่งมา
            let mut scoped = c.clone();
            scoped.target_guild_id = guild_id.trim().to_string();
            let v = coupon_claim(price_satang, Some(&scoped), now_ms);
            if !v.ok {
                return v;
            }
            (v.secondary_satang, v.amount_satang)
        }
        None => (price_satang, 0),
    };
    let mut v = Verdict::accept(
        "guild_role_order_created",
        final_price,
        discount,
        "pending_payment".to_string(),
    );
    if duration_days > 365 || duration_days < 0 {
        v.risk_flags.push("role_duration_days_clamped_0_to_365");
    }
    if guild_test_mode {
        v.risk_flags.push("guild_role_order_created_in_test_mode");
    }
    v
}

/// ยศประจำเซิร์ฟ: บันทึกสิทธิ์มีวันหมดอายุ ตรง recordRoleGrant
/// จำนวนวันถูกบีบ 0–365 วันเป็น 0 คือไม่บันทึก (ยศถาวรไม่มีแถวหมดอายุ)
/// amount = จำนวนวันที่ใช้จริง secondary = เวลาหมดอายุ (ms) status = "recorded"
pub fn role_grant_create(
    guild_id: &str,
    user_id: &str,
    role_id: &str,
    duration_days: i64,
    now_ms: i64,
) -> Verdict {
    let days = duration_days.clamp(0, 365);
    if !valid_discord_id(guild_id) || !valid_discord_id(user_id) || !valid_discord_id(role_id) || days <= 0 {
        return Verdict::reject("role_grant_not_recorded");
    }
    Verdict::accept(
        "role_grant_recorded",
        days,
        now_ms + days * 86_400_000,
        "recorded".to_string(),
    )
}

/// ยศประจำเซิร์ฟ: ถึงเวลาถอดยศหรือเตือนต่ออายุ ตรง listDueRoleGrants +
/// listDueRenewalReminders ถอดเมื่อหมดอายุพอดีหรือเลย เตือนเมื่อเหลือไม่เกิน
/// จำนวนวันที่ตั้งและยังไม่เคยเตือน amount = วันเหลือปัดขึ้น status = due/reminder/none
pub fn role_grant_due(
    now_ms: i64,
    expires_at_ms: Option<i64>,
    revoked: bool,
    reminder_days: i64,
    reminder_sent: bool,
) -> Verdict {
    let Some(expires) = expires_at_ms else {
        return Verdict::accept("none", 0, 0, "none".to_string());
    };
    if revoked {
        return Verdict::accept("none", 0, 0, "none".to_string());
    }
    if expires <= now_ms {
        return Verdict::accept("due", 0, 0, "due".to_string());
    }
    let remaining_ms = expires - now_ms;
    let remaining_days = (remaining_ms + 86_400_000 - 1) / 86_400_000;
    if reminder_days > 0 && !reminder_sent && remaining_ms <= reminder_days * 86_400_000 {
        return Verdict::accept("reminder", remaining_days.max(1), 0, "reminder".to_string());
    }
    Verdict::accept("none", remaining_days, 0, "none".to_string())
}

/// ส่วนลดอัตโนมัติ: เลือกระหว่างชุดสินค้า (bundle) กับระดับสมาชิก (loyalty)
/// ตรง createWebOrder + lib/bundle.js + lib/loyalty.js ใช้เฉพาะไม่มีคูปองจริง
/// และยอดเกิน 1 บาท ชุดชนะเมื่อส่วนลดมากกว่าหรือเท่ากัน ไม่บวกซ้อน
/// amount = ส่วนลด secondary = ยอดจ่ายจริง status = รหัสส่วนลดที่เลือก
pub fn price_discount_choice(
    price_satang: i64,
    item_prices_satang: &[i64],
    total_spent_satang: i64,
    verified_discord: bool,
    has_real_coupon: bool,
) -> Verdict {
    let price = price_satang.max(0);
    if has_real_coupon || price <= 100 {
        return Verdict::accept("no_auto_discount", 0, price, String::new());
    }
    // loyalty: ยอดซื้อสะสม 300/1,000/3,000 บาท ลด 3/5/8% เฉพาะยืนยัน Discord แล้ว
    let (loyalty_pct, loyalty_code) = if !verified_discord {
        (0, "")
    } else if total_spent_satang >= 300_000 {
        (8, "VIP_DIAMOND")
    } else if total_spent_satang >= 100_000 {
        (5, "VIP_GOLD")
    } else if total_spent_satang >= 30_000 {
        (3, "VIP_SILVER")
    } else {
        (0, "")
    };
    let loyalty_discount = if loyalty_pct > 0 {
        ((price * loyalty_pct + 50) / 100).min(price - 100)
    } else {
        0
    };
    // bundle: 2 ชิ้นลด 5% ตั้งแต่ 3 ชิ้นลด 12% เพดาน 250 บาท นับเฉพาะชิ้นราคาบวก
    let items: Vec<i64> = item_prices_satang.iter().copied().filter(|p| *p > 0).collect();
    let subtotal: i64 = items.iter().sum();
    let bundle_pct = if items.len() >= 3 { 12 } else if items.len() >= 2 { 5 } else { 0 };
    let bundle_discount = if bundle_pct > 0 && subtotal > 100 {
        ((subtotal * bundle_pct + 50) / 100).min(25_000).min(subtotal - 100)
    } else {
        0
    };
    if bundle_discount > 0 && bundle_discount >= loyalty_discount {
        let code = if bundle_pct >= 12 { "BUNDLE12" } else { "BUNDLE5" };
        return Verdict::accept(code, bundle_discount, price - bundle_discount, code.to_string());
    }
    if loyalty_discount > 0 {
        return Verdict::accept(
            loyalty_code,
            loyalty_discount,
            price - loyalty_discount,
            loyalty_code.to_string(),
        );
    }
    Verdict::accept("no_auto_discount", 0, price, String::new())
}

/// มัดจำงานบริการ: ตรง computeServiceDepositAmount ใน lib/minigame.js
/// แผนมัดจำ 50% ใช้เมื่อยอดตั้งแต่ 2 บาท งวดแรกปัดขึ้นเป็นบาทเต็ม
/// amount = งวดแรก secondary = ค้างงวดท้าย status = แผนที่ใช้จริง
pub fn service_deposit(total_satang: i64, deposit_50: bool) -> Verdict {
    let total = total_satang.max(0);
    if !deposit_50 || total < 200 {
        return Verdict::accept("full", total, 0, "full".to_string());
    }
    // Node: max(1, ceil(ยอดบาท * 0.5)) บาทเต็ม
    let initial = ((total + 199) / 200 * 100).max(100);
    Verdict::accept(
        "deposit_50",
        initial,
        (total - initial).max(0),
        "deposit_50".to_string(),
    )
}

/// ออเดอร์รอจ่ายหมดอายุ: ตรง expireStalePendingOrders
/// ยกเลิกเฉพาะรอจ่าย ไม่เคยจ่ายบางส่วน ไม่มีสลิป และเก่าเกินอายุการจอง (24 ชม.)
/// ใบที่จ่ายบางส่วนหรือส่งสลิปแล้วห้ามกวาดทิ้ง amount = อายุการจองที่ใช้เทียบ (ms)
/// status = "cancelled" เมื่อหมดอายุ ไม่งั้นสถานะเดิม
pub fn order_expire_gate(
    order_status: &str,
    paid_satang: i64,
    has_slip_ref: bool,
    has_slip_image: bool,
    created_at_ms: i64,
    now_ms: i64,
    ttl_ms: i64,
) -> Verdict {
    let ttl = ttl_ms.max(0);
    if order_status != "pending_payment" {
        let mut v = Verdict::reject("not_pending");
        v.status = order_status.to_string();
        return v;
    }
    if paid_satang > 0 || has_slip_ref || has_slip_image {
        let mut v = Verdict::reject("kept_has_payment_or_slip");
        v.status = order_status.to_string();
        v.risk_flags.push("partially_paid_or_slip_order_never_auto_expired");
        return v;
    }
    if created_at_ms <= now_ms - ttl {
        return Verdict::accept("expired", ttl, 0, "cancelled".to_string());
    }
    let mut v = Verdict::reject("kept_within_ttl");
    v.amount_satang = ttl;
    v.status = order_status.to_string();
    v
}

/// ซองการ์ดลูมาดริฟต์: ด่านเปิดซอง ตรง openPack ใน lib/catCards.js + lib/catGameApi.js
/// เหรียญแสงดาวแยกขาดจากเงินจริง ซองละ 60 เหรียญ 3 ใบ pity การันตีหายากขึ้นไป
/// ภายใน 30 ใบ pullId ซ้ำคืนผลเดิมโดยไม่หักเหรียญซ้ำ รูปแบบ pullId ผิดจะถูกทิ้ง
/// แล้วสร้างรหัสใหม่แทน (ลองใหม่ด้วยรหัสผิดเดิมจึงกันซ้ำไม่ได้ ต้องติดธง)
/// amount = ค่าซอง secondary = เหรียญคงเหลือหลังเปิด (เคสซ้ำ/ไม่พอคือยอดเดิม)
/// status = "rare_plus_guaranteed" เมื่อ pity เหลือพอการันตีในซองนี้ ไม่งั้น "normal"
pub fn card_pack_gate(coins: i64, pity: i64, pull_id: &str, already_recorded: bool) -> Verdict {
    const PACK_COST: i64 = 60;
    let coins = coins.max(0);
    let pull_id = pull_id.trim();
    let pull_id_valid = (8..=64).contains(&pull_id.len())
        && pull_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    // Node หักเหรียญก่อนเช็ก pullId ซ้ำ เหรียญไม่พอจึงตอบไม่พอก่อนเสมอ
    if coins < PACK_COST {
        let mut v = Verdict::reject("insufficient_coins");
        v.amount_satang = PACK_COST;
        v.secondary_satang = coins;
        return v;
    }
    if already_recorded && pull_id_valid {
        let mut v = Verdict::reject("already_recorded");
        v.amount_satang = PACK_COST;
        v.secondary_satang = coins;
        v.status = "duplicate".to_string();
        return v;
    }
    // pity ครบ 29 ใบที่ไม่ได้หายากขึ้นไป ใบถัดไปการันตี ซองมี 3 ใบ
    // pity ตั้งแต่ 27 จึงการันตีหายากขึ้นไปอย่างน้อยหนึ่งใบในซองนี้
    let status = if pity.max(0) >= 27 { "rare_plus_guaranteed" } else { "normal" }.to_string();
    let mut v = Verdict::accept("pack_opened", PACK_COST, coins - PACK_COST, status);
    if !pull_id.is_empty() && !pull_id_valid {
        v.risk_flags.push("invalid_pull_id_dropped_and_regenerated_retry_not_deduped");
    }
    v
}


/// กระเป๋ายศประจำเซิร์ฟ: ปรับยอดแยกตามเซิร์ฟ+ผู้ใช้ ตรง applyDelta ใน
/// lib/guildWalletLedger.cjs (สายอื่นกำลังทำอยู่ เงาเทียบตามโดยไม่แตะไฟล์เขา)
/// คีย์กันซ้ำต้องตรงทั้งเซิร์ฟ ผู้ใช้ และจำนวน ไม่งั้นชนกัน
/// amount/secondary/status รูปเดียวกับ wallet_ledger_delta
#[allow(clippy::too_many_arguments)]
pub fn guild_wallet_delta(
    guild_id: &str,
    user_id: &str,
    balance_satang: i64,
    delta_satang: i64,
    existing_same_guild: bool,
    existing_same_user: bool,
    existing_delta_satang: Option<i64>,
    existing_balance_after_satang: i64,
) -> Verdict {
    if !valid_discord_id(guild_id) || !valid_discord_id(user_id) {
        return Verdict::reject("invalid_guild_or_user_id");
    }
    let mut v = wallet_ledger_delta(
        user_id,
        balance_satang,
        delta_satang,
        existing_same_guild && existing_same_user,
        existing_delta_satang,
        existing_balance_after_satang,
    );
    if v.code == "wallet_idempotency_conflict" {
        v.code = "guild_wallet_idempotency_conflict";
    }
    v
}

/// กระเป๋ายศประจำเซิร์ฟ: ตั้งยอดตรง ๆ ตรง setBalance ใน lib/guildWalletLedger.cjs
/// ยอดเท่าเดิมไม่เขียนแถวเปล่า ยอดเป้าหมายติดลบไม่ได้
/// amount = ยอดเป้าหมาย secondary = ส่วนต่างที่ต้องปรับ status = applied/unchanged
pub fn guild_wallet_set_balance(
    guild_id: &str,
    user_id: &str,
    balance_satang: i64,
    target_satang: i64,
) -> Verdict {
    if !valid_discord_id(guild_id) || !valid_discord_id(user_id) {
        return Verdict::reject("invalid_guild_or_user_id");
    }
    if target_satang < 0 {
        return Verdict::reject("invalid_target_balance");
    }
    let before = balance_satang.max(0);
    if before == target_satang {
        return Verdict::accept("unchanged", target_satang, 0, "unchanged".to_string());
    }
    Verdict::accept(
        "applied",
        target_satang,
        target_satang - before,
        "applied".to_string(),
    )
}

/// ปลายทางเงินของออเดอร์: ตรง resolveOrderReceiverPhone ใน lib/paymentTarget.js
/// ออเดอร์ยศใช้เบอร์เซิร์ฟเท่านั้น เซิร์ฟไม่ตั้งเบอร์คือจ่ายไม่ได้ ห้ามใช้เบอร์ร้านหลักแทน
/// เงารับเฉพาะผลตรวจรูปแบบเบอร์จาก Node ไม่รับเบอร์เต็มเข้ามาเทียบ
/// status = "guild_receiver" / "main_receiver" / "payout_not_configured"
pub fn payment_target(order_source: &str, guild_phone_valid: bool, main_phone_valid: bool) -> Verdict {
    if order_source == "guild_role" {
        if guild_phone_valid {
            return Verdict::accept("guild_receiver", 0, 0, "guild_receiver".to_string());
        }
        let mut v = Verdict::reject("payout_not_configured");
        v.status = "payout_not_configured".to_string();
        v.risk_flags.push("guild_role_order_has_no_safe_fallback_channel");
        return v;
    }
    if main_phone_valid {
        return Verdict::accept("main_receiver", 0, 0, "main_receiver".to_string());
    }
    let mut v = Verdict::reject("payout_not_configured");
    v.status = "payout_not_configured".to_string();
    // ร้านหลักยังหักยอดกระเป๋าในเว็บได้แม้ยังไม่ตั้งเบอร์ หน้าเว็บต้องโชว์ทางเลือกนี้
    v.risk_flags.push("main_shop_wallet_payment_still_available");
    v
}

/// ป้ายจำลองตรง regex กลาง Node: TEST เป็นคำแยก หรือคำว่าจำลอง/ทดสอบ
/// ไม่เดาจากชื่อสินค้า/หมายเหตุ CONTEST กับ TESTING จึงไม่ใช่ป้ายจำลอง
pub fn has_simulated_label(value: &str) -> bool {
    if value.contains("จำลอง") || value.contains("ทดสอบ") {
        return true;
    }
    let bytes = value.as_bytes();
    if bytes.len() < 4 {
        return false;
    }
    (0..=bytes.len() - 4).any(|i| {
        bytes[i..i + 4].eq_ignore_ascii_case(b"TEST")
            && (i == 0 || !bytes[i - 1].is_ascii_alphabetic())
            && (i + 4 == bytes.len() || !bytes[i + 4].is_ascii_alphabetic())
    })
}

/// ออเดอร์หนึ่งใบสำหรับเทียบการแยกยอดจำลองออกจากยอดจริง
/// payment_method/test_reason/voucher_codes ผู้เรียกยุบชื่อ camel/snake
/// และ voucher_codes_json มาแล้วตาม lib/simulatedOrder.js
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SimulatedOrderCase {
    pub is_test: bool,
    pub test_flag: bool,
    pub test_mode: bool,
    pub is_test_int: i64,
    pub order_ref: String,
    pub payment_method: String,
    pub test_reason: String,
    pub voucher_codes: Vec<String>,
    pub order_status: String,
    pub refunded: bool,
    pub paid_satang: i64,
    pub price_satang: i64,
}

/// ใบจำลองแยกยอดจริง: ตรงตัวตัดสินกลาง lib/simulatedOrder.js
/// กับยอดที่นับจริงแบบ lib/proofStats.js (paidAmount บวกใช้ก่อน ไม่มีใช้ราคา)
/// ok = นับเข้ายอดขายจริง amount = ยอดจริงที่นับ (สตางค์)
/// secondary = ยอดจำลองที่แยกออก status = "simulated" / "real"
pub fn simulated_order_revenue(case: &SimulatedOrderCase) -> Verdict {
    let label_hit = has_simulated_label(&case.payment_method)
        || has_simulated_label(&case.test_reason)
        || case.voucher_codes.iter().any(|c| has_simulated_label(c));
    let ref_hit = case.order_ref.len() >= 5
        && case.order_ref.as_bytes()[..5].eq_ignore_ascii_case(b"TEST-");
    let simulated = case.is_test
        || case.test_flag
        || case.test_mode
        || case.is_test_int == 1
        || ref_hit
        || label_hit;
    // เกณฑ์แคบเดิมใน lib/store.js isTestOrder ไม่ดู ref/test/testMode
    // ใบที่กลางจับได้แต่เกณฑ์แคบพลาดคือจุดที่ยอดสองทางอาจต่างกัน ต้องติดธง
    let store_narrow = case.is_test || case.is_test_int == 1 || label_hit;
    let status = if simulated { "simulated" } else { "real" }.to_string();
    let base = if case.paid_satang > 0 {
        case.paid_satang
    } else {
        case.price_satang.max(0)
    };
    let order_status = case.order_status.trim().to_ascii_lowercase();
    let paid = order_status == "paid" || order_status == "delivered";
    let mut v = if simulated {
        let mut v = Verdict::reject("simulated_excluded_from_revenue");
        v.secondary_satang = if paid && !case.refunded { base } else { 0 };
        v.status = status;
        v
    } else if case.refunded {
        let mut v = Verdict::reject("not_counted_refunded");
        v.status = status;
        v
    } else if !paid {
        let mut v = Verdict::reject("not_counted_not_paid");
        v.status = status;
        v
    } else {
        Verdict::accept("real_revenue", base, 0, status)
    };
    if simulated && !store_narrow {
        v.risk_flags
            .push("central_classifier_wider_than_store_is_test_order");
    }
    v
}

/// สลิปจำลองตรง isSimulatedSlipRef ใน lib/payments.js
pub fn is_simulated_slip_ref(value: &str) -> bool {
    value.trim().to_ascii_uppercase().starts_with("TEST-SLIP-")
}

/// สิทธิ์แพ็กกับใบจำลอง: ตรง isSimulatedTestDelivery + pack_gate
/// สลิปจำลองห้ามเปิดแพ็ก/โควตาจริงแม้ delivered และจ่ายครบ
/// ต่างจากเครดิต TEST ในกระเป๋า (is_test) ที่ตั้งใจเปิดสิทธิ์เพื่อตรวจระบบ
/// แต่ยอดยังแยกออกจากยอดขายจริงตาม simulated_order_revenue
#[allow(clippy::too_many_arguments)]
pub fn entitlement_simulated_gate(
    has_ref: bool,
    order_status: &str,
    refunded: bool,
    price_satang: i64,
    paid_satang: i64,
    items: &[PackItem],
    slip_ref: &str,
    payment_method: &str,
    voucher_codes: &[String],
    is_test_flag: bool,
) -> Verdict {
    let simulated_delivery = is_simulated_slip_ref(slip_ref)
        || payment_method.starts_with("test_slip_simulated")
        || voucher_codes.iter().any(|c| is_simulated_slip_ref(c));
    if simulated_delivery {
        // Node เช็กใบสลิปจำลองก่อน missing_order/not_paid เสมอ
        let mut v = Verdict::reject("simulated_test_delivery");
        v.status = "simulated".to_string();
        v.risk_flags
            .push("simulated_slip_never_grants_real_entitlement");
        return v;
    }
    let mut v = pack_gate(has_ref, order_status, refunded, price_satang, paid_satang, items);
    if v.ok && is_test_flag {
        v.risk_flags
            .push("test_credit_grants_entitlement_excluded_from_revenue");
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    const USER: &str = "123456789012345678";

    #[test]
    fn summarize_by_domain_reports_zero_and_nonzero() {
        let cases = vec![
            ("coupon_claim".to_string(), true, vec![]),
            ("coupon_claim".to_string(), false, vec!["risk".to_string()]),
            ("stock_check".to_string(), true, vec![]),
        ];
        let out = summarize_by_domain(&cases);
        assert_eq!(out.len(), 2);
        assert!(!out[0].zero_diff);
        assert_eq!(out[0].mismatched, 1);
        assert!(out[1].zero_diff);
    }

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
        // เครดิตจำลองบางส่วน: ทั้งใบหลุดจากยอดจริง ต้องติดธง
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
            reserved_count: 0,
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
        assert!(!v.risk_flags.contains(&"coupon_use_consumed_at_order_creation_before_payment"));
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
            reserved: 0,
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
    fn wallet_ledger_delta_idempotency_and_conflict() {
        // เติมซองเดิมซ้ำ: คืนผลเดิม ยอดปัจจุบันไม่ขยับ
        let v = wallet_ledger_delta(USER, 20_000, 20_000, true, Some(20_000), 20_000);
        assert_eq!(v.code, "duplicate");
        assert_eq!(v.amount_satang, 20_000);
        assert_eq!(v.secondary_satang, 0);
        // คีย์เดิมแต่จำนวนหรือผู้ใช้ต่าง: ชนกัน ไม่ปรับยอด
        assert_eq!(
            wallet_ledger_delta(USER, 20_000, 5_000, true, Some(20_000), 20_000).code,
            "wallet_idempotency_conflict"
        );
        assert_eq!(
            wallet_ledger_delta(USER, 20_000, 20_000, false, Some(20_000), 20_000).code,
            "wallet_idempotency_conflict"
        );
        // รายการใหม่ปกติและยอดไม่พอ
        let v = wallet_ledger_delta(USER, 20_000, -13_410, false, None, 0);
        assert_eq!(v.amount_satang, 6_590);
        assert_eq!(wallet_ledger_delta(USER, 100, -101, false, None, 0).code, "insufficient_balance");
        assert_eq!(wallet_ledger_delta(USER, 100, 0, false, None, 0).code, "invalid_amount");
        // ชั้น ledger ไม่มีเพดานก้อนใหญ่ ต้องติดธงให้เห็น
        let v = wallet_ledger_delta(USER, 0, MAX_ADJUST_SATANG + 1, false, None, 0);
        assert!(v.ok);
        assert!(v.risk_flags.contains(&"ledger_delta_above_adjust_cap_no_cap_in_ledger_layer"));
    }

    #[test]
    fn wallet_reconciliation_diff_is_flagged() {
        assert!(wallet_reconciliation(6_590, 6_590).ok);
        let v = wallet_reconciliation(6_590, 6_000);
        assert!(!v.ok);
        assert_eq!(v.amount_satang, 590);
        assert!(v.risk_flags.contains(&"balance_differs_from_ledger_history_needs_admin_check"));
    }

    #[test]
    fn coupon_reservation_burn_once_release_and_legacy() {
        // เผาตอนจ่ายสำเร็จครั้งเดียว กดซ้ำไม่เผาซ้ำ
        let v = coupon_reservation("burn", "reserved", "SAVE10", 3, false, "SAVE10");
        assert!(v.ok);
        assert_eq!(v.amount_satang, 4);
        assert_eq!(v.status, "burned");
        assert!(!coupon_reservation("burn", "burned", "SAVE10", 4, false, "SAVE10").ok);
        assert!(!coupon_reservation("burn", "none", "", 4, false, "").ok);
        // ยกเลิกก่อนจ่าย: คืนการจอง used_count ไม่ขยับ
        let v = coupon_reservation("release", "reserved", "SAVE10", 3, false, "SAVE10");
        assert!(v.ok);
        assert_eq!(v.amount_satang, 3);
        // เผาแล้วไม่คืนสิทธิ์ตอนปล่อยการจอง คืนเงินเป็นอีกขั้นตอน
        let v = coupon_reservation("release", "burned", "SAVE10", 4, false, "SAVE10");
        assert!(!v.ok);
        assert!(v.risk_flags.contains(&"burned_coupon_not_restored_on_release_refund_is_separate"));
        // ออเดอร์รุ่นเก่าไม่มีแถวจอง: คืน used_count ให้ แต่รหัส VIP_ ไม่คืน
        let v = coupon_reservation("release", "", "", 4, true, "SAVE10");
        assert_eq!(v.amount_satang, 3);
        assert!(!coupon_reservation("release", "", "", 4, true, "VIP_GOLD").ok);
    }

    #[test]
    fn coupon_reserved_rights_block_last_use() {
        // ใช้แล้ว 9 จองค้าง 1 เพดาน 10: ใบใหม่ต้องไม่ได้สิทธิ์สุดท้ายซ้ำ
        let mut c = coupon();
        c.used_count = 9;
        c.reserved_count = 1;
        assert_eq!(coupon_claim(20_000, Some(&c), 0).code, "coupon_exhausted");
        c.reserved_count = 0;
        assert!(coupon_claim(20_000, Some(&c), 0).ok);
    }

    #[test]
    fn stock_check_subtracts_reserved_keys() {
        // คีย์ 2 ชิ้นแต่ถูกจองไป 1 สั่ง 2 ชิ้นต้องไม่ผ่าน สั่ง 1 ชิ้นผ่าน
        let mut a = line("a", "stock", 2);
        a.reserved = 1;
        let v = stock_check(&[a.clone(), a.clone()]);
        assert_eq!(v.code, "out_of_stock");
        assert_eq!(v.amount_satang, 1);
        assert!(stock_check(&[a]).ok);
    }

    #[test]
    fn order_create_idempotency_key_rules() {
        assert_eq!(order_create_idempotency("", None, false).status, "create_new");
        assert_eq!(order_create_idempotency("สั้นไป", None, false).code, "idempotency_key_invalid");
        assert_eq!(
            order_create_idempotency("abcdefgh12345678", None, false).status,
            "create_new"
        );
        assert_eq!(
            order_create_idempotency("abcdefgh12345678", Some(true), true).status,
            "duplicate"
        );
        assert_eq!(
            order_create_idempotency("abcdefgh12345678", Some(false), true).code,
            "idempotency_conflict"
        );
        // คีย์เดิมคำขอเดิมแต่ใบเดิมหาย: ชนกัน ไม่สร้างเงียบ
        assert_eq!(
            order_create_idempotency("abcdefgh12345678", Some(true), false).code,
            "idempotency_conflict"
        );
    }

    #[test]
    fn guild_role_order_gates_and_coupon_scope() {
        let guild = "999999999999999999";
        let role = "888888888888888888";
        let v = guild_role_order(guild, role, true, USER, true, 9_900, 30, None, 0, false);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 9_900);
        assert_eq!(v.status, "pending_payment");
        assert_eq!(
            guild_role_order(guild, role, false, USER, true, 9_900, 30, None, 0, false).code,
            "missing_contact"
        );
        assert_eq!(
            guild_role_order(guild, role, true, "123", true, 9_900, 30, None, 0, false).code,
            "invalid_user_id"
        );
        assert_eq!(
            guild_role_order(guild, role, true, "", false, 9_900, 30, None, 0, false).code,
            "role_item_not_found"
        );
        // คูปองร้านหลักใช้กับยศเซิร์ฟไม่ได้ คูปองของเซิร์ฟนั้นใช้ได้และแค่จองสิทธิ์
        let mut c = coupon();
        c.min_spend_satang = 0;
        assert_eq!(
            guild_role_order(guild, role, true, USER, true, 20_000, 30, Some(&c), 0, false).code,
            "coupon_not_found"
        );
        c.coupon_guild_id = guild.into();
        c.target_guild_id = guild.into();
        let v = guild_role_order(guild, role, true, USER, true, 20_000, 400, Some(&c), 0, true);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 17_500);
        assert_eq!(v.secondary_satang, 2_500);
        assert!(v.risk_flags.contains(&"role_duration_days_clamped_0_to_365"));
        assert!(v.risk_flags.contains(&"guild_role_order_created_in_test_mode"));
    }

    #[test]
    fn role_grant_window_create_due_and_reminder() {
        let guild = "999999999999999999";
        let role = "888888888888888888";
        let day = 86_400_000i64;
        let v = role_grant_create(guild, USER, role, 30, 1_000);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 30);
        assert_eq!(v.secondary_satang, 1_000 + 30 * day);
        // วันเป็น 0 ไม่บันทึก เกิน 365 บีบลง
        assert!(!role_grant_create(guild, USER, role, 0, 0).ok);
        assert_eq!(role_grant_create(guild, USER, role, 400, 0).amount_satang, 365);
        // หมดอายุพอดีคือถอดได้ ถอนแล้วไม่ถอดซ้ำ
        assert_eq!(role_grant_due(5 * day, Some(5 * day), false, 3, false).status, "due");
        assert_eq!(role_grant_due(5 * day, Some(5 * day), true, 3, false).status, "none");
        // เหลือ 2 วัน เตือนครั้งเดียว เหลือเกินช่วงเตือนยังไม่เตือน
        let v = role_grant_due(0, Some(2 * day), false, 3, false);
        assert_eq!(v.status, "reminder");
        assert_eq!(v.amount_satang, 2);
        assert_eq!(role_grant_due(0, Some(2 * day), false, 3, true).status, "none");
        assert_eq!(role_grant_due(0, Some(10 * day), false, 3, false).status, "none");
    }

    #[test]
    fn price_discount_choice_bundle_vs_loyalty() {
        // 3 ชิ้นชุดลด 12% ชนะ VIP เงิน 5% และไม่บวกซ้อน
        let v = price_discount_choice(30_000, &[10_000, 10_000, 10_000], 100_000, true, false);
        assert_eq!(v.status, "BUNDLE12");
        assert_eq!(v.amount_satang, 3_600);
        assert_eq!(v.secondary_satang, 26_400);
        // ชิ้นเดียวใช้ loyalty ตามยอดสะสม ไม่ยืนยัน Discord ไม่ได้ส่วนลด
        let v = price_discount_choice(10_000, &[10_000], 300_000, true, false);
        assert_eq!(v.status, "VIP_DIAMOND");
        assert_eq!(v.amount_satang, 800);
        assert_eq!(price_discount_choice(10_000, &[10_000], 300_000, false, false).amount_satang, 0);
        // มีคูปองจริงแล้วไม่ลดซ้ำ ยอดไม่เกิน 1 บาทไม่ลด
        assert_eq!(price_discount_choice(30_000, &[10_000, 10_000, 10_000], 300_000, true, true).amount_satang, 0);
        assert_eq!(price_discount_choice(100, &[50, 50], 300_000, true, false).amount_satang, 0);
        // เพดานชุด 250 บาท
        let v = price_discount_choice(450_000, &[150_000, 150_000, 150_000], 0, false, false);
        assert_eq!(v.amount_satang, 25_000);
    }

    #[test]
    fn service_deposit_rounds_up_to_whole_baht() {
        // 199 บาท มัดจำงวดแรก 100 ค้าง 99 ตรงเทสต์ฝั่ง Node
        let v = service_deposit(19_900, true);
        assert_eq!(v.amount_satang, 10_000);
        assert_eq!(v.secondary_satang, 9_900);
        assert_eq!(v.status, "deposit_50");
        // ยอดต่ำกว่า 2 บาทหรือไม่ได้เลือกมัดจำ จ่ายเต็ม
        assert_eq!(service_deposit(199, true).status, "full");
        assert_eq!(service_deposit(19_900, false).amount_satang, 19_900);
    }

    #[test]
    fn order_expire_gate_never_sweeps_paid_or_slip() {
        let ttl = 24 * 3_600_000i64;
        let v = order_expire_gate("pending_payment", 0, false, false, 0, ttl, ttl);
        assert!(v.ok);
        assert_eq!(v.status, "cancelled");
        assert_eq!(
            order_expire_gate("pending_payment", 0, false, false, 1, ttl, ttl).code,
            "kept_within_ttl"
        );
        // จ่ายบางส่วนหรือส่งสลิปแล้ว เก่าแค่ไหนก็ไม่กวาด
        assert_eq!(
            order_expire_gate("pending_payment", 100, false, false, 0, ttl * 9, ttl).code,
            "kept_has_payment_or_slip"
        );
        assert_eq!(
            order_expire_gate("pending_payment", 0, true, false, 0, ttl * 9, ttl).code,
            "kept_has_payment_or_slip"
        );
        assert_eq!(order_expire_gate("paid", 10_000, false, false, 0, ttl * 9, ttl).code, "not_pending");
    }

    #[test]
    fn card_pack_gate_coins_pull_id_and_pity() {
        let v = card_pack_gate(180, 0, "test-pull-0001", false);
        assert!(v.ok);
        assert_eq!(v.amount_satang, 60);
        assert_eq!(v.secondary_satang, 120);
        assert_eq!(v.status, "normal");
        // pullId เดิม เหรียญไม่ถูกหักซ้ำ
        let v = card_pack_gate(180, 0, "test-pull-0001", true);
        assert_eq!(v.code, "already_recorded");
        assert_eq!(v.secondary_satang, 180);
        // เหรียญไม่พอตอบก่อนเรื่องซ้ำ ตรงลำดับ Node
        assert_eq!(card_pack_gate(59, 0, "test-pull-0001", true).code, "insufficient_coins");
        // pity 27 ขึ้นไปการันตีหายากขึ้นไปในซองนี้
        assert_eq!(card_pack_gate(60, 27, "test-pull-0002", false).status, "rare_plus_guaranteed");
        assert_eq!(card_pack_gate(60, 26, "test-pull-0003", false).status, "normal");
        // pullId รูปแบบผิดถูกทิ้งแล้วสร้างใหม่ ลองซ้ำกันไม่ได้ ต้องติดธง
        let v = card_pack_gate(60, 0, "สั้น", false);
        assert!(v.ok);
        assert!(v.risk_flags.contains(&"invalid_pull_id_dropped_and_regenerated_retry_not_deduped"));
    }


    #[test]
    fn guild_wallet_delta_scoped_by_guild_and_user() {
        let guild = "999999999999999999";
        let v = guild_wallet_delta(guild, USER, 5_000, 5_000, true, true, Some(5_000), 5_000);
        assert_eq!(v.code, "duplicate");
        // คีย์เดิมแต่คนละเซิร์ฟ: ชนกัน ไม่เข้าเงินข้ามเซิร์ฟ
        assert_eq!(
            guild_wallet_delta(guild, USER, 5_000, 5_000, false, true, Some(5_000), 5_000).code,
            "guild_wallet_idempotency_conflict"
        );
        let v = guild_wallet_delta(guild, USER, 5_000, -9_900, false, false, None, 0);
        assert_eq!(v.code, "insufficient_balance");
        assert_eq!(guild_wallet_delta("123", USER, 0, 100, false, false, None, 0).code, "invalid_guild_or_user_id");
    }

    #[test]
    fn guild_wallet_set_balance_unchanged_writes_nothing() {
        let guild = "999999999999999999";
        let v = guild_wallet_set_balance(guild, USER, 5_000, 5_000);
        assert_eq!(v.status, "unchanged");
        assert_eq!(v.secondary_satang, 0);
        let v = guild_wallet_set_balance(guild, USER, 5_000, 1_200);
        assert_eq!(v.amount_satang, 1_200);
        assert_eq!(v.secondary_satang, -3_800);
        assert_eq!(guild_wallet_set_balance(guild, USER, 5_000, -1).code, "invalid_target_balance");
    }

    #[test]
    fn payment_target_guild_role_never_falls_back_to_main() {
        assert_eq!(payment_target("guild_role", true, true).status, "guild_receiver");
        // เซิร์ฟไม่ตั้งเบอร์ แม้ร้านหลักตั้งแล้วก็จ่ายออเดอร์ยศไม่ได้
        let v = payment_target("guild_role", false, true);
        assert!(!v.ok);
        assert_eq!(v.code, "payout_not_configured");
        assert!(v.risk_flags.contains(&"guild_role_order_has_no_safe_fallback_channel"));
        assert_eq!(payment_target("stock", false, true).status, "main_receiver");
        let v = payment_target("stock", false, false);
        assert!(!v.ok);
        assert!(v.risk_flags.contains(&"main_shop_wallet_payment_still_available"));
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

    fn sim_case() -> SimulatedOrderCase {
        SimulatedOrderCase {
            order_ref: "MV-CCCC3333".into(),
            payment_method: "promptpay".into(),
            order_status: "delivered".into(),
            paid_satang: 14_900,
            price_satang: 14_900,
            ..Default::default()
        }
    }

    #[test]
    fn simulated_label_boundaries_match_node_regex() {
        assert!(has_simulated_label("TEST-XYZ"));
        assert!(has_simulated_label("เครดิตจำลอง"));
        assert!(has_simulated_label("โหมดทดสอบ"));
        assert!(has_simulated_label("test_slip_simulated"));
        assert!(!has_simulated_label("CONTEST"));
        assert!(!has_simulated_label("TESTING"));
        assert!(!has_simulated_label("promptpay"));
    }

    #[test]
    fn simulated_order_revenue_separates_real_money() {
        let v = simulated_order_revenue(&sim_case());
        assert!(v.ok);
        assert_eq!((v.amount_satang, v.secondary_satang), (14_900, 0));
        assert_eq!(v.status, "real");
        // ไม่มี paidAmount ใช้ราคาแทนแบบ proofStats
        let v = simulated_order_revenue(&SimulatedOrderCase { paid_satang: 0, ..sim_case() });
        assert_eq!(v.amount_satang, 14_900);
        // ธงจำลอง: ยอดจริงศูนย์ ยอดจำลองแยกไป secondary
        let v = simulated_order_revenue(&SimulatedOrderCase { is_test: true, ..sim_case() });
        assert!(!v.ok);
        assert_eq!((v.amount_satang, v.secondary_satang), (0, 14_900));
        assert_eq!(v.status, "simulated");
        assert!(v.risk_flags.is_empty());
        for case in [
            SimulatedOrderCase { payment_method: "เครดิตจำลอง".into(), ..sim_case() },
            SimulatedOrderCase { test_reason: "สร้างในโหมดจำลอง".into(), ..sim_case() },
            SimulatedOrderCase { voucher_codes: vec!["TEST-XYZ".into()], ..sim_case() },
            SimulatedOrderCase { is_test_int: 1, ..sim_case() },
        ] {
            let v = simulated_order_revenue(&case);
            assert_eq!(v.secondary_satang, 14_900, "{case:?}");
            assert_eq!(v.amount_satang, 0);
        }
        // ref TEST-/ธง test/testMode ตัวกลางจับได้แต่เกณฑ์แคบ store.js พลาด ต้องติดธง
        for case in [
            SimulatedOrderCase { order_ref: "TEST-ABC123".into(), ..sim_case() },
            SimulatedOrderCase { test_flag: true, ..sim_case() },
            SimulatedOrderCase { test_mode: true, ..sim_case() },
        ] {
            let v = simulated_order_revenue(&case);
            assert_eq!(v.status, "simulated", "{case:?}");
            assert!(v
                .risk_flags
                .contains(&"central_classifier_wider_than_store_is_test_order"));
        }
        let v = simulated_order_revenue(&SimulatedOrderCase {
            order_status: "pending_payment".into(),
            ..sim_case()
        });
        assert_eq!(v.code, "not_counted_not_paid");
        let v = simulated_order_revenue(&SimulatedOrderCase { refunded: true, ..sim_case() });
        assert_eq!(v.code, "not_counted_refunded");
        let v = simulated_order_revenue(&SimulatedOrderCase {
            is_test: true,
            order_status: "pending_review".into(),
            ..sim_case()
        });
        assert_eq!(v.secondary_satang, 0);
    }

    #[test]
    fn entitlement_simulated_gate_blocks_slip_but_not_test_credit() {
        let items = vec![pack("plan_pro_30d", "plan", 0)];
        for (slip, method, codes) in [
            ("TEST-SLIP-MV1", "promptpay", Vec::new()),
            ("", "test_slip_simulated", Vec::new()),
            ("", "promptpay", vec!["test-slip-mv1".to_string()]),
        ] {
            let v = entitlement_simulated_gate(
                true, "delivered", false, 14_900, 14_900, &items, slip, method, &codes, false,
            );
            assert!(!v.ok);
            assert_eq!(v.code, "simulated_test_delivery");
            assert_eq!(v.amount_satang, 0);
        }
        // เช็กสลิปจำลองก่อนไม่มีเลขใบแบบ Node
        let v = entitlement_simulated_gate(
            false, "delivered", false, 14_900, 14_900, &items,
            "TEST-SLIP-MV1", "promptpay", &[], false,
        );
        assert_eq!(v.code, "simulated_test_delivery");
        // เครดิต TEST ในกระเป๋าเปิดสิทธิ์ตรวจระบบได้ แต่ติดธงว่าไม่นับยอดจริง
        let v = entitlement_simulated_gate(
            true, "delivered", false, 14_900, 14_900, &items, "", "wallet", &[], true,
        );
        assert!(v.ok);
        assert_eq!(v.amount_satang, 1);
        assert!(v
            .risk_flags
            .contains(&"test_credit_grants_entitlement_excluded_from_revenue"));
        let v = entitlement_simulated_gate(
            true, "delivered", false, 14_900, 14_900, &items, "", "promptpay", &[], false,
        );
        assert!(v.ok && v.risk_flags.is_empty());
    }
}
