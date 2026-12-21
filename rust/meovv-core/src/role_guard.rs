//! ตัวตรวจยศอันตราย + สิทธิ์เชิญบอทขั้นต่ำ
//!
//! ย้ายตรรกะจาก `lib/roleGuard.js` มาตรงตัวเพื่อเทียบผลกันก่อนสลับใช้จริง
//! (เฟส 7 โมดูลบอททีละส่วน ดู `docs/RUST-MIGRATION.md`)
//! ตอนนี้ยังไม่มีใครเรียกใช้จากบอทเดิม พฤติกรรมบอทจึงไม่เปลี่ยน
//! ย้อนกลับ = ไม่เรียกโมดูลนี้
//!
//! หลักการเดิม: บอทต้องไม่แจก/ขายยศที่มีสิทธิ์ระดับผู้ดูแลให้สมาชิกทั่วไป
//! ผ่านเส้นทางอัตโนมัติใด ๆ (self-role, auto-role, verify, XP reward,
//! ร้านยศ, grant_role จากเว็บ) ไม่ว่าแอดมินเซิร์ฟจะตั้งค่าผิดหรือถูกหลอก
//! การตรวจต้องทำฝั่งบอทตอนแจกจริงเสมอ ไม่ใช่แค่ซ่อนในหน้าเว็บ
//!
//! จุดที่ต่างจาก JS โดยตั้งใจจุดเดียว: สตริงตัวเลขที่ใหญ่เกิน `u64`
//! ฝั่ง JS เป็น BigInt ไม่ล้น ฝั่งนี้คืน `u64::MAX` (ติดธงอันตรายทุกตัว
//! ปิดประตูไว้ก่อน) แทนที่จะตัดทิ้งเป็น 0 แล้วเผลอปล่อยผ่าน

use std::collections::HashMap;

/// บิตสิทธิ์ Discord ที่ถือว่าอันตรายถ้าแจกอัตโนมัติ (ค่าตาม Discord API docs)
/// ลำดับชื่อตรงกับ `DANGEROUS_PERMISSION_BITS` ใน JS เพื่อเทียบผลรายชื่อได้เป๊ะ
pub const DANGEROUS_PERMISSIONS: [(&str, u64); 7] = [
    ("KickMembers", 1 << 1),     // เตะสมาชิก
    ("BanMembers", 1 << 2),      // แบนสมาชิก
    ("Administrator", 1 << 3),   // สิทธิ์สูงสุดทุกอย่าง
    ("ManageChannels", 1 << 4),  // สร้าง/แก้/ลบห้อง
    ("ManageGuild", 1 << 5),     // แก้ตั้งค่าเซิร์ฟเวอร์
    ("ManageRoles", 1 << 28),    // สร้าง/แก้/แจกยศ (ยกระดับตัวเองต่อได้)
    ("ManageWebhooks", 1 << 29), // สร้าง webhook ปลอมตัวโพสต์ได้
];

pub const DANGEROUS_PERMISSIONS_MASK: u64 = {
    let mut mask = 0u64;
    let mut i = 0;
    while i < DANGEROUS_PERMISSIONS.len() {
        mask |= DANGEROUS_PERMISSIONS[i].1;
        i += 1;
    }
    mask
};

/// แปลงสตริงตัวเลข (รูปแบบ REST ของ Discord เช่น `"8"`) เป็น bitfield
/// ไม่ใช่ตัวเลขล้วน = 0 เหมือน JS, ตัวเลขล้น `u64` = `u64::MAX` (ดูหัวไฟล์)
pub fn parse_permission_bitfield(input: &str) -> u64 {
    let clean = input.trim();
    if clean.is_empty() || !clean.bytes().all(|b| b.is_ascii_digit()) {
        return 0;
    }
    clean.parse::<u64>().unwrap_or(u64::MAX)
}

/// แปลงจากจำนวนเต็มมีเครื่องหมาย แบบเดียวกับ JS ที่รับ number แล้วทำ BigInt
/// ค่าติดลบคงบิต two's complement ไว้ จึงยังติดธงอันตรายเหมือนฝั่ง JS
pub fn permission_bitfield_from_i64(input: i64) -> u64 {
    input as u64
}

/// รายชื่อสิทธิ์อันตรายที่มีใน bitfield (ว่าง = ปลอดภัย) ลำดับเดียวกับ JS
pub fn dangerous_permission_names(bits: u64) -> Vec<&'static str> {
    DANGEROUS_PERMISSIONS
        .iter()
        .filter(|(_, bit)| bits & bit != 0)
        .map(|(name, _)| *name)
        .collect()
}

pub fn is_dangerous_permissions(bits: u64) -> bool {
    bits & DANGEROUS_PERMISSIONS_MASK != 0
}

