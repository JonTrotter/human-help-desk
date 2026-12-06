//! CHG-067: Knowledge Base matches in the chat (AC-010-49, AC-010-50, AC-010-16). Against Postgres with the
//! seeded articles and the `fake` backend. A test proves that a lookup ran, or didn't, by holding an
//! `ACCESS EXCLUSIVE` lock on `kb_article`: a lookup waits on it, and nothing else in the chat touches that table.

use super::*;

const COFFEE: &str = "My human will not boot before coffee";
const COFFEE_TITLE: &str = "Human will not boot before coffee";
/// No term of this matches any article.
const NO_MATCH: &str = "Zqxv wbbk";
const WAIT: Duration = Duration::from_secs(20);

fn numbers(v: &Value) -> Vec<String> {
    v.as_array().unwrap_or_else(|| panic!("articles is an array: {v}")).iter().map(|a| a["number"].as_str().unwrap().to_owned()).collect()
}

/// Holds an `ACCESS EXCLUSIVE` lock on `kb_article` until the returned transaction ends.
async fn block_kb(pool: &PgPool) -> sqlx::Transaction<'static, sqlx::Postgres> {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("LOCK TABLE kb_article IN ACCESS EXCLUSIVE MODE").execute(&mut *tx).await.unwrap();
    tx
}

/// How many sessions are waiting on `kb_article`'s lock: a lookup that's running.
async fn waiting_lookups(pool: &PgPool) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM pg_locks WHERE relation = 'kb_article'::regclass AND NOT granted")
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn wait_for_lookup(pool: &PgPool) {
    for _ in 0..200 {
        if waiting_lookups(pool).await > 0 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("no lookup started");
}

/// Every table in this test's schema with its row count.
async fn row_counts(pool: &PgPool) -> Vec<(String, i64)> {
    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT table_name::text FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1",
    )
    .fetch_all(pool)
    .await
    .unwrap();
    let mut counts = Vec::new();
    for t in tables {
        let n: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM \"{t}\"")).fetch_one(pool).await.unwrap();
        counts.push((t, n));
    }
    counts
}

fn msg(role: &str, status: &str, refusal: Option<&str>, body: &str) -> MessageDto {
    MessageDto { id: "1".into(), role: role.into(), body: body.into(), status: status.into(), refusal: refusal.map(Into::into), created_at: String::new() }
}

#[tokio::test]
async fn ac_010_49_a_complete_reply_carries_matching_articles_best_first() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        let r = h.post(&c, COFFEE).await;
        assert_eq!(r.end()["status"], "complete");
        let found = numbers(&r.end()["articles"]);
        assert!(!found.is_empty() && found.len() <= kb::MATCH_LIMIT, "{found:?}");
        assert_eq!(found[0], "KB0000001", "best match first");
        // The same rule as `POST /api/kb/matches` (AC-001-60): the same articles in the same order.
        let same: Vec<String> = kb_matches(&h.pool, COFFEE).await.into_iter().map(|a| a.number).collect();
        assert_eq!(found, same);
    })
    .await
}

#[tokio::test]
async fn ac_010_49_user_daily_and_paused_refusals_carry_articles() {
    with_db(|url| async move {
        for (i, (config, code)) in
            [(tiny(|c| c.user_daily_micros = 10), "user_daily"), (tiny(|c| c.monthly_cap_micros = 300), "paused")].into_iter().enumerate()
        {
            let h = H::with(&url, Some((Arc::new(FakeProvider), config)), Duration::from_secs(10), Duration::from_secs(60)).await;
            let c = h.session(&format!("u{i}"), &["user"]).await;
            let r = h.post(&c, COFFEE).await;
            assert_eq!(r.end()["refusal"], code);
            assert_eq!(numbers(&r.end()["articles"])[0], "KB0000001", "{code}");
            let g = h.get(Some(&c)).await;
            assert_eq!(numbers(&g.json["conversation"]["articles"])[0], "KB0000001", "{code} on GET");
        }
    })
    .await
}

