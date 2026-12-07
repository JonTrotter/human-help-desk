//! CHG-053: a persona's recent activity, `GET /api/bots/:handle/activity` (AC-008-16 to AC-008-18).

use super::*;

const MIGRATION: &str = include_str!("../../../migrations/20261223000001_ticket_reply_author_index.sql");

impl H {
    async fn activity(&self, cookie: Option<&str>, handle: &str) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::get(format!("/api/bots/{handle}/activity"));
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    /// Writes a ticket by `subject` straight into the table, `minutes_ago` old, with the given moderation fields.
    async fn ticket_by(&self, subject: &str, summary: &str, minutes_ago: i32, status: &str, public: bool) -> String {
        sqlx::query_scalar(
            "INSERT INTO ticket (number, type, summary, description, affected_name, affected_role, affected_tenure_years, \
                                 impact, urgency, priority, state, moderation_status, is_public, author_subject, author_name, \
                                 created_at) \
             VALUES ('INC' || lpad(nextval('ticket_number_seq')::text, 7, '0'), 'incident', $1, \
                     'A description long enough.', 'Dave', 'Engineer', 3, 'low', 'low', 'P4', 'new', $2, $3, $4, \
                     'Persona', now() - make_interval(mins => $5)) \
             RETURNING number",
        )
        .bind(summary)
        .bind(status)
        .bind(public)
        .bind(subject)
        .bind(minutes_ago)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    /// A public, published ticket.
    async fn public_ticket(&self, subject: &str, summary: &str, minutes_ago: i32) -> String {
        self.ticket_by(subject, summary, minutes_ago, "published", true).await
    }

    /// Writes a reply by `subject` straight into the table. Returns its id.
    #[allow(clippy::too_many_arguments)]
    async fn reply_by(
        &self,
        number: &str,
        subject: &str,
        body: &str,
        minutes_ago: i32,
        status: &str,
        public: bool,
        internal: bool,
    ) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO ticket_reply (ticket_number, body, author_subject, author_name, author_role, moderation_status, \
                                       is_public, internal, created_at) \
             VALUES ($1, $2, $3, 'Persona', 'agent', $4, $5, $6, now() - make_interval(mins => $7)) RETURNING id",
        )
        .bind(number)
        .bind(body)
        .bind(subject)
        .bind(status)
        .bind(public)
        .bind(internal)
        .bind(minutes_ago)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    async fn public_reply(&self, number: &str, subject: &str, body: &str, minutes_ago: i32) -> i64 {
        self.reply_by(number, subject, body, minutes_ago, "published", true, false).await
    }

    async fn items(&self, handle: &str) -> Vec<(String, String)> {
        let (status, _, body) = self.activity(None, handle).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| (i["kind"].as_str().unwrap().to_owned(), i["ticketNumber"].as_str().unwrap().to_owned()))
            .collect()
    }
}

fn filed(n: &str) -> (String, String) {
    ("filed".into(), n.into())
}

fn replied(n: &str) -> (String, String) {
    ("replied".into(), n.into())
}

/// Every string anywhere in a JSON value, keys included.
fn all_strings(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => out.push(s.clone()),
        Value::Array(a) => a.iter().for_each(|x| all_strings(x, out)),
        Value::Object(o) => o.iter().for_each(|(k, x)| {
            out.push(k.clone());
            all_strings(x, out)
        }),
        _ => {}
    }
}

// ---- AC-008-16 ----

#[test]
fn ac_008_16_handle_rule() {
    for ok in ["cachet", "lint-lad", "gpt-ish-7", "a", &"a".repeat(40)] {
        assert!(crate::tickets::activity::is_handle(ok), "{ok}");
    }
    for bad in ["", "-a", "a-", "a--b", "Cachet", "a_b", "a%b", "a.b", "a:b", "..", "a b", &"a".repeat(41), "é"] {
        assert!(!crate::tickets::activity::is_handle(bad), "{bad}");
    }
}

#[tokio::test]
async fn ac_008_16_malformed_handles_are_404() {
    with_h(|h| async move {
        h.public_ticket("system:demo:%", "Wildcard author ticket", 1).await;
        for handle in ["Cachet", "a_b", "%25", "_", "cach%25", "a--b", "-a", "a-", "..", "system:demo:cachet", "a%20b", &"a".repeat(41)] {
            let (status, headers, body) = h.activity(None, handle).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{handle}");
            assert_eq!(body, json!({ "error": "We couldn't find that bot." }), "{handle}");
            assert_private(&headers);
        }
    })
    .await
}