/// ยศหนึ่งใบในรูปที่ตัวตรวจต้องการ (ผู้เรียกแปลงจาก discord.js/REST มาให้)
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Role {
    pub id: String,
    pub name: String,
    /// ยศที่ระบบ/บอทอื่นจัดการ (managed role ของ Discord)
    pub managed: bool,
    pub permissions: u64,
}

impl Role {
    /// สร้างจาก permissions แบบสตริง REST (`"8"`) เหมือนที่ JS รับ `{ permissions: "8" }`
    pub fn from_rest(id: impl Into<String>, name: impl Into<String>, managed: bool, permissions: &str) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            managed,
            permissions: parse_permission_bitfield(permissions),
        }
    }
}

/// ผลการตรวจว่ายศแจกอัตโนมัติได้ไหม `reason` เป็นข้อความไทยพร้อมแสดงผู้ใช้
/// ข้อความตรงกับ `assertGrantableRole` ใน JS ทุกกรณี
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantDecision {
    pub ok: bool,
    pub dangerous_permissions: Vec<&'static str>,
    pub reason: String,
}

fn blocked(reason: String) -> GrantDecision {
    GrantDecision { ok: false, dangerous_permissions: Vec::new(), reason }
}

/// ตรวจว่ายศนี้แจกอัตโนมัติได้หรือไม่ `role: None` คือหายศไม่เจอ (ปิดประตู)
/// `guild_id` ใช้กันแจกยศ @everyone (id ของยศนั้นเท่ากับ id เซิร์ฟเวอร์)
pub fn assert_grantable_role(role: Option<&Role>, guild_id: &str) -> GrantDecision {
    let Some(role) = role else {
        return blocked("ไม่พบยศนี้ในเซิร์ฟเวอร์แล้ว".to_string());
    };
    if !guild_id.is_empty() && role.id == guild_id {
        return blocked("ห้ามแจกยศ @everyone อัตโนมัติ".to_string());
    }
    if role.managed {
        return blocked("ยศนี้เป็นยศที่ระบบ/บอทอื่นจัดการ แจกเองไม่ได้".to_string());
    }
    let dangerous = dangerous_permission_names(role.permissions);
    if !dangerous.is_empty() {
        let label = if role.name.is_empty() { role.id.as_str() } else { role.name.as_str() };
        return GrantDecision {
            ok: false,
            reason: format!(
                "ยศ \"{label}\" มีสิทธิ์ระดับผู้ดูแล ({}) ห้ามแจก/ขายอัตโนมัติเด็ดขาด",
                dangerous.join(", ")
            ),
            dangerous_permissions: dangerous,
        };
    }
    GrantDecision { ok: true, dangerous_permissions: Vec::new(), reason: String::new() }
}

/// กรองรายการร้านยศให้เหลือเฉพาะยศที่ขายได้
/// รายการที่หายศไม่เจอหรือยศอันตรายถูกตัดออก (fail-closed เหมือน JS)
pub fn filter_grantable_role_items<'a, T>(
    items: &'a [T],
    role_id_of: impl Fn(&T) -> &str,
    roles_by_id: &HashMap<String, Role>,
) -> Vec<&'a T> {
    items
        .iter()
        .filter(|item| {
            roles_by_id
                .get(role_id_of(item))
                .is_some_and(|role| assert_grantable_role(Some(role), "").ok)
        })
        .collect()
}

/// ห้องนี้อยู่ใน guild ที่คาดหวังหรือไม่ (กัน cross-guild) ปิดประตูทุกกรณีที่ข้อมูลไม่ครบ
/// `guild_id` ต้องเป็นเลข 15–22 หลักแบบเดียวกับ JS
pub fn is_channel_in_guild(channel_guild_id: Option<&str>, guild_id: &str) -> bool {
    let expected = guild_id.trim();
    if !(15..=22).contains(&expected.len()) || !expected.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    channel_guild_id.is_some_and(|actual| actual.trim() == expected)
}

/// ห้องนี้เป็นห้อง Ticket จริงหรือไม่ (กันสั่งปิด/ลบห้องทั่วไปผ่านเส้นทาง ticket)
/// เกณฑ์: ชื่อขึ้นต้น `ticket-` หรืออยู่ใต้หมวดหมู่ ticket ที่ตั้งไว้
pub fn is_ticket_channel(name: &str, parent_id: Option<&str>, ticket_category_id: &str) -> bool {
    if name.starts_with("ticket-") {
        return true;
    }
    let category = ticket_category_id.trim();
    !category.is_empty() && parent_id.is_some_and(|parent| parent.trim() == category)
}

