//! The spend ledger and budgets (AC-010-13, AC-010-14). Every amount is integer micro-dollars.

use sqlx::PgConnection;

use crate::llm::{ChatConfig, ModerationBudget, SeedConfig, SuggestConfig};

/// Serializes every budget check, across accounts (AC-010-14).
const BUDGET_LOCK: &str = "llm-budget";

/// Which refusal a request gets, if any.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    UserDaily,
    Paused,
    /// The chat screen flagged the bot's message, so it wasn't sent (AC-010-35).
    Screened,
    /// The chat screen flagged the reply, so it was replaced before it was stored (AC-010-36).
    Withheld,
}

impl Refusal {
    pub fn code(self) -> &'static str {
        match self {
            Self::UserDaily => "user_daily",
            Self::Paused => "paused",
            Self::Screened => "screened",
            Self::Withheld => "withheld",
        }
    }

    pub fn body(self) -> &'static str {
        match self {
            Self::UserDaily => "Your request has been escalated to the Budget Committee. Estimated response: tomorrow.",
            Self::Paused => "Your request has been escalated to the Budget Committee. Estimated response: next fiscal year.",
            Self::Screened => "Your request has been forwarded to Compliance. Compliance doesn't take requests.",
            Self::Withheld => "This reply was recalled by Compliance before it could be filed.",
        }
    }
}

/// Spend so far in each budget's window (UTC days and months).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Spend {
    pub month_all: i64,
    pub day_all: i64,
    pub month_chat: i64,
    pub day_user: i64,
    /// The account's chat rows today that settled with no provider call (`usage_source = 'none'`): screened
    /// refusals and input screen errors (AC-010-43).
    pub day_user_unscreened: i64,
}

/// Screened refusals and input screen errors one account may have in a UTC day before its sends are refused
/// as `user_daily` without running the screen (AC-010-43). They cost nothing, so no money budget bounds them,
/// and the screen's OpenAI quota is shared with the moderation classifier.
pub const SCREEN_REFUSALS_DAILY: i64 = 30;

/// The pure budget rule: spend plus this reservation may reach a limit but not pass it.
pub fn decide(spend: Spend, reserve: i64, c: &ChatConfig) -> Option<Refusal> {
    let over = |spent: i64, limit: i64| spent + reserve > limit;
    if over(spend.month_all, c.monthly_cap_micros) || over(spend.day_all, c.global_daily_micros()) || over(spend.month_chat, c.chat_envelope_micros) {
        Some(Refusal::Paused)
    } else if over(spend.day_user, c.user_daily_micros) || spend.day_user_unscreened >= SCREEN_REFUSALS_DAILY {
        Some(Refusal::UserDaily)
    } else {
        None
    }
}

/// Takes the global budget lock for the rest of the transaction, then reads the four spends.
pub async fn check_budgets(tx: &mut PgConnection, owner_sub: &str, reserve: i64, c: &ChatConfig) -> Result<Option<Refusal>, sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))").bind(BUDGET_LOCK).execute(&mut *tx).await?;
    let (month_all, day_all, month_chat, day_user, day_user_unscreened): (i64, i64, i64, i64, i64) = sqlx::query_as(
        "WITH w AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start, \
                           date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day_start), \
              u AS (SELECT l.*, CASE WHEN l.status = 'settled' THEN l.cost_micros ELSE l.reserved_micros END AS spent \
                    FROM llm_usage l, w WHERE l.created_at >= w.month_start) \
         SELECT COALESCE(sum(spent), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE created_at >= (SELECT day_start FROM w)), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'chat'), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'chat' AND owner_sub = $1 AND created_at >= (SELECT day_start FROM w)), 0)::bigint, \
                count(*) FILTER (WHERE use_case = 'chat' AND owner_sub = $1 AND usage_source = 'none' AND created_at >= (SELECT day_start FROM w)) \
         FROM u",
    )
    .bind(owner_sub)
    .fetch_one(&mut *tx)
    .await?;
    Ok(decide(Spend { month_all, day_all, month_chat, day_user, day_user_unscreened }, reserve, c))
}

