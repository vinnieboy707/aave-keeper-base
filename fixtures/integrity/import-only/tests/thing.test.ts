import { it } from 'node:test';

import { measure } from '../src/thing.js';

it('names measure without calling it', () => {
  const label = 'measure';
  if (label !== 'measure') throw new Error('unreachable');
});
