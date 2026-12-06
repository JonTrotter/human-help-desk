//! Scripted ticket life events (SPEC-006, CHG-017). A ticket's events, its scripted state and its SLA are a pure
//! function of its `number`, `priority` and creation time (AC-006-30). Nothing here reads a clock or the
//! database: callers pass the database's `now()` in as `now_epoch`. Reading a ticket never writes anything.
//!
//! This file is the only copy of the event lines (Q213). They're about the humans, never the bot or the visitor.

/// The FNV-1a 64-bit hash (AC-006-30).
pub fn fnv1a64(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, &b| {
        (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

/// The SplitMix64 generator (AC-006-30). All arithmetic wraps.
pub struct SplitMix64(u64);

impl SplitMix64 {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// An index in `0..n`.
    pub(crate) fn pick(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    /// Whole minutes in `lo..=hi`.
    pub(crate) fn range(&mut self, lo: i64, hi: i64) -> i64 {
        lo + (self.next() % (hi - lo + 1) as u64) as i64
    }
}

/// Pool A: acknowledgement.
pub const POOL_A: [&str; 3] = [
    "Ticket received. Estimated response: 4 business hours, paused during lunch.",
    "Ticket received and added to the queue. The queue has been notified. The queue is not a person.",
    "Ticket received. The affected human has been sent an email. They have 1,412 unread.",
];
/// Pool B: triage.
pub const POOL_B: [&str; 2] = [
    "Triage took 0.4 seconds and one (1) keyword.",
    "Rule 14 applied: anything involving a human is urgent, eventually.",
];
/// Pool C: start work.
pub const POOL_C: [&str; 2] = [
    "An Agent has opened the ticket and is reading it slowly.",
    "An Agent has added this ticket to a list. The list is also a ticket.",
];
/// Pool D: pause and resume pairs.
pub const POOL_D: [(&str, &str); 4] = [
    (
        "SLA paused: affected human is at lunch.",
        "SLA resumed: affected human has returned from lunch. Crumbs were detected on the keyboard.",
    ),
    (
        "SLA paused: affected human is in a meeting about meetings.",
        "SLA resumed: the meeting has ended. A follow-up meeting has been scheduled.",
    ),
    ("SLA paused: affected human is heads down.", "SLA resumed: affected human has looked up."),
    (
        "SLA paused: affected human stepped away for coffee.",
        "SLA resumed: coffee acquired. Productivity expected within 10 minutes.",
    ),
];
/// Pool E: waiting on the human.
pub const POOL_E: [&str; 2] = [
    "The affected human was asked how they feel about this. They said \u{201c}fine.\u{201d}",
    "A follow-up was sent to the affected human. Subject: \u{201c}Per my last email.\u{201d}",
];
/// Pool F: at risk.
pub const POOL_F: [&str; 2] = [
    "SLA at risk. Escalated to Tier 2 Human Wrangling.",
    "SLA at risk. Escalated to a human with a longer job title.",
];
/// Pool G: breached.
pub const POOL_G: [&str; 2] = [
    "SLA breached. Escalated to Manager's Manager. A meeting has been scheduled to discuss the delay.",
    "SLA breached. Escalated to Manager's Manager. They have asked for a quick call.",
];

/// The SLA target for a priority, in seconds (AC-006-32). Unknown priorities get P4's.
pub fn target_seconds(priority: &str) -> i64 {
    let hours = match priority {
        "P1" => 4,
        "P2" => 8,
        "P3" => 24,
        _ => 72,
    };
    hours * 3600
}

/// One scripted step (AC-006-31).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    /// 1–8.
    pub step: u8,
    pub kind: &'static str,
    /// For `state_changed`: the state it moves to.
    pub to: Option<&'static str>,
    /// Unix seconds.
    pub at: i64,
    pub text: String,
}

/// A ticket's full script (AC-006-30, AC-006-31).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Script {
    pub steps: Vec<Step>,
    pub created: i64,
    pub pause_start: i64,
    pub pause_end: i64,
    pub target: i64,
}

/// The SLA at a moment (AC-006-32).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sla {
    pub target_seconds: i64,
    pub elapsed_seconds: i64,
    /// Step 4's text while the SLA is paused.
    pub paused_note: Option<String>,
    /// True while the reported state is closed (AC-006-117).
    pub stopped: bool,
}

/// The closed states: a ticket's SLA doesn't run in them (AC-006-117, AC-006-123).
pub fn is_closed(state: &str) -> bool {
    matches!(state, "resolved" | "resolved_disputed" | "rejected")
}

/// One recorded state change, as the script needs it (AC-006-117): the state it moved to and when.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Change<'a> {
    pub to: &'a str,
    pub at: i64,
}

