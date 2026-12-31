// PURPOSE: Test file that checks external docs.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const doc = readFileSync(new URL('../docs/EXTERNAL-DOCS.md', import.meta.url), 'utf8');

describe('external docs and provider status', () => {
  it('records the four Etherscan URLs and the key facts read on 2026-12-21', () => {
    for (const url of ['https://docs.etherscan.io/llms.txt', 'https://docs.etherscan.io/endpoint-overview', 'https://docs.etherscan.io/supported-chains', 'https://docs.etherscan.io/rate-limits']) assert.ok(doc.includes(url), url);
    assert.match(doc, /3 calls\/second, up to 100,000 calls\/day/);
    assert.match(doc, /Base 8453 paid tier only/);
    assert.match(doc, /one `ETHERSCAN_API_KEY` covers Base/);
  });

  it('keeps NodeCloud, NodeCore, Render and Base at FAILED until docs arrive', () => {
    for (const provider of ['NodeCloud', 'NodeCore', 'Render', 'Base']) {
      const row = doc.split('\n').find((line) => line.startsWith(`| ${provider} |`));
      assert.ok(row, `${provider} row exists`);
      assert.match(row, /\| FAILED \|/, `${provider} stays FAILED`);
    }
  });
});
