# Online C Compiler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a static-only, public C playground that compiles and runs code in the visitor's browser with a clean OneCompiler-like UI.

**Architecture:** A Vite/React single-page app holds the editor and output panels. A Web Worker lazily loads the YoWASP Clang toolchain, compiles C to a `wasm32-wasip1` module in memory, and runs it through `@bjorn3/browser_wasi_shim` with stdin from the page. The page enforces timeouts by terminating the worker. Nothing executes on a server.

**Tech Stack:** Node 24, Vite, TypeScript, React, CodeMirror 6 (`@codemirror/*`), `@yowasp/clang@21.1.4-3`, `@bjorn3/browser_wasi_shim@0.4.2`, Node's built-in test runner.

**Spec:** `docs/superpowers/specs/2026-11-29-online-c-compiler-design.md`

## Global Constraints

- Static output only: `npm run build` must produce a `dist/` deployable to any static host.
- No backend, no runtime network calls except fetching the site's own static assets.
- Compile inside a Web Worker; the main thread must stay responsive.
- Max 64 KiB source, 16 KiB stdin, 1 MiB captured output; 5 s program timeout.
- Compile flags come only from the allowlist: `-std=c89|c99|c11|c17|c23`, `-Wall`, `-Wextra`, `-O0|-O2`, `-fno-color-diagnostics`. Default `-std=c17 -O2 -Wall`.
- Compiled programs get no filesystem or network; unsupported WASI calls return errors.
- Toolchain must load lazily with progress messages; first paint must not wait for it.

## Review Focus

- `for(;;)` in user code — page must terminate the worker at 5 s, report "Timed out", and re-enable Run (Task 3 browser smoke step).
- Compile error text — must appear in Diagnostics with `error:` and no program output (Task 2 unit test + Task 5 smoke step).
- Stdin echo program — supplied stdin must reach `fgets`/`scanf` and output must appear (Task 5 smoke step).
- Toolchain first download — UI must show loading progress and not appear frozen (Task 5 smoke step).
- Share link / restored draft — code and stdin must survive a reload and a copied URL (Task 4 unit tests + Task 5 smoke step).

---

### Task 1: Project scaffold and pure helpers

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`
- Create: `src/lib/flags.ts`, `src/lib/output.ts`
- Create: `test/flags.test.ts`, `test/output.test.ts`
- Create: `scripts/copy-toolchain.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `buildClangArgs(standard: string, flags: string[]) -> string[]`; `appendCapped(before: string, chunk: string, capBytes: number) -> { text: string, truncated: boolean }`; `copy-toolchain.mjs` copies `node_modules/@yowasp/clang/gen/` into `public/toolchain/clang/<version>/`.

- [ ] **Step 1: Write failing tests for flags and output capping**

`test/flags.test.ts` (`node:test`, `node:assert/strict`):
- `defaults to c17, O2 and Wall`: `buildClangArgs('', [])` deep-equals `['-std=c17','-O2','-Wall','-fno-color-diagnostics','main.c','-lm','-o','main.wasm']`
- `accepts every allowlisted standard`: loop `c89,c99,c11,c17,c23`, assert `-std=<value>` present exactly once.
- `respects an explicit optimisation flag`: `buildClangArgs('c11', ['-Wall','-O0'])` has `-O0`, no `-O2`.
- `drops unknown flags`: `buildClangArgs('c11', ['-fno-stack-protector','-Wextra'])` contains `-Wextra` and not `-fno-stack-protector`.

