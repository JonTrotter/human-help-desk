//! Knowledge Base (SPEC-001): list, search and category filter behind a `KbRepository` (Q150).
//! `PgKbRepository` is the real store (CHG-002, Q180). `InMemoryKbRepository` stays for web-free unit tests.

pub mod editor;

use std::{fmt, future::Future, sync::Arc};

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::PathRejection, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPool;

/// The 6 categories in their fixed display order (Q179). Slugs are stable, names are placeholders.
pub const CATEGORIES: [(&str, &str); 6] = [
    ("power-and-caffeine", "Power & Caffeine"),
    ("sleep-and-firmware", "Sleep & Firmware"),
    ("meetings-and-connectivity", "Meetings & Connectivity"),
    ("access-and-badges", "Access & Badges"),
    ("performance-and-motivation", "Performance & Motivation"),
    ("peripherals", "Peripherals"),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Article {
    pub id: u32,
    pub title: String,
    pub category: String,
    pub summary: String,
    pub views: u64,
    pub published: bool,
}

impl Article {
    /// `KB` plus exactly 7 digits (AC-001-2).
    pub fn number(&self) -> String {
        format!("KB{:07}", self.id)
    }
}

/// Parses an article number: `KB` plus exactly 7 ASCII digits, nothing else (AC-001-22, AC-001-31).
/// Anything else is `None` and never reaches a query.
pub fn parse_number(number: &str) -> Option<u32> {
    let digits = number.strip_prefix("KB")?;
    if digits.len() != 7 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// The article a search text names by its whole number (AC-001-82): after trimming, `KB` plus exactly 7 ASCII
/// digits in any letter case. The case is folded to ASCII upper and `parse_number` decides; anything else is `None`.
pub fn number_in_query(q: &str) -> Option<u32> {
    parse_number(&q.trim().to_ascii_uppercase())
}

/// Puts the article found by its number (AC-001-83) first, and drops it from the other matches.
fn number_first(found: Option<Article>, rest: Vec<Article>) -> Vec<Article> {
    match found {
        None => rest,
        Some(article) => {
            let id = article.id;
            std::iter::once(article).chain(rest.into_iter().filter(|a| a.id != id)).collect()
        }
    }
}

/// An article body (Q183): plain-text sections, paragraphs separated by a blank line.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct ArticleBody {
    pub applies_to: String,
    pub symptoms: String,
    pub cause: String,
    pub resolution: String,
    pub note: Option<String>,
}

/// A related article: another published article in the same category.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RelatedArticle {
    pub id: u32,
    pub title: String,
}

/// One published article with everything the article page shows (AC-001-21).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ArticleDetail {
    pub article: Article,
    pub category_name: String,
    pub body: ArticleBody,
    pub helpful_yes: u64,
    pub helpful_no: u64,
    /// UTC, RFC 3339 with seconds, for example `2026-11-30T09:14:00Z`.
    pub updated_at: String,
    /// Up to 3, by views descending (then id).
    pub related: Vec<RelatedArticle>,
}

/// The most related articles an article page lists.
pub const RELATED_LIMIT: usize = 3;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Category {
    pub slug: String,
    pub name: String,
    /// Published articles only.
    pub article_count: u64,
}

/// A normalized article query: `q` is trimmed and non-empty, `category` is a slug. Both are optional.
#[derive(Clone, Debug, Default)]
pub struct ArticleFilter {
    pub q: Option<String>,
    pub category: Option<String>,
}

#[derive(Debug)]
pub struct RepoError(String);

impl fmt::Display for RepoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<sqlx::Error> for RepoError {
    fn from(e: sqlx::Error) -> Self {
        Self(e.to_string())
    }
}

/// Storage seam for the Knowledge Base. Both implementations pass the same contract tests (AC-001-19).
pub trait KbRepository: Send + Sync + 'static {
    /// Published articles matching `filter`, category equal to the slug. Without `q`, ordered by views descending,
    /// then by id. With `q` (AC-001-69, AC-001-70), an article matches by full text (every `match_terms` term of `q`
    /// in its live content, after stemming) or by substring (title or summary contains `q`, ignoring case); full-text
    /// matches come first, best rank first, then substring-only matches, each by views descending, then by id.
    /// A `q` that is a whole article number in any letter case (`number_in_query`) also finds the published article
    /// with that number, in the category if one is given; it comes first, and isn't listed again (AC-001-82,
    /// AC-001-83). The lookup is not a view. `q` is never stored or logged.
    fn articles(&self, filter: &ArticleFilter) -> impl Future<Output = Result<Vec<Article>, RepoError>> + Send;

    /// The categories in display order, each with its count of published articles.
    fn categories(&self) -> impl Future<Output = Result<Vec<Category>, RepoError>> + Send;

    /// Adds 1 to a published article's views in one atomic update, then returns the article with the new
    /// count (AC-001-23). `None` if no published article has this id.
    fn view_article(&self, id: u32) -> impl Future<Output = Result<Option<ArticleDetail>, RepoError>> + Send;

    /// Whether a published article has this id.
    fn is_published(&self, id: u32) -> impl Future<Output = Result<bool, RepoError>> + Send;

    /// Adds 1 to the article's `helpful_yes` or `helpful_no` in one atomic update (AC-001-24).
    /// `false` if no published article has this id.
    fn record_feedback(&self, id: u32, helpful: bool) -> impl Future<Output = Result<bool, RepoError>> + Send;

    /// At most `MATCH_LIMIT` published articles whose live content matches any of `terms`, best match first
    /// (AC-001-60). `terms` comes from `match_terms`, is never empty and is never stored or logged.
    fn matching_articles(&self, terms: &[String]) -> impl Future<Output = Result<Vec<Article>, RepoError>> + Send;
}

/// The most articles `POST /api/kb/matches` returns (AC-001-59).
pub const MATCH_LIMIT: usize = 3;
/// The most search terms a match uses; later terms are dropped (AC-001-60).
pub const MATCH_MAX_TERMS: usize = 12;
/// The shortest term, in Unicode scalars (AC-001-60).
pub const MATCH_MIN_TERM_CHARS: usize = 3;
/// Match bodies over this many bytes get `413` (AC-001-59).
pub const MATCH_MAX_BYTES: usize = 2048;
/// The longest match text, trimmed, in Unicode scalars: the length of a ticket summary (AC-001-59, AC-006-2).
pub const MATCH_MAX_CHARS: usize = 120;

/// The search terms for a match (AC-001-60): lowercased, split on every character that isn't a Unicode letter or
/// digit, 3 or more scalars each, without repeats, at most 12. Only letters and digits survive, so no term can be a
/// tsquery operator, a quote or SQL.
pub fn match_terms(text: &str) -> Vec<String> {
    let mut terms: Vec<String> = Vec::new();
    for term in text.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
        if term.chars().count() >= MATCH_MIN_TERM_CHARS && !terms.iter().any(|t| t == term) {
            terms.push(term.to_owned());
            if terms.len() == MATCH_MAX_TERMS {
                break;
            }
        }
    }
    terms
}

#[cfg(test)]
pub struct InMemoryKbRepository {
    articles: std::sync::Mutex<Vec<Article>>,
    /// `(helpful_yes, helpful_no)` by article id.
    feedback: std::sync::Mutex<std::collections::HashMap<u32, (u64, u64)>>,
    /// How many times `matching_articles` ran, so tests can see that a text with no terms doesn't query.
    pub match_calls: std::sync::atomic::AtomicUsize,
}

/// The in-memory body for an article: the real bodies live in the migration (AC-001-25).
/// Article 1 has a note, so the in-memory contract covers both shapes.
#[cfg(test)]
pub fn test_body(id: u32) -> ArticleBody {
    ArticleBody {
        applies_to: format!("Applies to {id}"),
        symptoms: format!("Symptoms {id}.\n\nSecond paragraph."),
        cause: format!("Cause {id}."),
        resolution: format!("Resolution {id}."),
        note: (id == 1).then(|| "Note 1.".to_owned()),
    }
}

#[cfg(test)]
pub const TEST_UPDATED_AT: &str = "2026-11-30T09:14:00Z";

#[cfg(test)]
impl InMemoryKbRepository {
    pub fn new(articles: Vec<Article>) -> Self {
        Self { articles: std::sync::Mutex::new(articles), feedback: Default::default(), match_calls: Default::default() }
    }

    fn snapshot(&self) -> Vec<Article> {
        self.articles.lock().unwrap().clone()
    }

    pub fn seeded() -> Self {
        Self::new(seed())
    }
}

#[cfg(test)]
impl KbRepository for InMemoryKbRepository {
    /// A stand-in for full-text search (AC-001-19): every term must start a title or summary word, and title hits
    /// rank above summary hits. Stemming, the body sections, stop words and ranking are checked against Postgres.
    async fn articles(&self, filter: &ArticleFilter) -> Result<Vec<Article>, RepoError> {
        let needle = filter.q.as_deref().map(str::to_lowercase);
        let terms = filter.q.as_deref().map(match_terms).unwrap_or_default();
        // `Some(rank)` for a full-text match, `None` for a substring-only match.
        let full_text = |a: &Article| -> Option<usize> {
            if terms.is_empty() {
                return None;
            }
            let (title, summary) = (match_terms(&a.title), match_terms(&a.summary));
            let starts = |words: &[String], t: &str| words.iter().any(|w| w.starts_with(t));
            let mut rank = 0;
            for t in &terms {
                let (in_title, in_summary) = (starts(&title, t), starts(&summary, t));
                if !in_title && !in_summary {
                    return None;
                }
                rank += 2 * usize::from(in_title) + usize::from(in_summary);
            }
            Some(rank)
        };
        let mut found: Vec<(Option<usize>, Article)> = self
            .snapshot()
            .into_iter()
            .filter(|a| a.published)
            .filter(|a| filter.category.as_deref().is_none_or(|slug| a.category == slug))
            .filter_map(|a| match needle.as_deref() {
                None => Some((None, a)),
                Some(n) => {
                    let rank = full_text(&a);
                    let substring = a.title.to_lowercase().contains(n) || a.summary.to_lowercase().contains(n);
                    (rank.is_some() || substring).then_some((rank, a))
                }
            })
            .collect();
        found.sort_by(|(ra, a), (rb, b)| rb.cmp(ra).then(b.views.cmp(&a.views)).then(a.id.cmp(&b.id)));
        // AC-001-82, AC-001-83: the article named by its whole number, published and in the category, comes first.
        let by_number = filter.q.as_deref().and_then(number_in_query).and_then(|id| {
            self.snapshot().into_iter().find(|a| {
                a.id == id && a.published && filter.category.as_deref().is_none_or(|slug| a.category == slug)
            })
        });
        Ok(number_first(by_number, found.into_iter().map(|(_, a)| a).collect()))
    }

    async fn categories(&self) -> Result<Vec<Category>, RepoError> {
        let articles = self.snapshot();
        Ok(CATEGORIES
            .iter()
            .map(|(slug, name)| Category {
                slug: slug.to_string(),
                name: name.to_string(),
                article_count: articles.iter().filter(|a| a.published && a.category == *slug).count() as u64,
            })
            .collect())
    }

    async fn view_article(&self, id: u32) -> Result<Option<ArticleDetail>, RepoError> {
        let article = {
            let mut articles = self.articles.lock().unwrap();
            let Some(a) = articles.iter_mut().find(|a| a.id == id && a.published) else { return Ok(None) };
            a.views += 1;
            a.clone()
        };
        let mut related: Vec<Article> = self
            .snapshot()
            .into_iter()
            .filter(|a| a.published && a.category == article.category && a.id != id)
            .collect();
        related.sort_by(|a, b| b.views.cmp(&a.views).then(a.id.cmp(&b.id)));
        let (helpful_yes, helpful_no) = self.feedback.lock().unwrap().get(&id).copied().unwrap_or_default();
        Ok(Some(ArticleDetail {
            category_name: CATEGORIES.iter().find(|(s, _)| *s == article.category).map_or("", |(_, n)| n).to_owned(),
            body: test_body(id),
            helpful_yes,
            helpful_no,
            updated_at: TEST_UPDATED_AT.to_owned(),
            related: related
                .into_iter()
                .take(RELATED_LIMIT)
                .map(|a| RelatedArticle { id: a.id, title: a.title })
                .collect(),
            article,
        }))
    }

    async fn is_published(&self, id: u32) -> Result<bool, RepoError> {
        Ok(self.snapshot().iter().any(|a| a.id == id && a.published))
    }

    async fn record_feedback(&self, id: u32, helpful: bool) -> Result<bool, RepoError> {
        if !self.is_published(id).await? {
            return Ok(false);
        }
        let mut feedback = self.feedback.lock().unwrap();
        let counts = feedback.entry(id).or_default();
        if helpful {
            counts.0 += 1;
        } else {
            counts.1 += 1;
        }
        Ok(true)
    }

    /// A stand-in for full-text search: a term matches if a title or summary word starts with it. Titles weigh
    /// more than summaries. Ranking and stemming are checked against Postgres.
    async fn matching_articles(&self, terms: &[String]) -> Result<Vec<Article>, RepoError> {
        self.match_calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let hits = |text: &str| {
            let words: Vec<String> = match_terms(text);
            terms.iter().filter(|t| words.iter().any(|w| w.starts_with(t.as_str()))).count()
        };
        let mut found: Vec<(usize, Article)> = self
            .snapshot()
            .into_iter()
            .filter(|a| a.published)
            .map(|a| (hits(&a.title) * 2 + hits(&a.summary), a))
            .filter(|(score, _)| *score > 0)
            .collect();
        found.sort_by(|(sa, a), (sb, b)| sb.cmp(sa).then(b.views.cmp(&a.views)).then(a.id.cmp(&b.id)));
        Ok(found.into_iter().take(MATCH_LIMIT).map(|(_, a)| a).collect())
    }
}

/// The Knowledge Base in Postgres (Q150). Queries are bound parameters; user input never enters SQL text.
#[derive(Clone)]
pub struct PgKbRepository {
    pool: PgPool,
}

impl PgKbRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

/// Escapes `\`, `%` and `_` so `q` matches literally inside an `ILIKE … ESCAPE '\'` pattern.
fn like_contains(q: &str) -> String {
    let mut pattern = String::with_capacity(q.len() + 2);
    pattern.push('%');
    for c in q.chars() {
        if matches!(c, '\\' | '%' | '_') {
            pattern.push('\\');
        }
        pattern.push(c);
    }
    pattern.push('%');
    pattern
}

type ArticleRow = (i32, String, String, String, i64, bool);

fn article_from_row((id, title, category, summary, views, published): ArticleRow) -> Result<Article, RepoError> {
    Ok(Article {
        id: u32::try_from(id).map_err(|_| RepoError(format!("article id {id} is out of range")))?,
        title,
        category,
        summary,
        views: u64::try_from(views).map_err(|_| RepoError(format!("article {id} has negative views")))?,
        published,
    })
}