/// สิทธิ์ขั้นต่ำสำหรับลิงก์เชิญบอท แทน Administrator เดิม
/// เลือกเฉพาะที่ใช้จริงในโค้ด รายละเอียดรายตัวอยู่ใน `lib/roleGuard.js`
/// ไม่ขอ: Administrator, ManageGuild, BanMembers, ManageWebhooks,
/// ManageNicknames, AddReactions (โค้ดไม่ได้ใช้)
/// ลำดับชื่อตรงกับ `BOT_INVITE_PERMISSION_BITS` ใน JS
pub const BOT_INVITE_PERMISSIONS_LIST: [(&str, u64); 14] = [
    ("KickMembers", 1 << 1),
    ("ManageChannels", 1 << 4),
    ("ViewChannel", 1 << 10),
    ("SendMessages", 1 << 11),
    ("ManageMessages", 1 << 13),
    ("EmbedLinks", 1 << 14),
    ("AttachFiles", 1 << 15),
    ("ReadMessageHistory", 1 << 16),
    ("UseExternalEmojis", 1 << 18),
    ("ChangeNickname", 1 << 26),
    ("ManageRoles", 1 << 28),
    ("ModerateMembers", 1 << 40),
    ("ManageGuildExpressions", 1 << 30),
    ("CreateGuildExpressions", 1 << 43),
];

pub const BOT_INVITE_PERMISSIONS: u64 = {
    let mut mask = 0u64;
    let mut i = 0;
    while i < BOT_INVITE_PERMISSIONS_LIST.len() {
        mask |= BOT_INVITE_PERMISSIONS_LIST[i].1;
        i += 1;
    }
    mask
};