/// The pure moderation budget rule (AC-009-66): the global monthly cap, the global daily budget and the
/// moderation envelope. Spend plus the reservation may reach a limit but not pass it. `true` means over budget.
pub fn moderation_over(month_all: i64, day_all: i64, month_moderation: i64, reserve: i64, b: &ModerationBudget) -> bool {
    let over = |spent: i64, limit: i64| spent + reserve > limit;
    over(month_all, b.monthly_cap_micros) || over(day_all, b.global_daily_micros()) || over(month_moderation, b.envelope_micros)
}

/// Takes the same global budget lock as chat for the rest of the transaction, then checks the moderation budgets
/// (AC-009-66). Returns `true` when this reservation would go over any of them.
pub async fn moderation_budget(tx: &mut PgConnection, reserve: i64, b: &ModerationBudget) -> Result<bool, sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))").bind(BUDGET_LOCK).execute(&mut *tx).await?;
    let (month_all, day_all, month_moderation): (i64, i64, i64) = sqlx::query_as(
        "WITH w AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start, \
                           date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day_start), \
              u AS (SELECT l.*, CASE WHEN l.status = 'settled' THEN l.cost_micros ELSE l.reserved_micros END AS spent \
                    FROM llm_usage l, w WHERE l.created_at >= w.month_start) \
         SELECT COALESCE(sum(spent), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE created_at >= (SELECT day_start FROM w)), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'moderation'), 0)::bigint \
         FROM u",
    )
    .fetch_one(&mut *tx)
    .await?;
    Ok(moderation_over(month_all, day_all, month_moderation, reserve, b))
}

/// The pure seed budget rule (AC-006-59): the global monthly cap, the global daily budget and the `seed`
/// envelope. Spend plus the reservation may reach a limit but not pass it. `true` means over budget.
pub fn seed_over(month_all: i64, day_all: i64, month_seed: i64, reserve: i64, c: &SeedConfig) -> bool {
    let over = |spent: i64, limit: i64| spent + reserve > limit;
    over(month_all, c.model.monthly_cap_micros) || over(day_all, c.model.global_daily_micros()) || over(month_seed, c.envelope_micros)
}

/// Takes the same global budget lock as chat and moderation for the rest of the transaction, then checks the
/// seed budgets (AC-006-59, AC-006-65). Returns `true` when this reservation would go over any of them.
pub async fn seed_budget(tx: &mut PgConnection, reserve: i64, c: &SeedConfig) -> Result<bool, sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))").bind(BUDGET_LOCK).execute(&mut *tx).await?;
    let (month_all, day_all, month_seed): (i64, i64, i64) = sqlx::query_as(
        "WITH w AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start, \
                           date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day_start), \
              u AS (SELECT l.*, CASE WHEN l.status = 'settled' THEN l.cost_micros ELSE l.reserved_micros END AS spent \
                    FROM llm_usage l, w WHERE l.created_at >= w.month_start) \
         SELECT COALESCE(sum(spent), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE created_at >= (SELECT day_start FROM w)), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'seed'), 0)::bigint \
         FROM u",
    )
    .fetch_one(&mut *tx)
    .await?;
    Ok(seed_over(month_all, day_all, month_seed, reserve, c))
}

/// Settles, at their reserved amounts, `seed` rows still `reserved` 5 minutes after they were made: a crashed
/// run (AC-006-65). Returns how many it settled.
pub async fn settle_stale_seed(pool: &sqlx::PgPool) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), cost_micros = reserved_micros, usage_source = 'reserved' \
         WHERE use_case = 'seed' AND status = 'reserved' AND created_at < now() - interval '5 minutes'",
    )
    .execute(pool)
    .await?
    .rows_affected())
}

