import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../src/lib/runner.ts';
import type { RunRequest } from '../src/worker/messages.ts';

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  terminated = false;
  posted: unknown[] = [];

  emit(data: unknown) {
    this.onmessage?.({ data });
  }

  postMessage(message: unknown) {
    this.posted.push(message);
  }

  terminate() {
    this.terminated = true;
  }
}

const request = (id: number): RunRequest => ({
  type: 'run',
  id,
  code: 'int main(void){return 0;}',
  stdin: '',
  standard: 'c17',
  toolchainUrl: 'https://example.invalid/bundle.js',
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(options: { timeoutMs?: number } = {}) {
  const workers: FakeWorker[] = [];
  const factory = () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  };
  const statuses: unknown[] = [];
  const outputs: unknown[] = [];
  const results: unknown[] = [];
  const errors: string[] = [];
  const runner = createRunner({
    ...options,
    workerFactory: factory,
  });
  const handlers = {
    onStatus: (message: unknown) => statuses.push(message),
    onOutput: (message: unknown) => outputs.push(message),
    onResult: (message: unknown) => results.push(message),
    onError: (message: string) => errors.push(message),
  };
  return { runner, workers, statuses, outputs, results, errors, handlers };
}

test('forwards worker messages to handlers', () => {
  const { runner, workers, statuses, outputs, results, handlers } = setup();
  runner.run(request(1), handlers);

  workers[0].emit({ type: 'status', phase: 'compiling', progress: 'Compiling…' });
  workers[0].emit({ type: 'output', stream: 'stdout', text: 'hi\n' });
  workers[0].emit({ type: 'result', exitCode: 0, truncated: false, durationMs: 12 });

  assert.deepEqual(statuses, [{ type: 'status', phase: 'compiling', progress: 'Compiling…' }]);
  assert.deepEqual(outputs, [{ type: 'output', stream: 'stdout', text: 'hi\n' }]);
  assert.deepEqual(results, [{ type: 'result', exitCode: 0, truncated: false, durationMs: 12 }]);
  runner.dispose();
});

test('does not time out while the toolchain loads and compiles', async () => {
  const { runner, workers, errors, handlers } = setup({ timeoutMs: 20 });
  runner.run(request(1), handlers);
  workers[0].emit({ type: 'status', phase: 'loading', progress: 'Downloading 10%' });
  workers[0].emit({ type: 'status', phase: 'compiling', progress: 'Compiling…' });
  await delay(60);

  assert.equal(workers[0].terminated, false);
  assert.deepEqual(errors, []);
  runner.dispose();
});

test('terminates the worker only when the running phase times out', async () => {
  const { runner, workers, errors, handlers } = setup({ timeoutMs: 20 });
  runner.run(request(1), handlers);
  workers[0].emit({ type: 'status', phase: 'running', progress: 'Running…' });
  await delay(60);

  assert.equal(workers[0].terminated, true);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Timed out/);
  runner.dispose();
});

test('cancels cleanly', async () => {
  const { runner, workers, errors, handlers } = setup({ timeoutMs: 20 });
  runner.run(request(1), handlers);
  runner.cancel();
  await delay(50);

  assert.equal(workers[0].terminated, true);
  assert.deepEqual(errors, []);
});

test('rejects messages from a stale run', () => {
  const { runner, workers, results, handlers } = setup();
  runner.run(request(1), handlers);
  workers[0].emit({ type: 'result', exitCode: 0, truncated: false, durationMs: 1 });
  runner.run(request(2), handlers);
  workers[1].emit({ type: 'result', id: 1, exitCode: 9, truncated: false, durationMs: 2 });

  assert.equal(results.length, 1);
  assert.equal((results[0] as { exitCode: number }).exitCode, 0);
  runner.dispose();
});
