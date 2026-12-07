//! Every database column that holds an account's subject (AC-003-39), and how export and erasure treat it.
//! A test compares this list with `information_schema.columns`, so a new column can't be missed.
#![allow(dead_code)] // A declaration read by the AC-003-39 test and by reviewers; the code paths are in `erase` and `export`.

/// What erasure (AC-003-45) does to a column's rows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Erase {
    /// The rows are deleted.
    Delete,
    /// The rows are kept: `account_type_change` (90-day trigger) and `account_deletion` (AC-003-47).
    Keep,
    /// The subject becomes `NULL` and the row is kept.
    Nullify,
    /// Unpublished rows go, rejected text is purged, and the rest become `system:deleted` with no name.
    Anonymize,
}

/// One subject column: its table, column, whether the export includes its rows (AC-003-41), and erasure.
#[derive(Clone, Copy, Debug)]
pub struct SubjectColumn {
    pub table: &'static str,
    pub column: &'static str,
    pub exported: bool,
    pub erase: Erase,
}

const fn col(table: &'static str, column: &'static str, exported: bool, erase: Erase) -> SubjectColumn {
    SubjectColumn { table, column, exported, erase }
}

pub const SUBJECT_COLUMNS: [SubjectColumn; 25] = [
    col("auth_session", "subject", true, Erase::Delete),
    col("account_type", "subject", true, Erase::Delete),
    col("account_type_change", "subject", true, Erase::Keep),
    col("account_export", "subject", false, Erase::Delete),
    col("account_deletion", "subject", false, Erase::Keep),
    col("ticket", "author_subject", true, Erase::Anonymize),
    col("ticket_reply", "author_subject", true, Erase::Anonymize),
    col("moderation_appeal", "author_subject", true, Erase::Anonymize),
    col("moderation_decision", "moderator_subject", true, Erase::Anonymize),
    // CHG-061 (AC-003-41 as modified): exported through the `edit_approve` row each edit writes to
    // `moderation_decision`, which the export lists under `moderatorDecisions`; the export doesn't read this
    // table by moderator, so it never hands an editor the original text of someone else's post.
    col("moderation_edit", "moderator_subject", true, Erase::Anonymize),
    col("kb_revision", "author_subject", true, Erase::Anonymize),
    col("kb_article", "created_by_subject", true, Erase::Nullify),
    col("chat_conversation", "owner_sub", true, Erase::Delete),
    col("chat_message", "owner_sub", true, Erase::Delete),
    col("chat_cleared_send", "owner_sub", true, Erase::Delete),
    col("llm_usage", "owner_sub", true, Erase::Nullify),
    // CHG-047 (AC-003-39 as modified): the revocation goes; a revocation the account made as an Admin keeps no
    // trace of it; the 90-day change record is kept by its trigger.
    col("agent_revocation", "subject", true, Erase::Delete),
    col("agent_revocation", "revoked_by_subject", false, Erase::Anonymize),
    col("agent_access_change", "subject", true, Erase::Keep),
    col("agent_access_change", "admin_subject", true, Erase::Keep),
    // CHG-050 (AC-003-41, AC-003-45 as modified): changes the account made are exported; erasure anonymizes them.
    col("ticket_state_change", "actor_subject", true, Erase::Anonymize),
    // CHG-051 (AC-003-41, AC-003-45 as modified): read marks are exported and deleted.
    col("notification_read", "subject", true, Erase::Delete),
    // CHG-056 (AC-003-41, AC-003-45 as modified): assigned tickets and the changes the account made are exported;
    // erasure releases the tickets and anonymizes the changes.
    col("ticket", "assignee_subject", true, Erase::Nullify),
    col("ticket_assignment_change", "actor_subject", true, Erase::Anonymize),
    // CHG-058 (AC-003-41, AC-003-45 as modified): who held a ticket before it was taken over isn't exported (it's
    // the taker's record) and is anonymized on erasure.
    col("ticket_assignment_change", "from_subject", false, Erase::Anonymize),
];
