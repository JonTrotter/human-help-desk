//! Knowledge Base (SPEC-001): list, search and category filter behind a `KbRepository` (Q150).
//! The in-memory seed comes first (Q178). Postgres replaces it in CHG-002.

use std::sync::Arc;

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};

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
    pub title: &'static str,
    pub category: &'static str,
    pub summary: &'static str,
    pub views: u64,
    pub published: bool,
}

impl Article {
    /// `KB` plus exactly 7 digits (AC-001-2).
    pub fn number(&self) -> String {
        format!("KB{:07}", self.id)
    }
}

/// Storage seam for the Knowledge Base. Every implementation returns published articles only.
pub trait KbRepository: Send + Sync {
    fn published(&self) -> Vec<Article>;
}

pub struct InMemoryKbRepository {
    articles: Vec<Article>,
}

impl InMemoryKbRepository {
    pub fn new(articles: Vec<Article>) -> Self {
        Self { articles }
    }

    pub fn seeded() -> Self {
        Self::new(seed())
    }
}

impl KbRepository for InMemoryKbRepository {
    fn published(&self) -> Vec<Article> {
        self.articles.iter().filter(|a| a.published).cloned().collect()
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArticleDto {
    number: String,
    title: &'static str,
    category: &'static str,
    summary: &'static str,
    views: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDto {
    slug: &'static str,
    name: &'static str,
    article_count: usize,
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

type Repo = Arc<dyn KbRepository>;

async fn list_articles(State(repo): State<Repo>, Query(params): Query<ListParams>) -> Response {
    let category = params.category.as_deref().map(str::trim).filter(|c| !c.is_empty());
    if let Some(slug) = category {
        if !CATEGORIES.iter().any(|(s, _)| *s == slug) {
            return bad_request(format!("Unknown category \"{slug}\". Use one of the 6 category slugs."));
        }
    }
    let needle = params.q.as_deref().map(|q| q.trim().to_lowercase()).filter(|q| !q.is_empty());

    let mut articles: Vec<Article> = repo
        .published()
        .into_iter()
        .filter(|a| category.is_none_or(|slug| a.category == slug))
        .filter(|a| {
            needle.as_deref().is_none_or(|n| {
                a.title.to_lowercase().contains(n) || a.summary.to_lowercase().contains(n)
            })
        })
        .collect();
    articles.sort_by(|a, b| b.views.cmp(&a.views).then(a.id.cmp(&b.id)));

    let body: Vec<ArticleDto> = articles
        .into_iter()
        .map(|a| ArticleDto {
            number: a.number(),
            title: a.title,
            category: a.category,
            summary: a.summary,
            views: a.views,
        })
        .collect();
    Json(body).into_response()
}

async fn list_categories(State(repo): State<Repo>) -> Json<Vec<CategoryDto>> {
    let articles = repo.published();
    Json(
        CATEGORIES
            .iter()
            .map(|(slug, name)| CategoryDto {
                slug,
                name,
                article_count: articles.iter().filter(|a| a.category == *slug).count(),
            })
            .collect(),
    )
}

/// The `/api/kb` routes, already bound to a repository.
pub fn router(repo: Repo) -> Router {
    Router::new()
        .route("/api/kb/articles", get(list_articles))
        .route("/api/kb/categories", get(list_categories))
        .with_state(repo)
}

const fn art(id: u32, category: &'static str, views: u64, title: &'static str, summary: &'static str) -> Article {
    Article { id, title, category, summary, views, published: true }
}

/// Seed articles (AC-001-6). PG-13, deadpan, placeholder copy until the content workstream (Q147).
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
}