#[tokio::test]
async fn ac_010_49_screened_withheld_failed_and_stopped_carry_none() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        // With `kb_article` locked, any lookup would hang; a message the input screen stops runs none (AC-010-49).
        let lock = block_kb(&h.pool).await;
        for (text, status, refusal) in [
            (format!("{COFFEE} screen-flag"), "refused", Some("screened")),
            (format!("{COFFEE} screen-down"), "failed", None),
        ] {
            let r = tokio::time::timeout(WAIT, h.post(&c, &text)).await.unwrap_or_else(|_| panic!("{text}: a lookup ran"));
            assert_eq!((r.end()["status"].as_str(), r.end()["refusal"].as_str()), (Some(status), refusal), "{text}");
            assert_eq!(r.end()["articles"], json!([]), "{text}");
            let g = tokio::time::timeout(WAIT, h.get(Some(&c))).await.unwrap_or_else(|_| panic!("{text}: GET ran a lookup"));
            assert_eq!(g.json["conversation"]["articles"], json!([]), "{text}");
        }
        lock.rollback().await.unwrap();
        // A withheld or failed reply looked up before the call (AC-010-53), and still carries `[]`.
        for (text, status, refusal) in [
            (format!("{COFFEE} llm-flag-out"), "refused", Some("withheld")),
            (format!("{COFFEE} llm-down"), "failed", None),
        ] {
            let r = h.post(&c, &text).await;
            assert_eq!((r.end()["status"].as_str(), r.end()["refusal"].as_str()), (Some(status), refusal), "{text}");
            assert_eq!(r.end()["articles"], json!([]), "{text}");
            let g = h.get(Some(&c)).await;
            assert_eq!(g.json["conversation"]["articles"], json!([]), "{text}");
        }
        // Stopped: the bot goes away mid-reply.
        let req = H::request("POST", "/api/chat/messages", Some(ORIGIN), Some(&c), Some("application/json"), serde_json::to_vec(&json!({ "body": format!("{COFFEE} llm-slow") })).unwrap());
        let mut body = h.app.clone().oneshot(req).await.unwrap().into_body();
        let mut seen = String::new();
        while !seen.contains("event: delta") {
            let frame = body.frame().await.unwrap().unwrap();
            seen.push_str(&String::from_utf8_lossy(frame.data_ref().unwrap()));
        }
        drop(body);
        let mut status = String::from("streaming");
        for _ in 0..100 {
            status = agent_row(&h).await.0;
            if status != "streaming" {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert_eq!(status, "stopped");
        let lock = block_kb(&h.pool).await;
        let g = tokio::time::timeout(WAIT, h.get(Some(&c))).await.expect("GET ran a lookup for a stopped reply");
        assert_eq!(g.json["conversation"]["articles"], json!([]));
        lock.rollback().await.unwrap();
    })
    .await
}

#[tokio::test]
async fn ac_010_49_a_message_with_no_terms_carries_none() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        let lock = block_kb(&h.pool).await;
        // Every run is shorter than 3 characters: no terms, so no query.
        let r = tokio::time::timeout(WAIT, h.post(&c, "hi, ok? :) a-b")).await.expect("no terms runs no query");
        assert_eq!(r.end()["status"], "complete");
        assert_eq!(r.end()["articles"], json!([]));
        lock.rollback().await.unwrap();
        // Terms that match nothing give `[]` too.
        let r = h.post(&c, NO_MATCH).await;
        assert_eq!(r.end()["articles"], json!([]));
    })
    .await
}

#[tokio::test]
async fn ac_010_49_only_published_articles_match() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        h.exec("UPDATE kb_article SET published = false WHERE id = 1").await;
        let r = h.post(&c, COFFEE).await;
        assert!(!numbers(&r.end()["articles"]).contains(&"KB0000001".to_owned()), "an unpublished article never shows");
        assert!(kb_matches(&h.pool, COFFEE).await.iter().all(|a| a.number != "KB0000001"));
    })
    .await
}

