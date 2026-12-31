#!/usr/bin/env node
// PURPOSE: Operator script that runs site check for aave-keeper-base.
/**
 * Guard the built keeper website without rebuilding it.
 *
 * The guard fails with exit 1 when a page is missing, a link does not resolve,
 * a report or documentation page is stale, a heading is a short phrase, or a
 * secret or private URL appears in the built HTML. Run `npm run site:build`
 * first. See docs/SITE.md.
 */
import { checkSite } from '../src/site-pages.js';

const result = checkSite();
if (result.ok) {
  console.log(`keeper site check OK: ${result.checkedPages} pages and ${result.checkedLinks} internal links resolved`);
} else {
  for (const failure of result.failures) console.error(`keeper site check FAILED: ${failure}`);
  console.error(`keeper site check FAILED: ${result.failures.length} failure(s) across ${result.checkedPages} pages and ${result.checkedLinks} internal links`);
  process.exitCode = 1;
}