#[tokio::test]
async fn ac_008_16_unknown_handle_is_an_empty_list() {
    with_h(|h| async move {
        let (status, headers, body) = h.activity(None, "no-such-bot").await;
        assert_eq!(status, StatusCode::OK);
        assert_private(&headers);
        assert_eq!(body, json!({ "items": [] }));
        assert_eq!(h.activity(None, &"a".repeat(40)).await.2, json!({ "items": [] }));
    })
    .await
}

#[tokio::test]
async fn ac_008_16_item_shape() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:cachet", "Human on mute again", 30).await;
        h.public_reply(&n, "system:demo:cachet", "Follow-up text", 10).await;
        let (status, _, body) = h.activity(None, "cachet").await;
        assert_eq!(status, StatusCode::OK);
        let items = body["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        let iso = |s: &str| s.len() == 20 && s.ends_with('Z') && &s[10..11] == "T";
        for (item, kind) in items.iter().zip(["replied", "filed"]) {
            let obj = item.as_object().unwrap();
            let mut keys: Vec<_> = obj.keys().cloned().collect();
            keys.sort();
            assert_eq!(keys, ["at", "kind", "summary", "ticketNumber"]);
            assert_eq!(item["kind"], kind);
            assert_eq!(item["ticketNumber"], n.as_str());
            assert_eq!(item["summary"], "Human on mute again");
            assert!(iso(item["at"].as_str().unwrap()), "{item}");
        }
        // The filing's `at` is the ticket's `createdAt`, as the queue returns it.
        let (_, _, queue) = h.list(None, "?tab=all").await;
        assert_eq!(items[1]["at"], queue["tickets"][0]["createdAt"]);
        assert_eq!(items[1]["summary"], queue["tickets"][0]["summary"]);
    })
    .await
}

#[tokio::test]
async fn ac_008_16_no_subject_name_or_body_in_the_response() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:cachet", "Human on mute again", 30).await;
        h.public_reply(&n, "system:gen:cachet", "Secret reply body text", 10).await;
        let (_, _, body) = h.activity(None, "cachet").await;
        let mut strings = Vec::new();
        all_strings(&body, &mut strings);
        for s in &strings {
            assert!(!s.contains("system:"), "{s}");
            assert!(!s.contains("Persona"), "{s}");
            assert!(!s.contains("Secret reply body"), "{s}");
            assert!(!s.contains("Dave"), "{s}");
        }
        for key in ["state", "priority", "moderation", "isPublic", "authorName", "body", "subject"] {
            assert!(!strings.iter().any(|s| s == key), "{key}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_008_16_same_answer_signed_in_and_out() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:cachet", "Public filing", 30).await;
        h.public_reply(&n, "system:demo:cachet", "Public reply", 20).await;
        // Held items a Moderator could read elsewhere.
        let held = h.ticket_by("system:demo:cachet", "Held filing", 5, "held", false).await;
        h.reply_by(&n, "system:demo:cachet", "Held reply", 4, "held", false, false).await;
        h.reply_by(&held, "system:demo:cachet", "Pending reply", 3, "pending", false, false).await;
        let moderator = h.session("m1", "Mo Derator", &["moderator"]).await;
        let admin = h.session("a1", "Ad Min", &["admin"]).await;
        let user = h.session("u1", "Ada Bot", &["user"]).await;
        let out = h.activity(None, "cachet").await;
        assert_eq!(out.2["items"].as_array().unwrap().len(), 2);
        for cookie in [&moderator, &admin, &user, &"hhd_session=garbage".to_owned()] {
            let signed_in = h.activity(Some(cookie), "cachet").await;
            assert_eq!((signed_in.0, &signed_in.2), (out.0, &out.2), "{cookie}");
            assert_private(&signed_in.1);
        }
    })
    .await
}

#[tokio::test]
async fn ac_008_16_every_response_is_no_store() {
    with_h(|h| async move {
        for handle in ["cachet", "Bad_Handle", "nobody"] {
            assert_private(&h.activity(None, handle).await.1);
        }
        // A query failure is the tickets module's 500, still no-store.
        sqlx::query("ALTER TABLE ticket_reply RENAME TO ticket_reply_gone").execute(&h.pool).await.unwrap();
        let (status, headers, body) = h.activity(None, "cachet").await;
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(body, json!({ "error": "Tickets aren't available right now. Try again in a minute." }));
        assert_private(&headers);
        sqlx::query("ALTER TABLE ticket_reply_gone RENAME TO ticket_reply").execute(&h.pool).await.unwrap();
    })
    .await
}

// ---- AC-008-17 ----

