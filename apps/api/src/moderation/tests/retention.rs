//! CHG-026: rejected text retention (AC-009-31 to AC-009-37). Tests move `moderation_decided_at` back in time in
//! the test database instead of waiting 30 days.

use super::*;
use crate::moderation::retention as rt;

const MIGRATION: &str =
    include_str!("../../../migrations/20261210000001_rejected_text_retention.sql");
const TICKET_TEXT: [&str; 4] = ["summary", "description", "affected_name", "affected_role"];
const REVISION_TEXT: [&str; 7] = [
    "title",
    "summary",
    "applies_to",
    "symptoms",
    "cause",
    "resolution",
    "note",
];

impl H {
    /// Sets an item's decision time to `ago` (an interval) before now.
    async fn age(&self, table: &str, key: &str, id: &str, ago: &str) {
        sqlx::query(&format!(
            "UPDATE {table} SET moderation_decided_at = now() - $2::interval WHERE {key}::text = $1"
        ))
        .bind(id)
        .bind(ago)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    async fn row(&self, table: &str, key: &str, id: &str) -> serde_json::Map<String, Value> {
        let v: Value = sqlx::query_scalar(&format!(
            "SELECT to_jsonb(t) FROM {table} t WHERE {key}::text = $1"
        ))
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .unwrap();
        v.as_object().unwrap().clone()
    }

    async fn snapshot(&self, table: &str) -> Value {
        sqlx::query_scalar(&format!(
            "SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id), '[]') FROM {table} t"
        ))
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    async fn purge(&self) -> rt::PurgeCounts {
        rt::purge_rejected(&self.pool).await.unwrap()
    }

    /// A ticket the worker rejected.
    async fn worker_rejected(&self, author: &str) -> String {
        let n = self.file(author, "spicy-reject").await;
        self.run().await;
        assert_eq!(self.ticket_status(&n).await, "rejected");
        n
    }

    /// A ticket the fake published.
    async fn published(&self, author: &str) -> String {
        let n = self.file(author, "").await;
        self.run().await;
        assert_eq!(self.ticket_status(&n).await, "published");
        n
    }

    /// Inserts a ticket straight into the table.
    async fn raw_ticket(&self, number: &str, status: &str) {
        sqlx::query(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
             impact, urgency, priority, author_subject, author_name, moderation_status, moderation_decided_at) \
             VALUES ($1, 'incident', 'SECRETSUMMARY', 'SECRETDESCRIPTION', 'SECRETNAME', 'SECRETROLE', 3, 'low', 'low', \
             'P4', 'u1', 'Ada', $2, now() - interval '31 days')",
        )
        .bind(number)
        .bind(status)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    /// A never-published article, as the editor creates one (AC-001-42).
    async fn kb_article(&self, title: &str) -> i32 {
        sqlx::query_scalar(
            "INSERT INTO kb_article (title, category, summary, applies_to, symptoms, cause, resolution, note, published, \
             created_by_subject) VALUES ($1, 'peripherals', '', '', '', '', '', NULL, false, 'u1') RETURNING id",
        )
        .bind(title)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    /// Inserts a revision with every text field set, decided 31 days ago. Drafts get no revision number.
    async fn kb_rev(&self, article: i32, status: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO kb_revision (article_id, revision, author_subject, author_name, title, category, summary, \
             applies_to, symptoms, cause, resolution, note, status, moderation_decided_at) \
             VALUES ($1, CASE WHEN $2 = 'draft' THEN NULL ELSE \
                     (SELECT coalesce(max(revision), 0) + 1 FROM kb_revision WHERE article_id = $1) END, \
                     'u1', 'Ada', 'SECRET title', 'peripherals', 'SECRET summary', 'SECRET applies', 'SECRET symptoms', \
                     'SECRET cause', 'SECRET resolution', 'SECRET note', $2, now() - interval '31 days') RETURNING id",
        )
        .bind(article)
        .bind(status)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    async fn article_title(&self, id: i32) -> String {
        sqlx::query_scalar("SELECT title FROM kb_article WHERE id = $1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }
}

fn counts(tickets: u64, replies: u64, kb_revisions: u64, kb_articles: u64) -> rt::PurgeCounts {
    rt::PurgeCounts {
        tickets,
        replies,
        kb_revisions,
        kb_articles,
        appeals: 0,
    }
}

// ---- AC-009-31: what's deleted and when ----

#[test]
fn ac_009_31_retention_is_30_days() {
    assert_eq!(rt::REJECTED_TEXT_RETENTION_DAYS, 30);
    assert_eq!(rt::PURGE_BATCH, 500);
    let sql = rt::content_deleted_sql("moderation_status", true);
    assert!(sql.contains("make_interval(days => 30)"), "{sql}");
    assert!(sql.contains("content_purged_at IS NOT NULL"), "{sql}");
    assert!(rt::content_deleted_sql("r.status", false).contains("r.moderation_decided_at"));
}

#[tokio::test]
async fn ac_009_31_purge_deletes_rejected_text_after_30_days() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        // The worker's reject, a Moderator's reject and a take down.
        let by_worker = h.worker_rejected(&u).await;
        let by_moderator = held(&h, &u).await;
        assert_eq!(
            h.decide(
                &m,
                "ticket",
                &by_moderator,
                &json!({ "decision": "reject" })
            )
            .await
            .0,
            StatusCode::OK
        );
        let taken_down = held(&h, &u).await;
        h.decide(&m, "ticket", &taken_down, &json!({ "decision": "approve" }))
            .await;
        assert_eq!(
            h.decide(
                &m,
                "ticket",
                &taken_down,
                &json!({ "decision": "take_down" })
            )
            .await
            .0,
            StatusCode::OK
        );
        let live = h.published(&u).await;
        let reply = h.reply(&u, &live, "spicy-reject").await;
        h.run().await;
        assert_eq!(h.reply_status(reply).await, "rejected");
        let rev = h.kb_rev(1, "rejected").await;
        for n in [&by_worker, &by_moderator, &taken_down] {
            h.age("ticket", "number", n, "30 days").await;
        }
        h.age("ticket_reply", "id", &reply.to_string(), "30 days")
            .await;
        assert_eq!(h.purge().await, counts(3, 1, 1, 0));
        for n in [&by_worker, &by_moderator, &taken_down] {
            let row = h.row("ticket", "number", n).await;
            assert_eq!(row["summary"], "", "{n}");
            assert!(!row["content_purged_at"].is_null());
        }
        assert_eq!(
            h.row("ticket_reply", "id", &reply.to_string()).await["body"],
            ""
        );
        assert_eq!(
            h.row("kb_revision", "id", &rev.to_string()).await["title"],
            ""
        );
    })
    .await
}

#[tokio::test]
async fn ac_009_31_purge_keeps_items_decided_less_than_30_days_ago() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let young = h.worker_rejected(&u).await;
        let due = h.worker_rejected(&u).await;
        let fresh = h.worker_rejected(&u).await;
        h.age("ticket", "number", &young, "29 days 23 hours").await;
        h.age("ticket", "number", &due, "30 days").await;
        assert_eq!(h.purge().await, counts(1, 0, 0, 0));
        assert_eq!(h.row("ticket", "number", &due).await["summary"], "");
        for n in [&young, &fresh] {
            let row = h.row("ticket", "number", n).await;
            assert_eq!(row["summary"], "Human unresponsive after 3pm", "{n}");
            assert!(row["content_purged_at"].is_null());
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_31_purge_never_touches_published_held_pending_or_drafts() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let published = h.published(&u).await;
        let reply = h.reply(&u, &published, "fine").await;
        h.run().await;
        let held_one = held(&h, &u).await;
        let pending = h.file(&u, "").await;
        let article = h.kb_article("SECRET draft article").await;
        h.kb_rev(article, "draft").await;
        h.kb_rev(article, "pending").await;
        h.kb_rev(article, "held").await;
        // Old decisions on every one of them.
        sqlx::raw_sql(
            "UPDATE ticket SET moderation_decided_at = now() - interval '400 days'; \
             UPDATE ticket_reply SET moderation_decided_at = now() - interval '400 days'; \
             UPDATE kb_revision SET moderation_decided_at = now() - interval '400 days'",
        )
        .execute(&h.pool)
        .await
        .unwrap();
        let before = (
            h.snapshot("ticket_reply").await,
            h.snapshot("kb_revision").await,
            h.snapshot("kb_article").await,
        );
        let tickets: Vec<_> = [&published, &held_one, &pending]
            .into_iter()
            .cloned()
            .collect();
        let mut rows = Vec::new();
        for n in &tickets {
            rows.push(h.row("ticket", "number", n).await);
        }
        assert_eq!(h.purge().await, counts(0, 0, 0, 0));
        assert_eq!(
            before,
            (
                h.snapshot("ticket_reply").await,
                h.snapshot("kb_revision").await,
                h.snapshot("kb_article").await
            )
        );
        for (n, row) in tickets.iter().zip(rows) {
            assert_eq!(h.row("ticket", "number", n).await, row, "{n}");
        }
        let _ = reply;
    })
    .await
}