/// Suggested fixes' spend so far (AC-006-73), in micro-dollars.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SuggestSpend {
    pub month_all: i64,
    pub day_all: i64,
    pub month_suggest: i64,
    pub day_suggest: i64,
}

/// The pure suggest budget rule (AC-006-73): the global monthly cap, the global daily budget, the `suggest`
/// envelope and the `suggest` daily budget (the envelope / 30). Spend plus the reservation may reach a limit but
/// not pass it. `true` means over budget.
pub fn suggest_over(s: SuggestSpend, reserve: i64, c: &SuggestConfig) -> bool {
    let over = |spent: i64, limit: i64| spent + reserve > limit;
    over(s.month_all, c.model.monthly_cap_micros)
        || over(s.day_all, c.model.global_daily_micros())
        || over(s.month_suggest, c.envelope_micros)
        || over(s.day_suggest, c.daily_micros())
}

/// Seconds an account waits between suggest requests, and its suggest requests per UTC day (AC-006-72).
pub const SUGGEST_INTERVAL_SECS: i64 = 3;
pub const SUGGEST_DAILY_LIMIT: i64 = 40;

/// What the suggest gate decided (AC-006-72, AC-006-73).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SuggestGate {
    /// An account limit: 3 seconds or 40 a day.
    Busy,
    /// A budget.
    Paused,
    /// Reserved: the new row's id.
    Reserved(i64),
}

/// Under the `llm-budget` lock, in one transaction (AC-006-72, AC-006-73): settles stale `suggest` reservations,
/// checks the account's limits and then the budgets, and reserves one `suggest` row if both pass.
pub async fn suggest_gate(
    tx: &mut PgConnection,
    owner_sub: &str,
    backend: &str,
    reserve_micros: i64,
    c: &SuggestConfig,
) -> Result<SuggestGate, sqlx::Error> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))").bind(BUDGET_LOCK).execute(&mut *tx).await?;
    sqlx::query(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), cost_micros = reserved_micros, usage_source = 'reserved' \
         WHERE use_case = 'suggest' AND status = 'reserved' AND created_at < clock_timestamp() - interval '2 minutes'",
    )
    .execute(&mut *tx)
    .await?;
    let (recent, today): (i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE created_at > clock_timestamp() - make_interval(secs => $2)), \
                count(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') \
         FROM llm_usage WHERE use_case = 'suggest' AND owner_sub = $1",
    )
    .bind(owner_sub)
    .bind(SUGGEST_INTERVAL_SECS as f64)
    .fetch_one(&mut *tx)
    .await?;
    if recent > 0 || today >= SUGGEST_DAILY_LIMIT {
        return Ok(SuggestGate::Busy);
    }
    let (month_all, day_all, month_suggest, day_suggest): (i64, i64, i64, i64) = sqlx::query_as(
        "WITH w AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start, \
                           date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day_start), \
              u AS (SELECT l.*, CASE WHEN l.status = 'settled' THEN l.cost_micros ELSE l.reserved_micros END AS spent \
                    FROM llm_usage l, w WHERE l.created_at >= w.month_start) \
         SELECT COALESCE(sum(spent), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE created_at >= (SELECT day_start FROM w)), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'suggest'), 0)::bigint, \
                COALESCE(sum(spent) FILTER (WHERE use_case = 'suggest' AND created_at >= (SELECT day_start FROM w)), 0)::bigint \
         FROM u",
    )
    .fetch_one(&mut *tx)
    .await?;
    if suggest_over(SuggestSpend { month_all, day_all, month_suggest, day_suggest }, reserve_micros, c) {
        return Ok(SuggestGate::Paused);
    }
    let id = reserve(tx, "suggest", Some(owner_sub), backend, &c.model.model, None, reserve_micros).await?;
    Ok(SuggestGate::Reserved(id))
}

