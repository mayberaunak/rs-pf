import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClangArgs } from '../src/lib/flags.ts';

test('defaults to c17, O2 and Wall', () => {
  assert.deepEqual(buildClangArgs('', []), [
    '-std=c17',
    '-O2',
    '-Wall',
    '-fno-color-diagnostics',
    'main.c',
    '-lm',
    '-o',
    'main.wasm',
  ]);
});

test('accepts every allowlisted standard', () => {
  for (const standard of ['c89', 'c99', 'c11', 'c17', 'c23']) {
    const args = buildClangArgs(standard, []);
    assert.equal(args.filter((arg) => arg === `-std=${standard}`).length, 1);
  }
});

test('respects an explicit optimisation flag', () => {
  const args = buildClangArgs('c11', ['-Wall', '-O0']);
  assert.ok(args.includes('-O0'));
  assert.ok(!args.includes('-O2'));
});

test('drops unknown flags', () => {
  const args = buildClangArgs('c11', ['-fno-stack-protector', '-Wextra']);
  assert.ok(args.includes('-Wextra'));
  assert.ok(!args.includes('-fno-stack-protector'));
});