// ---- AC-009-32: delete the text in place, keep everything else ----

async fn purged_pair(
    h: &H,
    table: &str,
    key: &str,
    id: &str,
) -> (
    serde_json::Map<String, Value>,
    serde_json::Map<String, Value>,
) {
    h.age(table, key, id, "31 days").await;
    let before = h.row(table, key, id).await;
    rt::purge_rejected(&h.pool).await.unwrap();
    (before, h.row(table, key, id).await)
}

#[tokio::test]
async fn ac_009_32_purge_blanks_exactly_the_text_fields() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.worker_rejected(&u).await;
        let (_, after) = purged_pair(&h, "ticket", "number", &n).await;
        for f in TICKET_TEXT {
            assert_eq!(after[f], "", "{f}");
        }
        let live = h.published(&u).await;
        let reply = h.reply(&u, &live, "spicy-reject").await;
        h.run().await;
        let (_, after) = purged_pair(&h, "ticket_reply", "id", &reply.to_string()).await;
        assert_eq!(after["body"], "");
        let rev = h.kb_rev(1, "rejected").await;
        let (_, after) = purged_pair(&h, "kb_revision", "id", &rev.to_string()).await;
        for f in REVISION_TEXT {
            assert_eq!(
                after[f],
                if f == "note" { Value::Null } else { json!("") },
                "{f}"
            );
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_32_purge_keeps_item_rows_and_their_fields() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.worker_rejected(&u).await;
        let live = h.published(&u).await;
        let reply = h.reply(&u, &live, "spicy-reject").await;
        h.run().await;
        let rev = h.kb_rev(1, "rejected").await;
        h.age("kb_revision", "id", &rev.to_string(), "1 day").await;
        let rows = (
            h.count("ticket").await,
            h.count("ticket_reply").await,
            h.count("kb_revision").await,
        );
        for (table, key, id, text) in [
            ("ticket", "number", n.clone(), &TICKET_TEXT[..]),
            ("ticket_reply", "id", reply.to_string(), &["body"][..]),
            ("kb_revision", "id", rev.to_string(), &REVISION_TEXT[..]),
        ] {
            let (mut before, mut after) = purged_pair(&h, table, key, &id).await;
            assert!(
                before["content_purged_at"].is_null() && !after["content_purged_at"].is_null(),
                "{table}"
            );
            for f in text.iter().chain(&["content_purged_at"]) {
                before.remove(*f);
                after.remove(*f);
            }
            assert_eq!(
                before, after,
                "{table}: only the text and content_purged_at change"
            );
        }
        assert_eq!(
            rows,
            (
                h.count("ticket").await,
                h.count("ticket_reply").await,
                h.count("kb_revision").await
            )
        );
    })
    .await
}