pub fn bot_invite_permission_names() -> Vec<&'static str> {
    BOT_INVITE_PERMISSIONS_LIST.iter().map(|(name, _)| *name).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // บิตตาม Discord API ชุดเดียวกับ lib/roleGuard.test.js
    const ADMIN: u64 = 1 << 3;
    const MANAGE_ROLES: u64 = 1 << 28;
    const MANAGE_CHANNELS: u64 = 1 << 4;
    const MANAGE_GUILD: u64 = 1 << 5;
    const BAN: u64 = 1 << 2;
    const KICK: u64 = 1 << 1;
    const MANAGE_WEBHOOKS: u64 = 1 << 29;
    const SEND: u64 = 1 << 11;
    const VIEW: u64 = 1 << 10;

    fn role(id: &str, name: &str, permissions: u64) -> Role {
        Role { id: id.into(), name: name.into(), managed: false, permissions }
    }

    #[test]
    fn dangerous_mask_covers_exactly_the_seven_privileged_permissions() {
        assert_eq!(
            DANGEROUS_PERMISSIONS_MASK,
            ADMIN | MANAGE_ROLES | MANAGE_CHANNELS | MANAGE_GUILD | BAN | KICK | MANAGE_WEBHOOKS
        );
    }

    #[test]
    fn owner_role_with_administrator_is_blocked() {
        // เคสช่องโหว่ที่เคยพิสูจน์แล้วฝั่ง JS: ยศ Owner มี Administrator
        let owner = role("111111111111111111", "Owner", ADMIN | SEND | VIEW);
        assert!(is_dangerous_permissions(owner.permissions));
        let res = assert_grantable_role(Some(&owner), "999999999999999999");
        assert!(!res.ok);
        assert_eq!(res.dangerous_permissions, vec!["Administrator"]);
        assert!(res.reason.contains("Owner"));
    }

    #[test]
    fn each_dangerous_permission_alone_blocks_granting() {
        for bit in [ADMIN, MANAGE_ROLES, MANAGE_CHANNELS, MANAGE_GUILD, BAN, KICK, MANAGE_WEBHOOKS] {
            let r = Role::from_rest("1", "X", false, &bit.to_string());
            assert!(!assert_grantable_role(Some(&r), "").ok, "bit {bit} ต้องถูกบล็อก");
        }
    }

    #[test]
    fn dangerous_names_keep_js_order() {
        let bits = MANAGE_WEBHOOKS | ADMIN | KICK;
        assert_eq!(
            dangerous_permission_names(bits),
            vec!["KickMembers", "Administrator", "ManageWebhooks"]
        );
    }

    #[test]
    fn plain_member_vip_role_is_grantable() {
        let vip = role("222222222222222222", "VIP", SEND | VIEW);
        let res = assert_grantable_role(Some(&vip), "");
        assert!(res.ok);
        assert!(res.dangerous_permissions.is_empty());
        assert_eq!(res.reason, "");
        assert!(dangerous_permission_names(vip.permissions).is_empty());
    }

    #[test]
    fn everyone_managed_and_missing_roles_are_blocked() {
        let everyone = Role::from_rest("999", "@everyone", false, "0");
        assert!(!assert_grantable_role(Some(&everyone), "999").ok);
        let managed = Role::from_rest("123", "BotRole", true, "0");
        assert!(!assert_grantable_role(Some(&managed), "").ok);
        assert!(!assert_grantable_role(None, "").ok);
        // ไม่ส่ง guild_id = ไม่เช็ก @everyone เหมือน JS (ค่าเริ่มต้น '')
        assert!(assert_grantable_role(Some(&everyone), "").ok);
    }

    #[test]
    fn bitfield_parsing_matches_js() {
        assert_eq!(parse_permission_bitfield("8"), 8);
        assert_eq!(parse_permission_bitfield(" 8 "), 8);
        assert_eq!(permission_bitfield_from_i64(8), 8);
        assert_eq!(parse_permission_bitfield("garbage"), 0);
        assert_eq!(parse_permission_bitfield(""), 0);
        assert_eq!(parse_permission_bitfield("-8"), 0);
        // ModerateMembers คือบิต 40 ต้องรอดการแปลงสตริงเกิน 32 บิต
        assert_eq!(parse_permission_bitfield(&(1u64 << 40).to_string()), 1u64 << 40);
        // ค่าติดลบฝั่ง JS ยังติดธง Administrator (บิต two's complement)
        assert!(is_dangerous_permissions(permission_bitfield_from_i64(-8)));
    }

    #[test]
    fn overflowing_bitfield_string_fails_closed() {
        // จุดต่างจาก JS โดยตั้งใจ: ล้น u64 ต้องไม่กลายเป็น 0 แล้วปล่อยผ่าน
        let bits = parse_permission_bitfield("99999999999999999999999999");
        assert_eq!(bits, u64::MAX);
        assert_eq!(dangerous_permission_names(bits).len(), 7);
    }

    #[test]
    fn role_shop_filter_drops_dangerous_and_unknown_roles() {
        let mut roles = HashMap::new();
        roles.insert("111".to_string(), Role::from_rest("111", "Owner", false, &ADMIN.to_string()));
        roles.insert("222".to_string(), Role::from_rest("222", "VIP", false, &SEND.to_string()));
        let items = vec![
            ("111", "Owner"),
            ("222", "VIP"),
            ("333", "Ghost"),
            ("", "Unset"),
        ];
        let kept: Vec<&str> = filter_grantable_role_items(&items, |item| item.0, &roles)
            .iter()
            .map(|item| item.0)
            .collect();
        assert_eq!(kept, vec!["222"]);
    }

    #[test]
    fn invite_permissions_are_least_privilege_never_administrator() {
        assert_eq!(BOT_INVITE_PERMISSIONS & ADMIN, 0);
        assert_eq!(BOT_INVITE_PERMISSIONS & MANAGE_GUILD, 0);
        assert_eq!(BOT_INVITE_PERMISSIONS & BAN, 0);
        assert_eq!(BOT_INVITE_PERMISSIONS & MANAGE_WEBHOOKS, 0);
        for name in [
            "ManageChannels", "ManageRoles", "KickMembers", "ManageMessages",
            "SendMessages", "EmbedLinks", "AttachFiles", "ReadMessageHistory",
            "UseExternalEmojis", "ModerateMembers", "ViewChannel", "ChangeNickname",
        ] {
            assert!(bot_invite_permission_names().contains(&name), "ขาด {name}");
        }
        assert!(bot_invite_permission_names().contains(&"ManageGuildExpressions"));
        assert!(bot_invite_permission_names().contains(&"CreateGuildExpressions"));
        assert_eq!(BOT_INVITE_PERMISSIONS & (1u64 << 30), 1u64 << 30);
        assert_eq!(BOT_INVITE_PERMISSIONS & (1u64 << 43), 1u64 << 43);
        // ตัวเลขเดียวกับ BOT_INVITE_PERMISSIONS ใน JS
        assert_eq!(BOT_INVITE_PERMISSIONS.to_string(), "9897014324242");
    }

    #[test]
    fn cross_guild_channel_check_fails_closed() {
        assert!(is_channel_in_guild(Some("111111111111111111"), "111111111111111111"));
        assert!(!is_channel_in_guild(Some("222222222222222222"), "111111111111111111"));
        assert!(!is_channel_in_guild(Some("111111111111111111"), ""));
        assert!(!is_channel_in_guild(None, "111111111111111111"));
        assert!(!is_channel_in_guild(Some("111"), "111")); // สั้นกว่า snowflake จริง
    }

    #[test]
    fn ticket_channel_recognition_rejects_ordinary_channels() {
        assert!(is_ticket_channel("ticket-user-1234", None, ""));
        assert!(is_ticket_channel("general", Some("555"), "555"));
        assert!(!is_ticket_channel("general", Some("777"), "555"));
        assert!(!is_ticket_channel("announcements", None, ""));
        assert!(!is_ticket_channel("", None, ""));
    }
}
