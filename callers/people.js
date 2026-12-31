'use strict';
// Caller location for people-search and skip-tracing providers.

const { makeCaller, blocked, needsContract, needsReview } = require('../lib/client');

module.exports = {
  // People Data Labs: display inside your own product is licensed; API resale is not.
  peopledatalabs: needsContract('peopledatalabs', 'Resale of PDL API data needs a separate agreement. No API re-exposure.'),

  // Whitepages Pro: terms forbid selling or sublicensing content.
  whitepagesPro: blocked('whitepagesPro', 'Whitepages terms forbid resale: "rent, lease, lend, sell or sublicense the Content or Services".'),

  // Ekata / Mastercard Identity: no public resale clause found.
  ekataMastercard: needsReview('ekataMastercard', 'Resale verdict is UNKNOWN. Enterprise order-based licence. Check the contract before use.'),

  // Free consumer sites: no API and no automated extraction.
  truepeoplesearch: blocked('truepeoplesearch', 'No API. Terms forbid automated extraction and redistribution without written consent.'),
  fastpeoplesearch: blocked('fastpeoplesearch', 'No API. Terms forbid resale and automated extraction.'),
  radaris: blocked('radaris', 'Terms forbid resale. Domain subject to a court-ordered transfer (NJ, MID-L-000847-24).'),

  // Consumer credit-report style products.
  beenverified: blocked('beenverified', 'Consumer terms allow personal use only and bar broker/reseller use.'),
  spokeo: blocked('spokeo', 'Enterprise terms forbid selling, reselling, sublicensing or providing data to a third party.'),
  usSearch: needsReview('usSearch', 'Consumer membership licence only. No API or reseller terms found; resale clause not verified.'),

  // Skip trace / investigations.
  batchdata: needsContract('batchdata', 'Resale needs Approved Reseller status under a signed Reseller Addendum. Pay-as-you-go is internal use only.'),
  tloTransunion: blocked('tloTransunion', 'TransUnion terms forbid reselling or providing TLO data to any other party.'),
  idi: blocked('idi', 'IDI terms grant an internal-use-only licence.'),
  lexisnexisAccurint: blocked('lexisnexisAccurint', 'Accurint terms forbid reselling or brokering the service to a third party.'),

  // B2B contact data.
  pipl: blocked('pipl', 'Pipl terms forbid sublicensing, distributing, re-transmitting or selling the data.'),
  contactout: needsReview('contactout', 'API is enterprise-only. Redistribution clause not verified; self-serve plans are single-user.'),
  apollo: needsContract('apollo', 'Standard plans are internal use only. Resale needs a separate API reseller agreement.'),
  clearbitHubspot: blocked('clearbitHubspot', 'HubSpot content and enrichment outputs may not be sold or distributed without written permission.'),
};
