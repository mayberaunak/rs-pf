import test from 'node:test';
import assert from 'node:assert/strict';
import { appendCapped, createBatchedEmitter, createOutputCap, formatDownloadProgress } from '../src/lib/output.ts';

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

test('tracks an output cap incrementally', () => {
  const cap = createOutputCap(10);
  assert.equal(cap.append('12345'), '12345');
  assert.equal(cap.append('67890ABC'), '67890');
  assert.equal(cap.truncated, true);
  assert.equal(cap.bytes, 10);
});

test('does not split a multibyte character at the cap', () => {
  const cap = createOutputCap(4);
  assert.equal(cap.append('é'), 'é');
  assert.equal(cap.append('éA'), 'é');
  assert.equal(cap.truncated, true);
});

test('batches small messages until flushed', () => {
  const sent: string[] = [];
  const batch = createBatchedEmitter((text) => sent.push(text));
  batch.append('a\n');
  batch.append('b\n');
  assert.deepEqual(sent, []);
  batch.flush();
  assert.deepEqual(sent, ['a\nb\n']);
});

test('flushes a batch once it reaches the size threshold', () => {
  const sent: string[] = [];
  const batch = createBatchedEmitter((text) => sent.push(text), 4);
  batch.append('abcd');
  assert.deepEqual(sent, ['abcd']);
});

test('formats toolchain download progress', () => {
  assert.equal(formatDownloadProgress(25, 100), 'Downloading compiler 25%');
  assert.equal(formatDownloadProgress(0, 0), 'Downloading compiler…');
});
