import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('README has project badges', () => {
  const badges = readme.match(/!\[[^\]]+\]\(https:\/\/img\.shields\.io\/badge\/[^)]+\)/g) ?? [];
  assert.ok(badges.length >= 4, `expected at least 4 badges, found ${badges.length}`);
  assert.match(readme, /Static site/i);
  assert.match(readme, /Clang 21/i);
  assert.match(readme, /WebAssembly/i);
});

test('README explains what the project is for', () => {
  assert.match(readme, /^## What it does$/m);
  assert.match(readme, /trying snippets|teaching|learning|checking diagnostics/i);
});

test('README explains how the compiler runs', () => {
  assert.match(readme, /^## How it works$/m);
  assert.match(readme, /Web Worker/i);
  assert.match(readme, /WebAssembly/i);
  assert.match(readme, /stdin/i);
});
