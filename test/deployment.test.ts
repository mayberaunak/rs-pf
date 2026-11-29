import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('Vercel config builds the static app from dist', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.framework, 'vite');
  assert.equal(config.buildCommand, 'npm run build');
  assert.equal(config.outputDirectory, 'dist');
});

test('README documents Vercel deployment', () => {
  assert.match(readme, /^## Deploying to Vercel$/m);
  assert.match(readme, /npm run build/);
  assert.match(readme, /dist\//);
  assert.match(readme, /no environment variables/i);
});

test('README credits the compiler toolchain creators', () => {
  assert.match(readme, /^## Credits$/m);
  assert.match(readme, /YoWASP/i);
  assert.match(readme, /github\.com\/YoWASP\/clang/i);
  assert.match(readme, /LLVM/i);
  assert.match(readme, /clang\.llvm\.org/i);
});

test('README credits the runtime and editor libraries', () => {
  assert.match(readme, /CodeMirror/i);
  assert.match(readme, /codemirror\.net/i);
  assert.match(readme, /browser_wasi_shim/i);
  assert.match(readme, /github\.com\/bjorn3\/browser_wasi_shim/i);
  assert.match(readme, /React/i);
  assert.match(readme, /Vite/i);
  assert.match(readme, /TypeScript/i);
});

test('README credits design inspiration', () => {
  assert.match(readme, /OneCompiler/i);
  assert.match(readme, /onecompiler\.com\/c/i);
  assert.match(readme, /inspiration/i);
});