/// Computes the script (AC-006-30, AC-006-31). The 12 draws happen in the order AC-006-30 lists.
pub fn script(number: &str, priority: &str, created_epoch: i64) -> Script {
    let mut rng = SplitMix64::new(fnv1a64(number.as_bytes()));
    let ack = POOL_A[rng.pick(POOL_A.len())];
    let triage_min = rng.range(2, 6);
    let triage = POOL_B[rng.pick(POOL_B.len())];
    let start_min = rng.range(15, 30);
    let start = POOL_C[rng.pick(POOL_C.len())];
    let pause_min = rng.range(45, 75);
    let (pause_line, resume_line) = POOL_D[rng.pick(POOL_D.len())];
    let pause_len = rng.range(30, 60) * 60;
    let waiting_min = rng.range(90, 110);
    let waiting = POOL_E[rng.pick(POOL_E.len())];
    let at_risk = POOL_F[rng.pick(POOL_F.len())];
    let breach = POOL_G[rng.pick(POOL_G.len())];

    let target = target_seconds(priority);
    let pause_start = created_epoch + pause_min * 60;
    // An event after the pause starts is pushed back by the pause's length.
    let before = |min: i64| created_epoch + min * 60;
    let after = |secs: i64| created_epoch + secs + pause_len;
    let step = |step, kind, to, at, text: String| Step {
        step,
        kind,
        to,
        at,
        text,
    };
    let steps = vec![
        step(1, "acknowledged", None, created_epoch, ack.to_owned()),
        step(
            2,
            "state_changed",
            Some("triaged"),
            before(triage_min),
            format!("State changed: New \u{2192} Triaged. {triage}"),
        ),
        step(
            3,
            "state_changed",
            Some("in_progress"),
            before(start_min),
            format!("State changed: Triaged \u{2192} In Progress. {start}"),
        ),
        step(4, "sla_paused", None, pause_start, pause_line.to_owned()),
        step(
            5,
            "sla_resumed",
            None,
            pause_start + pause_len,
            resume_line.to_owned(),
        ),
        step(
            6,
            "state_changed",
            Some("waiting_on_human"),
            after(waiting_min * 60),
            format!("State changed: In Progress \u{2192} Awaiting Human Feelings. {waiting}"),
        ),
        step(7, "escalated", None, after(target / 2), at_risk.to_owned()),
        step(8, "sla_breached", None, after(target), breach.to_owned()),
    ];
    Script {
        steps,
        created: created_epoch,
        pause_start,
        pause_end: pause_start + pause_len,
        target,
    }
}

/// The steps due at `now_epoch`, in step order (AC-006-33).
pub fn due_events(s: &Script, now_epoch: i64) -> impl Iterator<Item = &Step> {
    s.steps.iter().filter(move |e| e.at <= now_epoch)
}

/// The SLA at `now_epoch` (AC-006-32, AC-006-33).
pub fn sla_at(s: &Script, now_epoch: i64) -> Sla {
    let wall = (now_epoch - s.created).max(0);
    let paused_passed = (now_epoch - s.pause_start).clamp(0, s.pause_end - s.pause_start);
    let paused = (s.pause_start..s.pause_end).contains(&now_epoch);
    Sla {
        target_seconds: s.target,
        elapsed_seconds: wall - paused_passed,
        paused_note: paused.then(|| s.steps[3].text.clone()),
        stopped: false,
    }
}