/// Settles a row at `0` with null tokens and `usage_source = 'none'`: no provider call was made (AC-010-13,
/// AC-010-35). A row that is already settled is left alone. Returns `Some(0)` if this call settled it.
pub async fn settle_none(tx: &mut PgConnection, usage_id: i64) -> Result<Option<i64>, sqlx::Error> {
    sqlx::query_scalar(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), tokens_in = NULL, tokens_out = NULL, cost_micros = 0, \
                usage_source = 'none' WHERE id = $1 AND status = 'reserved' RETURNING cost_micros",
    )
    .bind(usage_id)
    .fetch_optional(tx)
    .await
}

/// Settles, at their reserved amounts, `moderation` rows still `reserved` after 2 minutes: a crashed run
/// (AC-009-66). Returns how many it settled.
pub async fn settle_stale_moderation(pool: &sqlx::PgPool) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), cost_micros = reserved_micros, usage_source = 'reserved' \
         WHERE use_case = 'moderation' AND status = 'reserved' AND created_at < now() - interval '2 minutes'",
    )
    .execute(pool)
    .await?
    .rows_affected())
}

/// Inserts the `reserved` row before a call, for `use_case` (`chat` or `moderation`). Returns its id.
pub async fn reserve(
    tx: &mut PgConnection,
    use_case: &str,
    owner_sub: Option<&str>,
    backend: &str,
    model: &str,
    message_id: Option<i64>,
    reserved_micros: i64,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO llm_usage (owner_sub, use_case, backend, model, message_id, status, reserved_micros) \
         VALUES ($1, $6, $2, $3, $4, 'reserved', $5) RETURNING id",
    )
    .bind(owner_sub)
    .bind(backend)
    .bind(model)
    .bind(message_id)
    .bind(reserved_micros)
    .bind(use_case)
    .fetch_one(tx)
    .await
}

/// Settles a row once: from `Usage` when there is one, or else at the reserved amount. A row that is already
/// settled is left alone. Returns the settled cost, if this call settled it.
pub async fn settle(tx: &mut PgConnection, usage_id: i64, usage: Option<(u32, u32, i64)>) -> Result<Option<i64>, sqlx::Error> {
    let (tin, tout, cost) = match usage {
        Some((tin, tout, cost)) => (Some(tin as i32), Some(tout as i32), Some(cost)),
        None => (None, None, None),
    };
    sqlx::query_scalar(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), tokens_in = $2, tokens_out = $3, \
                cost_micros = COALESCE($4, reserved_micros), usage_source = CASE WHEN $4 IS NULL THEN 'reserved' ELSE 'provider' END \
         WHERE id = $1 AND status = 'reserved' RETURNING cost_micros",
    )
    .bind(usage_id)
    .bind(tin)
    .bind(tout)
    .bind(cost)
    .fetch_optional(tx)
    .await
}

