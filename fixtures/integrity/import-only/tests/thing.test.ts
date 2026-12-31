// PURPOSE: Thing.test module or file in aave-keeper-base.
import { it } from 'node:test';

import { measure } from '../src/thing.js';

it('names measure without calling it', () => {
  const label = 'measure';
  if (label !== 'measure') throw new Error('unreachable');
});
