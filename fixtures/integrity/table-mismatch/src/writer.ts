// PURPOSE: Writer module or file in aave-keeper-base.
import { postRows } from './supabase.js';

export async function writeRows(): Promise<void> {
  await postRows({}, 'audit_lines', [{ seq: 1, nope: 2 }]);
}
