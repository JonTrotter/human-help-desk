//! The data export (AC-003-41, AC-003-42): one JSON document of every row about the account and nothing else,
//! built by Postgres in one `REPEATABLE READ READ ONLY` transaction.

use serde_json::{json, Value};
use sqlx::postgres::PgPool;

use crate::auth::CurrentUser;

/// RFC 3339 UTC for a `timestamptz` expression.
fn t(expr: &str) -> String {
    format!("to_char(({expr}) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")
}

/// `moderation` for an item: verdict outcomes and reasons, and decisions without who made them or their note.
fn moderation(col: &str, key: &str) -> String {
    format!(
        "json_build_object(\
           'checks', coalesce((SELECT json_agg(json_build_object('outcome', v.outcome, 'reasons', v.reasons, \
                     'createdAt', {vt}) ORDER BY v.created_at, v.id) FROM moderation_verdict v WHERE v.{col} = {key}), '[]'), \
           'decisions', coalesce((SELECT json_agg(json_build_object('decision', d.decision, 'createdAt', {dt}) \
                     ORDER BY d.created_at, d.id) FROM moderation_decision d WHERE d.{col} = {key}), '[]'))",
        vt = t("v.created_at"),
        dt = t("d.created_at"),
    )
}

/// `moderatorEdit` for an item (AC-003-41 as modified by CHG-061): the reason, time, kept original and restore
/// time, never the Moderator's name or note. `null` when there's no edit.
fn moderator_edit(kind: &str, col: &str, key: &str, appeal_open: &str) -> String {
    let del = crate::moderation::retention::edit_original_deleted_sql("e", appeal_open);
    let original = if kind == "ticket" {
        "json_build_object('summary', e.original_summary, 'description', e.original_description)"
    } else {
        "json_build_object('body', e.original_body)"
    };
    format!(
        "(SELECT json_build_object('reason', e.reason, 'editedAt', {c}, \
                 'original', CASE WHEN {del} THEN NULL ELSE {original} END, 'restoredAt', {r}) \
          FROM moderation_edit e WHERE e.item_kind = '{kind}' AND e.{col} = {key})",
        c = t("e.created_at"),
        r = t("e.restored_at"),
    )
}

fn deleted(alias: &str, status: &str, appeal: bool) -> String {
    crate::moderation::retention::content_deleted_sql(&format!("{alias}.{status}"), appeal)
}

/// Text that reads as `""` once deleted (CHG-026).
fn text(alias: &str, col: &str, del: &str) -> String {
    format!("CASE WHEN {del} THEN '' ELSE {alias}.{col} END")
}

/// The fixed list of what isn't in the file (AC-003-41).
pub const NOT_INCLUDED: [&str; 5] = [
    "Your account at the sign-in service (GitHub, Google or Human Help Desk's sign-in page). See its account settings.",
    "Other people's replies, edits, state changes and assignee changes, even on your own tickets and articles. Read them on the site.",
    "Moderators' names and notes on your content.",
    "The reason an administrator gave for turning off Agent, and who did it.",
    "Your notifications, which are worked out from your tickets, the tickets assigned to you, and other people's replies and changes. Read them on the site.",
];

