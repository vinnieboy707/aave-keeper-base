'use strict';
// Merge California help category parts into catalog/california-help.json.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PARTS = ['housing.json', 'cars.json', 'cash.json', 'bills.json', 'phones.json', 'food.json', 'family.json'];
const OUT = path.join(ROOT, 'catalog', 'california-help.json');

const CATEGORIES = [
  { name: 'Housing & Rent', blurb: 'Down payment help, home loans, rental vouchers, and eviction help.' },
  { name: 'Cars & Transportation', blurb: 'Grants and rebates for buying, repairing, retiring, or insuring a car.' },
  { name: 'Cash & Loans', blurb: 'Cash aid, wage replacement, tax credits, and consumer loan help.' },
  { name: 'Bills & Utilities', blurb: 'Discounts, payment plans, and shutoff rules for energy and water bills.' },
  { name: 'Phones & Internet', blurb: 'Free or low-cost phone and internet service.' },
  { name: 'Food & Health', blurb: 'Food benefits, health coverage, school meals, and referrals.' },
  { name: 'Family & Students', blurb: 'Child care, early learning, and college aid.' },
];

const programs = [];
for (const part of PARTS) {
  const file = path.join(ROOT, 'catalog', 'help-parts', part);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(rows)) {
    console.error(`Part file must be a JSON array: ${part}`);
    process.exit(1);
  }
  for (const row of rows) programs.push(row);
}

const seen = new Set();
const dupes = [];
for (const p of programs) {
  if (seen.has(p.id)) dupes.push(p.id);
  seen.add(p.id);
}
if (dupes.length) {
  console.error('Duplicate program ids:', dupes.join(', '));
  process.exit(1);
}

const out = {
  generated_at: '2026-12-31T19:30:00-08:00',
  generated_at_pt: '2026-12-31 19:30 PST',
  title: 'California Help Directory',
  disclaimer: 'Program rules, funding, and income limits change. Confirm details on the official page before you apply. This workspace does not submit applications or collect personal information.',
  categories: CATEGORIES,
  programs,
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`Wrote ${OUT} with ${programs.length} programs in ${CATEGORIES.length} categories.`);
