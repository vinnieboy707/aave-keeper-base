-- PURPOSE: Durable Supabase tables for liquidation predictions, drops, scorecard and reads.
-- Durable Supabase tables for the always-on liquidation oracle.
--
-- All tables live in the keeper schema and are written through PostgREST with
-- Content-Profile: keeper (src/supabase.ts postRows). Inserts are append-only:
-- unique keys plus resolution=ignore-duplicates make a re-run safe.
--
-- Applied to project cgahfflzotplqsanetbb on 2027-01-02.

create schema if not exists keeper;

create table if not exists keeper.liquidation_reads (
  id                        bigserial primary key,
  chain                     text not null,
  chain_id                  integer not null,
  account                   text not null,
  block                     bigint not null check (block >= 0),
  read_at                   timestamptz not null,
  read_at_pt                text not null,
  health                    numeric(30, 18) not null,
  health_raw                text not null,
  debt_usd                  numeric(38, 8) not null,
  collateral_usd            numeric(38, 8),
  liquidation_threshold_bps integer,
  block_time                timestamptz,
  source                    text not null,
  ingested_at               timestamptz not null default now(),
  unique (chain, account, block)
);

create index if not exists liquidation_reads_lookup_idx
  on keeper.liquidation_reads (chain, account, read_at desc);

create table if not exists keeper.liquidation_predictions (
  id                        bigserial primary key,
  chain                     text not null,
  chain_id                  integer not null,
  account                   text not null,
  block                     bigint not null check (block >= 0),
  read_at                   timestamptz not null,
  time_pt                   text not null,
  health                    numeric(30, 18) not null,
  debt_usd                  numeric(38, 8) not null,
  collateral_usd            numeric(38, 8),
  collateral_mix            jsonb not null default '[]'::jsonb,
  debt_mix                  jsonb not null default '[]'::jsonb,
  trend_per_hour            numeric(38, 18) not null,
  trend_window_hours        numeric(20, 6) not null,
  samples                   integer not null,
  estimated_hours_to_drop   numeric(20, 6) not null,
  estimated_drop_at         timestamptz not null,
  estimated_drop_time_pt    text not null,
  confidence                numeric(6, 4) not null check (confidence >= 0 and confidence <= 1),
  rule_version              text not null,
  created_at                timestamptz not null default now(),
  unique (chain, account, block)
);

create index if not exists liquidation_predictions_account_idx
  on keeper.liquidation_predictions (chain, account, block desc);

create table if not exists keeper.liquidation_drops (
  id              bigserial primary key,
  event_key       text not null unique,
  chain           text not null,
  chain_id        integer not null,
  account         text not null,
  kind            text not null check (kind in ('crossed_below_one', 'liquidated')),
  block           bigint not null check (block >= 0),
  tx_hash         text,
  log_index       integer,
  occurred_at     timestamptz not null,
  time_pt         text not null,
  health          numeric(30, 18),
  debt_usd        numeric(38, 8),
  previous_health numeric(30, 18),
  collateral_asset text,
  debt_asset       text,
  liquidator       text,
  source          text not null,
  created_at      timestamptz not null default now()
);

create index if not exists liquidation_drops_time_idx
  on keeper.liquidation_drops (chain, occurred_at desc);

create table if not exists keeper.liquidation_scorecard (
  id                      bigserial primary key,
  drop_key                text not null unique,
  chain                   text not null,
  account                 text not null,
  drop_block              bigint not null,
  drop_time_pt            text not null,
  actual_drop_at          timestamptz not null,
  prediction_id           bigint,
  prediction_block        bigint,
  prediction_time_pt      text,
  predicted_drop_at       timestamptz,
  predicted_hours_to_drop numeric(20, 6),
  lead_time_hours         numeric(20, 6),
  score                   text not null check (score in ('HIT', 'EARLY', 'LATE', 'MISS')),
  miss_reason             text,
  rule_version            text not null,
  scored_at               timestamptz not null default now()
);

create index if not exists liquidation_scorecard_score_idx
  on keeper.liquidation_scorecard (score, actual_drop_at desc);

create table if not exists keeper.liquidation_oracle_cursor (
  chain      text primary key,
  chain_id   integer not null,
  last_block bigint not null check (last_block >= 0),
  updated_at timestamptz not null default now()
);

comment on table keeper.liquidation_reads is
  'Append-only Aave V3 health/debt reads per chain and block. Trend input for keeper.liquidation_predictions; a failed read is never written as zero.';
comment on table keeper.liquidation_predictions is
  'One row per account, chain and block in the danger zone (health under the rule danger zone, falling, debt > 0): health, debt, trend, estimated drop time, confidence and rule version.';
comment on table keeper.liquidation_drops is
  'One row per real drop at or below health 1.00 or LiquidationCall event, keyed by event_key so a restart cannot double count.';
comment on table keeper.liquidation_scorecard is
  'Durable scorecard: each drop matched to the latest earlier prediction and scored HIT, EARLY, LATE or MISS with the miss reason. Survives restarts and local state loss.';
comment on table keeper.liquidation_oracle_cursor is
  'Last LiquidationCall block scanned per chain so a restart resumes without a gap.';

create table if not exists keeper.liquidation_indicators (
  id                    bigserial primary key,
  chain                 text not null,
  computed_at           timestamptz not null,
  window_from_block     bigint,
  window_to_block       bigint,
  window_from_ms        bigint,
  window_to_ms          bigint,
  total_liquidations    integer not null default 0,
  distinct_accounts     integer not null default 0,
  distinct_liquidators  integer not null default 0,
  collateral_assets     jsonb not null default '[]'::jsonb,
  debt_assets           jsonb not null default '[]'::jsonb,
  hour_distribution     jsonb not null default '[]'::jsonb,
  adjustments           jsonb not null default '[]'::jsonb,
  rule_version          text not null,
  source                text not null,
  created_at            timestamptz not null default now()
);

create index if not exists liquidation_indicators_chain_idx
  on keeper.liquidation_indicators (chain, computed_at desc);

create table if not exists keeper.liquidation_backfill_cursor (
  chain       text primary key,
  chain_id    integer not null,
  from_block  bigint not null,
  to_block    bigint not null,
  status      text not null,
  updated_at  timestamptz not null default now()
);

comment on table keeper.liquidation_indicators is
  'Per-chain liquidation indicators (counts, account/liquidator mixes, asset mixes, hour distribution) computed from keeper.liquidation_drops; feeds the prediction rule.';
comment on table keeper.liquidation_backfill_cursor is
  'Last historical block range scanned by scripts/backfill-liquidations.ts per chain.';