/// Settles, at their reserved amounts, every open reservation for messages matching `where_messages` (a
/// subquery over `chat_message` with `$1` bound to `arg`).
pub async fn settle_reserved_for_messages(tx: &mut PgConnection, where_messages: &str, arg: &str) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query(&format!(
        "UPDATE llm_usage SET status = 'settled', settled_at = now(), cost_micros = reserved_micros, usage_source = 'reserved' \
         WHERE status = 'reserved' AND message_id IN (SELECT id FROM chat_message WHERE {where_messages})"
    ))
    .bind(arg)
    .execute(tx)
    .await?
    .rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::llm::CONFIG_JSON;

    #[test]
    #[allow(clippy::type_complexity)]
    fn ac_010_14_each_budget_at_under_and_over_its_limit() {
        let c = ChatConfig::load(CONFIG_JSON, "fake").unwrap();
        let r = 151;
        let cases: [(&str, fn(&mut Spend, i64), i64, Refusal); 4] = [
            ("monthly cap", |s, v| s.month_all = v, c.monthly_cap_micros, Refusal::Paused),
            ("global daily", |s, v| s.day_all = v, c.global_daily_micros(), Refusal::Paused),
            ("chat envelope", |s, v| s.month_chat = v, c.chat_envelope_micros, Refusal::Paused),
            ("user daily", |s, v| s.day_user = v, c.user_daily_micros, Refusal::UserDaily),
        ];
        for (name, set, limit, refusal) in cases {
            for (spent, want) in [(limit - r - 1, None), (limit - r, None), (limit - r + 1, Some(refusal))] {
                let mut s = Spend::default();
                set(&mut s, spent);
                assert_eq!(decide(s, r, &c), want, "{name} at {spent}");
            }
        }
        // When the account's allowance and a global budget are both exceeded, it's paused.
        let s = Spend { day_user: c.user_daily_micros, month_chat: c.chat_envelope_micros, ..Spend::default() };
        assert_eq!(decide(s, r, &c), Some(Refusal::Paused));
    }

    #[test]
    fn ac_006_59_seed_budget_at_under_and_over_each_limit() {
        let c = SeedConfig::load(CONFIG_JSON, "fake").unwrap();
        let r = 700;
        for (name, limit, which) in [("cap", c.model.monthly_cap_micros, 0), ("daily", c.model.global_daily_micros(), 1), ("seed", c.envelope_micros, 2)] {
            for (spent, want) in [(limit - r, false), (limit - r + 1, true)] {
                let mut s = [0i64; 3];
                s[which] = spent;
                assert_eq!(seed_over(s[0], s[1], s[2], r, &c), want, "{name} at {spent}");
            }
        }
    }

    #[test]
    fn ac_006_73_each_budget_pauses() {
        let c = SuggestConfig::load(CONFIG_JSON, "fake").unwrap();
        let r = 500;
        let limits = [c.model.monthly_cap_micros, c.model.global_daily_micros(), c.envelope_micros, c.daily_micros()];
        for (which, limit) in limits.into_iter().enumerate() {
            for (spent, want) in [(limit - r - 1, false), (limit - r, false), (limit - r + 1, true)] {
                let mut v = [0i64; 4];
                v[which] = spent;
                let s = SuggestSpend { month_all: v[0], day_all: v[1], month_suggest: v[2], day_suggest: v[3] };
                assert_eq!(suggest_over(s, r, &c), want, "limit {which} at {spent}");
            }
        }
    }

    #[test]
    fn ac_006_73_suggest_daily_budget_caps_its_share() {
        let c = SuggestConfig::load(CONFIG_JSON, "fake").unwrap();
        // A thirtieth of the $2 envelope, well under the global daily budget, so chat keeps the rest of the day.
        assert_eq!(c.daily_micros(), 2_000_000 / 30);
        assert!(c.daily_micros() < c.model.global_daily_micros() / 5);
        let s = SuggestSpend { month_all: c.daily_micros(), day_all: c.daily_micros(), month_suggest: c.daily_micros(), day_suggest: c.daily_micros() };
        assert!(suggest_over(s, 1, &c), "the suggest day is spent, though the global day isn't");
    }

    #[test]
    fn ac_010_43_unscreened_sends_have_a_daily_cap() {
        let c = ChatConfig::load(CONFIG_JSON, "fake").unwrap();
        let at = |n: i64| decide(Spend { day_user_unscreened: n, ..Spend::default() }, 151, &c);
        assert_eq!(at(SCREEN_REFUSALS_DAILY - 1), None);
        assert_eq!(at(SCREEN_REFUSALS_DAILY), Some(Refusal::UserDaily));
        assert_eq!(at(SCREEN_REFUSALS_DAILY + 1), Some(Refusal::UserDaily));
        // A global budget still wins.
        let s = Spend { day_user_unscreened: SCREEN_REFUSALS_DAILY, month_chat: c.chat_envelope_micros, ..Spend::default() };
        assert_eq!(decide(s, 151, &c), Some(Refusal::Paused));
    }
}
