import test from 'node:test';
import assert from 'node:assert/strict';
import { isWorkerMessage } from '../src/worker/messages.ts';

test('accepts each documented message shape', () => {
  const messages = [
    { type: 'status', phase: 'loading' },
    { type: 'status', phase: 'compiling', progress: 'Starting clang' },
    { type: 'status', phase: 'running' },
    { type: 'output', stream: 'stdout', text: 'hello' },
    { type: 'output', stream: 'stderr', text: 'warning' },
    { type: 'output', stream: 'diagnostics', text: 'error: expected ;' },
    { type: 'result', exitCode: 0, truncated: false, durationMs: 123 },
    { type: 'error', message: 'toolchain unavailable' },
  ];
  for (const message of messages) {
    assert.equal(isWorkerMessage(message), true, JSON.stringify(message));
  }
});

test('rejects unknown types and missing fields', () => {
  const invalid = [
    { type: 'surprise' },
    { type: 'result' },
    { type: 'status', phase: 'done' },
    { type: 'output', stream: 'stdout' },
    { type: 'error' },
    null,
    'run',
  ];
  for (const message of invalid) {
    assert.equal(isWorkerMessage(message), false, JSON.stringify(message));
  }
});
