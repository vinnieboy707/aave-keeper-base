-- PURPOSE: Schema module or file in aave-keeper-base.
create table if not exists keeper.audit_lines (
  seq bigint primary key,
  ts timestamptz not null
);
