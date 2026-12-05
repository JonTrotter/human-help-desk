//! `hhd-api account-deletions list|complete <id>` (AC-003-48). Run by an Admin inside the app's container; never
//! reachable over HTTP, and never contacts Keycloak.

use std::fmt::Write as _;

use sqlx::postgres::PgPool;

pub const USAGE: &str = "usage: hhd-api [account-deletions list | account-deletions complete <id>]";

/// What the binary should do with its arguments.
#[derive(Debug, PartialEq, Eq)]
pub enum Command {
    Serve,
    List,
    Complete(i64),
}

pub fn parse(args: &[String]) -> Result<Command, String> {
    match args {
        [] => Ok(Command::Serve),
        [a, l] if a == "account-deletions" && l == "list" => Ok(Command::List),
        [a, c, id] if a == "account-deletions" && c == "complete" => {
            id.parse().map(Command::Complete).map_err(|_| USAGE.to_owned())
        }
        _ => Err(USAGE.to_owned()),
    }
}

/// One line per open request, oldest first: id, requested_at, days waiting, subject.
pub async fn list(pool: &PgPool) -> Result<String, sqlx::Error> {
    let rows: Vec<(i64, String, i32, String)> = sqlx::query_as(
        "SELECT id, to_char(requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), \
                (EXTRACT(DAY FROM now() - requested_at))::int, subject \
         FROM account_deletion WHERE completed_at IS NULL ORDER BY requested_at, id",
    )
    .fetch_all(pool)
    .await?;
    let mut out = String::new();
    for (id, at, days, subject) in rows {
        let _ = writeln!(out, "{id}\t{at}\t{days} days\t{subject}");
    }
    Ok(out)
}

/// Erases again, completes the request, prunes completed rows over 90 days old, and returns the counts. An
/// unknown or completed ID is an error and changes nothing.
pub async fn complete(pool: &PgPool, id: i64) -> Result<String, String> {
    let db = |e: sqlx::Error| format!("database error: {e}");
    let gone = || format!("no open deletion request with id {id}");
    let open_subject = "SELECT subject FROM account_deletion WHERE id = $1 AND completed_at IS NULL";
    let mut tx = pool.begin().await.map_err(db)?;
    let subject: Option<String> = sqlx::query_scalar(open_subject).bind(id).fetch_optional(&mut *tx).await.map_err(db)?;
    let Some(subject) = subject else { return Err(gone()) };
    super::lock(&mut tx, &subject).await.map_err(db)?;
    // Read the row again under the lock, and lock it: a concurrent `complete` of the same ID may have finished
    // while this one waited, and then this one must fail rather than report a second completion.
    let locked: Option<String> = sqlx::query_scalar(&format!("{open_subject} FOR UPDATE"))
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db)?;
    if locked.as_deref() != Some(subject.as_str()) {
        return Err(gone());
    }
    let counts = super::erase::erase(&mut tx, &subject).await.map_err(db)?;
    let done = sqlx::query("UPDATE account_deletion SET completed_at = now(), subject = NULL WHERE id = $1 AND completed_at IS NULL")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    if done.rows_affected() == 0 {
        return Err(gone());
    }
    sqlx::query("DELETE FROM account_deletion WHERE completed_at < now() - interval '90 days'")
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    tx.commit().await.map_err(db)?;
    let mut out = format!("completed {id}\n");
    for (table, n) in counts {
        let _ = writeln!(out, "{table}\t{n}");
    }
    Ok(out)
}