/// The KB list without full-text terms (AC-001-1): `$1` category, `$2` the `like_contains` pattern of `q`, or `NULL`.
const LIST_SQL: &str = r"SELECT a.id, a.title, a.category, a.summary, a.views, a.published
    FROM kb_article a
    WHERE a.published
      AND ($1::text IS NULL OR a.category = $1)
      AND ($2::text IS NULL OR a.title ILIKE $2 ESCAPE '\' OR a.summary ILIKE $2 ESCAPE '\')
    ORDER BY a.views DESC, a.id";

/// The KB list with full-text terms (AC-001-69, AC-001-70): as `LIST_SQL`, plus `$3` the joined `match_terms`.
/// It reads the stored `search_doc` (AC-001-76, AC-001-77) and never builds a document. The full-text test is a
/// plain arm of one `OR` with the two `ILIKE` tests, so the `search_doc` and trigram indexes can serve it as a
/// `BitmapOr` (AC-001-78). It runs only when `q` gives terms, so `$2` is always bound. In the sort key, `coalesce`
/// keeps a stop-words-only query's `NULL` sorting as `false`.
const SEARCH_SQL: &str = r"WITH parsed AS (SELECT websearch_to_tsquery('english', $3::text) AS query),
         q AS (SELECT CASE WHEN numnode(query) > 0 THEN query END AS query FROM parsed)
    SELECT a.id, a.title, a.category, a.summary, a.views, a.published
    FROM kb_article a
    CROSS JOIN q
    CROSS JOIN LATERAL (SELECT coalesce(a.search_doc @@ q.query, false) AS full_text) m
    WHERE a.published
      AND ($1::text IS NULL OR a.category = $1)
      AND (a.search_doc @@ q.query OR a.title ILIKE $2 ESCAPE '\' OR a.summary ILIKE $2 ESCAPE '\')
    ORDER BY m.full_text DESC,
             CASE WHEN m.full_text THEN ts_rank(a.search_doc, q.query) ELSE 0 END DESC,
             a.views DESC,
             a.id";

/// The article named by its whole number (AC-001-82): `$1` the id from `parse_number`, `$2` category, or `NULL`.
/// It reads one row by primary key (AC-001-78) and never counts a view.
const NUMBER_SQL: &str = r"SELECT a.id, a.title, a.category, a.summary, a.views, a.published
    FROM kb_article a
    WHERE a.id = $1 AND a.published AND ($2::text IS NULL OR a.category = $2)";

/// The match lookup (AC-001-60, AC-001-77): `$1` the `match_terms` joined by " or ", `$2` the limit. It reads the
/// stored `match_doc` (AC-001-76), served by `kb_article_match_doc` (AC-001-78).
const MATCH_SQL: &str = r"WITH q AS (SELECT websearch_to_tsquery('english', $1) AS query)
    SELECT a.id, a.title, a.category, a.summary, a.views, a.published
    FROM kb_article a
    CROSS JOIN q
    WHERE a.published AND a.match_doc @@ q.query
    ORDER BY ts_rank(a.match_doc, q.query) DESC, a.views DESC, a.id
    LIMIT $2";

impl KbRepository for PgKbRepository {
    /// One query over the live content of published articles (AC-001-46, AC-001-69, AC-001-70). Full text uses
    /// `match_terms`' letters-and-digits terms, joined by spaces so `websearch_to_tsquery` ANDs them, as one bound
    /// parameter; it never raises a syntax error. A query with no lexemes (only stop words) is `NULL`, so only the
    /// substring rule applies. Substring uses `like_contains`' escaped pattern, bound too. With no terms at all (no
    /// `q`, or a `q` with no term of 3 or more letters or digits) it runs `LIST_SQL`, which builds no full-text
    /// document and orders as `SEARCH_SQL` does when nothing matches by full text (AC-001-1). A whole-number `q` also
    /// runs `NUMBER_SQL` with the parsed id bound, and that article leads (AC-001-82, AC-001-83).
    async fn articles(&self, filter: &ArticleFilter) -> Result<Vec<Article>, RepoError> {
        let by_number = match filter.q.as_deref().and_then(number_in_query) {
            None => None,
            Some(id) => {
                let row: Option<ArticleRow> = sqlx::query_as(NUMBER_SQL)
                    .bind(i32::try_from(id).map_err(|_| RepoError(format!("article id {id} is out of range")))?)
                    .bind(filter.category.as_deref())
                    .fetch_optional(&self.pool)
                    .await?;
                row.map(article_from_row).transpose()?
            }
        };
        let terms = filter.q.as_deref().map(match_terms).filter(|t| !t.is_empty()).map(|t| t.join(" "));
        let query = match &terms {
            None => sqlx::query_as(LIST_SQL),
            Some(_) => sqlx::query_as(SEARCH_SQL),
        };
        let mut query = query.bind(filter.category.as_deref()).bind(filter.q.as_deref().map(like_contains));
        if let Some(terms) = terms {
            query = query.bind(terms);
        }
        let rows: Vec<ArticleRow> = query.fetch_all(&self.pool).await?;
        let rest = rows.into_iter().map(article_from_row).collect::<Result<Vec<_>, _>>()?;
        Ok(number_first(by_number, rest))
    }

    async fn categories(&self) -> Result<Vec<Category>, RepoError> {
        let rows: Vec<(String, String, i64)> = sqlx::query_as(
            r"SELECT c.slug, c.name, count(a.id)
              FROM kb_category c
              LEFT JOIN kb_article a ON a.category = c.slug AND a.published
              GROUP BY c.slug, c.name, c.sort_order
              ORDER BY c.sort_order",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|(slug, name, count)| Category { slug, name, article_count: count.max(0) as u64 })
            .collect())
    }

    async fn view_article(&self, id: u32) -> Result<Option<ArticleDetail>, RepoError> {
        // One statement: the views bump is atomic, and the row it returns already has the new count.
        let row: Option<DetailRow> = sqlx::query_as(
            r#"WITH bumped AS (
                   UPDATE kb_article SET views = views + 1
                   WHERE id = $1 AND published
                   RETURNING id, title, category, summary, views, published, applies_to, symptoms, cause,
                             resolution, note, helpful_yes, helpful_no, updated_at
               )
               SELECT b.id, b.title, b.category, b.summary, b.views, b.published, c.name,
                      b.applies_to, b.symptoms, b.cause, b.resolution, b.note, b.helpful_yes, b.helpful_no,
                      to_char(b.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
               FROM bumped b JOIN kb_category c ON c.slug = b.category"#,
        )
        .bind(id_param(id)?)
        .fetch_optional(&self.pool)
        .await?;
        let Some((id, title, category, summary, views, published, category_name, applies_to, symptoms, cause, resolution, note, yes, no, updated_at)) = row
        else {
            return Ok(None);
        };
        let article = article_from_row((id, title, category, summary, views, published))?;
        let related: Vec<(i32, String)> = sqlx::query_as(
            r"SELECT id, title FROM kb_article
              WHERE published AND category = $1 AND id <> $2
              ORDER BY views DESC, id
              LIMIT $3",
        )
        .bind(&article.category)
        .bind(id)
        .bind(RELATED_LIMIT as i64)
        .fetch_all(&self.pool)
        .await?;
        Ok(Some(ArticleDetail {
            category_name,
            body: ArticleBody { applies_to, symptoms, cause, resolution, note },
            helpful_yes: count(yes),
            helpful_no: count(no),
            updated_at,
            related: related
                .into_iter()
                .map(|(id, title)| Ok(RelatedArticle { id: u32::try_from(id).map_err(|_| RepoError(format!("article id {id} is out of range")))?, title }))
                .collect::<Result<_, RepoError>>()?,
            article,
        }))
    }

    async fn is_published(&self, id: u32) -> Result<bool, RepoError> {
        let found: Option<i32> = sqlx::query_scalar("SELECT id FROM kb_article WHERE id = $1 AND published")
            .bind(id_param(id)?)
            .fetch_optional(&self.pool)
            .await?;
        Ok(found.is_some())
    }

    /// One full-text query over the live content of published articles (AC-001-46, AC-001-60, AC-001-77). The terms
    /// are one bound parameter, parsed by `websearch_to_tsquery`, which never raises a syntax error.
    async fn matching_articles(&self, terms: &[String]) -> Result<Vec<Article>, RepoError> {
        let rows: Vec<ArticleRow> = sqlx::query_as(MATCH_SQL)
        .bind(terms.join(" or "))
        .bind(MATCH_LIMIT as i64)
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(article_from_row).collect()
    }

    async fn record_feedback(&self, id: u32, helpful: bool) -> Result<bool, RepoError> {
        let done = sqlx::query(
            r"UPDATE kb_article
              SET helpful_yes = helpful_yes + CASE WHEN $2 THEN 1 ELSE 0 END,
                  helpful_no  = helpful_no  + CASE WHEN $2 THEN 0 ELSE 1 END
              WHERE id = $1 AND published",
        )
        .bind(id_param(id)?)
        .bind(helpful)
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }
}

type DetailRow = (
    i32, String, String, String, i64, bool, String,
    String, String, String, String, Option<String>, i64, i64, String,
);

/// Article ids are 1 to 9,999,999, so they always fit the `integer` column.
fn id_param(id: u32) -> Result<i32, RepoError> {
    i32::try_from(id).map_err(|_| RepoError(format!("article id {id} is out of range")))
}

fn count(n: i64) -> u64 {
    n.max(0) as u64
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArticleDto {
    number: String,
    title: String,
    category: String,
    summary: String,
    views: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDto {
    slug: String,
    name: String,
    article_count: u64,
}

#[derive(Deserialize, Default)]
pub struct ListParams {
    q: Option<String>,
    category: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRefDto {
    slug: String,
    name: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HelpfulDto {
    yes: u64,
    no: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RelatedDto {
    number: String,
    title: String,
}

/// `GET /api/kb/articles/:number` (AC-001-21).
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArticleDetailDto {
    number: String,
    title: String,
    category: CategoryRefDto,
    summary: String,
    applies_to: String,
    symptoms: String,
    cause: String,
    resolution: String,
    note: Option<String>,
    views: u64,
    helpful: HelpfulDto,
    updated_at: String,
    related: Vec<RelatedDto>,
}

impl From<ArticleDetail> for ArticleDetailDto {
    fn from(d: ArticleDetail) -> Self {
        Self {
            number: d.article.number(),
            title: d.article.title,
            category: CategoryRefDto { slug: d.article.category, name: d.category_name },
            summary: d.article.summary,
            applies_to: d.body.applies_to,
            symptoms: d.body.symptoms,
            cause: d.body.cause,
            resolution: d.body.resolution,
            note: d.body.note,
            views: d.article.views,
            helpful: HelpfulDto { yes: d.helpful_yes, no: d.helpful_no },
            updated_at: d.updated_at,
            related: d
                .related
                .into_iter()
                .map(|r| RelatedDto { number: format!("KB{:07}", r.id), title: r.title })
                .collect(),
        }
    }
}

/// The only accepted feedback body: exactly `{ "helpful": true }` or `{ "helpful": false }` (AC-001-24).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FeedbackBody {
    helpful: bool,
}

/// Feedback bodies over this many bytes are rejected with `413` (AC-001-31).
pub const FEEDBACK_MAX_BYTES: usize = 1024;

#[derive(Serialize)]
struct ApiError {
    error: String,
}

fn bad_request(message: String) -> Response {
    (StatusCode::BAD_REQUEST, Json(ApiError { error: message })).into_response()
}

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(ApiError { error: message.to_owned() })).into_response()
}

/// One message for a malformed number and a missing article, so the two are indistinguishable (AC-001-22).
fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "No published article has that number. Article numbers are KB plus 7 digits.")
}

fn unavailable(e: RepoError) -> Response {
    tracing::error!(error = %e, "knowledge base query failed");
    let error = "The Knowledge Base isn't available right now. Try again in a minute.".to_owned();
    (StatusCode::INTERNAL_SERVER_ERROR, Json(ApiError { error })).into_response()
}

/// The longest `q`, in characters after trimming, that the article list accepts (AC-001-38).
const MAX_QUERY_CHARS: usize = 100;

async fn list_articles<R: KbRepository>(State(repo): State<Arc<R>>, Query(params): Query<ListParams>) -> Response {
    let category = params.category.as_deref().map(str::trim).filter(|c| !c.is_empty());
    if let Some(slug) = category {
        if !CATEGORIES.iter().any(|(s, _)| *s == slug) {
            return bad_request(format!("Unknown category \"{slug}\". Use one of the 6 category slugs."));
        }
    }
    let q = params.q.as_deref().map(str::trim).filter(|q| !q.is_empty());
    // Search text is capped like the web search fields (AC-001-38). The error never echoes `q`.
    if q.is_some_and(|q| q.chars().count() > MAX_QUERY_CHARS) {
        return bad_request(format!("Search text can be at most {MAX_QUERY_CHARS} characters. Shorten it and try again."));
    }
    let filter = ArticleFilter {
        q: q.map(str::to_owned),
        category: category.map(str::to_owned),
    };
    match repo.articles(&filter).await {
        Ok(articles) => Json(
            articles
                .into_iter()
                .map(|a| ArticleDto {
                    number: a.number(),
                    title: a.title,
                    category: a.category,
                    summary: a.summary,
                    views: a.views,
                })
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(e) => unavailable(e),
    }
}

async fn list_categories<R: KbRepository>(State(repo): State<Arc<R>>) -> Response {
    match repo.categories().await {
        Ok(categories) => Json(
            categories
                .into_iter()
                .map(|c| CategoryDto { slug: c.slug, name: c.name, article_count: c.article_count })
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(e) => unavailable(e),
    }
}

/// The article id from the path. A segment that isn't valid percent-encoded UTF-8 is a `404` with the JSON
/// error body, like any other bad number, not the framework's plain-text `400` (AC-001-35).
fn article_id(path: Result<Path<String>, PathRejection>) -> Option<u32> {
    path.ok().and_then(|Path(number)| parse_number(&number))
}

/// Article responses must not be cached, or a cache would swallow views (AC-001-33).
fn no_store(mut res: Response) -> Response {
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// `GET /api/kb/articles/:number`. Only `GET` adds a view (AC-001-23, AC-001-33).
async fn get_article<R: KbRepository>(State(repo): State<Arc<R>>, path: Result<Path<String>, PathRejection>) -> Response {
    let Some(id) = article_id(path) else { return no_store(not_found()) };
    no_store(match repo.view_article(id).await {
        Ok(Some(detail)) => Json(ArticleDetailDto::from(detail)).into_response(),
        Ok(None) => not_found(),
        Err(e) => unavailable(e),
    })
}

/// `HEAD /api/kb/articles/:number`: the status and content type a `GET` would have, without adding a view (AC-001-33).
async fn head_article<R: KbRepository>(State(repo): State<Arc<R>>, path: Result<Path<String>, PathRejection>) -> Response {
    let Some(id) = article_id(path) else { return no_store(not_found()) };
    no_store(match repo.is_published(id).await {
        Ok(true) => (StatusCode::OK, [(header::CONTENT_TYPE, "application/json")]).into_response(),
        Ok(false) => not_found(),
        Err(e) => unavailable(e),
    })
}

/// True if `Content-Type` is `application/json`, with any parameters such as `charset` (AC-001-32).
fn is_json(headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()) else { return false };
    let essence = value.split(';').next().unwrap_or_default().trim();
    essence.eq_ignore_ascii_case("application/json")
}

/// `POST /api/kb/articles/:number/feedback` (AC-001-24, AC-001-31, AC-001-32). The order of checks is: number and
/// existence (`404`), then content type (`415`), then size (`413`), then shape (`400`). Requiring
/// `application/json` forces a CORS preflight, so another site can't make visitors' browsers vote.
/// The server doesn't deduplicate (Q182).
async fn post_feedback<R: KbRepository>(
    State(repo): State<Arc<R>>,
    path: Result<Path<String>, PathRejection>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let Some(id) = article_id(path) else { return not_found() };
    match repo.is_published(id).await {
        Ok(true) => {}
        Ok(false) => return not_found(),
        Err(e) => return unavailable(e),
    }
    if !is_json(&headers) {
        return error(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send feedback as JSON, with Content-Type: application/json.");
    }
    let Ok(bytes) = to_bytes(body, FEEDBACK_MAX_BYTES).await else {
        return error(StatusCode::PAYLOAD_TOO_LARGE, "Feedback is too large. Send { \"helpful\": true } or { \"helpful\": false }.");
    };
    let Ok(FeedbackBody { helpful }) = serde_json::from_slice::<FeedbackBody>(&bytes) else {
        return error(StatusCode::BAD_REQUEST, "Send { \"helpful\": true } or { \"helpful\": false }, and nothing else.");
    };
    match repo.record_feedback(id, helpful).await {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => not_found(),
        Err(e) => unavailable(e),
    }
}

/// The text of the only accepted match body: a JSON object with exactly one field, `text`, a string (AC-001-59).
/// An array such as `["…"]` is refused, though serde would read it as the struct's fields in order.
fn match_text(bytes: &[u8]) -> Option<String> {
    let mut body = serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(bytes).ok()?;
    match (body.len(), body.remove("text")) {
        (1, Some(serde_json::Value::String(text))) => Some(text),
        _ => None,
    }
}

#[derive(Serialize)]
struct MatchesDto {
    articles: Vec<ArticleDto>,
}

const MATCH_SHAPE: &str = "Send { \"text\": \"…\" } with 1 to 120 characters of text, and nothing else.";

/// `POST /api/kb/matches` (AC-001-59, AC-001-60): published articles that match a draft ticket summary. It reads
/// no session. Checks run in order: content type (`415`), size (`413`; any other read error is `400`), shape (`400`),
/// length (`400`). The text is
/// an unsubmitted draft: it's never stored, and no log line, span or error message includes it. It travels in the
/// body, so the request span's URI never holds it.
async fn match_articles<R: KbRepository>(State(repo): State<Arc<R>>, headers: HeaderMap, body: Body) -> Response {
    no_store(match_response(&*repo, &headers, body).await)
}

async fn match_response<R: KbRepository>(repo: &R, headers: &HeaderMap, body: Body) -> Response {
    if !is_json(headers) {
        return error(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send the text as JSON, with Content-Type: application/json.");
    }
    let bytes = match to_bytes(body, MATCH_MAX_BYTES).await {
        Ok(bytes) => bytes,
        Err(e) if is_length_limit(&e) => {
            return error(StatusCode::PAYLOAD_TOO_LARGE, "That's too much text to match. Send at most 120 characters.");
        }
        // Any other read failure (a reset or malformed stream) isn't about size (issue #109).
        Err(_) => return error(StatusCode::BAD_REQUEST, "The request body couldn't be read. Send it again."),
    };
    let Some(text) = match_text(&bytes) else {
        return error(StatusCode::BAD_REQUEST, MATCH_SHAPE);
    };
    let text = text.trim();
    if text.is_empty() || text.chars().count() > MATCH_MAX_CHARS {
        return error(StatusCode::BAD_REQUEST, MATCH_SHAPE);
    }
    let terms = match_terms(text);
    let articles = if terms.is_empty() {
        Vec::new()
    } else {
        match repo.matching_articles(&terms).await {
            Ok(articles) => articles,
            Err(e) => return unavailable(e),
        }
    };
    let articles = articles
        .into_iter()
        .map(|a| ArticleDto { number: a.number(), title: a.title, category: a.category, summary: a.summary, views: a.views })
        .collect();
    Json(MatchesDto { articles }).into_response()
}

/// Whether a body read failed because the body went over `to_bytes`' limit, not for another reason (issue #109).
fn is_length_limit(e: &axum::Error) -> bool {
    let mut source: Option<&(dyn std::error::Error + 'static)> = Some(e);
    while let Some(err) = source {
        if err.is::<http_body_util::LengthLimitError>() {
            return true;
        }
        source = err.source();
    }
    false
}

/// The `/api/kb` routes, already bound to a repository.
pub fn router<R: KbRepository>(repo: Arc<R>) -> Router {
    Router::new()
        .route("/api/kb/articles", get(list_articles::<R>))
        .route("/api/kb/articles/{number}", get(get_article::<R>).head(head_article::<R>))
        .route("/api/kb/articles/{number}/feedback", post(post_feedback::<R>))
        .route("/api/kb/categories", get(list_categories::<R>))
        .route("/api/kb/matches", post(match_articles::<R>))
        .with_state(repo)
}

#[cfg(test)]
fn art(id: u32, category: &str, views: u64, title: &str, summary: &str) -> Article {
    Article { id, title: title.into(), category: category.into(), summary: summary.into(), views, published: true }
}

/// Seed articles (AC-001-6). The first migration inserts exactly these rows (AC-001-18), and a test keeps
/// them identical. Test-only since CHG-002: production reads the seed from Postgres.
/// PG-13, deadpan, placeholder copy until the content workstream (Q147).
#[cfg(test)]
pub fn seed() -> Vec<Article> {
    vec![
        art(1, "power-and-caffeine", 12408, "Human will not boot before coffee",
            "Symptoms: no response to greetings before 09:30. Resolution: apply one (1) coffee and wait 7 minutes."),
        art(2, "power-and-caffeine", 6120, "Human runs on 3% battery after lunch",
            "Expected behavior between 14:00 and 15:30. Schedule nothing important. Snacks are a supported workaround."),
        art(3, "sleep-and-firmware", 9877, "Human stuck in \"one more episode\" loop",
            "The human reports it will sleep soon. It will not. Resolution: none known. Document the uptime and move on."),
        art(4, "sleep-and-firmware", 4310, "Human refuses scheduled firmware update (vacation)",
            "The human has postponed leave 4 times. Escalate to Manager's Manager, who will also postpone it."),
        art(5, "meetings-and-connectivity", 11032, "Human is on mute and does not know it",
            "Symptoms: lips moving, no audio. Resolution: send one polite message in chat. Do not send a second."),
        art(6, "meetings-and-connectivity", 7455, "Human scheduled a meeting about the previous meeting",
            "Known issue. The follow-up meeting will also schedule a follow-up. Decline gracefully or accept your fate."),
        art(7, "meetings-and-connectivity", 3021, "\"Quick call\" exceeded estimated duration by 52 minutes",
            "Quick calls are estimates, not commitments. Block 60 minutes for any call described as quick."),
        art(8, "access-and-badges", 5588, "Human locked out after third password rotation",
            "The human chose the same password with a different number at the end. Reset access and say nothing."),
        art(9, "access-and-badges", 2240, "Badge works on every door except the one the human needs",
            "Cause: the door. Resolution: wait for a colleague and walk in behind them, per the unofficial policy."),
        art(10, "performance-and-motivation", 8734, "Human reports being \"heads down\" with no visible output",
            "Heads down is a valid state. Check back after the deadline. Output usually appears 20 minutes before it."),
        art(11, "performance-and-motivation", 3902, "Human motivation drops sharply on Mondays",
            "Weekly cycle, by design. No action needed. Avoid filing tickets about it before 11:00."),
        art(12, "peripherals", 4876, "Human cannot find the HDMI adapter they had yesterday",
            "The adapter is in another meeting room. It is always in another meeting room."),
        art(13, "peripherals", 1987, "Human attached 3 monitors and is still behind on email",
            "More screens do not increase throughput. They increase the number of places the email is not read."),
        art(14, "power-and-caffeine", 2655, "Office coffee machine down; human productivity at 0%",
            "Raise a P1. Provide a temporary beverage. Do not mention the tea."),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    fn seeded_app() -> Router {
        router(Arc::new(InMemoryKbRepository::seeded()))
    }

    async fn get_json(app: Router, uri: &str) -> (u16, Value) {
        let res = app.oneshot(Request::get(uri).body(Body::empty()).unwrap()).await.unwrap();
        let status = res.status().as_u16();
        let body = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&body).unwrap())
    }

    fn numbers(v: &Value) -> Vec<String> {
        v.as_array().unwrap().iter().map(|a| a["number"].as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn ac_001_82_only_a_whole_number_matches() {
        for q in ["KB0000001", "kb0000001", "Kb0000001", "kB0000001", " kb0000001 ", "\tKB0000001\n"] {
            assert_eq!(number_in_query(q), Some(1), "{q:?}");
        }
        assert_eq!(number_in_query("KB1234567"), Some(1_234_567));
        for q in [
            "KB000000", "KB00000012", "KB 0000001", "KB-0000001", "#KB0000001", "KB0000001 coffee", "coffee KB0000001",
            "KB\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF11}", "\u{212A}B0000001", "0000001", "1", "KB", "",
            "INC0048213", "KB+000001", "KB000000\u{0661}", "KB0000001;",
        ] {
            assert_eq!(number_in_query(q), None, "{q:?}");
        }
    }

    #[tokio::test]
    async fn ac_001_1_lists_published_articles_by_views_desc() {
        let mut draft = art(99, "peripherals", 999_999, "Draft", "Not published");
        draft.published = false;
        let repo = InMemoryKbRepository::new(vec![
            art(1, "peripherals", 10, "Low", "s"),
            art(2, "peripherals", 30, "High", "s"),
            art(3, "peripherals", 20, "Mid", "s"),
            draft,
        ]);
        let (status, body) = get_json(router(Arc::new(repo)), "/api/kb/articles").await;
        assert_eq!(status, 200);
        assert_eq!(numbers(&body), ["KB0000002", "KB0000003", "KB0000001"]);
        let first = body[0].as_object().unwrap();
        let mut keys: Vec<&str> = first.keys().map(String::as_str).collect();
        keys.sort();
        assert_eq!(keys, ["category", "number", "summary", "title", "views"]);
    }

    #[tokio::test]
    async fn ac_001_1_seed_is_ordered_by_views_desc() {
        let (_, body) = get_json(seeded_app(), "/api/kb/articles").await;
        let views: Vec<u64> = body.as_array().unwrap().iter().map(|a| a["views"].as_u64().unwrap()).collect();
        assert!(views.windows(2).all(|w| w[0] >= w[1]));
    }

    #[tokio::test]
    async fn ac_001_2_numbers_are_kb_plus_7_digits() {
        let (_, body) = get_json(seeded_app(), "/api/kb/articles").await;
        for n in numbers(&body) {
            assert_eq!(n.len(), 9, "{n}");
            assert!(n.starts_with("KB") && n[2..].chars().all(|c| c.is_ascii_digit()), "{n}");
        }
        assert_eq!(art(1234567, "peripherals", 0, "t", "s").number(), "KB1234567");
    }

    #[tokio::test]
    async fn ac_001_3_q_matches_title_or_summary_case_and_whitespace_insensitive() {
        // "mute" is only in the title of KB0000005; "meeting room" is only in the summary of KB0000012.
        let (status, body) = get_json(seeded_app(), "/api/kb/articles?q=%20%20MUTE%20").await;
        assert_eq!(status, 200);
        assert_eq!(numbers(&body), ["KB0000005"]);
        let (_, body) = get_json(seeded_app(), "/api/kb/articles?q=meeting%20room").await;
        assert_eq!(numbers(&body), ["KB0000012"]);
        let (_, body) = get_json(seeded_app(), "/api/kb/articles?q=zzzz-nothing").await;
        assert!(body.as_array().unwrap().is_empty());
    }

    #[tokio::test]
    async fn ac_001_38_q_over_100_characters_is_400_with_error_body() {
        let at_cap = "é".repeat(100);
        let (status, _) = get_json(seeded_app(), &format!("/api/kb/articles?q=%20{}%20", "%C3%A9".repeat(100))).await;
        assert_eq!(status, 200, "100 characters (200 bytes) after trimming is allowed: {at_cap}");
        let (status, body) = get_json(seeded_app(), &format!("/api/kb/articles?q={}", "a".repeat(101))).await;
        assert_eq!(status, 400);
        let obj = body.as_object().unwrap();
        assert_eq!(obj.len(), 1);
        let error = obj["error"].as_str().unwrap();
        assert!(error.contains("100 characters"), "{error}");
        assert!(!error.contains("aaaa"), "the error must not echo q: {error}");
    }

    #[tokio::test]
    async fn ac_001_4_category_filters_articles() {
        let (status, body) = get_json(seeded_app(), "/api/kb/articles?category=peripherals").await;
        assert_eq!(status, 200);
        let arr = body.as_array().unwrap();
        assert!(!arr.is_empty());
        assert!(arr.iter().all(|a| a["category"] == "peripherals"));
    }

    #[tokio::test]
    async fn ac_001_5_unknown_category_is_400_with_error_body() {
        let (status, body) = get_json(seeded_app(), "/api/kb/articles?category=printers").await;
        assert_eq!(status, 400);
        let obj = body.as_object().unwrap();
        assert_eq!(obj.len(), 1);
        assert!(obj["error"].as_str().unwrap().contains("printers"));
    }

    #[test]
    fn ac_001_6_seed_has_12_plus_articles_covering_all_categories_and_coffee_first() {
        let seed = seed();
        assert!(seed.len() >= 12);
        for (slug, _) in CATEGORIES {
            assert!(seed.iter().any(|a| a.category == slug), "{slug} has no articles");
        }
        let first = seed.iter().find(|a| a.number() == "KB0000001").unwrap();
        assert!(first.title.to_lowercase().contains("coffee"));
        for a in &seed {
            assert!(!a.title.contains('!') && !a.summary.contains('!'), "no exclamation marks: {}", a.title);
            assert!(!a.summary.contains("..."), "use the ellipsis character: {}", a.title);
        }
    }

    #[tokio::test]
    async fn ac_001_7_categories_in_fixed_order_with_counts() {
        let (status, body) = get_json(seeded_app(), "/api/kb/categories").await;
        assert_eq!(status, 200);
        let arr = body.as_array().unwrap();
        let slugs: Vec<&str> = arr.iter().map(|c| c["slug"].as_str().unwrap()).collect();
        assert_eq!(slugs, CATEGORIES.map(|(s, _)| s));
        assert_eq!(arr[0]["name"], "Power & Caffeine");
        let seed = seed();
        for c in arr {
            let expected = seed.iter().filter(|a| a.category == c["slug"]).count();
            assert_eq!(c["articleCount"].as_u64().unwrap() as usize, expected);
        }
        let total: u64 = arr.iter().map(|c| c["articleCount"].as_u64().unwrap()).sum();
        assert_eq!(total as usize, seed.len());
    }

    /// The repository contract (AC-001-19): one set of checks, run against both repositories over the same
    /// fixture. The fixture is the seed plus one unpublished draft with the most views and SQL wildcards.
    mod contract {
        use super::*;

        pub fn fixture() -> Vec<Article> {
            let mut draft = art(15, "peripherals", 999_999, "Draft: coffee 50% off_sale", "Unpublished. Mentions the door.");
            draft.published = false;
            let mut all = seed();
            all.push(draft);
            all
        }

        fn ids(articles: &[Article]) -> Vec<u32> {
            articles.iter().map(|a| a.id).collect()
        }

        fn filter(q: Option<&str>, category: Option<&str>) -> ArticleFilter {
            ArticleFilter { q: q.map(str::to_owned), category: category.map(str::to_owned) }
        }

        pub async fn published_only<R: KbRepository>(repo: Arc<R>) {
            let all = repo.articles(&ArticleFilter::default()).await.unwrap();
            assert!(all.iter().all(|a| a.published));
            assert!(!ids(&all).contains(&15), "the unpublished draft must not be listed");
            let mut expected = seed();
            expected.sort_by_key(|a| std::cmp::Reverse(a.views));
            assert_eq!(all, expected, "every published article, with every field intact");
        }

        pub async fn views_descending<R: KbRepository>(repo: Arc<R>) {
            let all = repo.articles(&ArticleFilter::default()).await.unwrap();
            assert!(all.windows(2).all(|w| w[0].views >= w[1].views));
            assert_eq!(all[0].id, 1, "KB0000001 has the most views in the seed");
        }

        pub async fn search<R: KbRepository>(repo: Arc<R>) {
            let q = |s: &'static str| {
                let repo = repo.clone();
                async move { ids(&repo.articles(&filter(Some(s), None)).await.unwrap()) }
            };
            assert_eq!(q("mute").await, [5], "title match");
            assert_eq!(q("MuTe").await, [5], "case-insensitive");
            assert_eq!(q("meeting room").await, [12], "summary match");
            assert_eq!(q("coffee").await, [1, 14], "views order, draft excluded");
            assert_eq!(q("3%").await, [2], "% matches literally");
            assert_eq!(q("%").await, [2, 14], "% matches literally (\"3%\", \"0%\"), not as a wildcard");
            assert!(q("_").await.is_empty(), "_ is not a wildcard");
            assert!(q("\\").await.is_empty(), "backslash is not an escape");
            assert!(q("'; DROP TABLE kb_article; --").await.is_empty());
            assert!(q("zzzz-nothing").await.is_empty());
            // AC-001-69: words in any order, found by full text (Postgres) or its prefix stand-in (in memory).
            let mut both = q("coffee human").await;
            both.sort();
            assert_eq!(both, [1, 14], "every word, any order (the order of two title hits is Postgres's rank)");
            assert_eq!(q("COFFEE office").await, [14], "every word must match");
            assert_eq!(q("coffee").await, [1, 14], "draft excluded from full text too");
            assert_eq!(by_category(&repo, "door badge", "access-and-badges").await, [9], "full text and category combine");
            assert!(by_category(&repo, "door badge", "peripherals").await.is_empty());
            assert_eq!(repo.articles(&ArticleFilter::default()).await.unwrap().len(), 14, "still there");
            // AC-001-82, AC-001-83: a whole number finds its article first, in any letter case, once.
            for number in ["KB0000001", "kb0000001"] {
                let found = repo.articles(&filter(Some(number), None)).await.unwrap();
                assert_eq!(ids(&found).first(), Some(&1), "{number}");
                assert_eq!(ids(&found).iter().filter(|id| **id == 1).count(), 1, "{number} listed once");
            }
            assert_eq!(by_category(&repo, "KB0000001", "power-and-caffeine").await.first(), Some(&1), "own category");
            assert!(!by_category(&repo, "KB0000001", "peripherals").await.contains(&1), "another category");
            assert!(!q("KB0000015").await.contains(&15), "an unpublished number adds nothing");
        }

        async fn by_category<R: KbRepository>(repo: &Arc<R>, q: &str, category: &str) -> Vec<u32> {
            ids(&repo.articles(&filter(Some(q), Some(category))).await.unwrap())
        }

        pub async fn category_filter<R: KbRepository>(repo: Arc<R>) {
            let by = |q: Option<&'static str>, c: &'static str| {
                let repo = repo.clone();
                async move { ids(&repo.articles(&filter(q, Some(c))).await.unwrap()) }
            };
            assert_eq!(by(None, "peripherals").await, [12, 13], "draft excluded");
            assert_eq!(by(None, "meetings-and-connectivity").await, [5, 6, 7]);
            assert_eq!(by(Some("door"), "access-and-badges").await, [9], "q and category combine");
            assert!(by(Some("door"), "peripherals").await.is_empty());
        }

        pub async fn category_counts<R: KbRepository>(repo: Arc<R>) {
            let categories = repo.categories().await.unwrap();
            let expected: Vec<Category> = CATEGORIES
                .iter()
                .map(|(slug, name)| Category {
                    slug: slug.to_string(),
                    name: name.to_string(),
                    article_count: seed().iter().filter(|a| a.category == *slug).count() as u64,
                })
                .collect();
            assert_eq!(categories, expected, "fixed order, names, and published-only counts");
        }
    }

    macro_rules! contract_tests {
        ($run:path) => {
            #[tokio::test]
            async fn ac_001_19_contract_published_only() {
                $run(|repo| contract::published_only(repo)).await
            }
            #[tokio::test]
            async fn ac_001_19_contract_views_descending() {
                $run(|repo| contract::views_descending(repo)).await
            }
            #[tokio::test]
            async fn ac_001_19_contract_search() {
                $run(|repo| contract::search(repo)).await
            }
            #[tokio::test]
            async fn ac_001_19_contract_category_filter() {
                $run(|repo| contract::category_filter(repo)).await
            }
            #[tokio::test]
            async fn ac_001_19_contract_category_counts() {
                $run(|repo| contract::category_counts(repo)).await
            }
        };
    }

    /// The article API (CHG-004), checked over HTTP against both repositories with the same fixtures.
    mod article_api {
        use super::*;
        use axum::http::Method;

        pub async fn send(app: Router, method: Method, uri: &str, body: impl Into<Body>) -> (u16, Vec<u8>) {
            let req = Request::builder()
                .method(method)
                .uri(uri)
                .header("content-type", "application/json")
                .body(body.into())
                .unwrap();
            let res = app.oneshot(req).await.unwrap();
            let status = res.status().as_u16();
            (status, res.into_body().collect().await.unwrap().to_bytes().to_vec())
        }

        /// Like `send`, but with any `Content-Type` (or none), and it returns the headers too.
        pub async fn send_with(
            app: Router,
            method: Method,
            uri: &str,
            content_type: Option<&str>,
            body: impl Into<Body>,
        ) -> (u16, axum::http::HeaderMap, Vec<u8>) {
            let mut req = Request::builder().method(method).uri(uri);
            if let Some(ct) = content_type {
                req = req.header("content-type", ct);
            }
            let res = app.oneshot(req.body(body.into()).unwrap()).await.unwrap();
            let status = res.status().as_u16();
            let headers = res.headers().clone();
            (status, headers, res.into_body().collect().await.unwrap().to_bytes().to_vec())
        }

        pub async fn get(app: &Router, number: &str) -> (u16, Value) {
            let (status, body) = send(app.clone(), Method::GET, &format!("/api/kb/articles/{number}"), Body::empty()).await;
            (status, serde_json::from_slice(&body).unwrap())
        }

        pub async fn feedback(app: &Router, number: &str, body: impl Into<Body>) -> (u16, Vec<u8>) {
            send(app.clone(), Method::POST, &format!("/api/kb/articles/{number}/feedback"), body).await
        }

        fn assert_error_body(body: &[u8]) {
            let v: Value = serde_json::from_slice(body).unwrap();
            let obj = v.as_object().unwrap();
            assert_eq!(obj.len(), 1, "{v}");
            assert!(!obj["error"].as_str().unwrap().is_empty());
        }

        async fn helpful(app: &Router, number: &str) -> (u64, u64) {
            let (_, v) = get(app, number).await;
            (v["helpful"]["yes"].as_u64().unwrap(), v["helpful"]["no"].as_u64().unwrap())
        }

        async fn total_views(app: &Router) -> u64 {
            let (_, list) = get_json(app.clone(), "/api/kb/articles").await;
            list.as_array().unwrap().iter().map(|a| a["views"].as_u64().unwrap()).sum()
        }

        /// The seed plus 4 extra peripherals articles and an unpublished draft (id 15, the most views).
        pub fn fixture() -> Vec<Article> {
            let mut all = contract::fixture();
            for (id, views) in [(16, 9000), (17, 8000), (18, 100), (19, 5000)] {
                all.push(art(id, "peripherals", views, &format!("Peripheral {id}"), "s"));
            }
            all
        }

        pub async fn returns_the_full_article(app: Router) {
            let (status, v) = get(&app, "KB0000001").await;
            assert_eq!(status, 200);
            let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
            keys.sort();
            assert_eq!(
                keys,
                ["appliesTo", "category", "cause", "helpful", "note", "number", "related", "resolution", "summary",
                 "symptoms", "title", "updatedAt", "views"]
            );
            assert_eq!(v["number"], "KB0000001");
            assert_eq!(v["title"], "Human will not boot before coffee");
            assert_eq!(v["category"], serde_json::json!({ "slug": "power-and-caffeine", "name": "Power & Caffeine" }));
            assert!(v["summary"].as_str().unwrap().starts_with("Symptoms: no response"));
            for field in ["appliesTo", "symptoms", "cause", "resolution"] {
                assert!(v[field].is_string(), "{field}");
            }
            assert!(v["note"].is_string() || v["note"].is_null());
            assert_eq!(v["views"], 12409, "the view that returned it is counted");
            assert_eq!(v["helpful"], serde_json::json!({ "yes": 0, "no": 0 }));
            let updated = v["updatedAt"].as_str().unwrap();
            assert_eq!(updated.len(), 20, "{updated}");
            assert!(updated.ends_with('Z') && &updated[10..11] == "T", "{updated}");
            assert_eq!(v["related"], serde_json::json!([
                { "number": "KB0000002", "title": "Human runs on 3% battery after lunch" },
                { "number": "KB0000014", "title": "Office coffee machine down; human productivity at 0%" },
            ]), "same category, views descending, not itself");
        }

        pub async fn related_is_at_most_3_published_by_views(app: Router) {
            // Peripherals: 12 (4876), 13 (1987), draft 15 (unpublished), 16 (9000), 17 (8000), 18 (100), 19 (5000).
            let (_, v) = get(&app, "KB0000012").await;
            let related: Vec<&str> = v["related"].as_array().unwrap().iter().map(|r| r["number"].as_str().unwrap()).collect();
            assert_eq!(related, ["KB0000016", "KB0000017", "KB0000019"]);
            let (_, v) = get(&app, "KB0000009").await;
            assert_eq!(v["related"][0]["number"], "KB0000008");
            assert_eq!(v["related"].as_array().unwrap().len(), 1);
        }

        pub async fn bad_or_unknown_numbers_are_404(app: Router) {
            for number in [
                "KB000001", "KB00000001", "kb0000001", "Kb0000001", "KB000000a", "KB-000001", "KB+000001",
                "KB0000001%20", "%20KB0000001", "KB%EF%BC%91000000", "INC0048213", "0000001", "KB",
                "KB0000001'%20OR%20'1'='1", // not a number, so it never reaches a query
                "KB0000000", "KB0000099", "KB9999999", // well formed, no article
                "KB0000015", // unpublished
            ] {
                let (status, body) = send(app.clone(), Method::GET, &format!("/api/kb/articles/{number}"), Body::empty()).await;
                assert_eq!(status, 404, "{number}");
                assert_error_body(&body);
            }
            let (_, list) = get_json(app, "/api/kb/articles").await;
            assert_eq!(list.as_array().unwrap().len(), 18, "nothing was changed or removed");
        }

        pub async fn each_request_adds_one_view(app: Router) {
            let before = total_views(&app).await;
            assert_eq!(get(&app, "KB0000005").await.1["views"], 11033);
            assert_eq!(get(&app, "KB0000005").await.1["views"], 11034);
            let (_, list) = get_json(app.clone(), "/api/kb/articles?q=mute").await;
            assert_eq!(list[0]["views"], 11034, "the list shows the new count");
            get(&app, "KB0000099").await;
            get(&app, "KB0000015").await;
            assert_eq!(total_views(&app).await, before + 2, "404s count nothing");
            let (_, list) = get_json(app, "/api/kb/articles?category=peripherals").await;
            assert!(!numbers(&list).contains(&"KB0000015".to_owned()), "a view doesn't publish the draft");
        }

        pub async fn feedback_counts_yes_and_no(app: Router) {
            let (status, body) = feedback(&app, "KB0000003", r#"{"helpful":true}"#).await;
            assert_eq!(status, 204);
            assert!(body.is_empty());
            assert_eq!(feedback(&app, "KB0000003", r#" { "helpful" : false } "#).await.0, 204);
            assert_eq!(feedback(&app, "KB0000003", r#"{"helpful":true}"#).await.0, 204);
            assert_eq!(helpful(&app, "KB0000003").await, (2, 1));
            assert_eq!(helpful(&app, "KB0000004").await, (0, 0), "other articles are untouched");
        }

        pub async fn feedback_bad_bodies_are_400(app: Router) {
            for body in [
                "", "null", "true", "[]", "{}", "not json", r#"{"helpful":"true"}"#, r#"{"helpful":null}"#,
                r#"{"helpful":1}"#, r#"{"Helpful":true}"#, r#"{"helpful":true,"helpful":false}"#,
                r#"{"helpful":true}{"helpful":true}"#, r#"[{"helpful":true}]"#,
            ] {
                let (status, res) = feedback(&app, "KB0000003", body).await;
                assert_eq!(status, 400, "{body}");
                assert_error_body(&res);
            }
            assert_eq!(helpful(&app, "KB0000003").await, (0, 0), "nothing was counted");
        }

        pub async fn feedback_checks_the_number_before_the_body(app: Router) {
            let oversized = format!(r#"{{"helpful":true}}{}"#, " ".repeat(2048));
            for number in ["KB0000099", "KB0000015", "KB000001", "nope", "KB0000001x"] {
                for body in [r#"{"helpful":true}"#.to_owned(), "garbage".to_owned(), oversized.clone()] {
                    let (status, res) = feedback(&app, number, body.clone()).await;
                    assert_eq!(status, 404, "{number} with a {}-byte body", body.len());
                    assert_error_body(&res);
                }
            }
        }

        pub async fn feedback_input_limits(app: Router) {
            let valid = r#"{"helpful":true}"#;
            let at_limit = format!("{valid}{}", " ".repeat(FEEDBACK_MAX_BYTES - valid.len()));
            assert_eq!(at_limit.len(), 1024);
            assert_eq!(feedback(&app, "KB0000006", at_limit.clone()).await.0, 204, "exactly 1 KiB is accepted");
            let (status, res) = feedback(&app, "KB0000006", format!("{at_limit} ")).await;
            assert_eq!(status, 413, "over 1 KiB is rejected");
            assert_error_body(&res);
            let (status, _) = feedback(&app, "KB0000006", r#"{"helpful":true,"bot":"me"}"#).await;
            assert_eq!(status, 400, "unknown fields are rejected");
            // No deduplication (Q182): every accepted submission counts.
            for _ in 0..3 {
                assert_eq!(feedback(&app, "KB0000006", valid).await.0, 204);
            }
            assert_eq!(helpful(&app, "KB0000006").await, (4, 0));
        }
    }

    /// API hardening (CHG-005), checked over HTTP against both repositories.
    mod hardening {
        use super::article_api::{get, send_with};
        use super::*;
        use axum::http::Method;

        fn assert_error_body(body: &[u8]) {
            let v: Value = serde_json::from_slice(body).unwrap();
            let obj = v.as_object().unwrap();
            assert_eq!(obj.len(), 1, "{v}");
            assert!(!obj["error"].as_str().unwrap().is_empty());
        }

        async fn post(app: &Router, number: &str, content_type: Option<&str>, body: impl Into<Body>) -> (u16, Vec<u8>) {
            let uri = format!("/api/kb/articles/{number}/feedback");
            let (status, _, body) = send_with(app.clone(), Method::POST, &uri, content_type, body).await;
            (status, body)
        }

        async fn helpful(app: &Router, number: &str) -> (u64, u64) {
            let (_, v) = get(app, number).await;
            (v["helpful"]["yes"].as_u64().unwrap(), v["helpful"]["no"].as_u64().unwrap())
        }

        async fn views_in_list(app: &Router, number: &str) -> u64 {
            let (_, list) = get_json(app.clone(), "/api/kb/articles").await;
            list.as_array().unwrap().iter().find(|a| a["number"] == number).unwrap()["views"].as_u64().unwrap()
        }

        pub async fn feedback_needs_a_json_content_type(app: Router) {
            let valid = r#"{"helpful":true}"#;
            let oversized = format!("{valid}{}", " ".repeat(2048));
            for ct in [
                None, Some(""), Some("text/plain"), Some("text/plain; charset=utf-8"),
                Some("application/x-www-form-urlencoded"), Some("multipart/form-data; boundary=x"),
                Some("application/jsonx"), Some("application/json-patch+json"), Some("text/json"),
                Some("application/json, text/plain"), Some("application /json"),
            ] {
                for body in [valid.to_owned(), oversized.clone(), "garbage".to_owned()] {
                    let (status, res) = post(&app, "KB0000003", ct, body.clone()).await;
                    assert_eq!(status, 415, "{ct:?} with a {}-byte body", body.len());
                    assert_error_body(&res);
                }
            }
            assert_eq!(helpful(&app, "KB0000003").await, (0, 0), "nothing was counted");
            for ct in ["application/json", "application/json; charset=utf-8", "Application/JSON;charset=UTF-8", " application/json "] {
                assert_eq!(post(&app, "KB0000003", Some(ct), valid).await.0, 204, "{ct}");
            }
            assert_eq!(helpful(&app, "KB0000003").await, (4, 0));
            // The 404 checks still come first, then 415, then size and shape.
            for number in ["KB0000099", "KB0000015", "nope"] {
                let (status, res) = post(&app, number, Some("text/plain"), valid).await;
                assert_eq!(status, 404, "{number}");
                assert_error_body(&res);
            }
            assert_eq!(post(&app, "KB0000003", Some("application/json"), oversized).await.0, 413);
            assert_eq!(post(&app, "KB0000003", Some("application/json"), "garbage").await.0, 400);
        }

        pub async fn head_adds_no_view_and_articles_are_not_cached(app: Router) {
            let before = views_in_list(&app, "KB0000005").await;
            let uri = "/api/kb/articles/KB0000005";
            for _ in 0..3 {
                let (status, headers, body) = send_with(app.clone(), Method::HEAD, uri, None, Body::empty()).await;
                assert_eq!(status, 200);
                assert!(body.is_empty());
                assert_eq!(headers["content-type"], "application/json");
                assert_eq!(headers["cache-control"], "no-store");
            }
            assert_eq!(views_in_list(&app, "KB0000005").await, before, "HEAD adds no view");
            let (status, headers, _) = send_with(app.clone(), Method::GET, uri, None, Body::empty()).await;
            assert_eq!(status, 200);
            assert_eq!(headers["cache-control"], "no-store");
            assert_eq!(views_in_list(&app, "KB0000005").await, before + 1, "only GET adds a view");
            for number in ["KB0000099", "KB0000015", "nope", "%FF"] {
                let uri = format!("/api/kb/articles/{number}");
                for method in [Method::GET, Method::HEAD] {
                    let (status, headers, _) = send_with(app.clone(), method.clone(), &uri, None, Body::empty()).await;
                    assert_eq!(status, 404, "{method} {number}");
                    assert_eq!(headers["cache-control"], "no-store", "{method} {number}");
                }
            }
        }

        pub async fn invalid_utf8_paths_are_json_404(app: Router) {
            for segment in ["%FF", "%C3%28", "%E2%82", "KB%FF0000001", "%80"] {
                let uri = format!("/api/kb/articles/{segment}");
                let (status, headers, body) = send_with(app.clone(), Method::GET, &uri, None, Body::empty()).await;
                assert_eq!(status, 404, "GET {segment}");
                assert_eq!(headers["content-type"], "application/json");
                assert_error_body(&body);
                let (status, _, _) = send_with(app.clone(), Method::HEAD, &uri, None, Body::empty()).await;
                assert_eq!(status, 404, "HEAD {segment}");
                let (status, body) = post(&app, segment, Some("application/json"), r#"{"helpful":true}"#).await;
                assert_eq!(status, 404, "POST {segment}/feedback");
                assert_error_body(&body);
            }
        }
    }

    macro_rules! article_tests {
        ($run:path) => {
            #[tokio::test]
            async fn ac_001_21_get_article_returns_the_full_article() {
                $run(article_api::fixture(), article_api::returns_the_full_article).await
            }
            #[tokio::test]
            async fn ac_001_21_related_is_at_most_3_same_category_by_views() {
                $run(article_api::fixture(), article_api::related_is_at_most_3_published_by_views).await
            }
            #[tokio::test]
            async fn ac_001_22_ac_001_31_malformed_missing_or_unpublished_numbers_are_404() {
                $run(article_api::fixture(), article_api::bad_or_unknown_numbers_are_404).await
            }
            #[tokio::test]
            async fn ac_001_23_each_article_request_adds_one_view() {
                $run(article_api::fixture(), article_api::each_request_adds_one_view).await
            }
            #[tokio::test]
            async fn ac_001_24_feedback_counts_yes_and_no_and_returns_204() {
                $run(article_api::fixture(), article_api::feedback_counts_yes_and_no).await
            }
            #[tokio::test]
            async fn ac_001_24_feedback_with_any_other_body_is_400() {
                $run(article_api::fixture(), article_api::feedback_bad_bodies_are_400).await
            }
            #[tokio::test]
            async fn ac_001_24_ac_001_31_feedback_checks_the_number_before_the_body() {
                $run(article_api::fixture(), article_api::feedback_checks_the_number_before_the_body).await
            }
            #[tokio::test]
            async fn ac_001_31_feedback_size_limit_unknown_fields_and_no_dedup() {
                $run(article_api::fixture(), article_api::feedback_input_limits).await
            }
            #[tokio::test]
            async fn ac_001_32_feedback_without_a_json_content_type_is_415() {
                $run(article_api::fixture(), hardening::feedback_needs_a_json_content_type).await
            }
            #[tokio::test]
            async fn ac_001_33_head_adds_no_view_and_article_responses_are_no_store() {
                $run(article_api::fixture(), hardening::head_adds_no_view_and_articles_are_not_cached).await
            }
            #[tokio::test]
            async fn ac_001_35_invalid_utf8_article_paths_are_json_404() {
                $run(article_api::fixture(), hardening::invalid_utf8_paths_are_json_404).await
            }
        };
    }

    #[test]
    fn ac_001_22_ac_001_31_parse_number_accepts_only_kb_plus_7_ascii_digits() {
        assert_eq!(parse_number("KB0000001"), Some(1));
        assert_eq!(parse_number("KB9999999"), Some(9_999_999));
        assert_eq!(parse_number("KB0000000"), Some(0));
        for bad in ["", "KB", "KB000001", "KB00000001", "kb0000001", "KB000000a", " KB0000001", "KB0000001 ",
                    "KB-000001", "KB+000001", "KB０００００１", "KB0000001\n", "KB0000001'--"] {
            assert_eq!(parse_number(bad), None, "{bad:?}");
        }
    }

    /// `POST /api/kb/matches` (CHG-039): the checks, the shape and the term rules.
    mod matches {
        use super::*;
        use axum::http::Method;

        pub async fn post(app: &Router, content_type: Option<&str>, body: impl Into<Body>) -> (u16, axum::http::HeaderMap, Value) {
            let (status, headers, bytes) =
                article_api::send_with(app.clone(), Method::POST, "/api/kb/matches", content_type, body).await;
            (status, headers, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
        }

        pub async fn find(app: &Router, text: &str) -> Vec<String> {
            let (status, _, v) = post(app, Some("application/json"), serde_json::json!({ "text": text }).to_string()).await;
            assert_eq!(status, 200, "{text:?}: {v}");
            v["articles"].as_array().unwrap().iter().map(|a| a["number"].as_str().unwrap().to_owned()).collect()
        }

        fn assert_error(status: u16, v: &Value, expected: u16, what: &str) {
            assert_eq!(status, expected, "{what}: {v}");
            let obj = v.as_object().unwrap_or_else(|| panic!("{what}: not a JSON error body"));
            assert_eq!(obj.len(), 1, "{what}: {v}");
            assert!(!obj["error"].as_str().unwrap().is_empty());
        }

        #[test]
        fn ac_001_60_match_terms_split_lowercase_and_drop_short_terms() {
            assert_eq!(match_terms("My human will NOT boot-before_coffee!"), ["human", "will", "not", "boot", "before", "coffee"]);
            assert_eq!(match_terms("a an to of it"), Vec::<String>::new());
            assert_eq!(match_terms("abc ab"), ["abc"]);
            assert_eq!(match_terms("P1 is up, 404 down"), ["404", "down"]);
        }

        #[test]
        fn ac_001_60_match_terms_drop_repeats_and_keep_12() {
            assert_eq!(match_terms("Coffee coffee COFFEE tea"), ["coffee", "tea"]);
            let text = (1..=20).map(|i| format!("w{i:02}")).collect::<Vec<_>>().join(" ");
            let terms = match_terms(&text);
            assert_eq!(terms.len(), MATCH_MAX_TERMS);
            assert_eq!(terms.first().map(String::as_str), Some("w01"));
            assert_eq!(terms.last().map(String::as_str), Some("w12"));
        }

        #[test]
        fn ac_001_60_match_terms_keep_non_ascii_letters_and_only_letters_and_digits() {
            assert_eq!(match_terms("Café für Ärger"), ["café", "für", "ärger"]);
            assert_eq!(match_terms("日本語 ok"), ["日本語"]);
            let hostile = r#"coffee & !boot | (x:*) 'quote' "dq" <-> -- back\slash or OR"#;
            for t in match_terms(hostile) {
                assert!(t.chars().all(char::is_alphanumeric), "{t}");
            }
            assert_eq!(match_terms(hostile), ["coffee", "boot", "quote", "back", "slash"]);
        }

        #[tokio::test]
        async fn ac_001_59_returns_at_most_three_items_with_the_list_fields() {
            let app = seeded_app();
            let (status, headers, v) = post(&app, Some("application/json"), r#"{"text":"human"}"#).await;
            assert_eq!(status, 200);
            assert_eq!(headers[header::CONTENT_TYPE], "application/json");
            assert_eq!(v.as_object().unwrap().len(), 1, "only articles: {v}");
            let items = v["articles"].as_array().unwrap();
            assert_eq!(items.len(), MATCH_LIMIT);
            for item in items {
                let mut keys: Vec<_> = item.as_object().unwrap().keys().cloned().collect();
                keys.sort();
                assert_eq!(keys, ["category", "number", "summary", "title", "views"]);
            }
            let coffee = find(&app, "  Human will not boot before coffee  ").await;
            assert_eq!(coffee[0], "KB0000001");
            assert!(find(&app, "zzqx flurble wibblewob").await.is_empty());
        }

        #[tokio::test]
        async fn ac_001_59_needs_no_session_and_is_no_store() {
            let app = seeded_app();
            let body = r#"{"text":"coffee"}"#;
            let signed_out = post(&app, Some("application/json"), body).await;
            let req = Request::post("/api/kb/matches")
                .header("content-type", "application/json; charset=utf-8")
                .header("cookie", "hhd_session=whatever")
                .body(Body::from(body))
                .unwrap();
            let res = app.clone().oneshot(req).await.unwrap();
            assert_eq!(res.status(), 200);
            assert!(res.headers().get(header::SET_COOKIE).is_none());
            assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
            let signed_in: Value = serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
            assert_eq!(signed_out.0, 200);
            assert_eq!(signed_out.1[header::CACHE_CONTROL], "no-store");
            assert_eq!(signed_out.2, signed_in);
            let (status, headers, _) = post(&app, Some("text/plain"), body).await;
            assert_eq!(status, 415);
            assert_eq!(headers[header::CACHE_CONTROL], "no-store", "errors aren't cached either");
            let (status, _, _) = article_api::send_with(app, Method::GET, "/api/kb/matches", None, Body::empty()).await;
            assert_eq!(status, 405, "POST only");
        }

        #[tokio::test]
        async fn ac_001_59_rejects_bad_content_type_size_and_shape() {
            let app = seeded_app();
            let huge = serde_json::json!({ "text": "x".repeat(3000), "extra": 1 }).to_string();
            let (s, _, v) = post(&app, None, huge.clone()).await;
            assert_error(s, &v, 415, "no content type, before size");
            let (s, _, v) = post(&app, Some("text/plain"), r#"{"text":"coffee"}"#).await;
            assert_error(s, &v, 415, "text/plain");
            let (s, _, v) = post(&app, Some("application/json"), huge).await;
            assert_error(s, &v, 413, "over 2 KiB, before shape");
            let ok_size = serde_json::json!({ "text": "x".repeat(MATCH_MAX_BYTES - 20) }).to_string();
            assert!(ok_size.len() <= MATCH_MAX_BYTES);
            let (s, _, v) = post(&app, Some("application/json"), ok_size).await;
            assert_error(s, &v, 400, "within 2 KiB but over 120 characters");
            for (body, what) in [
                (r#"{"text":"coffee","type":"x"}"#.to_owned(), "unknown field"),
                (r#"{}"#.to_owned(), "missing text"),
                (r#"{"text":42}"#.to_owned(), "non-string"),
                (r#"{"text":null}"#.to_owned(), "null"),
                (r#"["coffee"]"#.to_owned(), "not an object"),
                ("not json".to_owned(), "not JSON"),
                (r#"{"text":""}"#.to_owned(), "empty"),
                (r#"{"text":"   "}"#.to_owned(), "blank after trimming"),
                (serde_json::json!({ "text": "é".repeat(121) }).to_string(), "121 scalars"),
            ] {
                let (s, _, v) = post(&app, Some("application/json"), body).await;
                assert_error(s, &v, 400, what);
            }
            let padded = serde_json::json!({ "text": format!("  {}  ", "é".repeat(120)) }).to_string();
            let (s, _, v) = post(&app, Some("application/json"), padded).await;
            assert_eq!(s, 200, "120 scalars after trimming is fine: {v}");
        }

        #[tokio::test]
        async fn ac_001_59_body_read_error_other_than_size_is_400() {
            let app = seeded_app();
            let broken = || {
                Body::from_stream(futures_util::stream::iter([
                    Ok::<_, std::io::Error>(axum::body::Bytes::from_static(br#"{"text":"cof"#)),
                    Err(std::io::Error::other("connection reset")),
                ]))
            };
            let (s, headers, v) = post(&app, Some("application/json"), broken()).await;
            assert_error(s, &v, 400, "a body that fails mid-read isn't too large");
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
            assert!(!v.to_string().contains("cof"), "the error never echoes the text: {v}");
            // A streamed body that goes over 2 KiB is still `413`.
            let over = Body::from_stream(futures_util::stream::iter(
                (0..3).map(|_| Ok::<_, std::io::Error>(axum::body::Bytes::from(vec![b'x'; 1024]))),
            ));
            let (s, _, v) = post(&app, Some("application/json"), over).await;
            assert_error(s, &v, 413, "a streamed body over 2 KiB");
            let (s, _, v) = post(&app, None, broken()).await;
            assert_error(s, &v, 415, "content type is still checked first");
        }

        #[tokio::test]
        async fn ac_001_60_no_terms_answers_empty_without_querying() {
            let repo = Arc::new(InMemoryKbRepository::seeded());
            let app = router(repo.clone());
            for text in ["a b c", "?? !! --", "it is ok", "<-> & | !"] {
                assert!(find(&app, text).await.is_empty(), "{text}");
            }
            assert_eq!(repo.match_calls.load(std::sync::atomic::Ordering::SeqCst), 0);
            find(&app, "coffee").await;
            assert_eq!(repo.match_calls.load(std::sync::atomic::Ordering::SeqCst), 1);
        }

        #[tokio::test]
        async fn ac_001_60_in_memory_matches_only_published() {
            let mut articles = seed();
            articles[0].published = false;
            let app = router(Arc::new(InMemoryKbRepository::new(articles)));
            assert_eq!(find(&app, "boot before coffee").await.first().map(String::as_str), Some("KB0000014"));
        }
    }

    mod in_memory {
        use super::*;

        async fn app_with<F, Fut>(articles: Vec<Article>, test: F)
        where
            F: FnOnce(Router) -> Fut,
            Fut: std::future::Future<Output = ()>,
        {
            test(router(Arc::new(InMemoryKbRepository::new(articles)))).await
        }

        article_tests!(app_with);

        async fn run<F, Fut>(test: F)
        where
            F: FnOnce(Arc<InMemoryKbRepository>) -> Fut,
            Fut: std::future::Future<Output = ()>,
        {
            test(Arc::new(InMemoryKbRepository::new(contract::fixture()))).await
        }

        contract_tests!(run);

        #[tokio::test]
        async fn ac_001_69_in_memory_search_matches_word_prefixes() {
            let search = |q: &'static str| async move {
                let (status, body) = get_json(seeded_app(), &format!("/api/kb/articles?q={q}")).await;
                assert_eq!(status, 200, "{q}");
                numbers(&body)
            };
            // Every term must start a title or summary word, in any order; title hits rank first.
            assert_eq!(search("coffee%20human").await, ["KB0000001", "KB0000014"]);
            assert_eq!(search("hum%20coff").await, ["KB0000001", "KB0000014"], "prefixes");
            assert_eq!(search("snack").await, ["KB0000002"]);
            assert!(search("coffee%20zzzqx").await.is_empty(), "every term must match");
            // Full-text hits come before substring-only hits: "room" is a word in KB0000012 only.
            assert_eq!(search("eeting%20roo").await, ["KB0000012"], "substring still matches");
            assert_eq!(search("it%20is").await, ["KB0000012"], "short words fall back to substring");
        }

        #[tokio::test]
        async fn ac_001_82_in_memory_finds_by_number() {
            let mut draft = art(15, "peripherals", 1, "Draft", "Unpublished");
            draft.published = false;
            let mut articles = seed();
            articles.push(draft);
            let app = router(Arc::new(InMemoryKbRepository::new(articles)));
            let search = |q: &'static str| {
                let app = app.clone();
                async move {
                    let (status, body) = get_json(app, &format!("/api/kb/articles?{q}")).await;
                    assert_eq!(status, 200, "{q}");
                    numbers(&body)
                }
            };
            for q in ["q=KB0000007", "q=kb0000007", "q=Kb0000007", "q=%20kB0000007%20"] {
                assert_eq!(search(q).await, ["KB0000007"], "{q}");
            }
            // AC-001-83: the number first, then the other matches in their usual order, without it again.
            let coffee = search("q=coffee").await;
            assert!(coffee.contains(&"KB0000014".to_owned()));
            assert_eq!(search("q=KB0000014").await, ["KB0000014"]);
            assert_eq!(search("q=KB0000005&category=meetings-and-connectivity").await, ["KB0000005"]);
            assert!(search("q=KB0000005&category=peripherals").await.is_empty());
            for q in ["q=KB0000015", "q=KB0009999", "q=KB000000", "q=KB00000071", "q=KB%200000007", "q=KB-0000007",
                "q=%23KB0000007", "q=KB0000007%20mute", "q=KB%EF%BC%90%EF%BC%90%EF%BC%90%EF%BC%90%EF%BC%90%EF%BC%90%EF%BC%97"]
            {
                assert!(search(q).await.is_empty(), "{q}");
            }
        }
    }

    /// Postgres tests. Each runs in its own schema and fails, never skips, without `DATABASE_URL`.
    mod postgres {
        use super::*;
        use crate::db::{connect_and_migrate, test_db::TestDb, MIGRATOR};
        use sqlx::Executor;

        /// Migrates a fresh schema, then replaces the seed with `articles`.
        async fn pool_with(url: &str, articles: &[Article]) -> PgPool {
            let pool = connect_and_migrate(url).await.unwrap();
            pool.execute("DELETE FROM kb_article").await.unwrap();
            for a in articles {
                sqlx::query("INSERT INTO kb_article (id, title, summary, category, views, published) VALUES ($1, $2, $3, $4, $5, $6)")
                    .bind(a.id as i32)
                    .bind(&a.title)
                    .bind(&a.summary)
                    .bind(&a.category)
                    .bind(a.views as i64)
                    .bind(a.published)
                    .execute(&pool)
                    .await
                    .unwrap();
            }
            pool
        }

        async fn run<F, Fut>(test: F)
        where
            F: FnOnce(Arc<PgKbRepository>) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = pool_with(&url, &contract::fixture()).await;
                    test(Arc::new(PgKbRepository::new(pool))).await
                })
                .await
        }

        contract_tests!(run);

        async fn app_with<F, Fut>(articles: Vec<Article>, test: F)
        where
            F: FnOnce(Router) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = pool_with(&url, &articles).await;
                    test(router(Arc::new(PgKbRepository::new(pool)))).await
                })
                .await
        }

        article_tests!(app_with);

        #[tokio::test]
        async fn ac_001_23_concurrent_views_are_all_counted() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool.clone())));
                    let tasks: Vec<_> = (0..20)
                        .map(|_| {
                            let app = app.clone();
                            tokio::spawn(async move { article_api::get(&app, "KB0000007").await.0 })
                        })
                        .collect();
                    for t in tasks {
                        assert_eq!(t.await.unwrap(), 200);
                    }
                    let views: i64 = sqlx::query_scalar("SELECT views FROM kb_article WHERE id = 7").fetch_one(&pool).await.unwrap();
                    assert_eq!(views, 3021 + 20);
                    let updated_moved: bool =
                        sqlx::query_scalar("SELECT updated_at <> created_at FROM kb_article WHERE id = 7").fetch_one(&pool).await.unwrap();
                    assert!(!updated_moved, "a view isn't an edit, so updatedAt stays");
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_24_concurrent_feedback_is_all_counted() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool)));
                    let tasks: Vec<_> = (0..20)
                        .map(|i| {
                            let app = app.clone();
                            let body = if i % 4 == 0 { r#"{"helpful":false}"# } else { r#"{"helpful":true}"# };
                            tokio::spawn(async move { article_api::feedback(&app, "KB0000008", body).await.0 })
                        })
                        .collect();
                    for t in tasks {
                        assert_eq!(t.await.unwrap(), 204);
                    }
                    let (_, v) = article_api::get(&app, "KB0000008").await;
                    assert_eq!(v["helpful"], serde_json::json!({ "yes": 15, "no": 5 }));
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_25_every_seed_article_has_a_body_in_the_style_guide() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool)));
                    let mut notes = 0;
                    for a in seed() {
                        let (status, v) = article_api::get(&app, &a.number()).await;
                        assert_eq!(status, 200, "{}", a.number());
                        let mut texts = vec![];
                        for field in ["appliesTo", "symptoms", "cause", "resolution"] {
                            let text = v[field].as_str().unwrap();
                            assert!(!text.trim().is_empty(), "{} has no {field}", a.number());
                            texts.push(text.to_owned());
                        }
                        if let Some(note) = v["note"].as_str() {
                            assert!(!note.trim().is_empty());
                            notes += 1;
                            texts.push(note.to_owned());
                        }
                        for text in texts {
                            assert_eq!(text, text.trim(), "{}: no leading or trailing whitespace", a.number());
                            assert!(!text.contains("\n\n\n"), "{}: paragraphs are separated by one blank line", a.number());
                            assert!(!text.contains('!'), "{}: no exclamation marks", a.number());
                            assert!(!text.contains("..."), "{}: use the ellipsis character", a.number());
                            assert!(!text.contains('"'), "{}: curly quotes in prose", a.number());
                            assert!(!text.contains('<') && !text.contains('>'), "{}: plain text, no HTML (Q183)", a.number());
                        }
                    }
                    assert!(notes >= 3, "at least 3 articles have a note, found {notes}");
                    let (_, coffee) = article_api::get(&app, "KB0000001").await;
                    assert_eq!(coffee["title"], "Human will not boot before coffee", "KB0000001 stays about coffee");
                    assert!(coffee["resolution"].as_str().unwrap().contains("coffee"));
                    assert!(coffee["symptoms"].as_str().unwrap().contains("\n\n"), "multi-paragraph sections");
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_25_replaying_the_body_migration_keeps_edited_bodies() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    pool.execute("UPDATE kb_article SET symptoms = 'Edited.', note = NULL WHERE id = 1").await.unwrap();
                    let body_migration = MIGRATOR.iter().find(|m| m.version == 20261130000002).expect("body migration");
                    sqlx::raw_sql(&body_migration.sql).execute(&pool).await.unwrap();
                    let (symptoms, note): (String, Option<String>) =
                        sqlx::query_as("SELECT symptoms, note FROM kb_article WHERE id = 1").fetch_one(&pool).await.unwrap();
                    assert_eq!((symptoms.as_str(), note), ("Edited.", None));
                })
                .await
        }

        async fn all_rows(pool: &PgPool) -> Vec<Article> {
            let rows: Vec<ArticleRow> = sqlx::query_as(
                "SELECT id, title, category, summary, views, published FROM kb_article ORDER BY id",
            )
            .fetch_all(pool)
            .await
            .unwrap();
            rows.into_iter().map(|r| article_from_row(r).unwrap()).collect()
        }

        async fn snapshot(pool: &PgPool) -> (Vec<Article>, Vec<(String, String, i32)>, Vec<(i64, Vec<u8>)>) {
            let categories = sqlx::query_as("SELECT slug, name, sort_order FROM kb_category ORDER BY slug")
                .fetch_all(pool)
                .await
                .unwrap();
            let migrations = sqlx::query_as("SELECT version, checksum FROM _sqlx_migrations ORDER BY version")
                .fetch_all(pool)
                .await
                .unwrap();
            (all_rows(pool).await, categories, migrations)
        }

        #[tokio::test]
        async fn ac_001_18_migrations_seed_matches_chg_001_seed() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let rows = all_rows(&pool).await;
                    assert_eq!(rows, seed(), "the migration seed matches the CHG-001 seed exactly");
                    assert!(rows.len() >= 12);
                    let first = rows.iter().find(|a| a.number() == "KB0000001").unwrap();
                    assert!(first.title.to_lowercase().contains("coffee"));
                    let categories = PgKbRepository::new(pool.clone()).categories().await.unwrap();
                    assert_eq!(categories.len(), 6);
                    assert!(categories.iter().all(|c| c.article_count > 0), "all 6 categories are covered");
                    let next: i32 = sqlx::query_scalar(
                        "INSERT INTO kb_article (title, summary, category) VALUES ('t', 's', 'peripherals') RETURNING id",
                    )
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                    assert_eq!(next, 15, "new ids continue after the seed");
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_18_rerunning_migrations_changes_nothing() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    // Simulate later edits; a rerun must not undo them or re-insert the seed.
                    pool.execute("UPDATE kb_article SET views = 1 WHERE id = 1; DELETE FROM kb_article WHERE id = 14;")
                        .await
                        .unwrap();
                    let before = snapshot(&pool).await;
                    MIGRATOR.run(&pool).await.unwrap();
                    let again = connect_and_migrate(&url).await.unwrap();
                    assert_eq!(snapshot(&again).await, before);
                    // The SQL itself is also safe to replay on an unchanged, migrated database.
                    let fresh = TestDb::create().await;
                    fresh
                        .run(|url| async move {
                            let pool = connect_and_migrate(&url).await.unwrap();
                            let before = snapshot(&pool).await;
                            for m in MIGRATOR.iter() {
                                sqlx::raw_sql(&m.sql).execute(&pool).await.unwrap();
                            }
                            assert_eq!(snapshot(&pool).await, before);
                        })
                        .await;
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_19_api_reads_articles_and_categories_from_postgres() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    pool.execute("UPDATE kb_article SET title = 'Read from Postgres', views = 50000 WHERE id = 13")
                        .await
                        .unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool)));
                    let (status, body) = get_json(app.clone(), "/api/kb/articles").await;
                    assert_eq!(status, 200);
                    assert_eq!(body[0]["number"], "KB0000013");
                    assert_eq!(body[0]["title"], "Read from Postgres");
                    assert_eq!(body.as_array().unwrap().len(), 14);
                    let (_, body) = get_json(app.clone(), "/api/kb/articles?q=%20POSTGRES%20&category=peripherals").await;
                    assert_eq!(numbers(&body), ["KB0000013"]);
                    let (status, body) = get_json(app, "/api/kb/categories").await;
                    assert_eq!(status, 200);
                    assert_eq!(body[5]["slug"], "peripherals");
                    assert_eq!(body[5]["articleCount"], 2);
                })
                .await
        }

        async fn seeded_pg<F, Fut>(test: F)
        where
            F: FnOnce(Router, PgPool) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    test(router(Arc::new(PgKbRepository::new(pool.clone()))), pool).await
                })
                .await
        }

        /// Replaces the seed with `articles`, setting each one's symptoms too.
        async fn custom_pg<F, Fut>(articles: Vec<(Article, &'static str)>, test: F)
        where
            F: FnOnce(Router) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            TestDb::create()
                .await
                .run(|url| async move {
                    let rows: Vec<Article> = articles.iter().map(|(a, _)| a.clone()).collect();
                    let pool = pool_with(&url, &rows).await;
                    for (a, symptoms) in &articles {
                        sqlx::query("UPDATE kb_article SET symptoms = $1 WHERE id = $2")
                            .bind(symptoms)
                            .bind(a.id as i32)
                            .execute(&pool)
                            .await
                            .unwrap();
                    }
                    test(router(Arc::new(PgKbRepository::new(pool)))).await
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_60_coffee_summary_finds_kb0000001_first() {
            seeded_pg(|app, _| async move {
                let found = matches::find(&app, "My human will not boot before coffee").await;
                assert_eq!(found.first().map(String::as_str), Some("KB0000001"), "{found:?}");
                assert!(found.len() <= MATCH_LIMIT);
                assert!(matches::find(&app, "Zzqx flurble wibblewob").await.is_empty());
                let (_, _, v) = matches::post(&app, Some("application/json"), r#"{"text":"before coffee"}"#).await;
                assert_eq!(v["articles"][0]["title"], "Human will not boot before coffee");
                assert_eq!(v["articles"][0]["category"], "power-and-caffeine");
                assert_eq!(v["articles"][0]["views"], 12408);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_stemming_matches_boot_and_booting() {
            seeded_pg(|app, _| async move {
                for text in ["booting", "boots", "boot", "Booted"] {
                    assert_eq!(matches::find(&app, text).await, ["KB0000001"], "{text}");
                }
                assert!(matches::find(&app, "the and before will").await.is_empty(), "stop words alone match nothing");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_title_outranks_summary_outranks_symptoms() {
            let articles = vec![
                (art(1, "peripherals", 10, "Gadget outage", "Nothing here."), "Nothing."),
                (art(2, "peripherals", 20, "Something else", "The gadget broke."), "Nothing."),
                (art(3, "peripherals", 30, "Another thing", "Nothing here either."), "The gadget hums."),
                (art(4, "peripherals", 40, "Unrelated", "Unrelated."), "Unrelated."),
            ];
            custom_pg(articles, |app| async move {
                assert_eq!(matches::find(&app, "gadget").await, ["KB0000001", "KB0000002", "KB0000003"]);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_ties_order_by_views_then_id() {
            let articles = vec![
                (art(1, "peripherals", 5, "Widget fault", "Same."), ""),
                (art(2, "peripherals", 9, "Widget fault", "Same."), ""),
                (art(3, "peripherals", 9, "Widget fault", "Same."), ""),
                (art(4, "peripherals", 1, "Widget fault", "Same."), ""),
            ];
            custom_pg(articles, |app| async move {
                assert_eq!(matches::find(&app, "widget").await, ["KB0000002", "KB0000003", "KB0000001"]);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_operator_and_quote_characters_are_ignored() {
            seeded_pg(|app, pool| async move {
                for text in [
                    "coffee & !boot", "coffee | tea", "(coffee)", "coffee:*", "'coffee'", "\"coffee\"", "coffee <-> boot",
                    "-- coffee", "coffee\\boot", "or or or", "coffee or", "or coffee", "'; DROP TABLE kb_article; --",
                    "!!!", "&|!():*'\"<->--\\", "-coffee", "coffee OR -boot",
                ] {
                    let (status, _, v) =
                        matches::post(&app, Some("application/json"), serde_json::json!({ "text": text }).to_string()).await;
                    assert_eq!(status, 200, "{text:?}: {v}");
                }
                assert_eq!(matches::find(&app, "coffee & !boot").await.first().map(String::as_str), Some("KB0000001"));
                let count: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&pool).await.unwrap();
                assert_eq!(count, 14);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_uses_at_most_12_terms() {
            seeded_pg(|app, _| async move {
                let filler = "aaq bbq ccq ddq eeq ffq ggq hhq iiq jjq kkq llq";
                assert!(matches::find(&app, &format!("{filler} coffee")).await.is_empty(), "the 13th term is dropped");
                assert!(!matches::find(&app, &format!("coffee {filler}")).await.is_empty());
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_a_match_is_not_a_view() {
            seeded_pg(|app, pool| async move {
                let views = "SELECT sum(views)::bigint FROM kb_article";
                let before: i64 = sqlx::query_scalar(views).fetch_one(&pool).await.unwrap();
                for _ in 0..3 {
                    assert!(!matches::find(&app, "human coffee meeting").await.is_empty());
                }
                let after: i64 = sqlx::query_scalar(views).fetch_one(&pool).await.unwrap();
                assert_eq!(before, after);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_60_matches_only_published_articles() {
            seeded_pg(|app, pool| async move {
                pool.execute("UPDATE kb_article SET published = false WHERE id = 1").await.unwrap();
                let found = matches::find(&app, "boot before coffee").await;
                assert!(!found.contains(&"KB0000001".to_owned()), "{found:?}");
                assert_eq!(found.first().map(String::as_str), Some("KB0000014"));
            })
            .await
        }

        /// Percent-encodes every byte that isn't an ASCII letter or digit.
        fn enc(q: &str) -> String {
            q.bytes()
                .map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") })
                .collect()
        }

        async fn search(app: &Router, q: &str) -> Vec<String> {
            let (status, body) = get_json(app.clone(), &format!("/api/kb/articles?q={}", enc(q))).await;
            assert_eq!(status, 200, "{q:?}: {body}");
            numbers(&body)
        }

        /// An article with every body section: `(article, applies_to, symptoms, cause, resolution, note)`.
        type Full = (Article, &'static str, &'static str, &'static str, &'static str, Option<&'static str>);

        /// Replaces the seed with `articles`, setting every body section.
        async fn full_pg<F, Fut>(articles: Vec<Full>, test: F)
        where
            F: FnOnce(Router) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            TestDb::create()
                .await
                .run(|url| async move {
                    let rows: Vec<Article> = articles.iter().map(|f| f.0.clone()).collect();
                    let pool = pool_with(&url, &rows).await;
                    for (a, applies_to, symptoms, cause, resolution, note) in &articles {
                        sqlx::query(
                            "UPDATE kb_article SET applies_to = $1, symptoms = $2, cause = $3, resolution = $4, note = $5 \
                             WHERE id = $6",
                        )
                        .bind(applies_to)
                        .bind(symptoms)
                        .bind(cause)
                        .bind(resolution)
                        .bind(note)
                        .bind(a.id as i32)
                        .execute(&pool)
                        .await
                        .unwrap();
                    }
                    test(router(Arc::new(PgKbRepository::new(pool)))).await
                })
                .await
        }

        #[tokio::test]
        async fn ac_001_69_q_matches_words_in_the_body_sections() {
            seeded_pg(|app, _| async move {
                assert_eq!(search(&app, "caffeine").await, ["KB0000001"], "a word only in KB0000001's Cause");
                assert_eq!(search(&app, "Decaf").await, ["KB0000001"], "a word only in KB0000001's Note");
            })
            .await;
            let articles: Vec<Full> = vec![
                (art(1, "peripherals", 10, "One", "First."), "", "", "", "Reboot the flugelhorn.", None),
                (art(2, "peripherals", 20, "Two", "Second."), "Every quasar.", "", "", "", None),
                (art(3, "peripherals", 30, "Three", "Third."), "", "", "", "", Some("Bring a marmoset.")),
                (art(4, "peripherals", 40, "Four", "Fourth."), "", "The wombat hums.", "", "", None),
            ];
            full_pg(articles, |app| async move {
                assert_eq!(search(&app, "flugelhorn").await, ["KB0000001"], "Resolution");
                assert_eq!(search(&app, "quasars").await, ["KB0000002"], "Applies to");
                assert_eq!(search(&app, "marmoset").await, ["KB0000003"], "Note");
                assert_eq!(search(&app, "wombat").await, ["KB0000004"], "Symptoms");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_stemming_and_word_order() {
            seeded_pg(|app, _| async move {
                for q in ["booting", "Boots", "booted"] {
                    assert_eq!(search(&app, q).await, ["KB0000001"], "{q}");
                }
                for q in ["coffee human", "human coffee", "COFFEE   Humans"] {
                    let mut found = search(&app, q).await;
                    found.sort();
                    assert_eq!(found, ["KB0000001", "KB0000014"], "{q}");
                }
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_every_term_must_match() {
            seeded_pg(|app, _| async move {
                assert!(search(&app, "coffee zzzqx").await.is_empty());
                assert_eq!(search(&app, "caffeine decaf").await, ["KB0000001"]);
                assert!(search(&app, "caffeine monitors").await.is_empty());
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_substring_still_matches() {
            seeded_pg(|app, _| async move {
                assert_eq!(search(&app, "eeting roo").await, ["KB0000012"], "a partial word");
                assert_eq!(search(&app, "3%").await, ["KB0000002"], "% literally");
                assert!(search(&app, "_").await.is_empty(), "_ literally");
                assert!(search(&app, "\\").await.is_empty(), "backslash literally");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_short_or_stop_words_fall_back_to_substring() {
            seeded_pg(|app, _| async move {
                assert_eq!(search(&app, "It is").await, ["KB0000012"], "only short words");
                assert_eq!(search(&app, "before it").await, ["KB0000010"], "a stop word and a short word");
                assert!(search(&app, "the and").await.is_empty(), "stop words that aren't a substring");
                assert!(search(&app, "PC").await.is_empty());
                assert_eq!(search(&app, "P1").await, ["KB0000014"], "a short word as a substring");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_combines_with_category() {
            seeded_pg(|app, _| async move {
                let (_, body) = get_json(app.clone(), "/api/kb/articles?q=caffeine&category=power-and-caffeine").await;
                assert_eq!(numbers(&body), ["KB0000001"]);
                let (_, body) = get_json(app.clone(), "/api/kb/articles?q=caffeine&category=peripherals").await;
                assert!(numbers(&body).is_empty());
                let (_, body) = get_json(app, "/api/kb/articles?q=human&category=peripherals").await;
                let mut found = numbers(&body);
                found.sort();
                assert_eq!(found, ["KB0000012", "KB0000013"]);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_operator_and_quote_characters_in_q_are_ignored() {
            seeded_pg(|app, pool| async move {
                for q in [
                    "coffee & !boot", "coffee | tea", "(coffee)", "coffee:*", "'coffee'", "\"coffee\"", "coffee <-> boot",
                    "-- coffee", "coffee\\boot", "or or or", "coffee or", "or coffee", "'; DROP TABLE kb_article; --",
                    "!!!", "&|!():*'\"<->--\\", "-coffee", "coffee OR -boot", "\"", "'", "(", "<->",
                ] {
                    search(&app, q).await;
                }
                assert_eq!(search(&app, "coffee & !boot").await, ["KB0000001"], "operators are ignored: both words");
                assert_eq!(search(&app, "-coffee").await.first().map(String::as_str), Some("KB0000001"), "no negation");
                let count: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article").fetch_one(&pool).await.unwrap();
                assert_eq!(count, 14);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_uses_at_most_12_terms() {
            seeded_pg(|app, _| async move {
                let twelve = "human will not boot before coffee symptoms response greetings resolution apply wait";
                assert_eq!(match_terms(twelve).len(), 12);
                let q = format!("{twelve} zzzqx");
                assert!(q.chars().count() <= MAX_QUERY_CHARS);
                assert_eq!(search(&app, &q).await, ["KB0000001"], "the 13th term is dropped");
                assert!(search(&app, &format!("zzzqx {twelve}")).await.is_empty(), "the 1st term is kept");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_search_reads_only_published_live_content() {
            seeded_pg(|app, pool| async move {
                // An unpublished article with a unique word in its live content.
                pool.execute("UPDATE kb_article SET published = false, cause = 'Quetzalcoatlus.' WHERE id = 3").await.unwrap();
                // A pending and a held revision of KB0000002, and a draft of KB0000004, each with a unique word.
                for (article, revision, status, word) in
                    [(2, Some(2), "pending", "xylophonic"), (2, Some(3), "held", "zeppelinish"), (4, None, "draft", "bandicoot")]
                {
                    sqlx::query(
                        "INSERT INTO kb_revision (article_id, revision, author_subject, author_name, title, category, summary, \
                                                  applies_to, symptoms, cause, resolution, status) \
                         SELECT id, $2, 'test:author', 'Author', title, category, summary, applies_to, symptoms, $4, \
                                resolution, $3 FROM kb_article WHERE id = $1",
                    )
                    .bind(article)
                    .bind(revision)
                    .bind(status)
                    .bind(word)
                    .execute(&pool)
                    .await
                    .unwrap();
                }
                for q in ["Quetzalcoatlus", "xylophonic", "zeppelinish", "bandicoot", "Human stuck"] {
                    assert!(search(&app, q).await.is_empty(), "{q}");
                }
                // Approval (as moderation does) makes the pending text live, and only that text.
                pool.execute(
                    "UPDATE kb_article a SET cause = r.cause, live_revision_id = r.id \
                     FROM kb_revision r WHERE r.status = 'pending' AND a.id = r.article_id",
                )
                .await
                .unwrap();
                assert_eq!(search(&app, "xylophonic").await, ["KB0000002"]);
                assert!(search(&app, "digestion").await.is_empty(), "the replaced Cause no longer matches");
                assert!(search(&app, "zeppelinish").await.is_empty());
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_69_a_search_is_not_a_view() {
            seeded_pg(|app, pool| async move {
                let views = "SELECT sum(views)::bigint FROM kb_article";
                let before: i64 = sqlx::query_scalar(views).fetch_one(&pool).await.unwrap();
                for q in ["caffeine", "coffee human", "eeting roo"] {
                    assert!(!search(&app, q).await.is_empty(), "{q}");
                }
                let after: i64 = sqlx::query_scalar(views).fetch_one(&pool).await.unwrap();
                assert_eq!(before, after);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_70_title_outranks_summary_outranks_body() {
            let articles: Vec<Full> = vec![
                (art(1, "peripherals", 10, "Gadget outage", "Nothing here."), "", "Nothing.", "", "", None),
                (art(2, "peripherals", 20, "Something else", "The gadget broke."), "", "Nothing.", "", "", None),
                (art(3, "peripherals", 30, "Another thing", "Nothing here either."), "", "The gadget hums.", "", "", None),
                (art(4, "peripherals", 40, "Yet another", "Still nothing."), "", "", "", "Unplug the gadget.", None),
                (art(5, "peripherals", 50, "Unrelated", "Unrelated."), "", "Unrelated.", "", "", None),
            ];
            full_pg(articles, |app| async move {
                assert_eq!(search(&app, "gadgets").await, ["KB0000001", "KB0000002", "KB0000003", "KB0000004"]);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_70_full_text_matches_come_before_substring_only_matches() {
            let articles: Vec<Full> = vec![
                (art(1, "peripherals", 999, "The Megadgetron", "A substring hit only."), "", "", "", "", None),
                (art(2, "peripherals", 1, "Plain", "Plain."), "", "", "", "", Some("A gadget, once.")),
                (art(3, "peripherals", 500, "Supergadget", "Another substring hit."), "", "", "", "", None),
            ];
            full_pg(articles, |app| async move {
                assert_eq!(search(&app, "gadget").await, ["KB0000002", "KB0000001", "KB0000003"]);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_70_ties_order_by_views_then_id() {
            let same = |id, views| (art(id, "peripherals", views, "Widget fault", "Same."), "", "", "", "", None);
            let articles: Vec<Full> = vec![same(1, 5), same(2, 9), same(3, 9), same(4, 1)];
            full_pg(articles, |app| async move {
                assert_eq!(search(&app, "widget").await, ["KB0000002", "KB0000003", "KB0000001", "KB0000004"]);
                assert_eq!(search(&app, "dget fa").await, ["KB0000002", "KB0000003", "KB0000001", "KB0000004"], "substring");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_70_without_q_the_order_is_unchanged() {
            seeded_pg(|app, _| async move {
                let mut expected = seed();
                expected.sort_by(|a, b| b.views.cmp(&a.views).then(a.id.cmp(&b.id)));
                let expected: Vec<String> = expected.iter().map(Article::number).collect();
                let (_, body) = get_json(app.clone(), "/api/kb/articles").await;
                assert_eq!(numbers(&body), expected);
                let (_, body) = get_json(app, "/api/kb/articles?q=%20%20").await;
                assert_eq!(numbers(&body), expected, "a blank q is no q");
            })
            .await
        }

        /// #109 (CHG-043 L1): with no full-text terms, the list skips the full-text document and `ts_rank`, and
        /// returns exactly what the full-text query returns with no terms.
        #[tokio::test]
        async fn ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order() {
            seeded_pg(|_, pool| async move {
                // Ties in views, so the id tiebreak is exercised too.
                pool.execute("UPDATE kb_article SET views = 7 WHERE id IN (2, 5, 9, 12)").await.unwrap();
                let repo = PgKbRepository::new(pool.clone());
                let filter = |q: Option<&str>, category: Option<&str>| ArticleFilter {
                    q: q.map(str::to_owned),
                    category: category.map(str::to_owned),
                };
                for f in [
                    filter(None, None),
                    filter(None, Some("peripherals")),
                    filter(Some("It is"), None),
                    filter(Some("PC"), None),
                    filter(Some("e"), None),
                    filter(Some("e"), Some("peripherals")),
                ] {
                    assert!(f.q.as_deref().map(match_terms).unwrap_or_default().is_empty(), "{f:?} has no terms");
                    let got = repo.articles(&f).await.unwrap();
                    let full_text: Vec<ArticleRow> = sqlx::query_as(SEARCH_SQL)
                        .bind(f.category.as_deref())
                        // SEARCH_SQL always has a bound pattern (AC-001-77); "%%" matches every title.
                        .bind(like_contains(f.q.as_deref().unwrap_or("")))
                        .bind(None::<String>)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    let full_text: Vec<Article> = full_text.into_iter().map(|r| article_from_row(r).unwrap()).collect();
                    assert_eq!(got, full_text, "{f:?}");
                    let mut by_views = got.clone();
                    by_views.sort_by(|a, b| b.views.cmp(&a.views).then(a.id.cmp(&b.id)));
                    assert_eq!(got, by_views, "{f:?}: views descending, then id");
                }
                assert!(!repo.articles(&filter(None, None)).await.unwrap().is_empty());
                // The plan for the no-terms query builds no full-text document.
                let plan: Vec<String> = sqlx::query_scalar(&format!("EXPLAIN (VERBOSE) {LIST_SQL}"))
                    .bind(None::<String>)
                    .bind(None::<String>)
                    .fetch_all(&pool)
                    .await
                    .unwrap();
                let plan = plan.join("\n");
                for word in ["to_tsvector", "ts_rank", "websearch_to_tsquery"] {
                    assert!(!plan.contains(word), "{word} in the plan:\n{plan}");
                }
            })
            .await
        }

        // ---- CHG-069: the full-text index (AC-001-76 to AC-001-78) ----

        /// Today's (pre-CHG-069) match statement, kept as the oracle for AC-001-77.
        const OLD_MATCH_SQL: &str = r"WITH q AS (SELECT websearch_to_tsquery('english', $1) AS query)
              SELECT a.id, a.title, a.category, a.summary, a.views, a.published
              FROM kb_article a
              CROSS JOIN q
              CROSS JOIN LATERAL (
                  SELECT setweight(to_tsvector('english', a.title), 'A')
                      || setweight(to_tsvector('english', a.summary), 'B')
                      || setweight(to_tsvector('english', a.symptoms), 'C') AS doc
              ) d
              WHERE a.published AND d.doc @@ q.query
              ORDER BY ts_rank(d.doc, q.query) DESC, a.views DESC, a.id
              LIMIT $2";

        /// Today's (pre-CHG-069) search statement, kept as the oracle for AC-001-77.
        const OLD_SEARCH_SQL: &str = r"WITH parsed AS (SELECT websearch_to_tsquery('english', $3::text) AS query),
         q AS (SELECT CASE WHEN numnode(query) > 0 THEN query END AS query FROM parsed)
    SELECT a.id, a.title, a.category, a.summary, a.views, a.published
    FROM kb_article a
    CROSS JOIN q
    CROSS JOIN LATERAL (
        SELECT setweight(to_tsvector('english', a.title), 'A')
            || setweight(to_tsvector('english', a.summary), 'B')
            || setweight(to_tsvector('english', a.symptoms), 'C')
            || setweight(to_tsvector('english', concat_ws(' ', a.applies_to, a.cause, a.resolution, a.note)), 'D')
            AS doc
    ) d
    CROSS JOIN LATERAL (SELECT coalesce(d.doc @@ q.query, false) AS full_text) m
    WHERE a.published
      AND ($1::text IS NULL OR a.category = $1)
      AND ($2::text IS NULL OR m.full_text OR a.title ILIKE $2 ESCAPE '\' OR a.summary ILIKE $2 ESCAPE '\')
    ORDER BY m.full_text DESC,
             CASE WHEN m.full_text THEN ts_rank(d.doc, q.query) ELSE 0 END DESC,
             a.views DESC,
             a.id";

        /// Rows whose stored documents differ from the expressions today's statements build.
        const STALE_DOCS_SQL: &str = r"SELECT count(*) FROM kb_article a
            WHERE a.match_doc IS DISTINCT FROM (setweight(to_tsvector('english', a.title), 'A')
                    || setweight(to_tsvector('english', a.summary), 'B')
                    || setweight(to_tsvector('english', a.symptoms), 'C'))
               OR a.search_doc IS DISTINCT FROM (setweight(to_tsvector('english', a.title), 'A')
                    || setweight(to_tsvector('english', a.summary), 'B')
                    || setweight(to_tsvector('english', a.symptoms), 'C')
                    || setweight(to_tsvector('english', concat_ws(' ', a.applies_to, a.cause, a.resolution, a.note)), 'D'))";

        const INDEX_MIGRATION: i64 = 20261227000001;

        /// Extra articles beside the seed: with and without a note, an empty note, empty sections, unpublished.
        async fn add_varied_articles(pool: &PgPool) {
            pool.execute(
                r"INSERT INTO kb_article (title, summary, category, views, published, applies_to, symptoms, cause, resolution, note) VALUES
                    ('Coffee machine sulks', 'The human waits for coffee.', 'power-and-caffeine', 40, true, 'Kitchens', 'Hissing.', 'Scale.', 'Descale it.', NULL),
                    ('Monitor glare', 'Too bright at noon.', 'peripherals', 40, true, '', '', '', '', ''),
                    ('Booting the human', 'A slow boot every morning.', 'power-and-caffeine', 7, true, 'Mornings', 'Booting stalls.', 'Sleep debt.', 'Coffee, then wait.', 'Decaf will not help.'),
                    ('Secret coffee draft', 'Unpublished coffee notes.', 'power-and-caffeine', 99999, false, '', 'coffee', 'coffee', 'coffee', 'coffee'),
                    ('The \_% wildcard', 'Percent % and underscore _ in text.', 'peripherals', 3, true, 'x', 'y', 'z', 'w', NULL)",
            )
            .await
            .unwrap();
        }

        #[tokio::test]
        async fn ac_001_76_documents_equal_todays_expressions() {
            seeded_pg(|_, pool| async move {
                add_varied_articles(&pool).await;
                let stale: i64 = sqlx::query_scalar(STALE_DOCS_SQL).fetch_one(&pool).await.unwrap();
                assert_eq!(stale, 0, "every stored document equals today's expression");
                let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM kb_article WHERE match_doc IS NOT NULL AND search_doc IS NOT NULL")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                assert_eq!(rows, 19, "the 14 seed articles and 5 more, each with both documents");
                // No code can write the columns.
                assert!(pool.execute("UPDATE kb_article SET match_doc = to_tsvector('x') WHERE id = 1").await.is_err());
                assert!(pool.execute("UPDATE kb_article SET search_doc = to_tsvector('x') WHERE id = 1").await.is_err());
            })
            .await
        }

        async fn kb_shape(pool: &PgPool) -> (Vec<(i32, String, String)>, Vec<(String, String)>, Vec<(String, String)>) {
            let docs = sqlx::query_as("SELECT id, match_doc::text, search_doc::text FROM kb_article ORDER BY id")
                .fetch_all(pool)
                .await
                .unwrap();
            let indexes = sqlx::query_as(
                "SELECT indexname::text, indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'kb_article' ORDER BY 1",
            )
            .fetch_all(pool)
            .await
            .unwrap();
            let columns = sqlx::query_as(
                "SELECT column_name::text, coalesce(generation_expression, '') FROM information_schema.columns \
                 WHERE table_schema = current_schema() AND table_name = 'kb_article' ORDER BY 1",
            )
            .fetch_all(pool)
            .await
            .unwrap();
            (docs, indexes, columns)
        }

        #[tokio::test]
        async fn ac_001_76_the_migration_replays_cleanly() {
            seeded_pg(|_, pool| async move {
                add_varied_articles(&pool).await;
                let before = kb_shape(&pool).await;
                let migration = MIGRATOR.iter().find(|m| m.version == INDEX_MIGRATION).expect("the index migration");
                sqlx::raw_sql(&migration.sql).execute(&pool).await.unwrap();
                sqlx::raw_sql(&migration.sql).execute(&pool).await.unwrap();
                assert_eq!(kb_shape(&pool).await, before);
                let stale: i64 = sqlx::query_scalar(STALE_DOCS_SQL).fetch_one(&pool).await.unwrap();
                assert_eq!(stale, 0);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_76_indexes_are_partial_on_published() {
            seeded_pg(|_, pool| async move {
                let (_, indexes, _) = kb_shape(&pool).await;
                let def = |name: &str| {
                    indexes.iter().find(|(n, _)| n == name).map(|(_, d)| d.clone()).unwrap_or_else(|| panic!("{name} missing: {indexes:?}"))
                };
                let m = def("kb_article_match_doc");
                assert!(m.contains("USING gin (match_doc) WHERE published"), "{m}");
                let s = def("kb_article_search_doc");
                assert!(s.contains("USING gin (search_doc) WHERE published"), "{s}");
                let t = def("kb_article_title_summary_trgm");
                assert!(t.contains("USING gin (title public.gin_trgm_ops, summary public.gin_trgm_ops) WHERE published"), "{t}");
                let schema: String = sqlx::query_scalar("SELECT n.nspname::text FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                assert_eq!(schema, "public", "the extension lives outside the test's schema");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_76_documents_follow_approval_and_restore() {
            seeded_pg(|app, pool| async move {
                let repo = PgKbRepository::new(pool.clone());
                let find = |text: &'static str| {
                    let repo = repo.clone();
                    async move { repo.matching_articles(&match_terms(text)).await.unwrap().iter().map(Article::number).collect::<Vec<_>>() }
                };
                // Two revisions of KB0000002, each with its own word in the summary (matches) and the cause (search).
                let revision = |n: i32, summary: &'static str, cause: &'static str| {
                    let pool = pool.clone();
                    async move {
                        sqlx::query_scalar::<_, i64>(
                            "INSERT INTO kb_revision (article_id, revision, author_subject, author_name, title, category, \
                                                      summary, applies_to, symptoms, cause, resolution, status) \
                             SELECT id, $1, 'test:author', 'Author', title, category, $2, applies_to, symptoms, $3, \
                                    resolution, 'pending' FROM kb_article WHERE id = 2 RETURNING id",
                        )
                        .bind(n)
                        .bind(summary)
                        .bind(cause)
                        .fetch_one(&pool)
                        .await
                        .unwrap()
                    }
                };
                let first = revision(2, "A quokkaflux summary.", "Platypoidal cause.").await;
                let second = revision(3, "A wombatique summary.", "Echidnoid cause.").await;
                // Approval and restore both copy a revision's text into the article, as moderation does.
                let make_live = |id: i64| {
                    let pool = pool.clone();
                    async move {
                        sqlx::query(
                            "UPDATE kb_article a SET title = r.title, category = r.category, summary = r.summary, \
                                    applies_to = r.applies_to, symptoms = r.symptoms, cause = r.cause, \
                                    resolution = r.resolution, note = r.note, published = true, live_revision_id = r.id, \
                                    updated_at = now() \
                             FROM kb_revision r WHERE r.id = $1 AND a.id = r.article_id",
                        )
                        .bind(id)
                        .execute(&pool)
                        .await
                        .unwrap();
                    }
                };
                let live = |app: Router| async move {
                    let mut words = Vec::new();
                    for (m, s) in [("quokkaflux", "platypoidal"), ("wombatique", "echidnoid")] {
                        words.push((!find(m).await.is_empty(), !search(&app, s).await.is_empty()));
                    }
                    words
                };
                assert_eq!(live(app.clone()).await, [(false, false), (false, false)], "pending text never matches");
                make_live(first).await;
                assert_eq!(find("quokkaflux").await, ["KB0000002"]);
                assert_eq!(search(&app, "platypoidal").await, ["KB0000002"]);
                assert_eq!(live(app.clone()).await, [(true, true), (false, false)], "approved");
                make_live(second).await;
                assert_eq!(live(app.clone()).await, [(false, false), (true, true)], "a later approval replaces the text");
                make_live(first).await;
                assert_eq!(live(app.clone()).await, [(true, true), (false, false)], "restored");
                let stale: i64 = sqlx::query_scalar(STALE_DOCS_SQL).fetch_one(&pool).await.unwrap();
                assert_eq!(stale, 0);
                // A view or feedback leaves the documents as they are.
                let doc = "SELECT search_doc::text FROM kb_article WHERE id = 2";
                let before: String = sqlx::query_scalar(doc).fetch_one(&pool).await.unwrap();
                repo.view_article(2).await.unwrap().unwrap();
                assert!(repo.record_feedback(2, true).await.unwrap());
                let after: String = sqlx::query_scalar(doc).fetch_one(&pool).await.unwrap();
                assert_eq!(before, after);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_77_indexed_statements_return_what_the_old_ones_did() {
            seeded_pg(|_, pool| async move {
                add_varied_articles(&pool).await;
                // Ties in views, so the tiebreaks are compared too.
                pool.execute("UPDATE kb_article SET views = 7 WHERE id IN (2, 5, 9, 12)").await.unwrap();
                let repo = PgKbRepository::new(pool.clone());
                let twelve = "coffee human boot printer monitor password meeting caffeine reboot email update wifi";
                let texts = [
                    "My human will not boot before coffee",
                    "booting boots booted",
                    "the and of it is",
                    "coffee & !human | (boot) \"printer\" <-> 'wifi':*",
                    twelve,
                    &format!("zzzqx {twelve}") as &str,
                    "eeting roo",
                    "zzzqx nothing matches here",
                    "Secret coffee draft",
                    "coffee human",
                    "decaf",
                    "wildcard % _",
                ];
                for text in texts {
                    let terms = match_terms(text);
                    let old: Vec<ArticleRow> = sqlx::query_as(OLD_MATCH_SQL)
                        .bind(terms.join(" or "))
                        .bind(MATCH_LIMIT as i64)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    let old: Vec<Article> = old.into_iter().map(|r| article_from_row(r).unwrap()).collect();
                    if !terms.is_empty() {
                        assert_eq!(repo.matching_articles(&terms).await.unwrap(), old, "match {text:?}");
                    }
                    for category in [None, Some("power-and-caffeine"), Some("peripherals")] {
                        let filter = ArticleFilter { q: Some(text.to_owned()), category: category.map(str::to_owned) };
                        let joined = Some(terms.join(" ")).filter(|_| !terms.is_empty());
                        let old: Vec<ArticleRow> = sqlx::query_as(OLD_SEARCH_SQL)
                            .bind(category)
                            .bind(like_contains(text))
                            .bind(joined)
                            .fetch_all(&pool)
                            .await
                            .unwrap();
                        let old: Vec<Article> = old.into_iter().map(|r| article_from_row(r).unwrap()).collect();
                        assert_eq!(repo.articles(&filter).await.unwrap(), old, "search {text:?} in {category:?}");
                    }
                }
            })
            .await
        }

        /// The JSON plan of `sql`: custom (bound values, extended protocol) or generic (`GENERIC_PLAN`, unbound).
        async fn custom_plan<'q>(pool: &PgPool, query: sqlx::query::Query<'q, sqlx::Postgres, sqlx::postgres::PgArguments>) -> Value {
            use sqlx::Row;
            let row = query.fetch_one(pool).await.unwrap();
            serde_json::from_str(&row.try_get_unchecked::<String, _>(0).unwrap()).unwrap()
        }

        async fn generic_plan(pool: &PgPool, sql: &str) -> Value {
            use sqlx::Row;
            let row = sqlx::raw_sql(&format!("EXPLAIN (GENERIC_PLAN, VERBOSE, FORMAT JSON) {sql}")).fetch_one(pool).await.unwrap();
            serde_json::from_str(&row.try_get_unchecked::<String, _>(0).unwrap()).unwrap()
        }

        /// Every plan node, depth first.
        fn plan_nodes(plan: &Value) -> Vec<Value> {
            fn walk(node: &Value, out: &mut Vec<Value>) {
                out.push(node.clone());
                for child in node["Plans"].as_array().into_iter().flatten() {
                    walk(child, out);
                }
            }
            let mut out = Vec::new();
            walk(&plan[0]["Plan"], &mut out);
            out
        }

        fn index_scans(node: &Value) -> Vec<String> {
            plan_nodes(&serde_json::json!([{ "Plan": node }]))
                .iter()
                .filter(|n| n["Node Type"] == "Bitmap Index Scan")
                .map(|n| n["Index Name"].as_str().unwrap_or_default().to_owned())
                .collect()
        }

        fn assert_no_scan_or_document(plan: &Value) {
            let text = plan.to_string();
            assert!(!text.contains("to_tsvector"), "a document is built: {text}");
            for n in plan_nodes(plan) {
                assert!(!(n["Node Type"] == "Seq Scan" && n["Relation Name"] == "kb_article"), "a Seq Scan on kb_article: {text}");
            }
        }

        /// 2,000 synthetic published articles and 200 unpublished, from the seed's words and rarer ones, then VACUUM ANALYZE.
        async fn synthetic_kb<F, Fut>(test: F)
        where
            F: FnOnce(PgPool) -> Fut + Send + 'static,
            Fut: std::future::Future<Output = ()> + Send + 'static,
        {
            seeded_pg(|_, pool| async move {
                pool.execute(
                    r"WITH words AS (
                          SELECT array_agg(DISTINCT w ORDER BY w) AS w
                          FROM kb_article, regexp_split_to_table(lower(title || ' ' || summary || ' ' || symptoms), '[^a-z]+') AS w
                          WHERE length(w) >= 3
                      ),
                      cats AS (SELECT array_agg(slug ORDER BY slug) AS c FROM kb_category)
                      INSERT INTO kb_article (title, summary, category, views, published, applies_to, symptoms, cause, resolution, note)
                      SELECT 'Synthetic ' || CASE WHEN g % 4 = 0 THEN w[1 + g % array_length(w, 1)] ELSE 'r' || md5(g || 't') END
                                 || ' r' || md5(g::text),
                             'About r' || md5(g || 's') || ' and '
                                 || CASE WHEN g % 4 = 1 THEN w[1 + (g * 7) % array_length(w, 1)] ELSE 'r' || md5(g || 'u') END || '.',
                             c[1 + g % array_length(c, 1)],
                             g % 97,
                             g <= 2000,
                             'r' || md5(g || 'a'),
                             'r' || md5(g || 'y') || ' ' || CASE WHEN g % 4 = 2 THEN w[1 + (g * 13) % array_length(w, 1)] ELSE 'r' || md5(g || 'v') END,
                             -- About 1,300 characters an article, as in the proposal's measurements.
                             (SELECT string_agg('r' || md5(g || 'c' || k), ' ') FROM generate_series(1, 18) AS k),
                             (SELECT string_agg('r' || md5(g || 'e' || k), ' ') FROM generate_series(1, 18) AS k),
                             CASE WHEN g % 3 = 0 THEN NULL ELSE 'r' || md5(g || 'n') END
                      FROM generate_series(1, 2200) AS g, words, cats",
                )
                .await
                .unwrap();
                // VACUUM moves the new rows out of the GIN pending lists (as autovacuum does), and ANALYZE counts them.
                pool.execute("VACUUM ANALYZE kb_article").await.unwrap();
                test(pool).await
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_78_match_plan_uses_the_match_index() {
            synthetic_kb(|pool| async move {
                let terms = match_terms("My human will not boot before coffee").join(" or ");
                let explain = format!("EXPLAIN (VERBOSE, FORMAT JSON) {MATCH_SQL}");
                let custom = custom_plan(
                    &pool,
                    sqlx::query(&explain)
                        .bind(terms)
                        .bind(MATCH_LIMIT as i64),
                )
                .await;
                let generic = generic_plan(&pool, MATCH_SQL).await;
                for (kind, plan) in [("custom", &custom), ("generic", &generic)] {
                    let scans = index_scans(&plan[0]["Plan"]);
                    assert!(scans.contains(&"kb_article_match_doc".to_owned()), "{kind}: {plan}");
                    assert_no_scan_or_document(plan);
                }
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_78_search_plan_uses_the_search_and_trigram_indexes() {
            synthetic_kb(|pool| async move {
                let q = "coffee human";
                let explain = format!("EXPLAIN (VERBOSE, FORMAT JSON) {SEARCH_SQL}");
                let custom = custom_plan(
                    &pool,
                    sqlx::query(&explain)
                        .bind(None::<String>)
                        .bind(like_contains(q))
                        .bind(match_terms(q).join(" ")),
                )
                .await;
                let generic = generic_plan(&pool, SEARCH_SQL).await;
                for (kind, plan) in [("custom", &custom), ("generic", &generic)] {
                    let or = plan_nodes(plan).into_iter().find(|n| n["Node Type"] == "BitmapOr").unwrap_or_else(|| panic!("{kind}: no BitmapOr: {plan}"));
                    let scans = index_scans(&or);
                    assert!(scans.contains(&"kb_article_search_doc".to_owned()), "{kind}: {scans:?}");
                    assert!(scans.contains(&"kb_article_title_summary_trgm".to_owned()), "{kind}: {scans:?}");
                    assert_no_scan_or_document(plan);
                }
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_78_number_plan_uses_the_primary_key() {
            synthetic_kb(|pool| async move {
                let id: i32 = sqlx::query_scalar("SELECT id FROM kb_article WHERE published AND title LIKE 'Synthetic %' ORDER BY id DESC LIMIT 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
                let explain = format!("EXPLAIN (VERBOSE, FORMAT JSON) {NUMBER_SQL}");
                let custom = custom_plan(&pool, sqlx::query(&explain).bind(id).bind(None::<String>)).await;
                let generic = generic_plan(&pool, NUMBER_SQL).await;
                for (kind, plan) in [("custom", &custom), ("generic", &generic)] {
                    let pkey = plan_nodes(plan)
                        .into_iter()
                        .any(|n| n["Node Type"] == "Index Scan" && n["Index Name"] == "kb_article_pkey");
                    assert!(pkey, "{kind}: no Index Scan on kb_article_pkey: {plan}");
                    assert_no_scan_or_document(plan);
                }
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_77_no_statement_builds_a_document() {
            for sql in [MATCH_SQL, SEARCH_SQL] {
                assert!(!sql.contains("to_tsvector"), "{sql}");
                assert!(!sql.contains("$2::text IS NULL"), "{sql}");
            }
            assert!(!SEARCH_SQL.contains("coalesce(a.search_doc @@ q.query, false) OR"), "the WHERE has no coalesce");
            seeded_pg(|_, pool| async move {
                for sql in [MATCH_SQL, SEARCH_SQL] {
                    let plan = generic_plan(&pool, sql).await;
                    assert!(!plan.to_string().contains("to_tsvector"), "{plan}");
                }
            })
            .await
        }

        #[derive(Clone, Default)]
        struct Capture(Arc<std::sync::Mutex<Vec<u8>>>);

        impl std::io::Write for Capture {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(buf);
                Ok(buf.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        #[tokio::test(flavor = "current_thread")]
        async fn ac_001_59_match_text_is_never_logged() {
            use tracing_subscriber::fmt::format::FmtSpan;
            let capture = Capture::default();
            let writer = capture.clone();
            let subscriber = tracing_subscriber::fmt()
                .json()
                .with_span_events(FmtSpan::FULL)
                .with_max_level(tracing::Level::TRACE)
                .with_writer(move || writer.clone())
                .finish();
            let _guard = crate::test_tracing::set_default(subscriber);
            let marker = "zebraquokkamarker";
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool.clone())))
                        .layer(tower_http::trace::TraceLayer::new_for_http());
                    let json = Some("application/json");
                    let cases: Vec<(Option<&str>, String, u16)> = vec![
                        (json, serde_json::json!({ "text": format!("{marker} coffee") }).to_string(), 200),
                        (Some("text/plain"), serde_json::json!({ "text": marker }).to_string(), 415),
                        (json, serde_json::json!({ "text": marker.repeat(200) }).to_string(), 413),
                        (json, serde_json::json!({ "text": marker, "extra": marker }).to_string(), 400),
                        (json, serde_json::json!({ "text": [marker] }).to_string(), 400),
                        (json, serde_json::json!({ "text": marker.repeat(8) }).to_string(), 400),
                    ];
                    for (ct, body, expected) in cases {
                        let (status, _, v) = matches::post(&app, ct, body).await;
                        assert_eq!(status, expected, "{v}");
                        assert!(!v.to_string().contains(marker), "the response never echoes the text: {v}");
                    }
                    // A failing query: the error log line names the failure, never the text.
                    pool.close().await;
                    let (status, _, v) = matches::post(&app, json, serde_json::json!({ "text": marker }).to_string()).await;
                    assert_eq!(status, 500);
                    assert!(!v.to_string().contains(marker));
                })
                .await;
            let log = String::from_utf8_lossy(&capture.0.lock().unwrap()).into_owned();
            assert!(!log.contains(marker), "the match text was logged: {log}");
        }

        /// `q` through the list route, as numbers.
        async fn list(app: &Router, query: &str) -> Vec<String> {
            let (status, body) = get_json(app.clone(), &format!("/api/kb/articles?{query}")).await;
            assert_eq!(status, 200, "{query}: {body}");
            numbers(&body)
        }

        /// What `SEARCH_SQL` alone returns for `q`, as numbers: the search without the number lookup.
        async fn search_only(pool: &PgPool, q: &str, category: Option<&str>) -> Vec<String> {
            let rows: Vec<ArticleRow> = sqlx::query_as(SEARCH_SQL)
                .bind(category)
                .bind(like_contains(q))
                .bind(match_terms(q).join(" "))
                .fetch_all(pool)
                .await
                .unwrap();
            rows.into_iter().map(|r| article_from_row(r).unwrap().number()).collect()
        }

        #[tokio::test]
        async fn ac_001_82_a_number_finds_its_article_first() {
            seeded_pg(|app, pool| async move {
                let found = list(&app, "q=KB0000001").await;
                let cites = search_only(&pool, "KB0000001", None).await;
                let mut sorted = cites.clone();
                sorted.sort();
                assert_eq!(sorted, ["KB0000003", "KB0000014"], "the seed articles that cite KB0000001");
                // AC-001-83: the number first, then the citing articles in AC-001-70's order.
                let expected: Vec<String> = std::iter::once("KB0000001".to_owned()).chain(cites).collect();
                assert_eq!(found, expected);
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_82_any_case_and_surrounding_whitespace() {
            seeded_pg(|app, _| async move {
                for q in ["q=kb0000001", "q=Kb0000001", "q=kB0000001", "q=%20kb0000001%20", "q=KB0000001%09"] {
                    assert_eq!(list(&app, q).await.first().map(String::as_str), Some("KB0000001"), "{q}");
                }
                assert_eq!(list(&app, "q=kb0000007").await, ["KB0000007"], "an article nothing cites");
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_82_not_a_whole_number_gets_no_lookup() {
            seeded_pg(|app, pool| async move {
                for q in [
                    "KB000000", "KB00000012", "KB 0000001", "KB-0000001", "#KB0000001", "KB0000001 coffee",
                    "KB\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF10}\u{FF11}",
                ] {
                    let found = list(&app, &format!("q={}", enc(q))).await;
                    assert!(!found.contains(&"KB0000001".to_owned()), "{q:?}: {found:?}");
                    if !match_terms(q).is_empty() {
                        assert_eq!(found, search_only(&pool, q, None).await, "{q:?}: today's answer");
                    }
                }
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_82_combines_with_category() {
            seeded_pg(|app, _| async move {
                assert_eq!(list(&app, "q=KB0000001&category=power-and-caffeine").await.first().map(String::as_str), Some("KB0000001"));
                let other = list(&app, "q=KB0000001&category=sleep-and-firmware").await;
                assert_eq!(other, ["KB0000003"], "only the citing article in that category");
                assert!(list(&app, "q=KB0000001&category=peripherals").await.is_empty());
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_82_unpublished_or_missing_numbers_add_nothing() {
            seeded_pg(|app, pool| async move {
                assert!(list(&app, "q=KB0009999").await.is_empty(), "an unused number");
                assert!(list(&app, "q=KB0000000").await.is_empty(), "number zero");
                pool.execute("UPDATE kb_article SET published = false WHERE id = 7").await.unwrap();
                assert!(list(&app, "q=KB0000007").await.is_empty(), "the same answer as an unused number");
                pool.execute("UPDATE kb_article SET published = false WHERE id = 1").await.unwrap();
                assert_eq!(list(&app, "q=KB0000001").await, search_only(&pool, "KB0000001", None).await, "only the citing articles");
                assert!(!list(&app, "q=kb0000001").await.contains(&"KB0000001".to_owned()));
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_82_a_number_search_is_not_a_view() {
            seeded_pg(|app, pool| async move {
                let views = || {
                    let pool = pool.clone();
                    async move { sqlx::query_scalar::<_, i64>("SELECT views FROM kb_article WHERE id = 1").fetch_one(&pool).await.unwrap() }
                };
                let before = views().await;
                for _ in 0..3 {
                    assert_eq!(list(&app, "q=KB0000001").await.first().map(String::as_str), Some("KB0000001"));
                }
                assert_eq!(views().await, before);
                let (_, body) = get_json(app, "/api/kb/articles?q=KB0000001").await;
                assert_eq!(body[0]["views"].as_i64(), Some(before));
            })
            .await
        }

        #[tokio::test]
        async fn ac_001_83_the_article_is_never_listed_twice() {
            seeded_pg(|app, pool| async move {
                pool.execute("UPDATE kb_article SET resolution = resolution || E'\\n\\nCite as KB0000001.' WHERE id = 1")
                    .await
                    .unwrap();
                assert!(search_only(&pool, "KB0000001", None).await.contains(&"KB0000001".to_owned()), "it matches by full text too");
                let found = list(&app, "q=KB0000001").await;
                assert_eq!(found.first().map(String::as_str), Some("KB0000001"));
                assert_eq!(found.iter().filter(|n| *n == "KB0000001").count(), 1, "{found:?}");
                assert_eq!(found.len(), 3, "{found:?}");
            })
            .await
        }

        #[tokio::test(flavor = "current_thread")]
        async fn ac_001_69_search_text_is_never_logged() {
            use tracing_subscriber::fmt::format::FmtSpan;
            let capture = Capture::default();
            let writer = capture.clone();
            let subscriber = tracing_subscriber::fmt()
                .json()
                .with_span_events(FmtSpan::FULL)
                .with_max_level(tracing::Level::TRACE)
                .with_writer(move || writer.clone())
                .finish();
            let _guard = crate::test_tracing::set_default(subscriber);
            let marker = "zebraquokkasearch";
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool.clone())));
                    for q in [format!("{marker} coffee"), format!("coffee {marker}"), marker.to_owned()] {
                        let (status, body) = get_json(app.clone(), &format!("/api/kb/articles?q={}", enc(&q))).await;
                        assert_eq!(status, 200);
                        assert!(numbers(&body).is_empty());
                    }
                    // AC-001-82: a number search logs neither the text nor the number.
                    let (status, body) = get_json(app.clone(), "/api/kb/articles?q=kB0000013").await;
                    assert_eq!(status, 200);
                    assert_eq!(numbers(&body), ["KB0000013"]);
                    let (status, body) = get_json(app.clone(), &format!("/api/kb/articles?q={}", marker.repeat(6))).await;
                    assert_eq!(status, 400);
                    assert!(!body.to_string().contains(marker));
                    // A failing query: the error log line names the failure, never the text.
                    pool.close().await;
                    let (status, body) = get_json(app, &format!("/api/kb/articles?q={marker}")).await;
                    assert_eq!(status, 500, "{body}");
                    assert!(!body.to_string().contains(marker));
                })
                .await;
            let log = String::from_utf8_lossy(&capture.0.lock().unwrap()).into_owned();
            assert!(!log.contains(marker), "the search text was logged: {log}");
            assert!(!log.contains("0000013"), "the number search was logged: {log}");
        }

        #[tokio::test]
        async fn ac_001_20_unpublished_article_leaves_list_and_counts() {
            TestDb::create()
                .await
                .run(|url| async move {
                    let pool = connect_and_migrate(&url).await.unwrap();
                    let app = router(Arc::new(PgKbRepository::new(pool.clone())));
                    let (_, before) = get_json(app.clone(), "/api/kb/categories").await;
                    assert_eq!(before[0]["articleCount"], 3);

                    pool.execute("UPDATE kb_article SET published = false WHERE id = 1").await.unwrap();

                    let (_, body) = get_json(app.clone(), "/api/kb/articles").await;
                    assert!(!numbers(&body).contains(&"KB0000001".to_owned()));
                    assert_eq!(body.as_array().unwrap().len(), 13);
                    let (_, body) = get_json(app.clone(), "/api/kb/articles?q=coffee").await;
                    assert_eq!(numbers(&body), ["KB0000014"]);
                    let (_, after) = get_json(app, "/api/kb/categories").await;
                    assert_eq!(after[0]["slug"], "power-and-caffeine");
                    assert_eq!(after[0]["articleCount"], 2);
                    let total: u64 = after.as_array().unwrap().iter().map(|c| c["articleCount"].as_u64().unwrap()).sum();
                    assert_eq!(total, 13);
                })
                .await
        }
    }
}
