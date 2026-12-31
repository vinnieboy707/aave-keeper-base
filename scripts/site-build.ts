#!/usr/bin/env node
// PURPOSE: Operator script that runs site build for aave-keeper-base.
/**
 * Build the one keeper website into dist/site.
 *
 * Every page, report page and documentation page comes from the repository
 * files. The build never writes a second copy of telemetry data and never reads
 * a secret. See docs/SITE.md.
 */
import { buildSite } from '../src/site-pages.js';

const result = buildSite();
console.log(`keeper site build OK: ${result.pages.length} pages written to ${result.dist}`);