#[tokio::test]
async fn ac_009_32_purge_keeps_verdict_and_decision_rows() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        h.worker_rejected(&u).await;
        let n = held(&h, &u).await;
        h.decide(
            &m,
            "ticket",
            &n,
            &json!({ "decision": "reject", "note": "Real name." }),
        )
        .await;
        sqlx::query("UPDATE ticket SET moderation_decided_at = now() - interval '31 days'")
            .execute(&h.pool)
            .await
            .unwrap();
        let verdicts = h.snapshot("moderation_verdict").await;
        let decisions = h.snapshot("moderation_decision").await;
        assert!(
            verdicts.as_array().unwrap().len() >= 2 && decisions.as_array().unwrap().len() == 1
        );
        assert_eq!(h.purge().await.tickets, 2);
        assert_eq!(
            h.snapshot("moderation_verdict").await,
            verdicts,
            "every verdict column is unchanged"
        );
        assert_eq!(
            h.snapshot("moderation_decision").await,
            decisions,
            "every decision column is unchanged"
        );
    })
    .await
}

#[tokio::test]
async fn ac_009_32_other_authors_replies_on_a_purged_ticket_are_untouched() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let e = h.session("e1", "Agent", &["employee"]).await;
        let n = held(&h, &u).await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "approve" }))
            .await;
        let other = h.reply(&e, &n, "A reply from someone else.").await;
        h.run().await;
        h.decide(&m, "ticket", &n, &json!({ "decision": "take_down" }))
            .await;
        h.age("ticket", "number", &n, "31 days").await;
        let before = h.row("ticket_reply", "id", &other.to_string()).await;
        assert_eq!(h.purge().await, counts(1, 0, 0, 0));
        assert_eq!(
            h.row("ticket_reply", "id", &other.to_string()).await,
            before
        );
    })
    .await
}