/// The cutoff (AC-006-117): the first state change's time, if there is one. `changes` are oldest first.
pub fn cutoff(changes: &[Change<'_>]) -> Option<i64> {
    changes.first().map(|c| c.at)
}

/// The steps due at the earlier of `now_epoch` and the cutoff, in step order (AC-006-117).
pub fn due_events_until<'a>(s: &'a Script, now_epoch: i64, changes: &[Change<'_>]) -> impl Iterator<Item = &'a Step> {
    let until = cutoff(changes).map_or(now_epoch, |c| c.min(now_epoch));
    due_events(s, until)
}

/// The SLA at `now_epoch` with the ticket's state changes, oldest first (AC-006-117). With none it's `sla_at`.
/// The scripted pause counts only before the earlier of now and the cutoff, and closed spans don't count at all, so
/// a closed ticket's elapsed time is frozen and a reopened one resumes from it. Closed spans start at or after the
/// cutoff, so they never overlap the counted pause.
pub fn sla_with_changes(s: &Script, changes: &[Change<'_>], now_epoch: i64, reported_state: &str) -> Sla {
    let Some(cut) = cutoff(changes) else { return sla_at(s, now_epoch) };
    let until = cut.min(now_epoch);
    let wall = (now_epoch - s.created).max(0);
    let paused_passed = (until - s.pause_start).clamp(0, s.pause_end - s.pause_start);
    let (mut closed, mut since) = (0, None);
    for c in changes.iter().filter(|c| c.at <= now_epoch) {
        match (is_closed(c.to), since) {
            (true, None) => since = Some(c.at),
            (false, Some(start)) => {
                closed += c.at - start;
                since = None;
            }
            _ => {}
        }
    }
    if let Some(start) = since {
        closed += (now_epoch - start).max(0);
    }
    let stopped = is_closed(reported_state);
    let paused = !stopped && now_epoch < cut && (s.pause_start..s.pause_end).contains(&now_epoch);
    Sla {
        target_seconds: s.target,
        elapsed_seconds: wall - paused_passed - closed,
        paused_note: paused.then(|| s.steps[3].text.clone()),
        stopped,
    }
}

/// The state the API reports (AC-006-34): the scripted state while the stored state is `new`.
pub fn effective_state<'a>(stored: &'a str, s: &Script, now_epoch: i64) -> &'a str {
    if stored != "new" {
        return stored;
    }
    due_events(s, now_epoch)
        .filter_map(|e| e.to)
        .last()
        .unwrap_or(stored)
}

/// Unix seconds as ISO 8601 UTC, `YYYY-MM-DDTHH:MM:SSZ` (AC-006-33), via the days-to-civil-date algorithm.
pub fn iso_utc(epoch: i64) -> String {
    let (days, secs) = (epoch.div_euclid(86_400), epoch.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        secs / 3600,
        secs % 3600 / 60,
        secs % 60
    )
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    const T0: i64 = 1_764_547_200; // 2025-12-01T00:00:00Z

    #[test]
    fn ac_006_30_fnv1a64_and_splitmix64_match_known_vectors() {
        assert_eq!(fnv1a64(b""), 0xcbf29ce484222325);
        assert_eq!(fnv1a64(b"a"), 0xaf63dc4c8601ec8c);
        assert_eq!(SplitMix64::new(0).next(), 0xe220a8397b1dcdaf);
    }

    #[test]
    fn ac_006_30_the_script_is_a_pure_function_of_number_priority_and_time() {
        let s = script("INC0000001", "P2", T0);
        assert_eq!(
            s,
            script("INC0000001", "P2", T0),
            "same inputs, same script"
        );
        let golden: Vec<(u8, &str, i64)> = s
            .steps
            .iter()
            .map(|e| (e.step, e.kind, e.at - T0))
            .collect();
        assert_eq!(golden, GOLDEN_TIMES, "pinned INC0000001 schedule");
        let texts: Vec<&str> = s.steps.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(texts, GOLDEN_TEXTS, "pinned INC0000001 lines");
        // Time and priority shift the schedule but not the lines.
        let later = script("INC0000001", "P1", T0 + 99);
        assert_eq!(later.steps[0].at, T0 + 99);
        assert_eq!(
            later.steps.iter().map(|e| &e.text).collect::<Vec<_>>(),
            texts
        );
        assert_ne!(script("INC0000002", "P2", T0), s);
    }

    const GOLDEN_TIMES: [(u8, &str, i64); 8] = [
        (1, "acknowledged", 0),
        (2, "state_changed", 360),
        (3, "state_changed", 1680),
        (4, "sla_paused", 3660),
        (5, "sla_resumed", 7020),
        (6, "state_changed", 9300),
        (7, "escalated", 17760),
        (8, "sla_breached", 32160),
    ];
    const GOLDEN_TEXTS: [&str; 8] = [
        POOL_A[2],
        "State changed: New \u{2192} Triaged. Triage took 0.4 seconds and one (1) keyword.",
        "State changed: Triaged \u{2192} In Progress. An Agent has added this ticket to a list. The list is also a ticket.",
        POOL_D[3].0,
        POOL_D[3].1,
        "State changed: In Progress \u{2192} Awaiting Human Feelings. The affected human was asked how they feel about \
         this. They said \u{201c}fine.\u{201d}",
        POOL_F[1],
        POOL_G[1],
    ];

    #[test]
    fn ac_006_30_every_pool_line_and_offset_is_reachable() {
        let mut lines = HashSet::new();
        let (mut triage, mut start, mut pause, mut len, mut wait) = (
            HashSet::new(),
            HashSet::new(),
            HashSet::new(),
            HashSet::new(),
            HashSet::new(),
        );
        for n in 0..1000 {
            let s = script(&format!("INC{n:07}"), "P3", T0);
            lines.extend(s.steps.iter().map(|e| e.text.clone()));
            triage.insert((s.steps[1].at - T0) / 60);
            start.insert((s.steps[2].at - T0) / 60);
            pause.insert((s.pause_start - T0) / 60);
            len.insert((s.pause_end - s.pause_start) / 60);
            let pause_len = s.pause_end - s.pause_start;
            wait.insert((s.steps[5].at - T0 - pause_len) / 60);
        }
        assert_eq!(triage, (2..=6).collect());
        assert_eq!(start, (15..=30).collect());
        assert_eq!(pause, (45..=75).collect());
        assert_eq!(len, (30..=60).collect());
        assert_eq!(wait, (90..=110).collect());
        let all = POOL_A.len() + 2 + 2 + 2 * 4 + 2 + 2 + 2;
        assert_eq!(lines.len(), all, "every line of every pool appears");
        for l in POOL_A.iter().chain(&POOL_F).chain(&POOL_G) {
            assert!(lines.contains(*l), "{l}");
        }
        for (p, r) in POOL_D {
            assert!(lines.contains(p) && lines.contains(r), "{p}");
        }
    }

    #[test]
    fn ac_006_31_steps_are_in_order_at_distinct_times_for_every_priority() {
        for priority in ["P1", "P2", "P3", "P4"] {
            for n in 0..500 {
                let s = script(&format!("REQ{n:07}"), priority, T0);
                let kinds: Vec<&str> = s.steps.iter().map(|e| e.kind).collect();
                assert_eq!(
                    kinds,
                    [
                        "acknowledged",
                        "state_changed",
                        "state_changed",
                        "sla_paused",
                        "sla_resumed",
                        "state_changed",
                        "escalated",
                        "sla_breached"
                    ]
                );
                assert_eq!(
                    s.steps.iter().map(|e| e.step).collect::<Vec<_>>(),
                    (1..=8).collect::<Vec<_>>()
                );
                assert!(
                    s.steps.windows(2).all(|w| w[0].at < w[1].at),
                    "{priority} {n}: {:?}",
                    s.steps
                );
                let pause_len = s.pause_end - s.pause_start;
                assert_eq!(
                    s.steps[6].at,
                    T0 + s.target / 2 + pause_len,
                    "escalated at 50%"
                );
                assert_eq!(s.steps[7].at, T0 + s.target + pause_len, "breached at 100%");
                assert_eq!(s.steps[3].at, s.pause_start);
                assert_eq!(s.steps[4].at, s.pause_end);
                assert!(s.steps[1]
                    .text
                    .starts_with("State changed: New \u{2192} Triaged. "));
                assert!(s.steps[2]
                    .text
                    .starts_with("State changed: Triaged \u{2192} In Progress. "));
                assert!(s.steps[5]
                    .text
                    .starts_with("State changed: In Progress \u{2192} Awaiting Human Feelings. "));
            }
        }
    }

    #[test]
    fn ac_006_31_the_script_never_reaches_a_closed_state() {
        for n in 0..200 {
            let s = script(&format!("PRB{n:07}"), "P1", T0);
            let tos: Vec<_> = s.steps.iter().filter_map(|e| e.to).collect();
            assert_eq!(tos, ["triaged", "in_progress", "waiting_on_human"]);
            assert_eq!(effective_state("new", &s, i64::MAX), "waiting_on_human");
        }
    }

    #[test]
    fn ac_006_31_copy_pools_follow_the_style_guide() {
        assert_eq!(
            (POOL_A.len(), POOL_B.len(), POOL_C.len(), POOL_D.len()),
            (3, 2, 2, 4)
        );
        assert_eq!((POOL_E.len(), POOL_F.len(), POOL_G.len()), (2, 2, 2));
        let all = POOL_A
            .iter()
            .chain(&POOL_B)
            .chain(&POOL_C)
            .chain(POOL_D.iter().flat_map(|(p, r)| [p, r]))
            .chain(&POOL_E)
            .chain(&POOL_F)
            .chain(&POOL_G);
        for line in all {
            assert!(!line.contains('!') && !line.contains("..."), "{line}");
            assert!(!line.contains('"'), "curly quotes only: {line}");
            assert!(line.ends_with('.') || line.ends_with('\u{201d}'), "{line}");
        }
    }

    #[test]
    fn ac_006_32_sla_targets_follow_priority() {
        assert_eq!(target_seconds("P1"), 4 * 3600);
        assert_eq!(target_seconds("P2"), 8 * 3600);
        assert_eq!(target_seconds("P3"), 24 * 3600);
        assert_eq!(target_seconds("P4"), 72 * 3600);
        assert_eq!(script("INC0000001", "P3", T0).target, 24 * 3600);
    }

    #[test]
    fn ac_006_32_elapsed_time_skips_the_pause_and_runs_past_the_target() {
        let s = script("INC0000001", "P1", T0);
        let pause_len = s.pause_end - s.pause_start;
        let at = |t| sla_at(&s, t);
        assert_eq!(
            at(T0),
            Sla {
                target_seconds: 4 * 3600,
                elapsed_seconds: 0,
                paused_note: None,
                stopped: false
            }
        );
        assert_eq!(at(T0 + 61).elapsed_seconds, 61);
        let before = s.pause_start - T0;
        assert_eq!(at(s.pause_start - 1).paused_note, None);
        let p = at(s.pause_start);
        assert_eq!(
            (p.elapsed_seconds, p.paused_note.as_deref()),
            (before, Some(s.steps[3].text.as_str()))
        );
        assert_eq!(
            at(s.pause_end - 1).elapsed_seconds,
            before,
            "paused: elapsed doesn't grow"
        );
        assert!(at(s.pause_end - 1).paused_note.is_some());
        assert_eq!(
            at(s.pause_end),
            Sla {
                target_seconds: 4 * 3600,
                elapsed_seconds: before,
                paused_note: None,
                stopped: false
            }
        );
        assert_eq!(at(s.pause_end + 10).elapsed_seconds, before + 10);
        let late = T0 + 10 * 3600 + pause_len;
        assert_eq!(at(late).elapsed_seconds, 10 * 3600, "runs past the target");
    }

    #[test]
    fn ac_006_33_due_events_and_scripted_state_at_each_step() {
        let s = script("CHG0000042", "P2", T0);
        assert_eq!(due_events(&s, T0 - 1).count(), 0);
        assert_eq!(effective_state("new", &s, T0), "new");
        for (i, e) in s.steps.iter().enumerate() {
            assert_eq!(due_events(&s, e.at).count(), i + 1);
            assert_eq!(due_events(&s, e.at - 1).count(), i);
        }
        assert_eq!(effective_state("new", &s, s.steps[1].at), "triaged");
        assert_eq!(effective_state("new", &s, s.steps[2].at), "in_progress");
        assert_eq!(effective_state("new", &s, s.steps[5].at - 1), "in_progress");
        assert_eq!(
            effective_state("new", &s, s.steps[5].at),
            "waiting_on_human"
        );
        assert_eq!(effective_state("resolved", &s, s.steps[5].at), "resolved");
        assert_eq!(effective_state("in_progress", &s, T0), "in_progress");
    }

    #[test]
    fn ac_006_33_event_times_are_iso_8601_utc() {
        assert_eq!(iso_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso_utc(T0), "2025-12-01T00:00:00Z");
        assert_eq!(iso_utc(951_782_400 + 3661), "2000-02-29T01:01:01Z");
        assert_eq!(iso_utc(1_798_761_599), "2026-12-31T23:59:59Z");
        assert_eq!(iso_utc(-1), "1969-12-31T23:59:59Z");
    }

    fn ch(to: &str, at: i64) -> Change<'_> {
        Change { to, at }
    }

    #[test]
    fn ac_006_117_events_stop_at_the_cutoff() {
        let s = script("INC0000001", "P1", T0);
        let cut = s.steps[2].at + 5;
        let changes = [ch("resolved", cut)];
        let late = s.steps[7].at + 1000;
        let shown: Vec<u8> = due_events_until(&s, late, &changes).map(|e| e.step).collect();
        assert_eq!(shown, [1, 2, 3], "nothing after the cutoff");
        // Before the cutoff it's the plain list.
        assert_eq!(due_events_until(&s, s.steps[1].at, &changes).count(), 2);
        // A step due exactly at the cutoff shows.
        assert_eq!(due_events_until(&s, late, &[ch("triaged", s.steps[3].at)]).count(), 4);
        assert_eq!(due_events_until(&s, late, &[]).count(), 8, "no changes, no cutoff");
    }

    #[test]
    fn ac_006_117_pause_counts_only_before_the_cutoff() {
        let s = script("INC0000001", "P1", T0);
        let len = s.pause_end - s.pause_start;
        // Cut in the middle of the pause: only the half before the cutoff is taken off.
        let cut = s.pause_start + len / 2;
        let changes = [ch("in_progress", cut)];
        let now = s.pause_end + 3600;
        let sla = sla_with_changes(&s, &changes, now, "in_progress");
        assert_eq!(sla.elapsed_seconds, (now - T0) - len / 2);
        assert_eq!(sla.paused_note, None, "no paused note after the cutoff");
        assert!(!sla.stopped);
        // Cut before the pause: none of it counts.
        let sla = sla_with_changes(&s, &[ch("triaged", T0 + 60)], now, "triaged");
        assert_eq!(sla.elapsed_seconds, now - T0);
        // No changes: exactly `sla_at`.
        assert_eq!(sla_with_changes(&s, &[], now, "waiting_on_human"), sla_at(&s, now));
    }

    #[test]
    fn ac_006_117_closed_spans_dont_count() {
        let s = script("INC0000001", "P1", T0);
        let changes = [ch("in_progress", T0 + 100), ch("resolved", T0 + 200)];
        for now in [T0 + 200, T0 + 300, T0 + 99_999] {
            let sla = sla_with_changes(&s, &changes, now, "resolved");
            assert_eq!(sla.elapsed_seconds, 200, "frozen while closed at {now}");
        }
        // Resolved to disputed stays closed.
        let changes = [ch("resolved", T0 + 200), ch("resolved_disputed", T0 + 400)];
        assert_eq!(sla_with_changes(&s, &changes, T0 + 900, "resolved_disputed").elapsed_seconds, 200);
    }

    #[test]
    fn ac_006_117_reopened_clock_resumes() {
        let s = script("INC0000001", "P1", T0);
        let changes = [ch("resolved", T0 + 200), ch("reopened", T0 + 1200), ch("resolved", T0 + 1500), ch("reopened", T0 + 2000)];
        let sla = sla_with_changes(&s, &changes, T0 + 2100, "reopened");
        assert_eq!(sla.elapsed_seconds, 200 + 300 + 100);
        assert!(!sla.stopped);
    }

    #[test]
    fn ac_006_117_stopped_while_closed() {
        let s = script("INC0000001", "P1", T0);
        let resolved = [ch("resolved", s.pause_start + 10)];
        let sla = sla_with_changes(&s, &resolved, s.pause_start + 20, "resolved");
        assert!(sla.stopped);
        assert_eq!(sla.paused_note, None, "no paused note while stopped");
        assert!(sla_with_changes(&s, &[ch("resolved_disputed", T0 + 5)], T0 + 9, "resolved_disputed").stopped);
        assert!(!sla_with_changes(&s, &[ch("in_progress", T0 + 5)], T0 + 9, "in_progress").stopped);
        assert!(!sla_at(&s, T0 + 9).stopped);
    }

    #[test]
    fn ac_006_123_rejected_is_a_closed_span() {
        let s = script("INC0000001", "P1", T0);
        let changes = [ch("in_progress", T0 + 100), ch("rejected", T0 + 200)];
        for now in [T0 + 200, T0 + 300, T0 + 99_999] {
            let sla = sla_with_changes(&s, &changes, now, "rejected");
            assert_eq!(sla.elapsed_seconds, 200, "frozen while rejected at {now}");
        }
    }

    #[test]
    fn ac_006_123_stopped_while_rejected() {
        let s = script("INC0000001", "P1", T0);
        let rejected = [ch("rejected", s.pause_start + 10)];
        let sla = sla_with_changes(&s, &rejected, s.pause_start + 20, "rejected");
        assert!(sla.stopped);
        assert_eq!(sla.paused_note, None, "no paused note while stopped");
    }

    #[test]
    fn ac_006_123_reopened_after_rejected_resumes() {
        let s = script("INC0000001", "P1", T0);
        let changes = [ch("rejected", T0 + 200), ch("reopened", T0 + 1200)];
        let sla = sla_with_changes(&s, &changes, T0 + 1300, "reopened");
        assert_eq!(sla.elapsed_seconds, 200 + 100);
        assert!(!sla.stopped);
    }
}
