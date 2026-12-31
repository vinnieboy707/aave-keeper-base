// PURPOSE: Test file that checks venues base.test for aave-keeper-base.
/**
 * Base venue coverage is a measurement only when n, window, source, UTC time,
 * live liquidity, a quote per pool and every keeper path are present.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { BASE_VENUES_FILE, baseVenueRefusal, loadMeasuredBaseVenues } from '../src/venues-base.js';
import { SWAP_PATHS, WEETH_DEEPER_POOL_LABEL } from '../src/flash.js';

const real = (): Record<string, unknown> => JSON.parse(readFileSync(BASE_VENUES_FILE, 'utf8')) as Record<string, unknown>;

describe('the measured Base venues', () => {
  it('loads the committed measurement with every keeper path covered', () => {
    const doc = loadMeasuredBaseVenues();
    assert.ok((doc.n?.reserves ?? 0) > 0);
    assert.ok((doc.n?.pools_live ?? 0) > 0);
    assert.equal(doc.n?.quote_failures, 0);
    assert.equal(doc.source?.chain_id, 8453);
    assert.ok(SWAP_PATHS.length > 0);
    const basePaths = SWAP_PATHS.filter((path) => path.label !== WEETH_DEEPER_POOL_LABEL);
    assert.ok((doc.n?.paths_checked ?? 0) >= basePaths.length);
  });

  it('refuses a file with no read time', () => {
    const doc = real();
    delete doc.read_utc;
    assert.match(baseVenueRefusal(doc) ?? '', /read_utc is missing/);
  });

  it('refuses a file with no window', () => {
    const doc = real();
    delete doc.window;
    assert.match(baseVenueRefusal(doc) ?? '', /window\.blocks/);
  });

  it('refuses a file with no n or source', () => {
    const noN = real();
    delete noN.n;
    assert.match(baseVenueRefusal(noN) ?? '', /n\.reserves/);
    const noSource = real();
    delete noSource.source;
    assert.match(baseVenueRefusal(noSource) ?? '', /source\.rpc_host/);
  });

  it('refuses a failed quote or zero-liquidity pool', () => {
    const failed = real();
    const pools = (failed.venues as { uniswap_v3_base: { pools: { quoteFailed: string | null }[] } }).uniswap_v3_base.pools;
    pools[0]!.quoteFailed = 'execution reverted';
    assert.match(baseVenueRefusal(failed) ?? '', /quote failed/);

    const dead = real();
    const deadPools = (dead.venues as { uniswap_v3_base: { pools: { liquidityMin: string }[] } }).uniswap_v3_base.pools;
    deadPools[0]!.liquidityMin = '0';
    assert.match(baseVenueRefusal(dead) ?? '', /zero measured liquidity/);
  });

  it('exempts only the mainnet-only deeper weETH/WETH 0.05% path from the Base measurement', () => {
    assert.ok(SWAP_PATHS.some((path) => path.label === WEETH_DEEPER_POOL_LABEL));
    assert.equal(baseVenueRefusal(real()), undefined);
    const doc = real();
    const pools = (doc.venues as { uniswap_v3_base: { pools: { label: string }[] } }).uniswap_v3_base.pools;
    for (const pool of pools) pool.label = pool.label.replace(WEETH_DEEPER_POOL_LABEL, 'OTHER');
    assert.equal(baseVenueRefusal(doc), undefined, 'the deeper path was never covered by this Base file');
    for (const pool of pools) pool.label = pool.label.replace(SWAP_PATHS[0]!.label, 'OTHER');
    assert.match(baseVenueRefusal(doc) ?? '', /keeper path not measured on Base/);
  });

  it('refuses a measurement that leaves a keeper path unmeasured', () => {
    const doc = real();
    const pools = (doc.venues as { uniswap_v3_base: { pools: { label: string }[] } }).uniswap_v3_base.pools;
    for (const pool of pools) pool.label = pool.label.replace(SWAP_PATHS[0]!.label, 'OTHER');
    assert.match(baseVenueRefusal(doc) ?? '', /keeper path not measured on Base/);
  });
});
