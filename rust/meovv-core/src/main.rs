//! Binary ของ meovv-core
//!
//! - ไม่เปิด feature `http`: พิมพ์สถานะ/สาธิตแกน ledger + AI router แล้วจบ
//! - เปิด feature `http`: HTTP service ภายในด้วย axum
//!
//! การตั้งค่าผ่าน env (ห้าม hardcode secret ในโค้ด):
//! - `MEOVV_CORE_BIND` ที่อยู่ฟัง ค่าเริ่มต้น `127.0.0.1:8787`
//! - `MEOVV_CORE_DB` ไฟล์ SQLite ค่าเริ่มต้น `meovv-core.db` (`:memory:` = ชั่วคราว)
//! - `MEOVV_CORE_AUTH_TOKEN` shared secret ระหว่าง Node กับบริการนี้
//!   ถ้าตั้งไว้ ทุก endpoint `/v1/*` ต้องส่ง `Authorization: Bearer <token>`
//!   ถ้าไม่ตั้ง อนุญาตเฉพาะ bind loopback เท่านั้น และ endpoint เทียบยอด
//!   (shadow) จะปิดตาย (503) เพราะเปิดให้เฉพาะผู้มี auth เท่านั้น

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
    use axum::extract::{Path, Request, State};
    use axum::http::{header, StatusCode};
    use axum::middleware::{self, Next};
    use axum::response::Response;
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use meovv_core::ai_router::{is_money_decision_purpose, AiRouterPolicy};
    use meovv_core::auth::{AuthToken, AUTH_TOKEN_ENV};
    use meovv_core::ledger::{AccountKind, LedgerError, Posting, Side, TransactionRequest};
    use meovv_core::shadow::{LegacyBalance, ShadowReport};
    use meovv_core::slip::{
        evaluate_slip, parse_slip_qr, DuplicateStatus, SlipCheckInput, SlipRefRegistry,
    };
    use meovv_core::store::{SqliteLedger, StoreError};
    use serde::Deserialize;
    use serde_json::{json, Value};
    use std::net::SocketAddr;
    use std::sync::{Arc, Mutex};

    struct Core {
        store: SqliteLedger,
        router: Option<AiRouterPolicy>,
        auth: Option<AuthToken>,
        /// ทะเบียนสลิปที่เคยเห็น (hash อย่างเดียว ในหน่วยความจำ)
        slip_refs: SlipRefRegistry,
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

    fn store_err(e: StoreError) -> (StatusCode, Json<Value>) {
        match e {
            StoreError::Ledger(le) => {
                let status = match le {
                    LedgerError::UnknownAccount(_) => StatusCode::NOT_FOUND,
                    LedgerError::IdempotencyConflict(_)
                    | LedgerError::AccountAlreadyExists(_) => StatusCode::CONFLICT,
                    LedgerError::InsufficientFunds { .. } => StatusCode::UNPROCESSABLE_ENTITY,
                    _ => StatusCode::BAD_REQUEST,
                };
                err(status, le.to_string())
            }
            StoreError::Db(_) => err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "ฐานข้อมูลผิดพลาด".to_string(),
            ),
        }
    }

    /// ตรวจ auth ทุก request ยกเว้น /health
    /// - ตั้ง token ไว้: ทุก /v1/* ต้องมี Bearer token ที่ถูกต้อง ไม่งั้น 401
    /// - ไม่ได้ตั้ง token (loopback เท่านั้น): endpoint เดิมใช้ได้
    ///   แต่ shadow compare ปิดตาย 503 เพราะเฉพาะผู้มี auth เท่านั้น
    async fn require_auth(
        State(state): State<Shared>,
        request: Request,
        next: Next,
    ) -> Result<Response, (StatusCode, Json<Value>)> {
        let path = request.uri().path().to_string();
        if path == "/health" {
            return Ok(next.run(request).await);
        }
        let auth = {
            let core = state.lock().unwrap();
            core.auth.clone()
        };
        match auth {
            Some(auth) => {
                let presented = request
                    .headers()
                    .get(header::AUTHORIZATION)
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_string)
                    .or_else(|| {
                        request
                            .headers()
                            .get("x-meovv-token")
                            .and_then(|v| v.to_str().ok())
                            .map(str::to_string)
                    });
                if auth.verify_authorization(presented.as_deref()) {
                    Ok(next.run(request).await)
                } else {
                    Err(err(StatusCode::UNAUTHORIZED, "auth token ไม่ถูกต้อง".to_string()))
                }
            }
            None => {
                // shadow กับ slip มีข้อมูลยอด/ชื่อผู้รับ เปิดเฉพาะผู้มี auth
                if path.starts_with("/v1/shadow") || path.starts_with("/v1/slip") {
                    Err(err(
                        StatusCode::SERVICE_UNAVAILABLE,
                        format!("ยังไม่ได้ตั้ง {AUTH_TOKEN_ENV} — endpoint นี้เปิดเฉพาะผู้มี auth"),
                    ))
                } else {
                    Ok(next.run(request).await)
                }
            }
        }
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
        let created = core.store.ensure_account(&body.id, kind).map_err(store_err)?;
        let balance = core.store.balance_satang(&body.id).unwrap_or(0);
        Ok(Json(json!({ "ok": true, "id": body.id, "created": created, "balanceSatang": balance })))
    }

    async fn balance(
        State(state): State<Shared>,
        Path(id): Path<String>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let core = state.lock().unwrap();
        match core.store.balance_satang(&id) {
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
            .store
            .post(TransactionRequest {
                idempotency_key: body.idempotency_key,
                memo: body.memo,
                postings,
                created_at_ms: body.created_at_ms,
            })
            .map_err(store_err)?;
        Ok(Json(json!({
            "ok": true,
            "txId": receipt.tx_id,
            "idempotencyKey": receipt.idempotency_key,
            "duplicate": receipt.duplicate,
            "balancesAfterSatang": receipt.balances_after,
        })))
    }

    #[derive(Deserialize)]
    struct LegacyBalanceIn {
        account_id: String,
        balance_satang: i64,
    }

    #[derive(Deserialize)]
    struct ShadowCompareIn {
        #[serde(default)]
        source: String,
        #[serde(default)]
        now_ms: i64,
        #[serde(default)]
        include_ledger_only: bool,
        balances: Vec<LegacyBalanceIn>,
    }

    fn shadow_json(report: &ShadowReport) -> Value {
        json!({
            "ok": true,
            "mode": "shadow",
            "note": "เทียบยอดอย่างเดียว ไม่แตะเงินจริง",
            "runId": report.run_id,
            "source": report.source,
            "createdAtMs": report.created_at_ms,
            "matched": report.matched,
            "mismatched": report.mismatched,
            "clean": report.is_clean(),
            "totalAbsDiffSatang": report.total_abs_diff_satang,
            "diffs": report.diffs.iter().map(|d| json!({
                "accountId": d.account_id,
                "status": d.status.as_str(),
                "legacySatang": d.legacy_satang,
                "ledgerSatang": d.ledger_satang,
                "diffSatang": d.diff_satang,
            })).collect::<Vec<_>>(),
        })
    }

    /// โหมดเงาเทียบยอด — เฉพาะผู้มี auth (middleware กันไว้) ไม่แตะเงินจริง
    async fn shadow_compare(
        State(state): State<Shared>,
        Json(body): Json<ShadowCompareIn>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let legacy: Vec<LegacyBalance> = body
            .balances
            .into_iter()
            .map(|b| LegacyBalance { account_id: b.account_id, balance_satang: b.balance_satang })
            .collect();
        let mut core = state.lock().unwrap();
        let report = core
            .store
            .shadow_compare(&legacy, body.include_ledger_only, &body.source, body.now_ms)
            .map_err(store_err)?;
        Ok(Json(shadow_json(&report)))
    }

    async fn shadow_run(
        State(state): State<Shared>,
        Path(run_id): Path<u64>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let core = state.lock().unwrap();
        match core.store.shadow_run(run_id).map_err(store_err)? {
            Some(report) => Ok(Json(shadow_json(&report))),
            None => Err(err(StatusCode::NOT_FOUND, format!("ไม่พบรอบเทียบยอด: {run_id}"))),
        }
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
        /// HTTP status จากเจ้า AI (429 = พักเจ้าทันที)
        #[serde(default)]
        status: u16,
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
            .record_failure_with_status(&name, body.now_ms, body.retry_after_ms, body.status)
            .map_err(|e| err(StatusCode::NOT_FOUND, e.to_string()))?;
        Ok(Json(json!({ "ok": true, "provider": name, "circuit": format!("{circuit:?}").to_lowercase() })))
    }

    #[derive(Deserialize)]
    struct SlipCheckIn {
        order_ref: String,
        #[serde(default)]
        remaining_satang: i64,
        #[serde(default)]
        amount_satang: Option<i64>,
        #[serde(default)]
        receiver_name: String,
        #[serde(default)]
        expected_receiver: Option<String>,
        #[serde(default)]
        duplicate_order_ref: Option<String>,
        /// เลขอ้างอิงสลิป ใช้เช็กซ้ำกับทะเบียนในหน่วยความจำ
        #[serde(default)]
        slip_ref: Option<String>,
        /// ข้อความ QR สลิปดิบ ถ้าส่งมาจะแกะโครงสร้าง/ยอดให้ก่อน
        #[serde(default)]
        raw_qr: Option<String>,
        /// บันทึกเลขอ้างอิงเข้าทะเบียนหลังตรวจ (ค่าเริ่มต้นไม่บันทึก
        /// เพราะช่วงเทียบผลกับระบบเดิมยังไม่ควรทิ้งร่องรอย)
        #[serde(default)]
        register_ref: bool,
        #[serde(default)]
        transferred_at_ms: Option<i64>,
        #[serde(default)]
        order_created_at_ms: Option<i64>,
        #[serde(default)]
        now_ms: i64,
        #[serde(default)]
        api_verified: bool,
    }

    fn layer_json(check: &meovv_core::slip::LayerCheck) -> Value {
        json!({ "ok": check.ok, "code": check.code, "labelTh": check.label_th })
    }

    /// ตรวจสลิปเชิงโครงสร้างสี่ชั้น — รายงานอย่างเดียว ไม่ตัดสินเงินแทนระบบหลัก
    async fn slip_check(
        State(state): State<Shared>,
        Json(body): Json<SlipCheckIn>,
    ) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
        let mut qr_json = json!(null);
        let mut amount_satang = body.amount_satang;
        let mut slip_ref = body.slip_ref.clone();
        if let Some(raw_qr) = body.raw_qr.as_deref().filter(|v| !v.trim().is_empty()) {
            match parse_slip_qr(raw_qr) {
                Ok(parsed) => {
                    if amount_satang.is_none() {
                        amount_satang = parsed.amount_satang;
                    }
                    if slip_ref.is_none() {
                        slip_ref = Some(parsed.reference.clone());
                    }
                    qr_json = json!({
                        "ok": true,
                        "reference": parsed.reference,
                        "bankCode": parsed.bank_code,
                        "bankName": parsed.bank_name,
                        "amountSatang": parsed.amount_satang,
                    });
                }
                Err(e) => {
                    // QR โครงสร้างพัง/ถูกแก้ ไม่ต้องตรวจชั้นอื่นต่อ
                    return Ok(Json(json!({
                        "ok": true,
                        "decidesMoney": false,
                        "verdict": "fails_structural_checks",
                        "qr": { "ok": false, "code": e.code(), "error": e.to_string() },
                    })));
                }
            }
        }

        let mut core = state.lock().unwrap();
        let mut duplicate_order_ref = body.duplicate_order_ref.clone();
        if duplicate_order_ref.is_none() {
            if let Some(reference) = slip_ref.as_deref() {
                if let DuplicateStatus::OtherOrder(existing) =
                    core.slip_refs.lookup(reference, &body.order_ref)
                {
                    duplicate_order_ref = Some(existing);
                }
            }
        }
        let report = evaluate_slip(&SlipCheckInput {
            order_ref: body.order_ref.clone(),
            remaining_satang: body.remaining_satang,
            amount_satang,
            receiver_name: body.receiver_name.clone(),
            expected_receiver: body.expected_receiver.clone(),
            duplicate_order_ref,
            transferred_at_ms: body.transferred_at_ms,
            order_created_at_ms: body.order_created_at_ms,
            now_ms: body.now_ms,
            api_verified: body.api_verified,
        });
        if body.register_ref {
            if let Some(reference) = slip_ref.as_deref() {
                core.slip_refs.register(reference, &body.order_ref);
            }
        }
        Ok(Json(json!({
            "ok": true,
            "decidesMoney": report.decides_money,
            "note": "ตรวจโครงสร้างอย่างเดียว ระบบหลักตัดสินเรื่องเงิน",
            "verdict": report.verdict.as_str(),
            "amountSatang": report.amount_satang,
            "remainingSatang": report.remaining_satang,
            "overpaidSatang": report.overpaid_satang,
            "shortfallSatang": report.shortfall_satang,
            "qr": qr_json,
            "checks": {
                "receiver": layer_json(&report.receiver),
                "amount": layer_json(&report.amount),
                "duplicate": layer_json(&report.duplicate),
                "time": layer_json(&report.time),
            },
        })))
    }

    fn build_app(store: SqliteLedger, auth: Option<AuthToken>) -> Router {
        let state: Shared = Arc::new(Mutex::new(Core {
            store,
            router: None,
            auth,
            slip_refs: SlipRefRegistry::new(),
        }));
        Router::new()
            .route("/health", get(health))
            .route("/v1/accounts", post(open_account))
            .route("/v1/accounts/{id}/balance", get(balance))
            .route("/v1/ledger/transactions", post(post_transaction))
            .route("/v1/shadow/compare", post(shadow_compare))
            .route("/v1/shadow/runs/{run_id}", get(shadow_run))
            .route("/v1/slip/check", post(slip_check))
            .route("/v1/ai/route", post(ai_route))
            .route("/v1/ai/providers/{name}/success", post(ai_success))
            .route("/v1/ai/providers/{name}/failure", post(ai_failure))
            .layer(middleware::from_fn_with_state(state.clone(), require_auth))
            .with_state(state)
    }

    pub async fn run() {
        let bind = std::env::var("MEOVV_CORE_BIND").unwrap_or_else(|_| "127.0.0.1:8787".to_string());
        let db_path = std::env::var("MEOVV_CORE_DB").unwrap_or_else(|_| "meovv-core.db".to_string());
        let auth = AuthToken::from_env(AUTH_TOKEN_ENV)
            .unwrap_or_else(|e| panic!("ตั้งค่า {AUTH_TOKEN_ENV} ไม่ถูกต้อง: {e}"));

        // ไม่มี auth = ฟังเฉพาะ loopback เท่านั้น ห้ามเปิดออกเครือข่าย
        if auth.is_none() {
            let addr: SocketAddr = bind
                .parse()
                .unwrap_or_else(|_| panic!("MEOVV_CORE_BIND ไม่ถูกต้อง: {bind}"));
            if !addr.ip().is_loopback() {
                panic!(
                    "ปฏิเสธ bind {bind} โดยไม่มี {AUTH_TOKEN_ENV} — ตั้ง token ก่อนเปิดออกเครือข่าย"
                );
            }
        }

        let store = if db_path == ":memory:" {
            SqliteLedger::open_in_memory()
        } else {
            SqliteLedger::open(&db_path)
        }
        .unwrap_or_else(|e| panic!("เปิดฐานข้อมูล {db_path} ไม่ได้: {e}"));

        let app = build_app(store, auth.clone());
        let listener = tokio::net::TcpListener::bind(&bind)
            .await
            .unwrap_or_else(|e| panic!("bind {bind} ไม่ได้: {e}"));
        // ห้ามพิมพ์ token — บอกแค่สถานะว่าเปิด auth หรือไม่
        println!(
            "meovv-core http ฟังที่ http://{bind} db={db_path} auth={}",
            if auth.is_some() { "on" } else { "off (loopback only, shadow/slip ปิด)" }
        );
        axum::serve(listener, app).await.expect("axum serve ล้มเหลว");
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use axum::body::Body;
        use axum::http::Request as HttpRequest;
        use tower::ServiceExt;

        // token สำหรับเทสต์เท่านั้น ไม่ใช่ secret จริง
        const TEST_TOKEN: &str = "test-only-token-0123456789abcdef";

        async fn call(
            app: &Router,
            method: &str,
            uri: &str,
            token: Option<&str>,
            body: Option<Value>,
        ) -> (StatusCode, Value) {
            let mut builder = HttpRequest::builder().method(method).uri(uri);
            if let Some(token) = token {
                builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
            }
            let request = match body {
                Some(value) => builder
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(value.to_string()))
                    .unwrap(),
                None => builder.body(Body::empty()).unwrap(),
            };
            let response = app.clone().oneshot(request).await.unwrap();
            let status = response.status();
            let bytes = axum::body::to_bytes(response.into_body(), usize::MAX).await.unwrap();
            let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            (status, json)
        }

        #[tokio::test]
        async fn auth_required_when_token_configured() {
            let app = build_app(
                SqliteLedger::open_in_memory().unwrap(),
                Some(AuthToken::from_token(TEST_TOKEN).unwrap()),
            );
            // /health เปิดเสมอ
            let (status, _) = call(&app, "GET", "/health", None, None).await;
            assert_eq!(status, StatusCode::OK);
            // ไม่มี token / token ผิด -> 401 ทั้ง endpoint เดิมและ shadow
            let (status, _) = call(
                &app, "POST", "/v1/accounts", None,
                Some(json!({"id": "wallet:1", "kind": "user_wallet"})),
            ).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
            let (status, _) = call(
                &app, "POST", "/v1/shadow/compare", Some("wrong-token-0123456789"),
                Some(json!({"balances": []})),
            ).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
            // token ถูก -> endpoint เดิมทำงาน
            let (status, body) = call(
                &app, "POST", "/v1/accounts", Some(TEST_TOKEN),
                Some(json!({"id": "wallet:1", "kind": "user_wallet"})),
            ).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["created"], json!(true));
        }

        #[tokio::test]
        async fn shadow_compare_reports_diff_without_touching_money() {
            let app = build_app(
                SqliteLedger::open_in_memory().unwrap(),
                Some(AuthToken::from_token(TEST_TOKEN).unwrap()),
            );
            for (id, kind) in [("clearing:topup", "clearing"), ("wallet:111", "user_wallet")] {
                let (status, _) = call(
                    &app, "POST", "/v1/accounts", Some(TEST_TOKEN),
                    Some(json!({"id": id, "kind": kind})),
                ).await;
                assert_eq!(status, StatusCode::OK);
            }
            let (status, _) = call(
                &app, "POST", "/v1/ledger/transactions", Some(TEST_TOKEN),
                Some(json!({
                    "idempotency_key": "topup-1",
                    "memo": "เติมเงิน",
                    "postings": [
                        {"account_id": "clearing:topup", "side": "debit", "amount_satang": 10000},
                        {"account_id": "wallet:111", "side": "credit", "amount_satang": 10000}
                    ]
                })),
            ).await;
            assert_eq!(status, StatusCode::OK);

            // ระบบเดิมบอก 9,500 แต่ ledger มี 10,000 -> diff +500 ไม่แตะเงินจริง
            let (status, body) = call(
                &app, "POST", "/v1/shadow/compare", Some(TEST_TOKEN),
                Some(json!({
                    "source": "node",
                    "balances": [{"account_id": "wallet:111", "balance_satang": 9500}]
                })),
            ).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["mode"], json!("shadow"));
            assert_eq!(body["clean"], json!(false));
            assert_eq!(body["diffs"][0]["diffSatang"], json!(500));

            let (status, body) = call(
                &app, "GET", "/v1/accounts/wallet:111/balance", Some(TEST_TOKEN), None,
            ).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["balanceSatang"], json!(10000)); // ยอดเดิมเป๊ะ
        }

        #[tokio::test]
        async fn slip_check_reports_structure_without_deciding_money() {
            let app = build_app(
                SqliteLedger::open_in_memory().unwrap(),
                Some(AuthToken::from_token(TEST_TOKEN).unwrap()),
            );
            let payload = json!({
                "order_ref": "ORD-1",
                "remaining_satang": 10000,
                "raw_qr": "0030000600000101030140209REF1234565406100.009104EF0F",
                "receiver_name": "นายร้าน ตัวอย่าง",
                "expected_receiver": "ร้านตัวอย่าง",
                "transferred_at_ms": 1000000,
                "order_created_at_ms": 900000,
                "now_ms": 1100000,
                "api_verified": true,
                "register_ref": true
            });
            let (status, body) = call(&app, "POST", "/v1/slip/check", Some(TEST_TOKEN), Some(payload.clone())).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["verdict"], json!("passes_structural_checks"));
            assert_eq!(body["decidesMoney"], json!(false));
            assert_eq!(body["qr"]["bankName"], json!("ธนาคารไทยพาณิชย์"));

            // สลิปใบเดิมเอาไปใช้กับออเดอร์อื่น ต้องชนชั้นซ้ำ
            let mut reused = payload.clone();
            reused["order_ref"] = json!("ORD-2");
            reused["register_ref"] = json!(false);
            let (status, body) = call(&app, "POST", "/v1/slip/check", Some(TEST_TOKEN), Some(reused)).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["verdict"], json!("fails_structural_checks"));
            assert_eq!(body["checks"]["duplicate"]["code"], json!("slip_reused_other_order"));

            // QR ถูกแก้ยอด CRC ไม่ตรง
            let (status, body) = call(
                &app, "POST", "/v1/slip/check", Some(TEST_TOKEN),
                Some(json!({"order_ref": "ORD-3", "raw_qr": "0030000600000101030140209REF1234565406900.009104EF0F"})),
            ).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(body["qr"]["code"], json!("crc_mismatch"));
        }

        #[tokio::test]
        async fn without_token_old_endpoints_work_but_shadow_is_closed() {
            let app = build_app(SqliteLedger::open_in_memory().unwrap(), None);
            let (status, _) = call(
                &app, "POST", "/v1/accounts", None,
                Some(json!({"id": "wallet:1", "kind": "user_wallet"})),
            ).await;
            assert_eq!(status, StatusCode::OK);
            let (status, _) = call(
                &app, "POST", "/v1/shadow/compare", None,
                Some(json!({"balances": []})),
            ).await;
            assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
            // slip check ก็ปิดเช่นกัน เพราะมีชื่อผู้รับ/ยอดอยู่ในคำขอ
            let (status, _) = call(
                &app, "POST", "/v1/slip/check", None,
                Some(json!({"order_ref": "ORD-1"})),
            ).await;
            assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        }
    }
}