#[tokio::test]
async fn ac_010_49_the_lookup_writes_nothing() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        h.post(&c, COFFEE).await;
        let before = row_counts(&h.pool).await;
        assert!(!kb_matches(&h.pool, COFFEE).await.is_empty());
        assert_eq!(numbers(&h.get(Some(&c)).await.json["conversation"]["articles"])[0], "KB0000001");
        assert_eq!(row_counts(&h.pool).await, before, "no table gained, lost or changed a row count");
        let views: i64 = h.scalar("SELECT views::bigint FROM kb_article WHERE id = 1").await;
        assert!(kb_matches(&h.pool, COFFEE).await.iter().any(|a| a.number == "KB0000001" && a.views == views as u64), "views unchanged");
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn ac_010_49_a_failed_lookup_keeps_the_reply_and_logs_no_text() {
    let capture = Capture::default();
    let writer = capture.clone();
    let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).with_max_level(tracing::Level::INFO).finish();
    let _guard = crate::test_tracing::set_default(subscriber);
    let secret = "pangolin-coffee-boot-secret";
    TestDb::create()
        .await
        .run(move |url| async move {
            let h = H::new(&url).await;
            let c = h.session("u1", &["user"]).await;
            h.exec("ALTER TABLE kb_article RENAME TO kb_article_gone").await;
            let r = h.post(&c, &format!("{COFFEE} {secret}")).await;
            assert_eq!(r.end()["status"], "complete", "the reply is unaffected");
            assert_eq!(r.end()["articles"], json!([]));
            let g = h.get(Some(&c)).await;
            assert_eq!(g.status, StatusCode::OK);
            assert_eq!(g.json["conversation"]["articles"], json!([]));
            assert_eq!(g.json["conversation"]["messages"].as_array().unwrap().len(), 2);
        })
        .await;
    let log = String::from_utf8_lossy(&capture.0.lock().unwrap()).into_owned();
    for bad in [secret, "coffee", "pangolin"] {
        assert!(!log.contains(bad), "{bad} in {log}");
    }
    // tracing caches callsite interest process-wide, so a line may be missed under parallel tests; any that is
    // captured is an error with the database error.
    for line in log.lines().filter(|l| l.contains("chat kb match failed")) {
        assert!(line.contains("ERROR") && line.contains("kb_article"), "{line}");
    }
}

#[tokio::test]
async fn ac_010_49_the_lookup_runs_after_the_lock_is_released() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("kbm-lookup-1", &["user"]).await;
        let lock = block_kb(&h.pool).await;
        let app = h.app.clone();
        let req = H::request("POST", "/api/chat/messages", Some(ORIGIN), Some(&c), Some("application/json"), serde_json::to_vec(&json!({ "body": COFFEE })).unwrap());
        let sent = tokio::spawn(async move { app.oneshot(req).await.unwrap().into_body().collect().await.unwrap().to_bytes() });
        wait_for_lookup(&h.pool).await;
        // While the lookup waits, before the call (AC-010-53), both messages are stored, the reply is still
        // `streaming` and the account's lock is free.
        assert_eq!(agent_row(&h).await.0, "streaming");
        let stored: i64 = h.scalar("SELECT count(*) FROM chat_message WHERE owner_sub = 'kbm-lookup-1'").await;
        assert_eq!(stored, 2, "both messages committed before the lookup");
        let mut other = h.pool.begin().await.unwrap();
        let free: bool = sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended('chat:' || $1, 0))")
            .bind("kbm-lookup-1")
            .fetch_one(&mut *other)
            .await
            .unwrap();
        assert!(free, "the lookup holds no account lock");
        other.rollback().await.unwrap();
        lock.rollback().await.unwrap();
        let events = parse_sse(&String::from_utf8_lossy(&sent.await.unwrap()));
        let end = &events.iter().find(|(n, _)| n == "end").unwrap().1;
        assert_eq!(numbers(&end["articles"])[0], "KB0000001");

        // The refused path's lookup also runs after `accept()` has committed.
        let h = H::with(&url, Some((Arc::new(FakeProvider), tiny(|c| c.user_daily_micros = 10))), Duration::from_secs(10), Duration::from_secs(60)).await;
        let c = h.session("kbm-lookup-2", &["user"]).await;
        let lock = block_kb(&h.pool).await;
        let app = h.app.clone();
        let req = H::request("POST", "/api/chat/messages", Some(ORIGIN), Some(&c), Some("application/json"), serde_json::to_vec(&json!({ "body": COFFEE })).unwrap());
        let sent = tokio::spawn(async move { app.oneshot(req).await.unwrap().into_body().collect().await.unwrap().to_bytes() });
        wait_for_lookup(&h.pool).await;
        let stored: i64 = h.scalar("SELECT count(*) FROM chat_message WHERE owner_sub = 'kbm-lookup-2'").await;
        assert_eq!(stored, 2, "both messages committed before the lookup");
        let mut other = h.pool.begin().await.unwrap();
        let free: bool = sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended('chat:' || $1, 0))")
            .bind("kbm-lookup-2")
            .fetch_one(&mut *other)
            .await
            .unwrap();
        assert!(free, "the refused path's lookup holds no account lock");
        other.rollback().await.unwrap();
        lock.rollback().await.unwrap();
        let events = parse_sse(&String::from_utf8_lossy(&sent.await.unwrap()));
        assert_eq!(numbers(&events.iter().find(|(n, _)| n == "end").unwrap().1["articles"])[0], "KB0000001");
    })
    .await
}

