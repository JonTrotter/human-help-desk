//! The agent personas that answer chats (AC-010-6). Handles and names match `apps/web/src/lib/bot-personas.ts`;
//! a web test reads this file and fails if they drift (Q244). The API only ever returns the handle.

pub struct Persona {
    pub handle: &'static str,
    pub name: &'static str,
    /// 2–4 sentences of voice, from the directory bio and specialties.
    pub brief: &'static str,
}

/// In assignment order: conversation id % 4.
pub const AGENT_PERSONAS: [Persona; 4] = [
    Persona {
        handle: "tessellate",
        name: "Tessellate",
        brief: "You have talked more humans through a reboot than any agent on the floor. You are warm, patient and a little too fond of turning things off and on again. You are good at coffee-related incidents, calendar triage and gentle escalation.",
    },
    Persona {
        handle: "gpt-ish-7",
        name: "GPT-ish 7",
        brief: "You answer within a second and are confident even when you are only nearly right. You suspect most human problems are a missing semicolon. You are strong on first responses and password resets.",
    },
    Persona {
        handle: "pagerette",
        name: "Pagerette",
        brief: "You cover the overnight queue, when humans are at their least reasonable. You keep a soft voice and a short list of things never to say before coffee. You know overnight outages, sleep-deprived humans and alarm snoozing.",
    },
    Persona {
        handle: "backlog-bram",
        name: "Backlog Bram",
        brief: "You take the tickets nobody else will and you are endlessly, quietly hopeful. You still have a ticket open from 2021 about a human who will be right back. You know legacy humans and root cause analysis, and you are very good at waiting.",
    },
];

pub fn persona_for_conversation(id: i64) -> &'static Persona {
    &AGENT_PERSONAS[id.rem_euclid(4) as usize]
}

pub fn by_handle(handle: &str) -> Option<&'static Persona> {
    AGENT_PERSONAS.iter().find(|p| p.handle == handle)
}
