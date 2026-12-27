-- Krikbuzz Live — PostgreSQL Schema (all 6 core tables)
-- Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  short_title     TEXT NOT NULL,
  venue           TEXT NOT NULL,
  overs_limit     INTEGER NOT NULL DEFAULT 4,
  team_a          TEXT NOT NULL,
  team_a_short    TEXT NOT NULL,
  team_b          TEXT NOT NULL,
  team_b_short    TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'upcoming', 'completed')),
  current_cycle   INTEGER NOT NULL DEFAULT 1,
  current_innings INTEGER NOT NULL DEFAULT 1 CHECK (current_innings IN (1, 2)),
  target          INTEGER,
  last_seq        INTEGER NOT NULL DEFAULT 0,
  result_text     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  id               BIGSERIAL PRIMARY KEY,
  match_id         TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq              INTEGER NOT NULL,
  cycle            INTEGER NOT NULL,
  innings          INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num         INTEGER NOT NULL CHECK (over_num >= 1),
  ball_in_over     INTEGER NOT NULL CHECK (ball_in_over >= 0),
  legal_ball       BOOLEAN NOT NULL DEFAULT TRUE,
  batter           TEXT NOT NULL,
  non_striker      TEXT NOT NULL,
  bowler           TEXT NOT NULL,
  runs             INTEGER NOT NULL CHECK (runs >= 0),
  batter_runs      INTEGER NOT NULL CHECK (batter_runs >= 0),
  extras           INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type       TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  is_wicket        BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type      TEXT CHECK (wicket_type IN ('caught', 'bowled', 'lbw', 'runout', 'stumped')),
  dismissed_batter TEXT,
  event_note       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON balls (match_id, seq ASC);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_seq
  ON balls (match_id, cycle, seq ASC);

CREATE TABLE IF NOT EXISTS predictions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id      TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle         INTEGER NOT NULL,
  innings       INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num      INTEGER NOT NULL CHECK (over_num >= 1),
  bucket        TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points        INTEGER,
  scored        BOOLEAN NOT NULL DEFAULT FALSE,
  actual_runs   INTEGER,
  actual_bucket TEXT CHECK (actual_bucket IN ('0-5', '6-10', '11+')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scored_at     TIMESTAMPTZ,
  UNIQUE (user_id, match_id, cycle, innings, over_num)
);

CREATE INDEX IF NOT EXISTS idx_predictions_scoring
  ON predictions (match_id, cycle, innings, over_num, scored);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         TEXT PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name  TEXT NOT NULL,
  user_role  TEXT NOT NULL CHECK (user_role IN ('fan', 'admin')),
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created
  ON chat_messages (match_id, created_at DESC);

CREATE TABLE IF NOT EXISTS commentary (
  id         BIGSERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  cache_key  TEXT NOT NULL,
  text       TEXT NOT NULL,
  source     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_commentary_cache_key
  ON commentary (cache_key);
