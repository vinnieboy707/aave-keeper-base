/**
 * Every accepted spelling of a setting, and which one wins.
 *
 * The failure this prevents is quiet: a correct Base endpoint under one name and
 * a dead endpoint under another, where the code reads the dead one and nothing
 * says so. The resolver picks by explicit precedence and says what it ignored.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveEnvChoice } from '../src/config.js';

const HTTP = ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS'] as const;
const WS = ['BASE_WS_RPC_URL', 'WS_RPC_URL'] as const;
const EXPLORER = ['BASESCAN_API_KEY', 'ETHERSCAN_API_KEY'] as const;

describe('resolveEnvChoice', () => {
  it('lets BASE_RPC_URL win over RPC_URL and names what it ignored', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {
      BASE_RPC_URL: 'https://base.example',
      RPC_URL: 'https://arb.example',
    });

    assert.equal(choice.name, 'BASE_RPC_URL');
    assert.equal(choice.value, 'https://base.example');
    assert.deepEqual(choice.ignored, ['RPC_URL']);
    assert.match(choice.warning ?? '', /using BASE_RPC_URL/);
    assert.match(choice.warning ?? '', /ignoring RPC_URL/);
    assert.match(choice.warning ?? '', /takes precedence/);
  });

  it('accepts RPC_URLS as the plural spelling, with a warning naming it', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {
      RPC_URL: 'https://one.example',
      RPC_URLS: 'https://two.example',
    });
    assert.equal(choice.name, 'RPC_URL');
    assert.deepEqual(choice.ignored, ['RPC_URLS']);
    assert.match(choice.warning ?? '', /RPC_URLS/);
  });

  it('uses a single accepted name silently', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, { RPC_URL: 'https://one.example' });
    assert.equal(choice.name, 'RPC_URL');
    assert.equal(choice.value, 'https://one.example');
    assert.deepEqual(choice.ignored, []);
    assert.equal(choice.warning, undefined);
  });

  it('treats blank and placeholder values as absent', () => {
    const blank = resolveEnvChoice('HTTP RPC endpoint', HTTP, { BASE_RPC_URL: '   ', RPC_URL: 'https://real.example' });
    assert.equal(blank.name, 'RPC_URL');

    const placeholder = resolveEnvChoice('websocket endpoint', WS, {
      BASE_WS_RPC_URL: '<key>',
      WS_RPC_URL: 'wss://real.example',
    });
    assert.equal(placeholder.name, 'WS_RPC_URL');
  });

  it('resolves BASE_WS_RPC_URL ahead of WS_RPC_URL', () => {
    const choice = resolveEnvChoice('websocket endpoint', WS, {
      BASE_WS_RPC_URL: 'wss://base.example',
      WS_RPC_URL: 'wss://old.example',
    });
    assert.equal(choice.name, 'BASE_WS_RPC_URL');
    assert.deepEqual(choice.ignored, ['WS_RPC_URL']);
  });

  it('resolves BASESCAN_API_KEY ahead of ETHERSCAN_API_KEY', () => {
    const choice = resolveEnvChoice('Basescan key', EXPLORER, {
      BASESCAN_API_KEY: 'basescan',
      ETHERSCAN_API_KEY: 'etherscan',
    });
    assert.equal(choice.name, 'BASESCAN_API_KEY');
    assert.match(choice.warning ?? '', /ignoring ETHERSCAN_API_KEY/);
  });

  it('reports nothing set without inventing a source', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {});
    assert.equal(choice.name, undefined);
    assert.equal(choice.value, undefined);
    assert.equal(choice.warning, undefined);
  });
});
