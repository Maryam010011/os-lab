CREATE TABLE IF NOT EXISTS folio (
  id varchar PRIMARY KEY,
  state text NOT NULL
);

CREATE TABLE IF NOT EXISTS decision (
  seq serial PRIMARY KEY,
  folio varchar NOT NULL REFERENCES folio(id),
  version integer NOT NULL CHECK (version >= 1),
  actor varchar NOT NULL,
  key varchar NOT NULL,
  command text NOT NULL,
  snapshot text NOT NULL,
  response text,
  "collectionHash" varchar,
  "modelVersion" varchar,
  at varchar NOT NULL,
  UNIQUE(folio, version),
  UNIQUE(folio, key)
);

CREATE INDEX IF NOT EXISTS idx_decision_folio_version ON decision (folio, version);

CREATE OR REPLACE FUNCTION prevent_decision_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Decision journal is append-only; % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS decision_immutable ON decision;
CREATE TRIGGER decision_immutable
BEFORE UPDATE OR DELETE ON decision
FOR EACH ROW EXECUTE FUNCTION prevent_decision_mutation();
