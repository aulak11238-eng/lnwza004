//! Binary ของ meovv-core
//!
//! - ไม่เปิด feature `http`: พิมพ์สถานะ/สาธิตแกน ledger + AI router แล้วจบ
//! - เปิด feature `http`: HTTP service ภายในด้วย axum (bind 127.0.0.1 เป็นค่าเริ่มต้น)
//!
//! ⚠️ HTTP service เฟสนี้ยังไม่มี auth และเก็บข้อมูลในหน่วยความจำเท่านั้น
//! ห้ามเปิดออกอินเทอร์เน็ต ก่อนใช้จริงต้องเพิ่ม shared secret/mTLS + ฐานข้อมูลถาวร
//! ตามแผนใน `docs/RUST-MIGRATION.md`

#[cfg(not(feature = "http"))]
fn main() {
    use meovv_core::ai_router::AiRouterPolicy;
    use meovv_core::ledger::{AccountKind, Ledger};

    let mut ledger = Ledger::new();
    ledger.open_account("clearing:topup", AccountKind::Clearing).unwrap();
    ledger.open_account("wallet:demo", AccountKind::UserWallet).unwrap();
    ledger.open_account("revenue:store", AccountKind::Revenue).unwrap();
    ledger
        .transfer("clearing:topup", "wallet:demo", 10_000, "demo-topup", "สาธิตเติม 100 บาท", 0)
        .unwrap();
    ledger
        .transfer("wallet:demo", "revenue:store", 2_550, "demo-order", "สาธิตซื้อ 25.50 บาท", 0)
        .unwrap();

    let mut router = AiRouterPolicy::with_default_providers(3, 60_000, 0, 0);
    println!("meovv-core 0.1.0 (library demo, ไม่มี HTTP — เปิดด้วย --features http)");
    println!(
        "ledger: wallet:demo = {} สตางค์, trial balance = {} (ต้องเป็น 0)",
        ledger.balance_satang("wallet:demo").unwrap_or(0),
        ledger.trial_balance_satang()
    );
    println!("ai candidates: {}", router.ordered_candidates(0).join(", "));
}

#[cfg(feature = "http")]
#[tokio::main]
async fn main() {
    http::run().await;
}

#[cfg(feature = "http")]
mod http {
    use axum::extract::{Path, State};
    use axum::http::StatusCode;
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use meovv_core::ai_router::{is_money_decision_purpose, AiRouterPolicy};
    use meovv_core::ledger::{
        AccountKind, Ledger, LedgerError, Posting, Side, TransactionRequest,
    };
    use serde::Deserialize;
    use serde_json::{json, Value};
    use std::sync::{Arc, Mutex};

    #[derive(Default)]
    struct Core {
        ledger: Ledger,
        router: Option<AiRouterPolicy>,
    }

    type Shared = Arc<Mutex<Core>>;

    fn router_policy(core: &mut Core) -> &mut AiRouterPolicy {
        core.router.get_or_insert_with(|| {
            // ค่าเริ่มต้นตรงแนว Node: threshold/cooldown/งบปรับผ่าน env ในเฟสถัดไป
            AiRouterPolicy::with_default_providers(3, 60_000, 0, 0)
        })
    }

    fn err(status: StatusCode, message: String) -> (StatusCode, Json<Value>) {
        (status, Json(json!({ "ok": false, "error": message })))
    }

    fn ledger_err(e: LedgerError) -> (StatusCode, Json<Value>) {
        let status = match e {
            LedgerError::UnknownAccount(_) => StatusCode::NOT_FOUND,
            LedgerError::IdempotencyConflict(_) | LedgerError::AccountAlreadyExists(_) => {
                StatusCode::CONFLICT
            }
            LedgerError::InsufficientFunds { .. } => StatusCode::UNPROCESSABLE_ENTITY,
            _ => StatusCode::BAD_REQUEST,
        };
        err(status, e.to_string())
    }

    async fn health() -> Json<Value> {
        Json(json!({ "ok": true, "service": "meovv-core", "version": env!("CARGO_PKG_VERSION") }))
    }

    #[derive(Deserialize)]
    struct OpenAccount {
        id: String,
        kind: String,
    }

    async fn open_account(
        State(state): State<Shared>,
        Json(body): Json<OpenAccount>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let kind = AccountKind::parse(&body.kind)
            .ok_or_else(|| err(StatusCode::BAD_REQUEST, format!("kind ไม่รู้จัก: {}", body.kind)))?;
        let mut core = state.lock().unwrap();
        let created = core.ledger.ensure_account(&body.id, kind).map_err(ledger_err)?;
        let balance = core.ledger.balance_satang(&body.id).unwrap_or(0);
        Ok(Json(json!({ "ok": true, "id": body.id, "created": created, "balanceSatang": balance })))
    }

