export interface RunRequest {
  type: 'run';
  id: number;
  code: string;
  stdin: string;
  standard: string;
  toolchainUrl: string;
}

export interface StatusMessage {
  type: 'status';
  phase: 'loading' | 'compiling' | 'running';
  progress?: string;
}

export interface OutputMessage {
  type: 'output';
  stream: 'stdout' | 'stderr' | 'diagnostics';
  text: string;
}

export interface ResultMessage {
  type: 'result';
  exitCode: number;
  truncated: boolean;
  durationMs: number;
}

export interface ErrorMessage {
  type: 'error';
  message: string;
}

export type WorkerMessage = StatusMessage | OutputMessage | ResultMessage | ErrorMessage;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Narrows untrusted postMessage payloads from a worker. */
export function isWorkerMessage(value: unknown): value is WorkerMessage {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'status':
      return (
        (value.phase === 'loading' || value.phase === 'compiling' || value.phase === 'running') &&
        (value.progress === undefined || typeof value.progress === 'string')
      );
    case 'output':
      return (
        (value.stream === 'stdout' || value.stream === 'stderr' || value.stream === 'diagnostics') &&
        typeof value.text === 'string'
      );
    case 'result':
      return (
        typeof value.exitCode === 'number' &&
        typeof value.truncated === 'boolean' &&
        typeof value.durationMs === 'number'
      );
    case 'error':
      return typeof value.message === 'string';
    default:
      return false;
  }
}
