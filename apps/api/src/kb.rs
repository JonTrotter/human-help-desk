//! Knowledge Base (SPEC-001): list, search and category filter behind a `KbRepository` (Q150).
//! `PgKbRepository` is the real store (CHG-002, Q180). `InMemoryKbRepository` stays for web-free unit tests.

use std::{fmt, future::Future, sync::Arc};

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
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
    /// Published articles matching `filter` (title or summary contains `q`, ignoring case; category equals
    /// the slug), ordered by views descending, then by id.
    fn articles(&self, filter: &ArticleFilter) -> impl Future<Output = Result<Vec<Article>, RepoError>> + Send;

    /// The categories in display order, each with its count of published articles.
    fn categories(&self) -> impl Future<Output = Result<Vec<Category>, RepoError>> + Send;
}

#[cfg(test)]
pub struct InMemoryKbRepository {
    articles: Vec<Article>,
}

#[cfg(test)]
impl InMemoryKbRepository {
    pub fn new(articles: Vec<Article>) -> Self {
        Self { articles }
    }

    pub fn seeded() -> Self {
        Self::new(seed())
    }
}

#[cfg(test)]
impl KbRepository for InMemoryKbRepository {
    async fn articles(&self, filter: &ArticleFilter) -> Result<Vec<Article>, RepoError> {
        let needle = filter.q.as_deref().map(str::to_lowercase);
        let mut found: Vec<Article> = self
            .articles
            .iter()
            .filter(|a| a.published)
            .filter(|a| filter.category.as_deref().is_none_or(|slug| a.category == slug))
            .filter(|a| {
                needle.as_deref().is_none_or(|n| {
                    a.title.to_lowercase().contains(n) || a.summary.to_lowercase().contains(n)
                })
            })
            .cloned()
            .collect();
        found.sort_by(|a, b| b.views.cmp(&a.views).then(a.id.cmp(&b.id)));
        Ok(found)
    }

    async fn categories(&self) -> Result<Vec<Category>, RepoError> {
        Ok(CATEGORIES
            .iter()
            .map(|(slug, name)| Category {
                slug: slug.to_string(),
                name: name.to_string(),
                article_count: self.articles.iter().filter(|a| a.published && a.category == *slug).count() as u64,
            })
            .collect())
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

impl KbRepository for PgKbRepository {
    async fn articles(&self, filter: &ArticleFilter) -> Result<Vec<Article>, RepoError> {
        let rows: Vec<ArticleRow> = sqlx::query_as(
            r"SELECT id, title, category, summary, views, published
              FROM kb_article
              WHERE published
                AND ($1::text IS NULL OR category = $1)
                AND ($2::text IS NULL OR title ILIKE $2 ESCAPE '\' OR summary ILIKE $2 ESCAPE '\')
              ORDER BY views DESC, id",
        )
        .bind(filter.category.as_deref())
        .bind(filter.q.as_deref().map(like_contains))
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(article_from_row).collect()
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

#[derive(Serialize)]
struct ApiError {
    error: String,
}

fn bad_request(message: String) -> Response {
    (StatusCode::BAD_REQUEST, Json(ApiError { error: message })).into_response()
}

fn unavailable(e: RepoError) -> Response {
    tracing::error!(error = %e, "knowledge base query failed");
    let error = "The Knowledge Base isn't available right now. Try again in a minute.".to_owned();
    (StatusCode::INTERNAL_SERVER_ERROR, Json(ApiError { error })).into_response()
}

async fn list_articles<R: KbRepository>(State(repo): State<Arc<R>>, Query(params): Query<ListParams>) -> Response {
    let category = params.category.as_deref().map(str::trim).filter(|c| !c.is_empty());
    if let Some(slug) = category {
        if !CATEGORIES.iter().any(|(s, _)| *s == slug) {
            return bad_request(format!("Unknown category \"{slug}\". Use one of the 6 category slugs."));
        }
    }
    let filter = ArticleFilter {
        q: params.q.as_deref().map(str::trim).filter(|q| !q.is_empty()).map(str::to_owned),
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

/// The `/api/kb` routes, already bound to a repository.
pub fn router<R: KbRepository>(repo: Arc<R>) -> Router {
    Router::new()
        .route("/api/kb/articles", get(list_articles::<R>))
        .route("/api/kb/categories", get(list_categories::<R>))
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
            assert_eq!(repo.articles(&ArticleFilter::default()).await.unwrap().len(), 14, "still there");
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

    mod in_memory {
        use super::*;

        async fn run<F, Fut>(test: F)
        where
            F: FnOnce(Arc<InMemoryKbRepository>) -> Fut,
            Fut: std::future::Future<Output = ()>,
        {
            test(Arc::new(InMemoryKbRepository::new(contract::fixture()))).await
        }

        contract_tests!(run);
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