#[tokio::test]
async fn ac_010_50_end_event_carries_articles_in_the_list_shape() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        let r = h.post(&c, COFFEE).await;
        let mut keys: Vec<_> = r.end().as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["articles", "body", "refusal", "status"]);
        let items = r.end()["articles"].as_array().unwrap().clone();
        assert!(!items.is_empty() && items.len() <= 3);
        for item in &items {
            let mut keys: Vec<_> = item.as_object().unwrap().keys().cloned().collect();
            keys.sort();
            assert_eq!(keys, ["category", "number", "summary", "title", "views"], "AC-001-59's item shape");
            assert!(item["views"].is_u64());
        }
        assert_eq!(items[0]["title"], COFFEE_TITLE);
        assert_eq!(items[0]["category"], "power-and-caffeine");
        // Only `end` carries them: `start` and `delta` are unchanged.
        assert!(r.events.iter().filter(|(n, _)| n != "end").all(|(_, d)| d.get("articles").is_none()));
    })
    .await
}

#[tokio::test]
async fn ac_010_50_get_carries_articles_for_the_latest_exchange_only() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        assert_eq!(h.get(Some(&c)).await.json["conversation"], Value::Null, "no conversation, no articles");
        h.post(&c, COFFEE).await;
        let g = h.get(Some(&c)).await;
        let mut keys: Vec<_> = g.json["conversation"].as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["articles", "messages", "persona"]);
        assert_eq!(numbers(&g.json["conversation"]["articles"])[0], "KB0000001");
        // The messages are unchanged: no message carries articles.
        assert!(g.json["conversation"]["messages"].as_array().unwrap().iter().all(|m| m.get("articles").is_none()));
        h.post(&c, NO_MATCH).await;
        assert_eq!(h.get(Some(&c)).await.json["conversation"]["articles"], json!([]), "the earlier reply's articles are gone");
    })
    .await
}

#[test]
fn ac_010_50_get_looks_up_only_when_the_last_message_is_an_agents() {
    let user = msg("user", "complete", None, COFFEE);
    assert_eq!(latest_exchange(&[]), None);
    assert_eq!(latest_exchange(std::slice::from_ref(&user)), None);
    assert_eq!(latest_exchange(&[msg("agent", "complete", None, "x"), user.clone()]), None, "the last message is the user's");
    assert_eq!(latest_exchange(&[user.clone(), msg("agent", "complete", None, "x")]), Some(COFFEE));
    for (status, refusal, want) in [
        ("complete", None, true),
        ("refused", Some("user_daily"), true),
        ("refused", Some("paused"), true),
        ("refused", Some("screened"), false),
        ("refused", Some("withheld"), false),
        ("failed", None, false),
        ("stopped", None, false),
        ("streaming", None, false),
    ] {
        assert_eq!(latest_exchange(&[user.clone(), msg("agent", status, refusal, "x")]).is_some(), want, "{status} {refusal:?}");
    }
}