    async fn balance(
        State(state): State<Shared>,
        Path(id): Path<String>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let core = state.lock().unwrap();
        match core.ledger.balance_satang(&id) {
            Some(balance) => Ok(Json(json!({ "ok": true, "id": id, "balanceSatang": balance }))),
            None => Err(err(StatusCode::NOT_FOUND, format!("ไม่พบบัญชี: {id}"))),
        }
    }

    #[derive(Deserialize)]
    struct PostingIn {
        account_id: String,
        side: String,
        amount_satang: i64,
    }

    #[derive(Deserialize)]
    struct TransactionIn {
        idempotency_key: String,
        #[serde(default)]
        memo: String,
        postings: Vec<PostingIn>,
        #[serde(default)]
        created_at_ms: i64,
    }

    async fn post_transaction(
        State(state): State<Shared>,
        Json(body): Json<TransactionIn>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let mut postings = Vec::with_capacity(body.postings.len());
        for p in body.postings {
            let side = Side::parse(&p.side).ok_or_else(|| {
                err(StatusCode::BAD_REQUEST, format!("side ไม่รู้จัก: {}", p.side))
            })?;
            postings.push(Posting { account_id: p.account_id, side, amount_satang: p.amount_satang });
        }
        let mut core = state.lock().unwrap();
        let receipt = core
            .ledger
            .post(TransactionRequest {
                idempotency_key: body.idempotency_key,
                memo: body.memo,
                postings,
                created_at_ms: body.created_at_ms,
            })
            .map_err(ledger_err)?;
        Ok(Json(json!({
            "ok": true,
            "txId": receipt.tx_id,
            "idempotencyKey": receipt.idempotency_key,
            "duplicate": receipt.duplicate,
            "balancesAfterSatang": receipt.balances_after,
        })))
    }

    #[derive(Deserialize)]
    struct RouteIn {
        #[serde(default)]
        now_ms: i64,
        #[serde(default)]
        purpose: String,
    }

    async fn ai_route(
        State(state): State<Shared>,
        Json(body): Json<RouteIn>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        if is_money_decision_purpose(&body.purpose) {
            return Err(err(
                StatusCode::FORBIDDEN,
                "เรื่องเงิน/สลิปห้ามให้ LLM ตัดสิน".to_string(),
            ));
        }
        let mut core = state.lock().unwrap();
        let candidates = router_policy(&mut core).ordered_candidates(body.now_ms);
        Ok(Json(json!({ "ok": true, "candidates": candidates })))
    }

    #[derive(Deserialize)]
    struct OutcomeIn {
        #[serde(default)]
        now_ms: i64,
        #[serde(default)]
        retry_after_ms: Option<i64>,
    }

    async fn ai_success(
        State(state): State<Shared>,
        Path(name): Path<String>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let mut core = state.lock().unwrap();
        router_policy(&mut core)
            .record_success(&name)
            .map_err(|e| err(StatusCode::NOT_FOUND, e.to_string()))?;
        Ok(Json(json!({ "ok": true, "provider": name, "circuit": "closed" })))
    }

    async fn ai_failure(
        State(state): State<Shared>,
        Path(name): Path<String>,
        Json(body): Json<OutcomeIn>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let mut core = state.lock().unwrap();
        let circuit = router_policy(&mut core)
            .record_failure(&name, body.now_ms, body.retry_after_ms)
            .map_err(|e| err(StatusCode::NOT_FOUND, e.to_string()))?;
        Ok(Json(json!({ "ok": true, "provider": name, "circuit": format!("{circuit:?}").to_lowercase() })))
    }

    pub async fn run() {
        let state: Shared = Arc::new(Mutex::new(Core::default()));
        let app = Router::new()
            .route("/health", get(health))
            .route("/v1/accounts", post(open_account))
            .route("/v1/accounts/{id}/balance", get(balance))
            .route("/v1/ledger/transactions", post(post_transaction))
            .route("/v1/ai/route", post(ai_route))
            .route("/v1/ai/providers/{name}/success", post(ai_success))
            .route("/v1/ai/providers/{name}/failure", post(ai_failure))
            .with_state(state);

        let bind = std::env::var("MEOVV_CORE_BIND").unwrap_or_else(|_| "127.0.0.1:8787".to_string());
        let listener = tokio::net::TcpListener::bind(&bind)
            .await
            .unwrap_or_else(|e| panic!("bind {bind} ไม่ได้: {e}"));
        println!("meovv-core http ฟังที่ http://{bind} (ภายในเท่านั้น ยังไม่มี auth)");
        axum::serve(listener, app).await.expect("axum serve ล้มเหลว");
    }
}
