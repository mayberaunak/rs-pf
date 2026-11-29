# Online C Compiler — Design (static-only, public)

**Date:** 2026-11-29

## Intent

A public website in the shape of `onecompiler.com/c`: write C in a browser editor, click Run, see compiler diagnostics and program output, supply stdin, pick examples. The differentiators are a cleaner, focused single-language UI and a run system that actually works without a backend.

## Goals

- Deployable as static files only (GitHub Pages, Netlify, Vercel, Cloudflare Pages); no server process, no API, no database.
- Runs a real C compiler in the browser; no code is uploaded anywhere.
- One-click Run, stdin box, console output, compiler diagnostics, exit status, elapsed time.
- Clean two-pane light UI with a familiar editor, example programs, and a shareable URL.
- Graceful, visible handling of the browser sandbox's limits.

## Non-goals

- Accounts, cloud saves, server-side execution, AI assistant panel, multi-file projects, debugger, assembly view.
- Real filesystem, sockets, threads, or interactive terminal input.
- Exact parity with native GCC (`sizeof(long)` is 4 in wasm32; `conio.h` and other host-specific headers are absent).

## Anti-goals

- A UI that looks polished but silently fails to compile ordinary beginner C.
- A frozen tab from `for(;;)` or runaway output.
- A 100 MB download before the page becomes interactive.

## Constraints

- Static host only; no runtime server, no COOP/COEP header assumptions.
- Modern browser with WebAssembly and Web Workers.
- Clang toolchain is large (~23 MB compressed, ~100 MB unpacked) — must load lazily with visible progress.
- No file/network access from compiled programs; every unsupported WASI call returns an error code.
- Source, stdin, and output capped (64 KiB / 16 KiB / 1 MiB) to protect browser memory.

## Approaches considered

1. **Server-side GCC in Docker** — full C semantics and strong isolation, but requires a container host. Ruled out: static-only hosting.
2. **Browser-side Clang/WASI (chosen)** — `@yowasp/clang` (real Clang 21 built for WebAssembly) compiles to `wasm32-wasip1` inside a Web Worker; `@bjorn3/browser_wasi_shim` supplies stdin/stdout/stderr, clocks, and randomness. Full standard headers, real diagnostics, no server. Costs a one-time toolchain download and has the wasm32 limitations above.
3. **Small self-hosting C compiler (`c2wasm`, ~667 KB)** — tiny and fast, but implements a curated C subset; ordinary code using its unsupported constructs would fail. Rejected for a "working" public compiler.
4. **Wasmer SDK / `browsercc`** — also viable, but larger glue and/or COOP/COEP/service-worker requirements. Rejected in favour of the simpler pure-JS WASI shim.

## Decisions (builder's calls)

- **Stack:** Vite + TypeScript + React + CodeMirror 6; vanilla CSS design system; no backend.
- **Toolchain:** `@yowasp/clang@21.1.4-3`, copied to `public/toolchain/` at build time so the deployed site is self-contained; `@bjorn3/browser_wasi_shim@0.4.2` bundled into the worker.
- **Execution:** one module Web Worker. Page sends `{ code, stdin, standard }`; worker compiles to `main.wasm`, instantiates with WASI stdin from the supplied text, posts output by line, and returns exit code. Page terminates the worker after a 5 s run timeout; a fresh worker is created for the next run.
- **Compile flags:** allowlisted C standard (`c89`, `c99`, `c11`, `c17`, `c23`), `-Wall`, `-Wextra`, `-O0`/`-O2`, `-fno-color-diagnostics`; default `-std=c17 -O2 -Wall`.
- **UI:** OneCompiler-like shape — compact top bar, `main.c` editor tab on the left with line numbers, Console/I/O tabs on the right, STDIN textarea, Output area, status line, examples menu, Copy link button, light/dark toggle.
- **Persistence:** current code/stdin saved to `localStorage`; share links encode code+stdin in the URL hash with gzip + base64url using browser `CompressionStream`.
- **Transparency:** a short "Browser sandbox" note lists the wasm32 limitations and the fact that nothing is uploaded.
