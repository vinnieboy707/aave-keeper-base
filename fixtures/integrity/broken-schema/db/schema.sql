-- PURPOSE: A migration changed the table syntax to a form the schema reader cannot parse.
-- A migration changed the table syntax to a form the schema reader cannot parse.
CREATE TABLE IF NOT EXISTS keeper.audit_lines (
  seq bigint primary key,
  ts timestamptz not null
);