#[tokio::test]
async fn ac_010_50_get_follows_an_unpublish_at_once() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let c = h.session("u1", &["user"]).await;
        h.post(&c, COFFEE).await;
        assert_eq!(numbers(&h.get(Some(&c)).await.json["conversation"]["articles"])[0], "KB0000001");
        h.exec("UPDATE kb_article SET published = false WHERE id = 1").await;
        assert!(!numbers(&h.get(Some(&c)).await.json["conversation"]["articles"]).contains(&"KB0000001".to_owned()));
        h.exec("UPDATE kb_article SET published = true, title = 'Human will not boot before coffee (revised)' WHERE id = 1").await;
        let titles: Vec<Value> = h.get(Some(&c)).await.json["conversation"]["articles"].as_array().unwrap().iter().map(|a| a["title"].clone()).collect();
        assert!(titles.contains(&json!("Human will not boot before coffee (revised)")), "an edit shows at the next load: {titles:?}");
    })
    .await
}

#[tokio::test]
async fn ac_010_50_get_uses_only_the_callers_latest_exchange() {
    with_db(|url| async move {
        let h = H::new(&url).await;
        let a = h.session("u1", &["user"]).await;
        let b = h.session("u2", &["user"]).await;
        h.post(&a, COFFEE).await;
        h.post(&b, NO_MATCH).await;
        assert_eq!(h.get(Some(&b)).await.json["conversation"]["articles"], json!([]), "u2 never sees u1's matches");
        assert_eq!(numbers(&h.get(Some(&a)).await.json["conversation"]["articles"])[0], "KB0000001");
        let m = h.session("m1", &["moderator"]).await;
        assert_eq!(h.get(Some(&m)).await.status, StatusCode::FORBIDDEN);
        assert_eq!(h.get(None).await.status, StatusCode::UNAUTHORIZED);
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn ac_010_16_the_reply_line_counts_articles_and_never_names_them() {
    let capture = Capture::default();
    let writer = capture.clone();
    let subscriber = tracing_subscriber::fmt().json().with_writer(move || writer.clone()).with_max_level(tracing::Level::INFO).finish();
    let _guard = crate::test_tracing::set_default(subscriber);
    TestDb::create()
        .await
        .run(|url| async move {
            let h = H::new(&url).await;
            let c = h.session("u1", &["user"]).await;
            assert!(!h.post(&c, COFFEE).await.end()["articles"].as_array().unwrap().is_empty());
            let h = H::with(&url, Some((Arc::new(FakeProvider), tiny(|c| c.user_daily_micros = 10))), Duration::from_secs(10), Duration::from_secs(60)).await;
            let c = h.session("u2", &["user"]).await;
            assert_eq!(h.post(&c, COFFEE).await.end()["refusal"], "user_daily");
        })
        .await;
    let log = String::from_utf8_lossy(&capture.0.lock().unwrap()).into_owned();
    for bad in ["KB0000001", COFFEE_TITLE, "coffee", "boot", "power-and-caffeine"] {
        assert!(!log.contains(bad), "{bad} in {log}");
    }
    for line in log.lines().filter(|l| l.contains("chat reply")) {
        let v: Value = serde_json::from_str(line).unwrap();
        let n = v["fields"]["kb_articles"].as_u64().unwrap_or_else(|| panic!("kb_articles in {line}"));
        assert!((1..=3).contains(&n), "{line}");
    }
    assert_eq!(serde_json::to_value(ReplyLog { kb_articles: 2, ..ReplyLog::default() }).unwrap()["kb_articles"], 2);
}