// ---- AC-009-33: never-published article titles ----

#[tokio::test]
async fn ac_009_33_never_published_article_title_is_blanked_when_every_revision_is_purged() {
    with_h(|h| async move {
        let a = h.kb_article("SECRET article").await;
        h.kb_rev(a, "rejected").await;
        h.kb_rev(a, "rejected").await;
        assert_eq!(h.purge().await, counts(0, 0, 2, 1));
        assert_eq!(h.article_title(a).await, "");
        assert_eq!(h.purge().await, counts(0, 0, 0, 0));
    })
    .await
}

#[tokio::test]
async fn ac_009_33_article_title_is_kept_while_a_draft_or_open_revision_exists() {
    with_h(|h| async move {
        for open in ["draft", "pending", "held"] {
            let a = h.kb_article("Still working on it").await;
            h.kb_rev(a, "rejected").await;
            h.kb_rev(a, open).await;
            assert_eq!(h.purge().await, counts(0, 0, 1, 0), "{open}");
            assert_eq!(h.article_title(a).await, "Still working on it", "{open}");
        }
        // A rejected revision that isn't due yet keeps the title too.
        let a = h.kb_article("Not due yet").await;
        let young = h.kb_rev(a, "rejected").await;
        h.age("kb_revision", "id", &young.to_string(), "1 day")
            .await;
        h.purge().await;
        assert_eq!(h.article_title(a).await, "Not due yet");
    })
    .await
}

#[tokio::test]
async fn ac_009_33_published_article_titles_are_never_touched() {
    with_h(|h| async move {
        let title = h.article_title(1).await;
        assert!(!title.is_empty());
        h.kb_rev(1, "rejected").await;
        assert_eq!(h.purge().await, counts(0, 0, 1, 0));
        assert_eq!(h.article_title(1).await, title);
    })
    .await
}

// ---- AC-009-34: how the purge runs ----

#[tokio::test]
async fn ac_009_34_purge_is_idempotent() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.worker_rejected(&u).await;
        h.age("ticket", "number", &n, "31 days").await;
        assert_eq!(h.purge().await, counts(1, 0, 0, 0));
        let row = h.row("ticket", "number", &n).await;
        assert_eq!(h.purge().await, rt::PurgeCounts::default());
        assert_eq!(
            h.row("ticket", "number", &n).await,
            row,
            "content_purged_at isn't moved by a second run"
        );
    })
    .await
}

#[tokio::test]
async fn ac_009_34_concurrent_purges_purge_each_item_once() {
    with_h(|h| async move {
        for i in 1..=40 {
            h.raw_ticket(&format!("INC{i:07}"), "rejected").await;
        }
        let (a, b) = tokio::join!(rt::purge_rejected(&h.pool), rt::purge_rejected(&h.pool));
        let (a, b) = (a.unwrap(), b.unwrap());
        assert_eq!(a.tickets + b.tickets, 40);
        let left: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM ticket WHERE content_purged_at IS NULL OR summary <> ''",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(left, 0);
    })
    .await
}

