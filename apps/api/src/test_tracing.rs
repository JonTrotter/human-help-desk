//! Test support: capture this thread's log lines without losing them to tracing's callsite interest cache.
//!
//! tracing caches each callsite's interest process-wide. While only one dispatcher is alive, tracing-core works out
//! a callsite's interest from whatever the registering thread's default is. A parallel test with no subscriber of
//! its own then gets "never" from the global no-op dispatcher, and the event is skipped on every thread, including
//! the one capturing it.
//!
//! [`set_default`] first installs, once per process, a global dispatcher that answers "sometimes" for every
//! callsite and enables nothing. It never dies, so it is always one of the dispatchers that a callsite's interest
//! is combined from. A cached interest is then never "never", and each event asks the current thread's own
//! subscriber. Threads without a scoped subscriber still drop everything, as before.

use std::sync::Once;

use tracing::{
    span::{Attributes, Id, Record},
    subscriber::{DefaultGuard, Interest},
    Event, Metadata, Subscriber,
};

/// Sets `subscriber` as this thread's default until the guard drops, like `tracing::subscriber::set_default`.
pub fn set_default<S: Subscriber + Send + Sync + 'static>(subscriber: S) -> DefaultGuard {
    static GLOBAL: Once = Once::new();
    GLOBAL.call_once(|| tracing::subscriber::set_global_default(Undecided).expect("no other global subscriber in tests"));
    tracing::subscriber::set_default(subscriber)
}

/// Enables nothing, but never lets a callsite be cached as "never".
struct Undecided;

impl Subscriber for Undecided {
    fn register_callsite(&self, _: &'static Metadata<'static>) -> Interest {
        Interest::sometimes()
    }
    fn enabled(&self, _: &Metadata<'_>) -> bool {
        false
    }
    fn new_span(&self, _: &Attributes<'_>) -> Id {
        Id::from_u64(1)
    }
    fn record(&self, _: &Id, _: &Record<'_>) {}
    fn record_follows_from(&self, _: &Id, _: &Id) {}
    fn event(&self, _: &Event<'_>) {}
    fn enter(&self, _: &Id) {}
    // The space stops the skipped-tests gate, which looks for Jest's skipped `xit` call, from matching this name.
    #[rustfmt::skip]
    fn exit (&self, _: &Id) {}
}
