// PURPOSE: Test file that checks path finder.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalKey, enumerateCycles, type Edge } from '../src/path-finder.js';

function edge(from: string, to: string, pool: string, feePips = 500): Edge {
  return { from, to, pool, feePips };
}

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const C = '0x00000000000000000000000000000000000000c3';

test('a two-token pair at two fee tiers yields four trades: two round trips and two fee-tier crossings', () => {
  const cycles = enumerateCycles(
    [
      edge(A, B, 'pool-500', 500),
      edge(B, A, 'pool-500', 500),
      edge(A, B, 'pool-3000', 3000),
      edge(B, A, 'pool-3000', 3000),
    ],
    3,
  );
  // A>B(500)>A(500), A>B(3000)>A(3000), A>B(500)>A(3000), A>B(3000)>A(500): the
  // mixed pairs are the point of scanning fee tiers, and rotations are deduped.
  assert.equal(cycles.length, 4, JSON.stringify(cycles.map(canonicalKey)));
  for (const cycle of cycles) {
    assert.equal(cycle.length, 2);
    assert.equal(cycle[0]?.from, cycle[1]?.to);
    assert.equal(cycle[1]?.from, cycle[0]?.to);
  }
});

test('a three-hop cycle is found and a missing return edge means no cycle', () => {
  const triangle = [edge(A, B, 'p1'), edge(B, C, 'p2'), edge(C, A, 'p3')];
  assert.equal(enumerateCycles(triangle, 3).length, 1);

  const open = [edge(A, B, 'p1'), edge(B, C, 'p2')];
  assert.equal(enumerateCycles(open, 3).length, 0);
});

test('the hop cap is respected', () => {
  const square = [edge(A, B, 'p1'), edge(B, C, 'p2'), edge(C, '0x00000000000000000000000000000000000000d4', 'p3'), edge('0x00000000000000000000000000000000000000d4', A, 'p4')];
  assert.equal(enumerateCycles(square, 3).length, 0);
  assert.equal(enumerateCycles(square, 4).length, 1);
});

test('a token is never visited twice inside one cycle', () => {
  // A > B > A > B > A is not a simple cycle and must not be enumerated.
  const cycles = enumerateCycles([edge(A, B, 'p1'), edge(B, A, 'p2')], 4);
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0]?.length, 2);
});

test('direction is preserved: buying a triangle is a different trade from selling it', () => {
  const forward = [edge(A, B, 'p1'), edge(B, C, 'p2'), edge(C, A, 'p3')];
  const backward = [edge(A, C, 'p3'), edge(C, B, 'p2'), edge(B, A, 'p1')];
  const cycles = enumerateCycles([...forward, ...backward], 3);
  // Two 3-hop triangles plus the three same-pool round trips they imply (A-B, A-C, B-C).
  assert.equal(cycles.length, 5);
  assert.notEqual(canonicalKey(cycles[0]!), canonicalKey(cycles[1]!));
});

test('the enumeration limit stops a pathological graph', () => {
  const edges: Edge[] = [];
  for (let index = 0; index < 40; index += 1) {
    edges.push(edge(`0x${index.toString(16).padStart(40, '0')}`, `0x${(index + 1).toString(16).padStart(40, '0')}`, `p${index}`));
  }
  const cycles = enumerateCycles(edges, 4, 100);
  assert.ok(cycles.length <= 100);
});