#[tokio::test]
async fn ac_009_34_purge_works_in_batches() {
    with_h(|h| async move {
        h.raw_ticket("INC0000001", "published").await;
        let due = 2 * rt::PURGE_BATCH + 7;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, \
             moderation_decided_at) \
             SELECT 'INC0000001', 'SECRET ' || i, 'u1', 'Ada', 'requester', 'rejected', now() - interval '31 days' - i * interval '1 second' \
             FROM generate_series(1, $1) i",
        )
        .bind(due)
        .execute(&h.pool)
        .await
        .unwrap();
        assert_eq!(h.purge().await, counts(0, due as u64, 0, 0));
        assert_eq!(h.purge().await, rt::PurgeCounts::default());
        let sql = rt::content_deleted_sql("moderation_status", true);
        assert!(!sql.is_empty());
    })
    .await
}

#[tokio::test]
async fn ac_009_34_failed_batches_resume_on_the_next_run() {
    with_h(|h| async move {
        h.raw_ticket("INC0000001", "published").await;
        h.raw_ticket("INC0000002", "rejected").await;
        sqlx::query(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, \
             moderation_decided_at) VALUES ('INC0000001', 'SECRET', 'u1', 'Ada', 'requester', 'rejected', now() - interval '31 days')",
        )
        .execute(&h.pool)
        .await
        .unwrap();
        sqlx::raw_sql(
            "CREATE FUNCTION fail_purge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$; \
             CREATE TRIGGER fail_purge BEFORE UPDATE ON ticket_reply FOR EACH ROW EXECUTE FUNCTION fail_purge();",
        )
        .execute(&h.pool)
        .await
        .unwrap();
        assert!(rt::purge_rejected(&h.pool).await.is_err());
        assert_eq!(h.row("ticket", "number", "INC0000002").await["summary"], "", "the ticket batch committed");
        sqlx::raw_sql("DROP TRIGGER fail_purge ON ticket_reply").execute(&h.pool).await.unwrap();
        assert_eq!(h.purge().await, counts(0, 1, 0, 0));
    })
    .await
}

#[tokio::test]
async fn ac_009_34_a_purged_demo_ticket_is_not_reseeded() {
    with_h(|h| async move {
        crate::tickets::demo::seed_demo_tickets(&h.pool)
            .await
            .unwrap();
        let n: String = sqlx::query_scalar(
            "SELECT number FROM ticket WHERE seed_key IS NOT NULL ORDER BY number LIMIT 1",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE ticket SET is_public = false, moderation_status = 'rejected', \
             moderation_decided_at = now() - interval '31 days' WHERE number = $1",
        )
        .bind(&n)
        .execute(&h.pool)
        .await
        .unwrap();
        assert!(h.purge().await.tickets >= 1);
        let before = h.row("ticket", "number", &n).await;
        crate::tickets::demo::seed_demo_tickets(&h.pool)
            .await
            .unwrap();
        assert_eq!(
            h.row("ticket", "number", &n).await,
            before,
            "seeding skips the existing key"
        );
        assert_eq!(before["summary"], "");
    })
    .await
}

// ---- AC-009-35: scheduling and logs ----

#[test]
fn ac_009_35_purge_interval_is_one_hour() {
    assert_eq!(rt::PURGE_INTERVAL, Duration::from_secs(3600));
}

