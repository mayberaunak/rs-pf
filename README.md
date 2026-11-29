# Raunak's Compiler

[![Static site](https://img.shields.io/badge/Static_site-static-0f766e?style=flat-square)](https://developer.mozilla.org/en-US/docs/Glossary/Static_site)
[![Clang 21](https://img.shields.io/badge/Clang-21-005A9C?style=flat-square)](https://clang.llvm.org/)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-runtime-654FF0?style=flat-square)](https://webassembly.org/)
[![React](https://img.shields.io/badge/Built_with-React-61DAFB?style=flat-square)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/Built_with-TypeScript-3178C6?style=flat-square)](https://www.typescriptlang.org/)

A public C compiler playground by Raunak that runs entirely in the browser. Write C, press **Run**, and see compiler diagnostics and program output without sending your code to a server.

## What it does

Raunak's Compiler is a small playground for trying snippets, learning C, and checking diagnostics without installing a compiler. Pick a standard, type in a program, fill the `stdin` box if needed, and press **Run** to get output, compiler messages, exit code, and elapsed time. The draft is saved locally, and share links let you pass a snippet to someone else.

## How it works

The CodeMirror editor hands the source to a Web Worker, so compilation never blocks the page. Clang 21, built to WebAssembly by YoWASP, compiles `main.c` into a `wasm32-wasip1` module. A small WASI shim wires the program's `stdin`, `stdout`, and `stderr` to the page, and the worker is terminated after five seconds if a program runs too long. The site itself is static files only.

## Features

- Real Clang compiler with C89/C99/C11/C17/C23 selection, `-Wall`/`-Wextra`, and `-O0`/`-O2` compile options.
- Code editor with line numbers, syntax highlighting, undo/redo, and Tab indentation.
- Separate Output and Diagnostics panels; exit code and elapsed time after each run.
- STDIN box for programs using `scanf`/`fgets`; built-in examples for hello world, input, loops, and structs.
- Infinite loops are stopped after 5 seconds by terminating the worker.
- Drafts saved in `localStorage`; shareable links encode code and stdin in the URL fragment.
- Light and dark themes.

## Local development

Requires Node.js 20.19+ (Node 24 recommended) and a modern browser with WebAssembly and Web Workers.

```bash
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`).

## Deploying

```bash
npm install
npm run build
```

Upload the contents of `dist/` to any static host: GitHub Pages, Netlify, Vercel, Cloudflare Pages, or a plain web server. No server process, API, or environment variables are needed.

`npm run build` copies the Clang toolchain from `node_modules/@yowasp/clang` into `public/toolchain/clang/21.1.4-3/` before building it into `dist/`. The toolchain is about 100 MB uncompressed, and browsers download roughly 23 MB of it compressed on the first run, then cache it. This is why it is loaded lazily when you first press Run. Source maps and long-cache headers for `dist/toolchain/` are recommended on the host.

Vite is configured with `base: './'` so the built site works from a subdirectory. If your host requires an absolute base (for example a GitHub Pages project site at `https://user.github.io/repo/`), change `base` in `vite.config.ts` to `'/repo/'` before building. Share links and drafts work at either base.

## Deploying to Vercel

This repo is Vercel-ready: `vercel.json` sets the Vite framework, `npm run build` as the build command, and `dist` as the output directory. Import the GitHub repo in Vercel and deploy with the defaults; no environment variables, serverless functions, or rewrite rules are needed.

The build copies the Clang toolchain into `dist/`, so the first deploy may take a little longer. Vercel serves the hashed assets and `dist/toolchain/` as static files. Share links use URL fragments, so no SPA fallback is required.

## Browser sandbox limitations

Compiled programs run with no real operating system access:

- No filesystem, network, or threads; unsupported WASI calls return errors.
- `stdin` is a text box filled in before the run; interactive prompts during execution are not supported.
- WebAssembly is 32-bit here, so `sizeof(long)` and `sizeof(void *)` are 4, unlike most 64-bit native compilers.
- Host-specific headers such as `conio.h` are not available. Reading through a NULL pointer usually returns 0 rather than crashing.
- Output is capped at 1 MiB; source at 64 KiB; stdin at 16 KiB.

These limits are also shown in the app footer so users are not surprised.

## Credits

This project builds on work from the open-source community:

- [Clang/LLVM](https://clang.llvm.org/) and [YoWASP Clang](https://github.com/YoWASP/clang) — compiler and WebAssembly build.
- [browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim) by bjorn3 — WASI bridge for `stdin`, `stdout`, and `stderr`.
- [CodeMirror](https://codemirror.net/) — browser code editor.
- [React](https://react.dev/), [Vite](https://vite.dev/), and [TypeScript](https://www.typescriptlang.org/) — application stack.
- [Shields.io](https://shields.io/) — README badges.
- [OneCompiler](https://onecompiler.com/c) — inspiration for the compiler playground layout. This project is not affiliated with or endorsed by OneCompiler.

## License

Released under the [MIT license](LICENSE). Third-party dependencies remain under their own licenses; see the Credits section for attributions.

## Tests

```bash
npm test
```

Runs the Node test suite for compiler flags, output capping, worker message validation, the run controller, and share links. For end-to-end verification, start `npm run dev` and exercise the browser flow: default Hello World, a syntax error, the stdin example, an infinite loop, a reload, and a copied share link.
