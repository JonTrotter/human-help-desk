//! Postgres startup (SPEC-001, CHG-002): read `DATABASE_URL`, connect, migrate, or refuse to start (Q180, Q181).

use std::{fmt, time::Duration};

use sqlx::{
    migrate::{MigrateError, Migrator},
    postgres::{PgPool, PgPoolOptions},
};

/// The migrations in `apps/api/migrations`, embedded at build time (AC-001-16, AC-001-18).
pub static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

/// Why the API refused to start (AC-001-17). The messages never include the connection string.
#[derive(Debug)]
pub enum StartupError {
    MissingDatabaseUrl,
    Connect(sqlx::Error),
    Migrate(MigrateError),
}

impl fmt::Display for StartupError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingDatabaseUrl => write!(f, "DATABASE_URL is not set. Set it to the Postgres connection string."),
            Self::Connect(e) => write!(f, "Couldn't connect to the database: {e}"),
            Self::Migrate(e) => write!(f, "Couldn't apply the database migrations: {e}"),
        }
    }
}

impl std::error::Error for StartupError {}

/// Takes the value of `DATABASE_URL`. A missing or blank value is an error, never a silent default.
pub fn database_url(value: Option<String>) -> Result<String, StartupError> {
    value.filter(|v| !v.trim().is_empty()).ok_or(StartupError::MissingDatabaseUrl)
}

/// Connects and applies every pending migration. The API serves only after this succeeds (AC-001-16).
pub async fn connect_and_migrate(url: &str) -> Result<PgPool, StartupError> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(10))
        .connect(url)
        .await
        .map_err(StartupError::Connect)?;
    MIGRATOR.run(&pool).await.map_err(StartupError::Migrate)?;
    Ok(pool)
}

/// Test support: a throwaway Postgres schema per test, so tests run in parallel and leave nothing behind.
#[cfg(test)]
pub mod test_db {
    use std::{
        future::Future,
        sync::atomic::{AtomicU32, Ordering},
        time::{SystemTime, UNIX_EPOCH},
    };

    use sqlx::{postgres::PgPool, Executor};

    static NEXT: AtomicU32 = AtomicU32::new(0);

    /// The Postgres tests never skip: without `DATABASE_URL` they fail (CHG-002, test integrity).
    pub fn database_url() -> String {
        std::env::var("DATABASE_URL").ok().filter(|v| !v.is_empty()).expect(
            "DATABASE_URL must be set. The Postgres tests never skip. \
             See docs/running-api-tests.md to run them against the compose database.",
        )
    }

    pub struct TestDb {
        pub schema: String,
        /// `DATABASE_URL` with `search_path` set to this test's schema.
        pub url: String,
        admin: PgPool,
    }

    impl TestDb {
        /// Creates an empty schema. Nothing is migrated yet.
        pub async fn create() -> Self {
            let base = database_url();
            let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().subsec_nanos();
            let schema = format!("hhd_test_{}_{}_{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed), nanos);
            let admin = PgPool::connect(&base).await.expect("connect to DATABASE_URL");
            admin.execute(format!("CREATE SCHEMA {schema}").as_str()).await.expect("create test schema");
            let sep = if base.contains('?') { '&' } else { '?' };
            let url = format!("{base}{sep}options=-c%20search_path%3D{schema}");
            Self { schema, url, admin }
        }

        /// Runs `test` against this schema, then drops the schema even if the test panicked.
        pub async fn run<F, Fut>(self, test: F)
        where
            F: FnOnce(String) -> Fut,
            Fut: Future<Output = ()> + Send + 'static,
        {
            let result = tokio::spawn(test(self.url.clone())).await;
            self.admin
                .execute(format!("DROP SCHEMA {} CASCADE", self.schema).as_str())
                .await
                .expect("drop test schema");
            self.admin.close().await;
            if let Err(e) = result {
                std::panic::resume_unwind(e.into_panic());
            }
        }
    }
}