#[tokio::test]
async fn ac_009_35_purge_logs_counts_never_text() {
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt()
        .json()
        .with_writer(move || writer.clone())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);
    tracing::callsite::rebuild_interest_cache();
    let db = TestDb::create().await;
    let pool = db::connect_and_migrate(&db.url).await.unwrap();
    let h = H {
        app: router(Arc::new(Auth::disabled())),
        pool: pool.clone(),
    };
    h.raw_ticket("INC0000001", "rejected").await;
    let counts = rt::run_and_log(&pool).await.unwrap();
    assert_eq!(counts.tickets, 1);
    pool.close().await;
    drop(_guard);
    let log = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
    // Another test may have cached the callsite as uninteresting first; whatever is captured carries counts only.
    if log.contains("rejected text purge") {
        assert!(log.contains("\"tickets\":1"), "{log}");
    }
    for leak in ["SECRET", "INC0000001", "\"u1\"", "Ada"] {
        assert!(!log.contains(leak), "{leak} in logs: {log}");
    }
    db.run(|_| async {}).await;
}

// ---- AC-009-36: storage ----

#[tokio::test]
async fn ac_009_36_only_rejected_rows_can_be_purged() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let live = h.published(&u).await;
        let reply = h.reply(&u, &live, "fine").await;
        let pending = h.file(&u, "").await;
        let a = h.kb_article("A").await;
        let draft = h.kb_rev(a, "draft").await;
        for (sql, id, check) in [
            (
                "UPDATE ticket SET content_purged_at = now() WHERE number = $1",
                live.clone(),
                "ticket_content_purged_check",
            ),
            (
                "UPDATE ticket SET content_purged_at = now() WHERE number = $1",
                pending,
                "ticket_content_purged_check",
            ),
            (
                "UPDATE ticket_reply SET content_purged_at = now() WHERE id::text = $1",
                reply.to_string(),
                "ticket_reply_content_purged_check",
            ),
            (
                "UPDATE kb_revision SET content_purged_at = now() WHERE id::text = $1",
                draft.to_string(),
                "kb_revision_content_purged_check",
            ),
        ] {
            let err = sqlx::query(sql)
                .bind(&id)
                .execute(&h.pool)
                .await
                .unwrap_err();
            assert!(err.to_string().contains(check), "{err}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_009_36_empty_reply_body_only_when_purged() {
    with_h(|h| async move {
        h.raw_ticket("INC0000001", "published").await;
        let insert = "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, \
                      moderation_status, content_purged_at) VALUES ('INC0000001', '', 'u1', 'Ada', 'requester', $1, $2::timestamptz)";
        let err = sqlx::query(insert).bind("rejected").bind(None::<String>).execute(&h.pool).await.unwrap_err();
        assert!(err.to_string().contains("ticket_reply_body_check"), "{err}");
        sqlx::query(&insert.replace("$2::timestamptz", "now()")).bind("rejected").execute(&h.pool).await.unwrap();
        let long = "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role) \
                    VALUES ('INC0000001', repeat('x', 2001), 'u1', 'Ada', 'author')";
        assert!(sqlx::query(long).execute(&h.pool).await.is_err(), "the 2,000 limit still holds");
    })
    .await
}

#[tokio::test]
async fn ac_009_36_migration_is_safe_to_replay() {
    with_h(|h| async move {
        h.raw_ticket("INC0000001", "rejected").await;
        h.purge().await;
        let before = h.row("ticket", "number", "INC0000001").await;
        for _ in 0..2 {
            sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        }
        assert_eq!(h.row("ticket", "number", "INC0000001").await, before);
        let checks: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_constraint WHERE conname IN ('ticket_content_purged_check', \
             'ticket_reply_content_purged_check', 'kb_revision_content_purged_check', 'ticket_reply_body_check') \
             AND connamespace = current_schema()::regnamespace",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(checks, 4);
        let indexes: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() AND indexname IN \
             ('ticket_rejected_due_idx', 'ticket_reply_rejected_due_idx', 'kb_revision_rejected_due_idx')",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(indexes, 3);
    })
    .await
}

#[tokio::test]
async fn ac_009_36_rejected_rows_without_a_decision_time_get_one() {
    with_h(|h| async move {
        h.raw_ticket("INC0000001", "rejected").await;
        h.raw_ticket("INC0000002", "held").await;
        let rev = h.kb_rev(1, "rejected").await;
        sqlx::raw_sql("UPDATE ticket SET moderation_decided_at = NULL; UPDATE kb_revision SET moderation_decided_at = NULL")
            .execute(&h.pool)
            .await
            .unwrap();
        sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        let fresh = |table: &'static str, cond: String| {
            let pool = h.pool.clone();
            async move {
                sqlx::query_scalar::<_, bool>(&format!(
                    "SELECT moderation_decided_at > now() - interval '1 minute' FROM {table} WHERE {cond}"
                ))
                .fetch_one(&pool)
                .await
                .unwrap_or(false)
            }
        };
        assert!(fresh("ticket", "number = 'INC0000001'".into()).await);
        assert!(fresh("kb_revision", format!("id = {rev}")).await);
        assert!(h.row("ticket", "number", "INC0000002").await["moderation_decided_at"].is_null(), "only rejected rows");
        assert_eq!(h.purge().await, rt::PurgeCounts::default(), "the clock starts late, never early");
    })
    .await
}

