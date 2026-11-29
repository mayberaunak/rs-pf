import { isWorkerMessage } from '../worker/messages.ts';
import type {
  ErrorMessage,
  OutputMessage,
  ResultMessage,
  RunRequest,
  StatusMessage,
} from '../worker/messages.ts';

export interface RunHandlers {
  onStatus(message: StatusMessage): void;
  onOutput(message: OutputMessage): void;
  onResult(message: ResultMessage): void;
  onError(message: string): void;
}

export interface Runner {
  run(request: RunRequest, handlers: RunHandlers): void;
  cancel(): void;
  dispose(): void;
}

export interface RunnerOptions {
  timeoutMs?: number;
  workerFactory?: () => Worker;
}

const defaultWorkerFactory = () =>
  new Worker(new URL('../worker/compiler.worker.ts', import.meta.url), { type: 'module' });

const formatSeconds = (ms: number) => {
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
};

export function createRunner(options: RunnerOptions = {}): Runner {
  const timeoutMs = options.timeoutMs ?? 5000;
  const workerFactory = options.workerFactory ?? defaultWorkerFactory;
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeId = -1;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const stopWorker = () => {
    clearTimer();
    if (worker !== null) {
      worker.onmessage = null;
      worker.terminate();
      worker = null;
    }
  };

  const dispatch = (data: unknown, handlers: RunHandlers) => {
    if (!isWorkerMessage(data)) return;
    const messageId = (data as { id?: unknown }).id;
    if (messageId !== undefined && messageId !== activeId) return;

    switch (data.type) {
      case 'status':
        handlers.onStatus(data);
        // The sandbox limit applies to program execution, not to loading a large toolchain.
        if (data.phase === 'running') {
          clearTimer();
          timer = setTimeout(() => {
            stopWorker();
            handlers.onError(`Timed out after ${formatSeconds(timeoutMs)} s`);
          }, timeoutMs);
        }
        break;
      case 'output':
        handlers.onOutput(data);
        break;
      case 'result':
        stopWorker();
        handlers.onResult(data);
        break;
      case 'error': {
        stopWorker();
        const error = data as ErrorMessage;
        handlers.onError(error.message);
        break;
      }
    }
  };

  return {
    run(request, handlers) {
      stopWorker();
      activeId = request.id;
      const current = workerFactory();
      worker = current;
      current.onmessage = (event: MessageEvent) => dispatch(event.data, handlers);
      current.postMessage(request);
    },
    cancel() {
      stopWorker();
    },
    dispose() {
      stopWorker();
      activeId = -1;
    },
  };
}
