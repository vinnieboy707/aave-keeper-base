import { produce } from './produce.js';

export function consume(): boolean {
  const result = produce();
  return result.extra === true;
}
