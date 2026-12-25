/**
 * Root AGENTS.md number drift guard.
 *
 * Every hard number in the root AGENTS.md must still match the code constant it
 * describes and the latest measured gas read. Change a code constant and the
 * document is stale; change a document number and the test is red. The profit
 * floor is checked as a rule, not only as a number: gas cost plus the policy
 * margin, with the latest measured gas read and the dollar floor it produces.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { formatEther } from 'viem';
import { API_ROUTES } from '../src/api-routes.js';
import { BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, chainEntry } from '../src/chains.js';
import { BASE_BLOCK_MS } from '../src/competition.js';
import { DEFAULT_PROFIT_FLOOR_BPS, DEFAULT_RPC_URL, LIVE_FLASH_LIQUIDATOR, resolveRpcEndpoints } from '../src/config.js';
import { LANDING_BLOCK_LIMIT } from '../src/landing.js';
import { MODEL_PROVIDERS, MODEL_PROVIDER_ORDER } from '../src/model-fallback.js';
import {
  COLD_OWNER,
  MIN_PROFIT_BPS_CONTRACT,
  TARGET_MIN_PROFIT_BPS,
  setMinProfitBpsCall,
} from '../src/min-profit-bps.js';
import { FINISH_CONTRACT, FINISH_OPERATOR, FINISH_OWNER, FINISH_TARGET_WEI, MIN_SIGNER_ETH_DEFAULT } from '../src/finish-plan.mjs';
import { MAINNET_KEEPER_ENV, ROTATION_OPERATOR, signerFloorWei } from '../src/phone-command.js';
import { DEFAULT_MIN_PROFIT_OVER_GAS_USD, profitFloorVerdict, requiredNetProfitUsd } from '../src/profit-floor.js';
import { POOL_EVENTS } from '../src/push-lane.js';
import { ROLL_EVERY } from '../src/roll.js';
import { ARBITRUM_ROUND_MS, unitMs } from '../src/rounds.js';
import { REPAIR_RULES } from '../src/self-repair.js';
import { KEEPER_EVENT_KINDS } from '../src/webhook.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
};

function capture(pattern: RegExp, text: string, label: string): RegExpExecArray {
  const match = pattern.exec(text);
  assert.ok(match !== null, `AGENTS.md is missing ${label}`);
  return match;
}

function num(token: string | undefined, label: string): number {
  if (token === undefined) throw new Error(`AGENTS.md is missing ${label}`);
  const value = Number(token);
  const number = Number.isFinite(value) ? value : WORDS[token.toLowerCase()];
  assert.ok(number !== undefined && Number.isFinite(number), `AGENTS.md ${label} is not a number: ${token}`);
  return number;
}

test('root AGENTS.md hard numbers match the code and the latest measured gas read', () => {
  const agents = read('AGENTS.md');
  const policy = JSON.parse(read('policy.json')) as { minProfitOverGasUsd: number };
  const spec = JSON.parse(read('spec/keeper.spec.json')) as {
    deployments: {
      mainnet: {
        address: string;
        block: number;
        at: string;
        codeBytes: number;
        floorBps: number;
        owner: string;
        operator: string;
        note: string;
      };
    };
  };
  const deployment = JSON.parse(read('data/executor-deployment.json')) as { contract: string; codeBytes: number };

  // m321: the profit floor above zero is removed; net zero or below is refused.
  assert.match(agents, /m321, Chenzo, 2026-12-23/);
  assert.ok(agents.includes('he does not want a profit floor, and he wants the bonus as high as'), 'AGENTS.md must carry Chenzo\'s quote');
  assert.match(agents, /`minProfitOverGasUsd` in `policy\.json` must be `0`/);
  assert.equal(policy.minProfitOverGasUsd, 0);
  assert.equal(policy.minProfitOverGasUsd, DEFAULT_MIN_PROFIT_OVER_GAS_USD);
  assert.equal(DEFAULT_MIN_PROFIT_OVER_GAS_USD, 0);
  assert.ok(agents.includes('`MIN_PROFIT_OVER_GAS_USD`'), 'AGENTS.md must name the env override');
  assert.ok(agents.includes('net after gas and swap cost must be above zero'));
  assert.equal(requiredNetProfitUsd(2, policy.minProfitOverGasUsd), 0);
  assert.equal(profitFloorVerdict({ netUsd: 0.0001, gasCostUsd: 2, minProfitOverGasUsd: policy.minProfitOverGasUsd }).ok, true);
  assert.equal(profitFloorVerdict({ netUsd: 0, gasCostUsd: 2, minProfitOverGasUsd: policy.minProfitOverGasUsd }).ok, false);
  const bps = capture(/floor target is `setMinProfitBps\((\d+)\)` \((\d+) bps\)/, agents, 'the owner floor target');
  assert.equal(num(bps[1], 'setMinProfitBps target'), TARGET_MIN_PROFIT_BPS);
  assert.equal(num(bps[2], 'bps target'), TARGET_MIN_PROFIT_BPS);
  assert.equal(TARGET_MIN_PROFIT_BPS, 1);
  assert.equal(setMinProfitBpsCall().bps, TARGET_MIN_PROFIT_BPS);
  assert.equal(DEFAULT_PROFIT_FLOOR_BPS, TARGET_MIN_PROFIT_BPS);
  assert.match(agents, /0\s+disables the on-chain positive-profit check/);
  const m122 = capture(/m122, Chenzo, ([^)]+)\)/, agents, 'the m122 decision time')[1] ?? '';
  assert.equal(m122, '2026-12-17 22:29 PT');
  for (const file of ['src/profit-floor.ts', 'src/min-profit-bps.ts']) {
    assert.ok(read(file).includes(`Chenzo, ${m122}`), `${file} must carry the same m122 decision time`);
  }
  for (const file of ['policy.ts', 'sizing.ts', 'gas-bid.ts', 'competition.ts', 'prepared.ts', 'attempts.ts', 'replay.ts', 'keeper.ts', 'market.ts']) {
    assert.ok(read(`src/${file}`).includes("from './profit-floor.js'"), `${file} must use the one profit-floor formula`);
  }

  // Chain ids, contracts, owner and operator.
  const chains = capture(/`CHAIN_ID` accepts (\d+) or (\d+) \(Base, the default\)/, agents, 'the CHAIN_ID values');
  assert.equal(num(chains[1], 'ethereum chain id'), ETHEREUM_CHAIN_ID);
  assert.equal(num(chains[2], 'base chain id'), BASE_CHAIN_ID);
  const mainnetContract = capture(/`(0x[0-9a-fA-F]{40})` on chain 1, from the chain entry/, agents, 'the mainnet contract')[1] ?? '';
  assert.equal(mainnetContract, chainEntry(ETHEREUM_CHAIN_ID).flashLiquidator);
  assert.equal(mainnetContract, FINISH_CONTRACT);
  assert.equal(mainnetContract, MIN_PROFIT_BPS_CONTRACT);
  const baseContract = capture(/older Base v4 contract `(0x[0-9a-fA-F]{40})`/, agents, 'the Base v4 contract')[1] ?? '';
  assert.equal(baseContract, chainEntry(BASE_CHAIN_ID).flashLiquidator);
  assert.equal(baseContract, LIVE_FLASH_LIQUIDATOR);
  assert.equal(baseContract, deployment.contract);
  const operator = capture(/with operator `(0x[0-9a-fA-F]{40})`/, agents, 'the operator address')[1] ?? '';
  assert.equal(operator, FINISH_OPERATOR);
  assert.equal(operator, ROTATION_OPERATOR);
  assert.equal(operator, MAINNET_KEEPER_ENV.OPERATOR_ADDRESS);
  const owner = capture(/owned by the cold\s+owner \(`(0x[0-9a-fA-F]{4})…([0-9a-fA-F]{4})`\)/, agents, 'the cold owner');
  assert.ok(COLD_OWNER.startsWith(owner[1] ?? '') && COLD_OWNER.endsWith(owner[2] ?? ''), 'the AGENTS.md owner prefix and suffix must match COLD_OWNER');
  assert.equal(FINISH_OWNER, COLD_OWNER);
  assert.equal(MAINNET_KEEPER_ENV.OWNER_ADDRESS, COLD_OWNER);

  // Deploy date, block, bytecode size and on-chain floor.
  const deployed = capture(/deployed\s+(\d{4}-\d{2}-\d{2}) at block ([\d,]+) from the source in this tree/, agents, 'the deploy date and block');
  assert.equal(deployed[1], spec.deployments.mainnet.at);
  assert.equal(Number((deployed[2] ?? '').replace(/,/g, '')), spec.deployments.mainnet.block);
  const bytesBps = capture(/([\d,]+) bytes, unpaused and `minProfitBps` (\d+)/, agents, 'the bytecode size and minProfitBps');
  assert.equal(Number((bytesBps[1] ?? '').replace(/,/g, '')), spec.deployments.mainnet.codeBytes);
  assert.equal(Number(bytesBps[2]), spec.deployments.mainnet.floorBps);
  assert.equal(spec.deployments.mainnet.codeBytes, deployment.codeBytes);
  assert.equal(spec.deployments.mainnet.address, mainnetContract);
  assert.ok(spec.deployments.mainnet.note.includes('unpaused'), 'the mainnet spec record must say unpaused');

  // RPC paths and default host order.
  const phone = capture(/Mainnet phone path: `([^`]+)` first, then `([^`]+)`; the head socket is `([^`]+)`/, agents, 'the phone RPC path');
  assert.equal(MAINNET_KEEPER_ENV.RPC_URL, `${phone[1]},${phone[2]}`);
  assert.equal(MAINNET_KEEPER_ENV.WS_RPC_URL, phone[3]);
  const chain1Hosts = chainEntry(ETHEREUM_CHAIN_ID).rpcUrl.split(',').map((url) => new URL(url).hostname);
  assert.deepEqual(chain1Hosts, [
    'eth.drpc.org',
    'rpc.flashbots.net',
    'mainnet.gateway.tenderly.co',
    'ethereum-rpc.publicnode.com',
    'eth.blocktailor.com',
  ]);
  const chain1Phrase = capture(/Chain 1 defaults in `src\/chains\.ts` list ([^;]+?)(?: —|\.)/, agents, 'the chain 1 RPC order')[1] ?? '';
  let last = -1;
  for (const name of ['dRPC', 'Flashbots', 'Tenderly', 'publicnode', 'Blocktailor']) {
    const at = chain1Phrase.indexOf(name);
    assert.ok(at > last, `AGENTS.md chain 1 RPC order must list ${name} in the code order`);
    last = at;
  }
  const baseHosts = DEFAULT_RPC_URL.split(',').map((url) => new URL(url).hostname);
  assert.deepEqual(baseHosts, [
    'base.drpc.org',
    'gateway.tenderly.co',
    'base-rpc.publicnode.com',
    'base-mainnet.gateway.tatum.io',
    'base.daybreak-rpc.network',
    'rpc-base.blockmachine.io',
  ]);
  const basePhrase = capture(/Base default in `src\/config\.ts` lists ([^.]+)\./, agents, 'the Base RPC order')[1] ?? '';
  last = -1;
  for (const name of ['dRPC', 'Tenderly', 'publicnode', 'Tatum', 'Daybreak', 'Blockmachine']) {
    const at = basePhrase.indexOf(name);
    assert.ok(at > last, `AGENTS.md Base RPC order must list ${name} in the code order`);
    last = at;
  }
  const derived = resolveRpcEndpoints(ETHEREUM_CHAIN_ID, chainEntry(ETHEREUM_CHAIN_ID).rpcUrl, {});
  assert.equal(derived.wsSource, 'derived from the HTTP endpoint');
  assert.equal(derived.wsRpcUrl?.replace(/\/$/, ''), 'wss://eth.drpc.org');

  // Registry counts and named rules.
  assert.equal(num(capture(/TypeScript strictness \((\w+) configs\)/, agents, 'the tsconfig count')[1], 'tsconfig count'), 3);
  assert.equal(readdirSync(ROOT).filter((name) => /^tsconfig.*\.json$/.test(name)).length, 3);
  assert.equal(
    num(capture(/Advanced troubleshooting \((\w+) phases\)/, agents, 'the troubleshooting phase count')[1], 'phase count'),
    (read('docs/TROUBLESHOOTING.md').match(/^## Phase \d+/gm) ?? []).length,
  );
  const refusalBlock = /export type RefusalCode =([\s\S]*?);/.exec(read('src/executor.ts'))?.[1] ?? '';
  assert.equal(
    num(capture(/Dry-run executor: one plan, (\w+) refusals/, agents, 'the executor refusal count')[1], 'refusal count'),
    (refusalBlock.match(/\| '[a-z_]+'/g) ?? []).length,
  );
  assert.equal(
    num(capture(/Self-repair: (\w+) rules/, agents, 'the self-repair rule count')[1], 'self-repair rule count'),
    REPAIR_RULES.length,
  );
  const rounds = capture(/Round awareness: (\d+) ms on Arbitrum, (\w+) block on Base/, agents, 'the round timings');
  assert.equal(num(rounds[1], 'Arbitrum round ms'), ARBITRUM_ROUND_MS);
  assert.equal(num(rounds[2], 'Base round blocks'), 1);
  assert.equal(unitMs('base'), BASE_BLOCK_MS);
  assert.equal(
    num(capture(/Keeper webhook: (\w+) report-only events/, agents, 'the webhook event count')[1], 'webhook event count'),
    KEEPER_EVENT_KINDS.length,
  );
  const push = capture(/Push lane: (\w+) socket, (\w+) Pool events/, agents, 'the push lane counts');
  assert.equal(num(push[1], 'push lane sockets'), 1);
  assert.equal(num(push[2], 'push lane Pool events'), POOL_EVENTS.length);
  assert.ok(read('src/triggers.ts').includes('one socket'), 'the push lane must still use one socket');
  assert.equal(
    num(capture(/The roll: a report every (\d+) executions/, agents, 'the roll interval')[1], 'roll interval'),
    ROLL_EVERY,
  );
  assert.equal(
    num(capture(/Tip shelf and (\w+)-block landing/, agents, 'the landing block limit')[1], 'landing block limit'),
    LANDING_BLOCK_LIMIT,
  );
  assert.ok(read('src/oracle-batch.ts').includes('exactly one request leaves this module'));
  assert.ok(read('src/oracle-batch.ts').includes('calls: 1'));
  assert.ok(read('src/tip-shelf.ts').includes('Reads the shelf in one request.'));
  assert.match(agents, /One batched oracle price read/);
  assert.match(agents, /The tip shelf from one `eth_feeHistory`/);
  const finishEth = Number(capture(/Phone one-paste finish command: .*?([0-9.]+) ETH \(MIN_SIGNER_ETH floor\)/, agents, 'the finish ETH floor')[1]);
  assert.equal(finishEth, Number(MIN_SIGNER_ETH_DEFAULT));
  assert.equal(formatEther(FINISH_TARGET_WEI), MIN_SIGNER_ETH_DEFAULT);
  assert.equal(formatEther(signerFloorWei(undefined)), MIN_SIGNER_ETH_DEFAULT);
  assert.equal(chainEntry(ETHEREUM_CHAIN_ID).minDeployerEthWei, FINISH_TARGET_WEI);
  const resolveSection = agents.slice(agents.indexOf('## The resolve loop'), agents.indexOf('## Integration registry'));
  assert.equal(
    num(capture(/do these (\w+) steps in/, agents, 'the resolve loop step count')[1], 'resolve loop step count'),
    (resolveSection.match(/^\d+\. \*\*/gm) ?? []).length,
  );
  assert.equal(capture(/handoff-protocol:start \(kit ([0-9.]+)\)/, agents, 'the handoff kit version')[1], capture(/export const KIT_VERSION = '([^']+)'/, read('.agents/handoff.mjs'), 'the code KIT_VERSION')[1]);

  // The latest measured gas read and the profit floor it produces (section 6 of the gap doc).
  const gasDoc = read('docs/profit/mainnet-gap-2026-12-19.md');
  const latest = gasDoc.slice(gasDoc.indexOf('## 6. Fresh refresh at block'));
  assert.ok(latest.length > 0, 'the latest measured gas read section must exist');
  const gasPrice = Number(capture(/- \*\*Gas price:\*\* spot ([0-9.]+) gwei/, latest, 'the spot gas price')[1]);
  const ethUsd = Number((capture(/- \*\*ETH\/USD:\*\* \$([0-9,.]+)/, latest, 'the ETH/USD price')[1] ?? '').replace(/,/g, ''));
  const costLine = capture(
    /- \*\*Gas cost of one repay:\*\* ([\d,]+) gas × ([0-9.]+) gwei ×\s*\$([0-9,.]+) = \*\*\$([0-9,.]+)\*\*/,
    latest,
    'the gas cost of one repay',
  );
  // m321: the dated read recorded the old m122 margin; the live policy is zero.
  const floorLine = capture(/- \*\*Dollar floor:\*\* gas \+ \$([0-9.]+) = \*\*\$([0-9.]+)\*\*/, latest, 'the dollar floor');
  const gasUnits = Number((costLine[1] ?? '').replace(/,/g, ''));
  assert.equal(Number(costLine[2]), gasPrice);
  assert.equal(Number((costLine[3] ?? '').replace(/,/g, '')), ethUsd);
  const measuredCost = Math.round(((gasUnits * gasPrice * ethUsd) / 1e9) * 1e6) / 1e6;
  assert.equal(Number((costLine[4] ?? '').replace(/,/g, '')), measuredCost);
  assert.equal(Number(floorLine[1]), 0.01, 'the dated read recorded the superseded m122 one cent margin');
  assert.equal(policy.minProfitOverGasUsd, 0, 'm321 removed the floor above zero');
  const measuredFloor = Math.round((measuredCost + 0.01) * 1e6) / 1e6;
  assert.equal(Number(floorLine[2]), measuredFloor);
  assert.match(latest, /m321 removed that extra floor/);

  // m356: the root integration registry and the AI feature and resource register
  // must name only real owner files, real docs and real gates, and must carry
  // every model provider, API route, connected app, account skill and agent
  // feature the strongest available agent uses.
  const registryStart = agents.indexOf('## Integration registry');
  const aiStart = agents.indexOf('## AI feature and resource register');
  const floorStart = agents.indexOf('## Floor and fee source register');
  assert.ok(registryStart >= 0 && aiStart > registryStart && floorStart > aiStart, 'AGENTS.md must carry the integration registry, the AI feature and resource register, then the floor register');
  const registry = agents.slice(registryStart, aiStart);
  const aiSection = agents.slice(aiStart, floorStart);
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  const registryRows = registry
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.startsWith('| Feature |'));
  assert.ok(registryRows.length >= 70, `the integration registry must hold every feature row, found ${registryRows.length}`);
  for (const row of registryRows) {
    const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
    assert.equal(cells.length, 4, `integration registry row must have four cells: ${row.slice(0, 80)}`);
    assert.ok((cells[1] ?? '').length > 0 && (cells[2] ?? '').length > 0 && (cells[3] ?? '').length > 0, `integration registry row has an empty owner, gate or doc cell: ${row.slice(0, 80)}`);
    for (const match of row.matchAll(/`([^`\s]+)`/g)) {
      const token = match[1] ?? '';
      if (token.startsWith('npm run ') || token.includes('*') || token.includes(':')) continue;
      if (/^(src|scripts|tests|docs|contracts|config|data|cloud-brain|solana|deploy|handoff|db|spec|rules|\.agents|\.claude|\.githooks)\//.test(token)) {
        assert.ok(existsSync(join(ROOT, token)), `integration registry names a missing path: ${token}`);
      }
    }
    for (const match of row.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      const target = match[1] ?? '';
      if (!target.startsWith('http')) assert.ok(existsSync(join(ROOT, target)), `integration registry links a missing doc: ${target}`);
    }
    for (const match of row.matchAll(/npm run ([\w:-]+)/g)) {
      const script = match[1] ?? '';
      assert.ok(script in pkg.scripts, `integration registry names a missing npm script: ${script}`);
    }
  }
  for (const feature of [
    'Universal contract and per-chain settings',
    'Universal contract completeness',
    'Arbitrum completeness and Base deploy guard',
    'Solana read-only scan and prepare-only liquidation interfaces',
    'Shared agent handoff',
    'Freebuff CLI project config and Cloud Brain MCP',
    'Cloud Brain Worker',
    'Free model fallback router',
    'One API route layer',
    'Keyless money capabilities',
    'Close-approach health ladder',
    'Resumable full-history Aave Borrow scan',
    'Active-listening gate',
    'Stats gate',
    'Contract connections and proof register',
    'Strict standard end to end',
    'Vocabulary canon',
    'Banking dashboard and read-only overview API',
    'Mainnet Flashbots Protect write path',
    'Host and API latency sweep',
    'Venue and flash-lender matrix',
    'Arbitrage definition and optimal-size argmax',
    'Fatal handler, real-client test seam and reviewed degradations',
  ]) {
    assert.ok(registry.includes(feature), `the integration registry is missing the feature: ${feature}`);
  }
  for (const [index, id] of MODEL_PROVIDER_ORDER.entries()) {
    const provider = MODEL_PROVIDERS.find((entry) => entry.id === id);
    assert.ok(provider !== undefined, `model provider order names an unknown id: ${id}`);
    assert.ok(aiSection.includes(`| ${index + 1} | ${provider.label} | \`${provider.id}\` |`), `the AI register is missing model provider row: ${provider.label}`);
    for (const envName of provider.keyEnvNames) {
      assert.ok(aiSection.includes(`\`${envName}\``), `the AI register is missing model provider env name: ${envName}`);
    }
  }
  for (const route of API_ROUTES) {
    assert.ok(aiSection.includes(`| ${route.label} | \`${route.id}\` |`), `the AI register is missing API route row: ${route.label}`);
  }
  for (const app of ['Alchemy', 'Anthropic Administrator', 'Etherscan', 'Gemini', 'GitHub', 'GitLab', 'Gmail', 'Google Analytics', 'Google Calendar', 'Google Docs', 'Google Drive', 'Google Super', 'Supabase', 'Uniswap API']) {
    assert.ok(aiSection.includes(`| ${app} |`), `the AI register is missing connected app: ${app}`);
  }
  for (const skill of [
    'real-money-guardrails', 'money-safe-coding', 'honeycomb-ops', 'keeper-health-and-repair', 'measured-edge',
    'profit-and-positions', 'accuracy-and-persistence', 'doc-to-policy', 'chain-onboarding', 'schema-invariants',
    'rpc-key-hygiene', 'stats-gate', 'prove-the-check', 'system-map-drift', 'one-tree-merge', 'skill-creator',
    'agent-browser', 'mcp-builder', 'brainstorming', 'frontend-design', 'improve-codebase-architecture',
    'find-skills', 'codebase-design', 'azure-diagnostics', 'multi-stage-dockerfile', 'azure-kubernetes',
    'python-performance-optimization', 'api-design-principles', 'azure-ai', 'accessibility',
    'nodejs-backend-patterns', 'systematic-debugging', 'tailwind-design-system', 'workers-best-practices',
  ]) {
    assert.ok(aiSection.includes(`\`${skill}\``), `the AI register is missing account skill: ${skill}`);
  }
  for (const tool of [
    'cloud_sandbox_create', 'run_terminal_command', 'terminal', 'code_search', 'glob', 'read_files',
    'write_file', 'str_replace', 'freebuff-projects-subagent', 'researcher-web', 'freebuff-auditor',
    'web_search', 'read_url', 'preview_playwright', 'preview_upload_file', 'preview_download_file',
    'cloud_show_dev_server', 'search_history', 'load_tools', 'generate_image', 'artifacts', 'sound',
    'sites', 'templates', 'inline_visuals', 'preview', 'computer',
  ]) {
    assert.ok(aiSection.includes(`\`${tool}\``), `the AI register is missing agent feature: ${tool}`);
  }
});
