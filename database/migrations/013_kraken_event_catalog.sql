-- Event-isolated private Kraken catalog. No private strategy rows in public source.
CREATE TABLE IF NOT EXISTS avengers_kraken_private.events (
 event_key text PRIMARY KEY CHECK(event_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 test_mode boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS avengers_kraken_private.event_map_sequence (
 event_key text NOT NULL REFERENCES avengers_kraken_private.events(event_key),
 tickets_left smallint NOT NULL CHECK(tickets_left BETWEEN 1 AND 56),
 map_code text NOT NULL CHECK(map_code ~ '^M([1-9]|10)$'),
 PRIMARY KEY(event_key,tickets_left)
);
CREATE TABLE IF NOT EXISTS avengers_kraken_private.event_routes (
 event_key text NOT NULL REFERENCES avengers_kraken_private.events(event_key),
 route_id text NOT NULL CHECK(route_id ~ '^[a-z0-9_-]{2,40}$'),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 steps jsonb NOT NULL CHECK(jsonb_typeof(steps)='array'),
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(event_key,route_id)
);
CREATE TABLE IF NOT EXISTS avengers_kraken_private.loadout_catalog (
 code text PRIMARY KEY CHECK(code ~ '^[A-Z0-9_]{2,24}
ALTER TABLE avengers_kraken_private.battles DROP CONSTRAINT battles_loadout_check;
REVOKE ALL ON avengers_kraken_private.events, avengers_kraken_private.event_map_sequence, avengers_kraken_private.event_routes, avengers_kraken_private.loadout_catalog FROM PUBLIC;
GRANT SELECT ON avengers_kraken_private.events, avengers_kraken_private.event_map_sequence, avengers_kraken_private.event_routes, avengers_kraken_private.loadout_catalog TO avengers_kraken_runtime;
),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 100)
);
INSERT INTO avengers_kraken_private.loadout_catalog(code,title) VALUES ('SR','SR — Sirion/Raccoon'),('GC','GC — GigaChicken') ON CONFLICT DO NOTHING;
ALTER TABLE avengers_kraken_private.battles ADD CONSTRAINT battles_loadout_catalog_fkey FOREIGN KEY(loadout) REFERENCES avengers_kraken_private.loadout_catalog(code);
ALTER TABLE avengers_kraken_private.battles DROP CONSTRAINT battles_loadout_check;
REVOKE ALL ON avengers_kraken_private.events, avengers_kraken_private.event_map_sequence, avengers_kraken_private.event_routes, avengers_kraken_private.loadout_catalog FROM PUBLIC;
GRANT SELECT ON avengers_kraken_private.events, avengers_kraken_private.event_map_sequence, avengers_kraken_private.event_routes, avengers_kraken_private.loadout_catalog TO avengers_kraken_runtime;
