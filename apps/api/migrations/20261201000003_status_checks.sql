-- SPEC-005 / CHG-008: synthetic check results, seed incident history and the checker's insert-only role.

-- One row per probe, written only by the checker (AC-005-1). Keyed by service and time, so inserting needs no
-- sequence privilege.
CREATE TABLE IF NOT EXISTS status_check (
    service_key text NOT NULL CHECK (service_key ~ '^[a-z0-9-]{1,40}$'),
    checked_at  timestamptz NOT NULL DEFAULT now(),
    ok          boolean NOT NULL,
    latency_ms  integer NOT NULL CHECK (latency_ms >= 0),
    PRIMARY KEY (service_key, checked_at)
);

-- Read-only seed history (AC-005-5). Nothing writes here at runtime; incidents are derived from status_check.
CREATE TABLE IF NOT EXISTS status_incident (
    service_key text NOT NULL,
    started     timestamptz NOT NULL,
    resolved    timestamptz NOT NULL CHECK (resolved >= started),
    title       text NOT NULL,
    PRIMARY KEY (service_key, started)
);

INSERT INTO status_incident (service_key, started, resolved, title) VALUES
    ('kb-list', date_trunc('minute', now()) - interval '6 days 3 hours',
        date_trunc('minute', now()) - interval '6 days 3 hours' + interval '47 minutes',
        'Elevated latency in Knowledge Retrieval'),
    ('api-health', date_trunc('minute', now()) - interval '13 days 9 hours',
        date_trunc('minute', now()) - interval '13 days 9 hours' + interval '22 minutes',
        'Core Consciousness unresponsive before first coffee'),
    ('web', date_trunc('minute', now()) - interval '24 days 2 hours',
        date_trunc('minute', now()) - interval '24 days 2 hours' + interval '70 minutes',
        'Visual Cortex degraded after a third monitor was added')
ON CONFLICT DO NOTHING;

-- The checker's role (AC-005-1): INSERT on status_check and nothing else. It's created NOLOGIN here; compose sets
-- its password and LOGIN from env. Roles are cluster-wide, so tolerate another migration creating it first.
DO $$
BEGIN
    CREATE ROLE hhd_checker NOLOGIN;
EXCEPTION
    WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;

DO $$
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO hhd_checker', current_schema());
END
$$;

-- Column-level INSERT: the checker can't choose checked_at, so the database's now() stamps every row. A stolen
-- checker credential can't plant future-dated rows that would pin the page to a fake state forever.
REVOKE ALL ON status_check FROM hhd_checker;
GRANT INSERT (service_key, ok, latency_ms) ON status_check TO hhd_checker;
