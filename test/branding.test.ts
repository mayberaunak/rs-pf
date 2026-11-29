import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('browser title uses Raunak\'s Compiler', () => {
  assert.match(read('index.html'), /<title>Raunak's Compiler — write, run, share<\/title>/);
});

test('header brand uses Raunak\'s Compiler', () => {
  assert.match(read('src/App.tsx'), /<span>Raunak's Compiler<\/span>/);
});

test('footer links to Raunak\'s site with a description', () => {
  const app = read('src/App.tsx');
  assert.match(app, /href="https:\/\/raunak\.pntr\.dev"/);
  assert.match(app, /target="_blank"/);
  assert.match(app, /rel="noreferrer"/);
  assert.match(app, /Built by Raunak/);
  assert.match(app, /raunak\.pntr\.dev/);
});

test('README is branded as Raunak\'s Compiler', () => {
  assert.match(read('README.md'), /^# Raunak's Compiler/m);
});
