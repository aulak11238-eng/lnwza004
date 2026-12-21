// commerce_guard.rs — ตรรกะเงินฝั่งร้านที่ย้ายมา Rust ทีละชิ้น
// คูปอง ตะกร้ากันเกินสต็อก และนโยบายลองซ้ำงานหลังจ่าย
// ทุกจำนวนเป็นสตางค์จำนวนเต็ม ไม่มี float ตรงกับ lib/coupons.js
// lib/discordStoreV2.js และ lib/postPayQueue.js ฝั่ง Node
// โมดูลนี้ยังไม่ตัดสินเงินแทนระบบหลัก เป็นตัวเทียบเงาก่อนสลับใช้จริง

/// คูปองหนึ่งใบ ค่าเงินเป็นสตางค์
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Coupon {
    pub code: String,
    pub percent: bool,
    /// เปอร์เซ็นต์เป็นจำนวนเต็ม เช่น 20 = ลด 20% แบบบาทเป็นสตางค์
    pub discount_value: i64,
    pub min_spend_satang: i64,
    pub max_discount_satang: i64,
    pub max_uses: i64,
    pub used_count: i64,
    pub active: bool,
    /// เปิดเผยบนแผงร้านเฉพาะเมื่อร้านตั้งใจโชว์ โค้ดเฉพาะคนต้องไม่หลุด
    pub public: bool,
    pub expires_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CouponVerdict {
    pub valid: bool,
    pub reason_th: &'static str,
    pub discount_satang: i64,
    pub final_satang: i64,
}

/// คิดส่วนลดคูปอง กฎเดียวกับ computeCouponDiscount ฝั่ง Node
/// ยอดจ่ายจริงต้องเหลืออย่างน้อย 1 บาทเมื่อราคาเดิมเกิน 1 บาท
/// เพราะซองอั่งเปารับยอดต่ำกว่านั้นไม่ได้
pub fn coupon_discount(price_satang: i64, coupon: Option<&Coupon>, now_ms: i64) -> CouponVerdict {
    let price = price_satang.max(0);
    let invalid = |reason_th| CouponVerdict {
        valid: false,
        reason_th,
        discount_satang: 0,
        final_satang: price,
    };
    let Some(c) = coupon else {
        return invalid("ไม่พบรหัสคูปองนี้");
    };
    if !c.active {
        return invalid("คูปองนี้ถูกปิดใช้งานชั่วคราว");
    }
    if let Some(exp) = c.expires_at_ms {
        if exp < now_ms {
            return invalid("คูปองนี้หมดอายุแล้ว");
        }
    }
    if c.used_count >= c.max_uses {
        return invalid("คูปองนี้ถูกใช้ครบจำนวนสิทธิ์แล้ว");
    }
    if price < c.min_spend_satang {
        return invalid("ยอดสั่งซื้อไม่ถึงขั้นต่ำของคูปองนี้");
    }
    let mut discount = if c.percent {
        // ปัดเศษสตางค์แบบเดียวกับ Node: round(price * pct / 100)
        (price * c.discount_value + 50) / 100
    } else {
        c.discount_value
    };
    if c.percent && c.max_discount_satang > 0 && discount > c.max_discount_satang {
        discount = c.max_discount_satang;
    }
    let max_allowed = if price > 100 { price - 100 } else { price };
    if discount > max_allowed {
        discount = max_allowed;
    }
    if discount < 0 {
        discount = 0;
    }
    CouponVerdict {
        valid: true,
        reason_th: "",
        discount_satang: discount,
        final_satang: (price - discount).max(0),
    }
}

/// โชว์คูปองบนแผงร้านได้ไหม ต้องเปิดธงสาธารณะและยังใช้ได้จริง
pub fn coupon_visible_on_panel(c: &Coupon, now_ms: i64) -> bool {
    c.public
        && c.active
        && c.discount_value > 0
        && c.used_count < c.max_uses
        && c.expires_at_ms.map_or(true, |exp| exp > now_ms)
}

/// บรรทัดตะกร้าหนึ่งบรรทัด สต็อก None คือไม่จำกัดจำนวน
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CartLine {
    pub product_id: String,
    pub qty: i64,
    pub stock: Option<i64>,
    pub price_satang: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CartVerdict {
    pub ok: bool,
    pub reason_th: String,
    pub total_satang: i64,
}

/// กันตะกร้าเกินสต็อกทุกชั้น ตรงกับตัวตรวจฝั่ง Node
/// สินค้าซ้ำหลายบรรทัดรวมจำนวนก่อนเทียบสต็อก
pub fn check_cart(lines: &[CartLine]) -> CartVerdict {
    let mut total: i64 = 0;
    let mut wanted: Vec<(&str, i64, Option<i64>)> = Vec::new();
    for line in lines {
        if line.qty <= 0 {
            return CartVerdict {
                ok: false,
                reason_th: "จำนวนสินค้าต้องมากกว่าศูนย์".to_string(),
                total_satang: 0,
            };
        }
        total += line.qty * line.price_satang.max(0);
        if let Some(entry) = wanted.iter_mut().find(|(id, _, _)| *id == line.product_id) {
            entry.1 += line.qty;
        } else {
            wanted.push((&line.product_id, line.qty, line.stock));
        }
    }
    for (id, qty, stock) in wanted {
        if let Some(stock) = stock {
            if qty > stock {
                return CartVerdict {
                    ok: false,
                    reason_th: format!("สินค้า {id} เหลือ {stock} ชิ้น ใส่ตะกร้าเกินไม่ได้"),
                    total_satang: total,
                };
            }
        }
    }
    CartVerdict {
        ok: true,
        reason_th: String::new(),
        total_satang: total,
    }
}

/// นโยบายลองซ้ำงานหลังจ่าย ตรงกับ lib/postPayQueue.js
/// หน่วง 1 นาที 5 นาที 15 นาที 1 ชั่วโมง แล้วค้างที่ 6 ชั่วโมง
pub const POST_PAY_RETRY_DELAYS_MS: [i64; 5] = [60_000, 300_000, 900_000, 3_600_000, 21_600_000];
pub const POST_PAY_MAX_ATTEMPTS: i64 = 8;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RetryDecision {
    /// ลองใหม่หลังหน่วงตามเวลา
    RetryAfterMs(i64),
    /// ครบจำนวนครั้ง หยุดรอให้แผงหลักเห็นและกดลองใหม่เอง
    Dead,
}

pub fn post_pay_retry(attempts_after_failure: i64) -> RetryDecision {
    if attempts_after_failure >= POST_PAY_MAX_ATTEMPTS {
        return RetryDecision::Dead;
    }
    let idx = ((attempts_after_failure - 1).max(0) as usize).min(POST_PAY_RETRY_DELAYS_MS.len() - 1);
    RetryDecision::RetryAfterMs(POST_PAY_RETRY_DELAYS_MS[idx])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coupon() -> Coupon {
        Coupon {
            code: "MEOVV20".into(),
            percent: true,
            discount_value: 20,
            min_spend_satang: 10_000,
            max_discount_satang: 5_000,
            max_uses: 10,
            used_count: 3,
            active: true,
            public: true,
            expires_at_ms: None,
        }
    }

    #[test]
    fn coupon_percent_with_cap_matches_node() {
        // Node: ราคา 200 บาท ลด 20% เพดาน 50 = ลด 40 เหลือ 160
        let v = coupon_discount(20_000, Some(&coupon()), 0);
        assert!(v.valid);
        assert_eq!(v.discount_satang, 4_000);
        assert_eq!(v.final_satang, 16_000);
        // ราคา 1000 บาท ลด 20% = 200 แต่เพดาน 50
        let v = coupon_discount(100_000, Some(&coupon()), 0);
        assert_eq!(v.discount_satang, 5_000);
        assert_eq!(v.final_satang, 95_000);
    }

    #[test]
    fn coupon_rejects_every_bad_case() {
        assert!(!coupon_discount(20_000, None, 0).valid);
        let mut c = coupon();
        c.active = false;
        assert!(!coupon_discount(20_000, Some(&c), 0).valid);
        let mut c = coupon();
        c.used_count = 10;
        assert!(!coupon_discount(20_000, Some(&c), 0).valid);
        let mut c = coupon();
        c.expires_at_ms = Some(100);
        assert!(!coupon_discount(20_000, Some(&c), 200).valid);
        // ยอดไม่ถึงขั้นต่ำ 100 บาท
        assert!(!coupon_discount(5_000, Some(&coupon()), 0).valid);
    }

    #[test]
    fn coupon_never_makes_payable_below_one_baht() {
        let mut c = coupon();
        c.percent = false;
        c.discount_value = 50_000;
        c.min_spend_satang = 0;
        let v = coupon_discount(15_000, Some(&c), 0);
        assert_eq!(v.final_satang, 100);
    }

    #[test]
    fn private_coupon_never_shows_on_panel() {
        let mut c = coupon();
        assert!(coupon_visible_on_panel(&c, 0));
        c.public = false;
        assert!(!coupon_visible_on_panel(&c, 0));
    }

    #[test]
    fn cart_blocks_over_stock_across_duplicate_lines() {
        let lines = vec![
            CartLine { product_id: "a".into(), qty: 2, stock: Some(3), price_satang: 1_000 },
            CartLine { product_id: "a".into(), qty: 2, stock: Some(3), price_satang: 1_000 },
        ];
        assert!(!check_cart(&lines).ok);
        let lines = vec![
            CartLine { product_id: "a".into(), qty: 3, stock: Some(3), price_satang: 1_000 },
            CartLine { product_id: "b".into(), qty: 99, stock: None, price_satang: 500 },
        ];
        let v = check_cart(&lines);
        assert!(v.ok);
        assert_eq!(v.total_satang, 3_000 + 49_500);
    }

    #[test]
    fn post_pay_retry_schedule_matches_node() {
        assert_eq!(post_pay_retry(1), RetryDecision::RetryAfterMs(60_000));
        assert_eq!(post_pay_retry(2), RetryDecision::RetryAfterMs(300_000));
        assert_eq!(post_pay_retry(3), RetryDecision::RetryAfterMs(900_000));
        assert_eq!(post_pay_retry(4), RetryDecision::RetryAfterMs(3_600_000));
        assert_eq!(post_pay_retry(7), RetryDecision::RetryAfterMs(21_600_000));
        assert_eq!(post_pay_retry(8), RetryDecision::Dead);
    }
}