`test/output.test.ts`:
- `appends text until the cap`: cap 10, `appendCapped('12345','67890',10)` → `{text:'1234567890', truncated:false}`.
- `truncates and marks oversized output`: cap 10, `appendCapped('','0123456789ABC',10)` → `{text:'0123456789', truncated:true}`.
- `is UTF-8 aware`: cap 4, chunk `'éé'` → `{text:'éé', truncated:false}` (use `Buffer.byteLength`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --import tsx --test test/flags.test.ts test/output.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement scaffold and helpers**

`package.json`: `"type": "module"`, scripts `dev` (`vite`), `build` (`node scripts/copy-toolchain.mjs && vite build`), `preview` (`vite preview`), `test` (`node --import tsx --test test/*.test.ts`). Dependencies: `react`, `react-dom`, `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-c`, `@codemirror/theme-one-dark`, `@yowasp/clang@21.1.4-3`, `@bjorn3/browser_wasi_shim@0.4.2`; dev deps `vite`, `typescript`, `@types/react`, `@types/react-dom`, `tsx` (for TS tests). Base path `'./'` in `vite.config.ts` so it works on GitHub Pages.

Write `src/lib/flags.ts` and `src/lib/output.ts` with the exact signatures above. Use `TextEncoder` for capped bytes. `scripts/copy-toolchain.mjs` reads the version from the installed package and copies the whole `gen/` directory, reporting copied size.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --import tsx --test test/flags.test.ts test/output.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Install dependencies, commit**

Run: `npm install`. If the workspace is not a git repo, run `git init`.
Then: `git add package.json tsconfig.json vite.config.ts index.html scripts src/lib test && git commit -m "feat: scaffold static app and compiler helpers"`

### Task 2: Compiler worker

**Files:**
- Create: `src/worker/messages.ts`
- Create: `src/worker/compiler.worker.ts`
- Create: `test/messages.test.ts`

**Interfaces:**
- Consumes: `buildClangArgs`, `appendCapped` from Task 1.
- Produces: message types `RunRequest = { type:'run', id:number, code:string, stdin:string, standard:string, toolchainUrl:string }`; worker→page messages `status` (`{phase:'loading'|'compiling'|'running', progress?:string}`), `output` (`{stream:'stdout'|'stderr'|'diagnostics', text:string}`), `result` (`{exitCode:number, truncated:boolean, durationMs:number}`), `error` (`{message:string}`). Export type guards `isWorkerMessage(value: unknown): boolean` from `src/worker/messages.ts`.

- [ ] **Step 1: Write failing message-contract tests**

`test/messages.test.ts`:
- `accepts each documented message shape`: one valid object per message type; `isWorkerMessage` returns true.
- `rejects unknown types and missing fields`: `{type:'surprise'}`, `{type:'result'}` → false.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --import tsx --test test/messages.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the worker**

`src/worker/messages.ts`: define the types above and a width-preserving `isWorkerMessage`.

`src/worker/compiler.worker.ts`: on `run`, post `status:loading`, then dynamically import the copied toolchain with `import(/* @vite-ignore */ request.toolchainUrl)` — the page supplies that URL as `new URL('toolchain/clang/21.1.4-3/bundle.js', document.baseURI).href` so subdirectory hosting works. Call `bundle.commands['clang'](...)`. Compile with `buildClangArgs` and an in-memory file map `{ 'main.c': code }`, callbacks that buffer clang output by line and post `output` messages with `stream:'diagnostics'`. If no `main.wasm` is produced, post `error` with the first diagnostic line and return. Otherwise post `status:running`, create WASI fds: stdin `new OpenFile(new File(encoder.encode(stdin)))`, stdout/stderr `ConsoleStdout.lineBuffered(text => post(...))`, instantiate with `WebAssembly.compile` and `wasi.wasiImport`, call `wasi.start(instance)` and capture its returned exit code. Post `result` with `durationMs` measured from the start of compilation. Catch every exception and post `error` with its message.

Use `appendCapped` for all three streams with the 1 MiB cap. The page owns the timeout and terminates this worker.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --import tsx --test test/messages.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/worker test/messages.test.ts
git commit -m "feat: add clang/wasi compiler worker"
```

### Task 3: Worker host and run controller

**Files:**
- Create: `src/lib/runner.ts`
- Create: `test/runner.test.ts`

**Interfaces:**
- Consumes: worker messages from Task 2.
- Produces: `createRunner(options?: { timeoutMs?: number, workerFactory?: () => Worker }) -> { run(request: RunRequest, handlers: { onStatus, onOutput, onResult, onError }): void, cancel(): void, dispose(): void }`. Defaults: `timeoutMs = 5000`, `workerFactory` creates `new Worker(new URL('../worker/compiler.worker.ts', import.meta.url), { type:'module' })`.

- [ ] **Step 1: Write failing runner tests**

`test/runner.test.ts` uses a fake worker object with `postMessage`, `terminate`, and an `onmessage` setter:
- `forwards worker messages to handlers`: emit `status`, `output`, `result`; assert each handler called once with the payload.
- `terminates the worker on timeout`: use `timeoutMs: 20`, never emit a result, wait 60 ms; assert `terminate` called, `onError` called with a message containing `Timed out`.
- `cancels cleanly`: call `cancel()` while running; assert `terminate` called and no error emitted.
- `rejects messages from a stale run`: start run id 1, emit a result, start run id 2, emit a stale result; assert handler saw only one result.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --import tsx --test test/runner.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the runner**

`src/lib/runner.ts`: own one worker at a time; each `run` terminates any existing worker before creating a new one; tag messages with the request id and ignore mismatches; clear the timeout on `result`/`error`/`cancel`; on timeout terminate and call `onError` with `"Timed out after 5 s"` (derive the number from `timeoutMs`). `dispose()` terminates and clears timers.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --import tsx --test test/runner.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/runner.ts test/runner.test.ts
git commit -m "feat: add run controller with timeout and cancellation"
```

### Task 4: UI, persistence, and share links

**Files:**
- Create: `src/lib/share.ts`, `test/share.test.ts`
- Create: `src/App.tsx`, `src/main.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: `createRunner` from Task 3.
- Produces: `encodeShare(code: string, stdin: string) -> Promise<string>` and `decodeShare(hash: string) -> Promise<{ code: string, stdin: string } | null>`; UI ids `editor`, `stdin`, `run`, `reset`, `example`, `console`, `io`, `output`, `diagnostics`, `status`, `share`, `theme`.

- [ ] **Step 1: Write failing share-link tests**

`test/share.test.ts` (Node 24 has `CompressionStream`/`DecompressionStream`):
- `round-trips code and stdin`: `decodeShare(await encodeShare(code, stdin))` deep-equals `{code, stdin}`.
- `handles unicode`: source containing `printf("café\n");` round-trips unchanged.
- `returns null for a malformed hash`: `'#not-a-real-share'` → null.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --import tsx --test test/share.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement share helpers**

`src/lib/share.ts`: JSON-encode `{v:1,c,s}`, gzip with `CompressionStream('gzip')`, base64url encode with a prefix `#s=`. Decode reverses it and validates the shape/version; any failure returns null. Cap decoded fields at the global limits.

- [ ] **Step 4: Implement the page**

`index.html`: root div, title, favicon-free, loads `/src/main.tsx`.
`src/App.tsx`: OneCompiler-shaped layout — 44 px header with name, C badge, standard `<select>`, Run, Copy link, theme toggle; left pane with `main.c` tab and CodeMirror 6 editor (`@codemirror/lang-c`, line numbers, Tab inserts two spaces); right pane with Console/I/O tabs, STDIN textarea in the I/O tab, Output and Diagnostics `<pre>` areas, and a status line. Include an examples `<select>` with Hello world, stdin echo, loops, structs. Wire `createRunner` to Run: disable button, clear panels, stream output, set status to `exit code N · X ms` or `Timed out`. Save code/stdin to `localStorage` on change; restore hash share first, then localStorage, then the default example. Copy link writes `location.origin + location.pathname + await encodeShare(...)` to the clipboard and shows a brief "Copied" status. Add a short "Browser sandbox" note listing no files/network, wasm32 `long` size, and no interactive stdin.

`src/styles.css`: light theme by default with a dark variant toggled by a `data-theme` attribute; responsive stack below 800 px; clear focus/disabled/error states; system font stack and monospace for code/output.

- [ ] **Step 5: Verify share tests and the app build**

Run: `node --import tsx --test test/share.test.ts` → PASS (3 tests).
Run: `npm run build` → succeeds and `dist/index.html` exists.

- [ ] **Step 6: Commit**

```bash
git add src/App.tsx src/main.tsx src/styles.css src/lib/share.ts index.html test/share.test.ts
git commit -m "feat: add compiler UI, persistence and share links"
```

### Task 5: Full verification and deployment docs

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: all earlier tasks.

- [ ] **Step 1: Write README**

`README.md`: features, static deployment instructions (`npm install`, `npm run build`, upload `dist/`), local `npm run dev`, browser requirements, first-download size, wasm sandbox limitations, how to set the base path for subdirectory hosting, and `npm test`.

- [ ] **Step 2: Run all automated tests**

Run: `npm test`
Expected: PASS, 0 failures.

- [ ] **Step 3: Browser smoke test with the dev server**

Start `npm run dev`, then in the in-app browser open `http://localhost:5173`:
- Click Run on the default program → output contains `Hello, World!` and status shows exit code 0.
- Replace code with `int main( {` → Diagnostics contains `error:` and Output is empty.
- Select the stdin example, put `Ada` in STDIN, click Run → output contains `Ada`.
- Replace code with `int main(void){for(;;){}}` → status shows `Timed out` within 7 s and Run is enabled again.
- Reload the page → last code and stdin are restored.
- Click Copy link, open the copied URL in a new tab → same code and stdin appear.
Check the browser console for errors after each step.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: add deployment and sandbox notes"
```
