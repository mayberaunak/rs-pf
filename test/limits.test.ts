import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRunInput } from '../src/lib/limits.ts';

test('accepts input within the limits', () => {
  assert.equal(validateRunInput('int main(void){return 0;}', 'Ada\n'), null);
});

test('rejects source over 64 KiB', () => {
  assert.match(validateRunInput('x'.repeat(64 * 1024 + 1), '') ?? '', /source/i);
});

test('rejects stdin over 16 KiB', () => {
  assert.match(validateRunInput('', 'y'.repeat(16 * 1024 + 1)) ?? '', /stdin/i);
});

test('measures UTF-8 bytes rather than characters', () => {
  assert.match(validateRunInput('é'.repeat(32 * 1024 + 1), '') ?? '', /source/i);
});