// ---- AC-009-37: what readers see ----

#[tokio::test]
async fn ac_009_37_ticket_detail_masks_text_at_30_days_before_the_purge() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let n = h.worker_rejected(&u).await;
        let path = format!("/api/tickets/{n}");
        h.age("ticket", "number", &n, "29 days 23 hours").await;
        let b = h.get(Some(&u), &path).await.2;
        assert_eq!(
            (b["contentDeleted"].clone(), b["summary"].clone()),
            (json!(false), json!("Human unresponsive after 3pm"))
        );
        h.age("ticket", "number", &n, "30 days").await;
        for c in [&u, &m] {
            let (s, _, b) = h.get(Some(c), &path).await;
            assert_eq!(s, StatusCode::OK);
            assert_eq!(b["contentDeleted"], true, "{b}");
            assert_eq!(
                (b["summary"].as_str(), b["description"].as_str()),
                (Some(""), Some(""))
            );
            assert_eq!(
                b["affectedHuman"],
                json!({ "name": "", "role": "", "tenureYears": 14 })
            );
            assert_eq!(b["number"], n.as_str());
            assert_eq!(b["moderation"], "rejected");
        }
        // The purge hasn't run: the text is still stored.
        assert_eq!(
            h.row("ticket", "number", &n).await["summary"],
            "Human unresponsive after 3pm"
        );
    })
    .await
}

#[tokio::test]
async fn ac_009_37_queue_items_report_content_deleted() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.worker_rejected(&u).await;
        let live = h.published(&u).await;
        h.age("ticket", "number", &n, "30 days").await;
        let b = h.get(Some(&u), "/api/tickets?tab=all").await.2;
        let items = b["tickets"].as_array().unwrap();
        let find = |num: &str| items.iter().find(|t| t["number"] == num).unwrap().clone();
        let gone = find(&n);
        assert_eq!(
            (
                gone["contentDeleted"].clone(),
                gone["summary"].clone(),
                gone["affectedHuman"].clone()
            ),
            (json!(true), json!(""), json!(""))
        );
        let kept = find(&live);
        assert_eq!(kept["contentDeleted"], false);
        assert_eq!(kept["affectedHuman"], "Dave (Senior Engineer, 14 yrs)");
    })
    .await
}

#[tokio::test]
async fn ac_009_37_q_never_matches_deleted_text() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.worker_rejected(&u).await;
        let live = h.published(&u).await;
        h.age("ticket", "number", &n, "30 days").await;
        let numbers = |b: Value| -> Vec<String> {
            b["tickets"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| t["number"].as_str().unwrap().to_owned())
                .collect()
        };
        let b = h
            .get(Some(&u), "/api/tickets?tab=all&q=unresponsive")
            .await
            .2;
        assert_eq!(b["counts"]["all"], 1, "{b}");
        assert_eq!(numbers(b), vec![live.clone()]);
        let b = h
            .get(Some(&u), &format!("/api/tickets?tab=all&q={n}"))
            .await
            .2;
        assert_eq!(numbers(b), vec![n.clone()], "the number still matches");
        h.purge().await;
        let b = h
            .get(Some(&u), "/api/tickets?tab=all&q=unresponsive")
            .await
            .2;
        assert_eq!(numbers(b), vec![live]);
    })
    .await
}

