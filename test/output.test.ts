import test from 'node:test';
import assert from 'node:assert/strict';
import { appendCapped } from '../src/lib/output.ts';

test('appends text until the cap', () => {
  assert.deepEqual(appendCapped('12345', '67890', 10), {
    text: '1234567890',
    truncated: false,
  });
});

test('truncates and marks oversized output', () => {
  assert.deepEqual(appendCapped('', '0123456789ABC', 10), {
    text: '0123456789',
    truncated: true,
  });
});

test('is UTF-8 aware', () => {
  assert.deepEqual(appendCapped('', 'éé', 4), {
    text: 'éé',
    truncated: false,
  });
  assert.equal(Buffer.byteLength('éé', 'utf8'), 4);
});