fn sql() -> String {
    let td = deleted("t", "moderation_status", true);
    let rd = deleted("r", "moderation_status", true);
    let kd = deleted("k", "status", false);
    let tickets = format!(
        "SELECT coalesce(json_agg(json_build_object(\
           'number', t.number, 'type', t.type, 'summary', {s}, 'description', {d}, 'affectedName', {an}, \
           'affectedRole', {ar}, 'affectedTenureYears', t.affected_tenure_years, 'impact', t.impact, \
           'urgency', t.urgency, 'priority', t.priority, 'state', t.state, 'moderationStatus', t.moderation_status, \
           'isPublic', t.is_public, 'contentDeleted', {td}, 'createdAt', {c}, 'moderationDecidedAt', {md}, \
           'moderation', {m}, 'moderatorEdit', {me}) ORDER BY t.created_at, t.number), '[]') FROM ticket t WHERE t.author_subject = $1",
        s = text("t", "summary", &td),
        d = text("t", "description", &td),
        an = text("t", "affected_name", &td),
        ar = text("t", "affected_role", &td),
        c = t("t.created_at"),
        md = t("t.moderation_decided_at"),
        m = moderation("ticket_number", "t.number"),
        me = moderator_edit("ticket", "ticket_number", "t.number", "t.appeal_open"),
    );
    let replies = format!(
        "SELECT coalesce(json_agg(json_build_object('id', r.id::text, 'ticketNumber', r.ticket_number, 'body', {b}, \
           'authorRole', r.author_role, 'moderationStatus', r.moderation_status, 'isPublic', r.is_public, 'internal', r.internal, \
           'contentDeleted', {rd}, 'createdAt', {c}, 'moderation', {m}, 'moderatorEdit', {me}) ORDER BY r.created_at, r.id), '[]') \
         FROM ticket_reply r WHERE r.author_subject = $1",
        b = text("r", "body", &rd),
        c = t("r.created_at"),
        m = moderation("reply_id", "r.id"),
        me = moderator_edit("reply", "reply_id", "r.id", "r.appeal_open"),
    );
    let appeals = format!(
        "SELECT coalesce(json_agg(json_build_object('itemKind', a.item_kind, 'ticketNumber', a.ticket_number, \
           'replyId', a.reply_id::text, 'reason', a.reason, 'status', a.status, 'on', a.appeal_on, 'createdAt', {c}, 'decidedAt', {d}) \
           ORDER BY a.created_at, a.id), '[]') FROM moderation_appeal a WHERE a.author_subject = $1",
        c = t("a.created_at"),
        d = t("a.decided_at"),
    );
    let kb = format!(
        "SELECT coalesce(json_agg(json_build_object('article', 'KB' || lpad(k.article_id::text, 7, '0'), \
           'revision', k.revision, 'status', k.status, 'title', {ti}, 'category', k.category, 'summary', {su}, \
           'appliesTo', {ap}, 'symptoms', {sy}, 'cause', {ca}, 'resolution', {re}, \
           'note', CASE WHEN {kd} THEN NULL ELSE k.note END, 'contentDeleted', {kd}, 'createdAt', {c}, \
           'updatedAt', {u}, 'submittedAt', {sa}, 'publishedAt', {pa}, 'moderation', {m}) ORDER BY k.created_at, k.id), '[]') \
         FROM kb_revision k WHERE k.author_subject = $1",
        ti = text("k", "title", &kd),
        su = text("k", "summary", &kd),
        ap = text("k", "applies_to", &kd),
        sy = text("k", "symptoms", &kd),
        ca = text("k", "cause", &kd),
        re = text("k", "resolution", &kd),
        c = t("k.created_at"),
        u = t("k.updated_at"),
        sa = t("k.submitted_at"),
        pa = t("k.published_at"),
        m = moderation("kb_revision_id", "k.id"),
    );
    let chat = format!(
        "SELECT json_build_object('persona', c.persona, 'createdAt', {cc}, 'lastMessageAt', {cl}, 'messages', \
           coalesce((SELECT json_agg(json_build_object('role', m.role, 'body', m.body, 'status', m.status, \
             'refusal', m.refusal, 'createdAt', {mc}, 'completedAt', {mm}) ORDER BY m.id) \
             FROM chat_message m WHERE m.conversation_id = c.id), '[]')) \
         FROM chat_conversation c WHERE c.owner_sub = $1",
        cc = t("c.created_at"),
        cl = t("c.last_message_at"),
        mc = t("m.created_at"),
        mm = t("m.completed_at"),
    );
    format!(
        "SELECT json_build_object(\
           'sessions', coalesce((SELECT json_agg(json_build_object('createdAt', {sc}, 'lastSeenAt', {sl}, \
               'current', s.id_hash = $2) ORDER BY s.created_at) FROM auth_session s WHERE s.subject = $1 \
               AND s.created_at > now() - make_interval(secs => $3) \
               AND s.last_seen_at > now() - make_interval(secs => $4)), '[]'), \
           'accountTypeChanges', coalesce((SELECT json_agg(json_build_object('from', x.from_type, 'to', x.to_type, \
               'changedAt', {xc}) ORDER BY x.changed_at, x.id) FROM account_type_change x WHERE x.subject = $1), '[]'), \
           'agentAccess', (SELECT json_build_object('revokedAt', {vr}) FROM agent_revocation v WHERE v.subject = $1), \
           'agentAccessChanges', coalesce((SELECT json_agg(json_build_object('action', g.action, 'changedAt', {gc}) \
               ORDER BY g.changed_at, g.id) FROM agent_access_change g WHERE g.subject = $1), '[]'), \
           'agentAccessChangesMade', (SELECT json_agg(json_build_object('action', g.action, 'changedAt', {gc}) \
               ORDER BY g.changed_at, g.id) FROM agent_access_change g WHERE g.admin_subject = $1), \
           'ticketStateChanges', coalesce((SELECT json_agg(json_build_object('ticketNumber', z.ticket_number, \
               'from', z.from_state, 'to', z.to_state, 'role', z.actor_role, 'at', {zc}) ORDER BY z.created_at, z.id) \
               FROM ticket_state_change z WHERE z.actor_subject = $1), '[]'), \
           'ticketAssignmentChanges', coalesce((SELECT json_agg(json_build_object('ticketNumber', y.ticket_number, \
               'action', y.action, 'at', {yc}) ORDER BY y.created_at, y.id) \
               FROM ticket_assignment_change y WHERE y.actor_subject = $1), '[]'), \
           'assignedTickets', coalesce((SELECT json_agg(w.number ORDER BY w.number) \
               FROM ticket w WHERE w.assignee_subject = $1), '[]'), \
           'notificationReads', coalesce((SELECT json_agg(json_build_object('id', n.item_kind || ':' || n.item_id, \
               'readAt', {nr}) ORDER BY n.read_at, n.item_kind, n.item_id) FROM notification_read n WHERE n.subject = $1), '[]'), \
           'tickets', ({tickets}), 'replies', ({replies}), 'appeals', ({appeals}), 'kbRevisions', ({kb}), \
           'kbArticlesCreated', coalesce((SELECT json_agg('KB' || lpad(a.id::text, 7, '0') ORDER BY a.id) \
               FROM kb_article a WHERE a.created_by_subject = $1), '[]'), \
           'chat', ({chat}), \
           'chatUsage', coalesce((SELECT json_agg(json_build_object('useCase', u.use_case, 'model', u.model, \
               'tokensIn', u.tokens_in, 'tokensOut', u.tokens_out, 'costMicros', u.cost_micros, 'createdAt', {uc}) \
               ORDER BY u.created_at, u.id) FROM llm_usage u WHERE u.owner_sub = $1), '[]'), \
           'chatClearedSends', coalesce((SELECT json_agg(json_build_object('createdAt', {cs}) ORDER BY x.created_at, x.id) \
               FROM chat_cleared_send x WHERE x.owner_sub = $1), '[]'), \
           'moderatorDecisions', coalesce((SELECT json_agg(json_build_object('itemKind', d.item_kind, \
               'ticketNumber', d.ticket_number, 'replyId', d.reply_id::text, 'kbRevisionId', d.kb_revision_id::text, \
               'decision', d.decision, 'note', d.note, 'createdAt', {dc}) ORDER BY d.created_at, d.id) \
               FROM moderation_decision d WHERE d.moderator_subject = $1), '[]'), \
           'exportedAt', {now})::text",
        sc = t("s.created_at"),
        sl = t("s.last_seen_at"),
        xc = t("x.changed_at"),
        vr = t("v.revoked_at"),
        gc = t("g.changed_at"),
        uc = t("u.created_at"),
        cs = t("x.created_at"),
        dc = t("d.created_at"),
        zc = t("z.created_at"),
        yc = t("y.created_at"),
        nr = t("n.read_at"),
        now = t("now()"),
    )
}

