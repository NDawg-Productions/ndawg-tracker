#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/make-box-link.mjs path/to/box.json');
  process.exit(1);
}

const payload = JSON.parse(readFileSync(file, 'utf8'));
if (!payload || !Array.isArray(payload.meals)) {
  console.error('JSON must be an object with a meals array.');
  process.exit(1);
}

const encoded = Buffer.from(JSON.stringify(payload), 'utf8')
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/g, '');

console.log(`https://ndawg-productions.github.io/ndawg-tracker/#box=${encoded}`);
