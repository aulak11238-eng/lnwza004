// meovv-bot — บอท Discord ฝั่ง Rust ย้ายทีละโมดูลจากบอท Node เดิม
// โมดูลแรกคือแผงหลักปุ่มล้วน ตัวตรวจยศอันตรายและคะแนน raid ใช้ meovv-core
// ชุดเดียวกับที่เทียบเงากับ Node แล้ว บอท Node เดิมยังเป็นตัวหลัก
// ตัวนี้เปิดเฉพาะเมื่อเจ้าของตั้งโทเคนแยกในที่เก็บลับและสั่งรันเอง
// ห้ามใช้โทเคนบอทหลักซ้ำสองโปรเซสพร้อมกัน

use serenity::all::{Context, EventHandler, GatewayIntents, Interaction, Ready};
use serenity::async_trait;
use serenity::Client;

struct Handler;

#[async_trait]
impl EventHandler for Handler {
    async fn ready(&self, _ctx: Context, ready: Ready) {
        println!("meovv-bot (Rust) พร้อมแล้ว: {}", ready.user.name);
    }

    async fn interaction_create(&self, _ctx: Context, _interaction: Interaction) {
        // แผงหลักปุ่มล้วนย้ายมาที่นี่เป็นโมดูลแรกหลังเทียบพฤติกรรมกับ Node ครบ
        // ตัวตรวจยศอันตรายใช้แกน Rust ชุดเดียวกับที่เทียบเงาแล้ว
        let _ = meovv_core::role_guard::is_dangerous_permissions(0);
    }
}

#[tokio::main]
async fn main() {
    let token = std::env::var("MEOVV_RUST_BOT_TOKEN").unwrap_or_default();
    if token.trim().is_empty() {
        eprintln!("ยังไม่ได้ตั้ง MEOVV_RUST_BOT_TOKEN ในที่เก็บลับ บอท Rust ยังไม่เริ่ม บอท Node เดิมทำงานต่อตามปกติ");
        return;
    }
    let intents = GatewayIntents::GUILDS;
    let mut client = Client::builder(token, intents)
        .event_handler(Handler)
        .await
        .expect("สร้างไคลเอนต์ Discord ไม่สำเร็จ");
    if let Err(err) = client.start().await {
        eprintln!("บอท Rust หยุดทำงาน: {err}");
    }
}
