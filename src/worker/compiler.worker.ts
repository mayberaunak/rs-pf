import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';
import { buildClangArgs } from '../lib/flags.ts';
import { createBatchedEmitter, createOutputCap, formatDownloadProgress } from '../lib/output.ts';
import type { RunRequest, WorkerMessage } from './messages.ts';

const OUTPUT_CAP = 1024 * 1024;
const encoder = new TextEncoder();

const post = (message: WorkerMessage) => self.postMessage(message);

type Stream = 'stdout' | 'stderr' | 'diagnostics';

/** Keeps a 1 MiB UTF-8 cap per stream and batches messages to the page. */
function cappedEmitter(stream: Stream) {
  const cap = createOutputCap(OUTPUT_CAP);
  const batch = createBatchedEmitter((text) => post({ type: 'output', stream, text }));
  return {
    emit(line: string) {
      batch.append(cap.append(line));
    },
    flush() {
      batch.flush();
    },
    get truncated() {
      return cap.truncated;
    },
  };
}

/** Splits byte chunks into lines; callers flush a trailing partial line. */
class LineBuffer {
  private pending = '';
  private decoder = new TextDecoder('utf-8');

  constructor(private readonly emit: (line: string) => void) {}

  write(bytes: Uint8Array | null) {
    if (bytes === null) {
      this.flush();
      return;
    }
    this.pending += this.decoder.decode(bytes, { stream: true });
    const lines = this.pending.split('\n');
    this.pending = lines.pop() ?? '';
    for (const line of lines) this.emit(`${line}\n`);
  }

  flush() {
    if (this.pending) {
      this.emit(this.pending);
      this.pending = '';
    }
    const tail = this.decoder.decode();
    if (tail) this.emit(tail);
  }
}

type ClangOptions = {
  stdout?: (bytes: Uint8Array | null) => void;
  stderr?: (bytes: Uint8Array | null) => void;
  decodeASCII?: boolean;
  fetchProgress?: (status: { doneLength: number; totalLength: number }) => void;
};

type ToolchainBundle = {
  commands: Record<
    string,
    (
      args: string[],
      files: Record<string, string | Uint8Array>,
      options?: ClangOptions,
    ) => Promise<Record<string, Uint8Array | string>>
  >;
  runLLVM(
    args: string[],
    files: Record<string, string | Uint8Array>,
    options?: ClangOptions,
  ): Promise<Record<string, Uint8Array | string>>;
};

self.onmessage = async (event: MessageEvent<RunRequest>) => {
  const request = event.data;
  if (request?.type !== 'run') return;

  const startedAt = performance.now();
  const diagnostics = cappedEmitter('diagnostics');
  const stdout = cappedEmitter('stdout');
  const stderr = cappedEmitter('stderr');
  const diagnosticLines: string[] = [];
  const diagnosticBuffer = new LineBuffer((line) => {
    diagnosticLines.push(line);
    diagnostics.emit(line);
  });

  try {
    post({ type: 'status', phase: 'loading', progress: 'Loading Clang 21…' });
    const bundle = (await import(/* @vite-ignore */ request.toolchainUrl)) as ToolchainBundle;

    // commands.clang internally calls `clang -###` without forwarding fetchProgress,
    // so prefetch the toolchain here to surface real download progress.
    await bundle.runLLVM(
      ['clang', '-###', 'main.c'],
      { 'main.c': request.code },
      {
        fetchProgress: ({ doneLength, totalLength }) =>
          post({
            type: 'status',
            phase: 'loading',
            progress: formatDownloadProgress(doneLength, totalLength),
          }),
        stdout() {},
        stderr() {},
      },
    );

    post({ type: 'status', phase: 'compiling', progress: 'Compiling main.c…' });
    const files = await bundle.commands['clang'](
      buildClangArgs(request.standard, []),
      { 'main.c': request.code },
      {
        stdout: (bytes) => diagnosticBuffer.write(bytes),
        stderr: (bytes) => diagnosticBuffer.write(bytes),
        decodeASCII: false,
      },
    );
    diagnosticBuffer.flush();
    diagnostics.flush();

    const compiled = files['main.wasm'];
    if (!compiled) {
      const firstError = diagnosticLines.find((line) => /\b(error|fatal error)\b/i.test(line));
      post({
        type: 'error',
        message: firstError?.trim() || 'Compilation failed without a diagnostic.',
      });
      return;
    }

    post({ type: 'status', phase: 'running', progress: 'Running main.wasm…' });
    const binary = new Uint8Array(
      compiled instanceof Uint8Array ? compiled : encoder.encode(String(compiled)),
    );
    const module = await WebAssembly.compile(binary);
    const stdoutBuffer = new LineBuffer(stdout.emit);
    const stderrBuffer = new LineBuffer(stderr.emit);
    const wasi = new WASI(
      ['main'],
      [],
      [
        new OpenFile(new File(encoder.encode(request.stdin))),
        new ConsoleStdout((bytes) => stdoutBuffer.write(bytes)),
        new ConsoleStdout((bytes) => stderrBuffer.write(bytes)),
      ],
    );
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    } as WebAssembly.Imports);
    const exitCode = wasi.start(instance as Parameters<typeof wasi.start>[0]);
    stdoutBuffer.flush();
    stderrBuffer.flush();
    stdout.flush();
    stderr.flush();

    post({
      type: 'result',
      exitCode,
      truncated: diagnostics.truncated || stdout.truncated || stderr.truncated,
      durationMs: Math.round(performance.now() - startedAt),
    });
  } catch (error) {
    stdout.flush();
    stderr.flush();
    diagnostics.flush();
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
