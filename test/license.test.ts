import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const licenseUrl = new URL('../LICENSE', import.meta.url);
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

const readLicense = () => (existsSync(licenseUrl) ? readFileSync(licenseUrl, 'utf8') : '');

test('ships an MIT license for the project', () => {
  const license = readLicense();
  assert.match(license, /^MIT License$/m);
  assert.match(license, /Copyright \(c\) 2026 Raunak Singh/);
  assert.match(license, /Permission is hereby granted, free of charge/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test('README links to the project license', () => {
  assert.match(readme, /^## License$/m);
  assert.match(readme, /\[MIT license\]\(LICENSE\)/i);
});