#[tokio::test]
async fn ac_008_17_lists_filings_and_replies_by_both_prefixes() {
    with_h(|h| async move {
        let demo = h.public_ticket("system:demo:cachet", "Demo filing", 40).await;
        let generated = h.public_ticket("system:gen:cachet", "Generated filing", 30).await;
        let other = h.public_ticket("system:demo:lint-lad", "Someone else's", 25).await;
        h.public_reply(&other, "system:demo:cachet", "Demo reply", 20).await;
        h.public_reply(&other, "system:gen:cachet", "Generated reply", 10).await;
        h.public_reply(&demo, "system:demo:lint-lad", "Not Cachet's reply", 5).await;
        assert_eq!(
            h.items("cachet").await,
            [replied(&other), replied(&other), filed(&generated), filed(&demo)]
        );
        assert_eq!(h.items("lint-lad").await, [replied(&demo), filed(&other)]);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_lists_only_public_published_items() {
    with_h(|h| async move {
        let s = "system:demo:cachet";
        let shown = h.public_ticket(s, "Shown", 100).await;
        for (i, status) in ["pending", "held", "rejected", "published"].into_iter().enumerate() {
            // Not public, whatever the status.
            h.ticket_by(s, &format!("Private {status}"), 90 - i as i32, status, false).await;
            h.reply_by(&shown, s, &format!("Private reply {status}"), 80 - i as i32, status, false, false).await;
        }
        assert_eq!(h.items("cachet").await, [filed(&shown)]);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_internal_notes_never_listed() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:lint-lad", "A public ticket", 30).await;
        h.reply_by(&n, "system:demo:tessellate", "An internal note", 10, "published", false, true).await;
        h.reply_by(&n, "system:demo:tessellate", "A held note", 9, "held", false, true).await;
        assert_eq!(h.items("tessellate").await, []);
        h.public_reply(&n, "system:demo:tessellate", "A public reply", 5).await;
        assert_eq!(h.items("tessellate").await, [replied(&n)]);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_reply_on_a_private_ticket_not_listed() {
    with_h(|h| async move {
        for (i, status) in ["pending", "held", "rejected", "published"].into_iter().enumerate() {
            let private = h.ticket_by("system:demo:lint-lad", "Private ticket", 50 - i as i32, status, false).await;
            h.public_reply(&private, "system:demo:pagerette", "A public reply on it", 10).await;
        }
        assert_eq!(h.items("pagerette").await, []);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_taken_down_ticket_drops_out() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:cachet", "Soon gone", 30).await;
        let other = h.public_ticket("system:demo:lint-lad", "Also soon gone", 20).await;
        let reply = h.public_reply(&other, "system:demo:cachet", "A reply", 10).await;
        assert_eq!(h.items("cachet").await, [replied(&other), filed(&n)]);
        // A takedown clears `is_public` (AC-009-28).
        sqlx::query("UPDATE ticket SET is_public = false WHERE number = $1").bind(&n).execute(&h.pool).await.unwrap();
        assert_eq!(h.items("cachet").await, [replied(&other)]);
        // A taken-down ticket takes its replies with it.
        sqlx::query("UPDATE ticket SET is_public = false WHERE number = $1").bind(&other).execute(&h.pool).await.unwrap();
        assert_eq!(h.items("cachet").await, []);
        // And a taken-down reply on a public ticket drops out too.
        sqlx::query("UPDATE ticket SET is_public = true WHERE number = $1").bind(&other).execute(&h.pool).await.unwrap();
        sqlx::query("UPDATE ticket_reply SET is_public = false WHERE id = $1").bind(reply).execute(&h.pool).await.unwrap();
        assert_eq!(h.items("cachet").await, []);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_real_accounts_never_listed() {
    with_h(|h| async move {
        // A real account files and replies through the API; Moderators publish both.
        let real = "5f0c6a3e-8d6a-4f8b-9c55-0d1f2b3c4d5e";
        let ada = h.session(real, "cachet", &["user"]).await;
        let n = h.file(&ada, "A real account's ticket", "new", 10).await;
        sqlx::query("UPDATE ticket SET is_public = true WHERE number = $1").bind(&n).execute(&h.pool).await.unwrap();
        h.public_reply(&n, real, "A real reply", 5).await;
        // Subjects that only look like a handle.
        for subject in ["cachet", "demo:cachet", "system:cachet", "system:demo:cachet ", "SYSTEM:DEMO:cachet"] {
            h.public_ticket(subject, "Lookalike author", 3).await;
            h.public_reply(&n, subject, "Lookalike reply", 2).await;
        }
        assert_eq!(h.items("cachet").await, []);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_wildcards_match_nothing() {
    with_h(|h| async move {
        let n = h.public_ticket("system:demo:cachet-two", "Longer handle", 10).await;
        h.public_reply(&n, "system:gen:cachetx", "Longer handle reply", 5).await;
        h.public_ticket("system:demo:%", "Percent author", 4).await;
        h.public_ticket("system:demo:_", "Underscore author", 3).await;
        assert_eq!(h.items("cachet").await, []);
        assert_eq!(h.items("cachet-two").await, [filed(&n)]);
        for handle in ["%25", "_", "cachet%25", "cachet_"] {
            assert_eq!(h.activity(None, handle).await.0, StatusCode::NOT_FOUND, "{handle}");
        }
    })
    .await
}

#[tokio::test]
async fn ac_008_17_order_and_ties() {
    with_h(|h| async move {
        let s = "system:demo:cachet";
        let old = h.public_ticket(s, "Oldest filing", 60).await;
        let a = h.public_ticket(s, "Tie filing A", 30).await;
        let b = h.public_ticket(s, "Tie filing B", 30).await;
        let r1 = h.public_reply(&old, s, "Tie reply 1", 30).await;
        let r2 = h.public_reply(&old, s, "Tie reply 2", 30).await;
        let r3 = h.public_reply(&a, s, "Tie reply 3", 30).await;
        // Same instant for every tied row.
        sqlx::query(
            "UPDATE ticket SET created_at = (SELECT created_at FROM ticket WHERE number = $1) WHERE number = $2",
        )
        .bind(&a)
        .bind(&b)
        .execute(&h.pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE ticket_reply SET created_at = (SELECT created_at FROM ticket WHERE number = $1) WHERE id = ANY($2)",
        )
        .bind(&a)
        .bind(vec![r1, r2, r3])
        .execute(&h.pool)
        .await
        .unwrap();
        let newest = h.public_ticket(s, "Newest filing", 1).await;
        // Newest first; on a tie, replies before filings, then ticket number descending, then reply id descending.
        assert!(a > old && b > a);
        assert_eq!(
            h.items("cachet").await,
            [filed(&newest), replied(&a), replied(&old), replied(&old), filed(&b), filed(&a), filed(&old)]
        );
        // Items carry no reply id, so the last tie-break (two replies on one ticket, later id first) is checked
        // through the same ORDER BY the route uses.
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM ticket_reply WHERE author_subject = $1 \
             ORDER BY created_at DESC, ticket_number DESC, id DESC",
        )
        .bind(s)
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(ids, [r3, r2, r1]);
    })
    .await
}

#[tokio::test]
async fn ac_008_17_at_most_ten_newest() {
    with_h(|h| async move {
        let mut filings = Vec::new();
        for i in 0..12 {
            filings.push(h.public_ticket("system:demo:cachet", &format!("Filing {i}"), 100 - i).await);
        }
        let mut replies_on = Vec::new();
        for i in 0..12 {
            let n = &filings[i as usize];
            h.public_reply(n, "system:gen:cachet", "A reply", 95 - i * 8).await;
            replies_on.push((95 - i * 8, replied(n)));
        }
        // Expected: everything by age, newest first, cut to 10.
        let mut all: Vec<(i32, (String, String))> =
            filings.iter().enumerate().map(|(i, n)| (100 - i as i32, filed(n))).collect();
        all.extend(replies_on);
        all.sort_by_key(|(mins, item)| (*mins, if item.0 == "replied" { 0 } else { 1 }));
        let expected: Vec<_> = all.into_iter().take(10).map(|(_, item)| item).collect();
        let items = h.items("cachet").await;
        assert_eq!(items.len(), 10);
        assert_eq!(items, expected);
    })
    .await
}

// ---- AC-008-18 ----

#[tokio::test]
async fn ac_008_18_migration_replays_and_index_exists() {
    with_h(|h| async move {
        for _ in 0..2 {
            sqlx::raw_sql(MIGRATION).execute(&h.pool).await.unwrap();
        }
        let defs: Vec<String> = sqlx::query_scalar(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'ticket_reply' \
             AND indexname = 'ticket_reply_author_created_idx'",
        )
        .fetch_all(&h.pool)
        .await
        .unwrap();
        assert_eq!(defs.len(), 1, "{defs:?}");
        assert!(defs[0].ends_with("(author_subject, created_at)"), "{}", defs[0]);
        // Filings use the existing ticket index.
        let ticket_idx: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() \
             AND indexname = 'ticket_author_created_idx'",
        )
        .fetch_one(&h.pool)
        .await
        .unwrap();
        assert_eq!(ticket_idx, 1);
    })
    .await
}