/// Builds the export for `user` (AC-003-41). `session_hash` marks the current session.
pub async fn build(pool: &PgPool, user: &CurrentUser, session_hash: &[u8]) -> Result<Value, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY").execute(&mut *tx).await?;
    let raw: String = sqlx::query_scalar(&sql())
        .bind(&user.subject)
        .bind(session_hash)
        .bind(crate::auth::SESSION_ABSOLUTE_SECS as f64)
        .bind(crate::auth::SESSION_IDLE_SECS as f64)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    let rows: Value = serde_json::from_str(&raw).map_err(|e| sqlx::Error::Decode(Box::new(e)))?;
    let mut doc = json!({
        "format": "hhd-export/1",
        "exportedAt": rows["exportedAt"],
        "account": {
            "subject": user.subject,
            "name": user.name,
            "email": user.email,
            "roles": user.roles,
            "accountType": user.account_type,
            "accountTypeLocked": user.account_type_locked,
            "agentRevoked": user.agent_revoked,
            "authenticatedAt": user.authenticated_at,
        },
    });
    if let (Value::Object(doc), Value::Object(rows)) = (&mut doc, rows) {
        for (k, v) in rows {
            doc.entry(k).or_insert(v);
        }
        // Changes the account made are only for an Admin, and never name the other account (AC-003-41).
        if !user.can_manage_agents() || doc.get("agentAccessChangesMade").is_some_and(Value::is_null) {
            if user.can_manage_agents() {
                doc.insert("agentAccessChangesMade".into(), json!([]));
            } else {
                doc.remove("agentAccessChangesMade");
            }
        }
        doc.insert("notIncluded".into(), json!(NOT_INCLUDED));
    }
    Ok(doc)
}