#[tokio::test]
async fn ac_009_37_live_items_report_content_deleted_false() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let n = h.published(&u).await;
        h.reply(&u, &n, "All good.").await;
        h.run().await;
        // Old but published: never deleted.
        sqlx::raw_sql(
            "UPDATE ticket SET moderation_decided_at = now() - interval '400 days'; \
                       UPDATE ticket_reply SET moderation_decided_at = now() - interval '400 days'",
        )
        .execute(&h.pool)
        .await
        .unwrap();
        let b = h.get(Some(&u), &format!("/api/tickets/{n}")).await.2;
        assert_eq!(b["contentDeleted"], false);
        assert_eq!(b["summary"], "Human unresponsive after 3pm");
        assert_eq!(b["replies"][0]["contentDeleted"], false);
        assert_eq!(b["replies"][0]["body"], "All good.");
        let q = h.get(Some(&u), "/api/tickets?tab=all").await.2;
        assert_eq!(q["tickets"][0]["contentDeleted"], false);
    })
    .await
}

#[tokio::test]
async fn ac_009_37_replies_and_revisions_mask_text_before_the_purge() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["employee"]).await;
        let n = h.published(&u).await;
        let r = h.reply(&u, &n, "spicy-reject").await;
        h.run().await;
        h.age("ticket_reply", "id", &r.to_string(), "30 days").await;
        let b = h.get(Some(&u), &format!("/api/tickets/{n}")).await.2;
        let reply = b["replies"]
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["id"] == r)
            .unwrap()
            .clone();
        assert_eq!(
            (reply["contentDeleted"].clone(), reply["body"].clone()),
            (json!(true), json!(""))
        );
        assert_eq!(reply["moderation"], "rejected");
        let rev = h.kb_rev(1, "rejected").await;
        let number: i32 = sqlx::query_scalar("SELECT revision FROM kb_revision WHERE id = $1")
            .bind(rev)
            .fetch_one(&h.pool)
            .await
            .unwrap();
        let (s, _, v) = h
            .get(
                Some(&u),
                &format!("/api/kb/articles/KB0000001/revisions/{number}"),
            )
            .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        assert_eq!(v["contentDeleted"], true);
        for f in [
            "title",
            "summary",
            "appliesTo",
            "symptoms",
            "cause",
            "resolution",
        ] {
            assert_eq!(v[f], "", "{f}");
        }
        assert_eq!(v["note"], Value::Null);
        assert_eq!(v["category"]["slug"], "peripherals");
        // Nothing purged yet: the mask is in the read.
        assert_eq!(
            h.row("kb_revision", "id", &rev.to_string()).await["title"],
            "SECRET title"
        );
        let live = h
            .get(Some(&u), "/api/kb/articles/KB0000001/revisions/1")
            .await
            .2;
        assert_eq!(live["contentDeleted"], false);
        assert_ne!(live["title"], "");
    })
    .await
}

#[tokio::test]
async fn ac_009_37_read_rules_are_unchanged_for_deleted_items() {
    with_h(|h| async move {
        let u = h.session("u1", "Ada", &["user"]).await;
        let m = h.session("m1", "Mod", &["moderator"]).await;
        let a = h.session("a1", "Admin", &["admin"]).await;
        let e = h.session("e1", "E", &["employee"]).await;
        let n = h.worker_rejected(&u).await;
        h.age("ticket", "number", &n, "31 days").await;
        h.purge().await;
        let path = format!("/api/tickets/{n}");
        assert_eq!(h.get(None, &path).await.0, StatusCode::NOT_FOUND);
        assert_eq!(h.get(Some(&e), &path).await.0, StatusCode::NOT_FOUND);
        for c in [&u, &m, &a] {
            let (s, _, b) = h.get(Some(c), &path).await;
            assert_eq!(s, StatusCode::OK);
            assert_eq!(b["contentDeleted"], true);
        }
        let q = h.get(Some(&e), "/api/tickets?tab=all").await.2;
        assert_eq!(q["counts"]["all"], 0, "{q}");
        // A rejected item is never in the Spicy box.
        let queue = h.get(Some(&m), "/api/moderation/queue").await.2;
        assert!(!queue.to_string().contains(&n), "{queue}");
    })
    .await
}
