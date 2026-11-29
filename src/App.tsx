import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { validateRunInput } from './lib/limits.ts';
import { appendCapped } from './lib/output.ts';
import { createRunner } from './lib/runner.ts';
import { decodeShare, encodeShare } from './lib/share.ts';

const EXAMPLES: Record<string, { code: string; stdin: string }> = {
  hello: {
    code: '#include <stdio.h>\n\nint main(void) {\n  printf("Hello, World!\\n");\n  return 0;\n}\n',
    stdin: '',
  },
  input: {
    code: '#include <stdio.h>\n\nint main(void) {\n  char name[32];\n  printf("What is your name? ");\n  if (scanf("%31s", name) == 1) {\n    printf("Hello, %s!\\n", name);\n  }\n  return 0;\n}\n',
    stdin: 'Ada\n',
  },
  loops: {
    code: '#include <stdio.h>\n\nint main(void) {\n  for (int i = 1; i <= 5; i++) {\n    printf("%d ", i * i);\n  }\n  putchar(\'\\n\');\n  return 0;\n}\n',
    stdin: '',
  },
  structs: {
    code: '#include <stdio.h>\n\nstruct Point { int x, y; };\n\nint main(void) {\n  struct Point p = { 3, 4 };\n  printf("(%d, %d)\\n", p.x, p.y);\n  return 0;\n}\n',
    stdin: '',
  },
};

const DEFAULT_EXAMPLE = 'hello';
const DRAFT_KEY = 'static-c-compiler.draft';
const THEME_KEY = 'static-c-compiler.theme';
const OUTPUT_CAP = 1024 * 1024;

const loadDraft = (): { code: string; stdin: string; standard: string; restored: boolean } | null => {
  try {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (!saved) return null;
    const data: unknown = JSON.parse(saved);
    if (typeof data !== 'object' || data === null) return null;
    const draft = data as Record<string, unknown>;
    if (typeof draft.code !== 'string' || typeof draft.stdin !== 'string') return null;
    return {
      code: draft.code,
      stdin: draft.stdin,
      standard: typeof draft.standard === 'string' ? draft.standard : 'c17',
      restored: true,
    };
  } catch {
    return null;
  }
};

const formatDuration = (ms: number) => `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;

export default function App() {
  const initial = useRef(
    loadDraft() ?? {
      code: EXAMPLES[DEFAULT_EXAMPLE].code,
      stdin: EXAMPLES[DEFAULT_EXAMPLE].stdin,
      standard: 'c17',
      restored: false,
    },
  ).current;
  const [code, setCode] = useState(initial.code);
  const [stdin, setStdin] = useState(initial.stdin);
  const [standard, setStandard] = useState(initial.standard);
  const [example, setExample] = useState(initial.restored ? '' : DEFAULT_EXAMPLE);
  const [tab, setTab] = useState<'console' | 'io'>('console');
  const [output, setOutput] = useState('Click Run to see the output.\n');
  const [diagnostics, setDiagnostics] = useState('');
  const [status, setStatus] = useState('Ready');
  const [running, setRunning] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light',
  );

  const editorHost = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const codeRef = useRef(code);
  const runId = useRef(0);
  const runner = useMemo(() => createRunner(), []);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  useEffect(() => {
    if (!window.location.hash) return;
    void (async () => {
      const shared = await decodeShare(window.location.hash);
      if (!shared) return;
      setCode(shared.code);
      setStdin(shared.stdin);
      setExample('');
    })();
  }, []);

  useEffect(() => {
    if (!editorHost.current) return;
    const view = new EditorView({
      parent: editorHost.current,
      state: EditorState.create({
        doc: codeRef.current,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          cpp(),
          oneDark,
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) setCode(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== code) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: code } });
    }
  }, [code]);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ code, stdin, standard }),
      );
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage can be unavailable in private browsing; ignore.
    }
  }, [code, stdin, standard, theme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => () => runner.dispose(), [runner]);

  const appendText = (setter: Dispatch<SetStateAction<string>>, text: string) => {
    setter((previous) => appendCapped(previous, text, OUTPUT_CAP).text);
  };

  const handleRun = () => {
    const invalid = validateRunInput(code, stdin);
    if (invalid) {
      setStatus(invalid);
      return;
    }
    runId.current += 1;
    setOutput('');
    setDiagnostics('');
    setStatus('Loading compiler…');
    setRunning(true);
    runner.run(
      {
        type: 'run',
        id: runId.current,
        code,
        stdin,
        standard,
        toolchainUrl: new URL('toolchain/clang/21.1.4-3/bundle.js', document.baseURI).href,
      },
      {
        onStatus: (message) => {
          const fallback =
            message.phase === 'loading'
              ? 'Loading compiler…'
              : message.phase === 'compiling'
                ? 'Compiling…'
                : 'Running…';
          setStatus(message.progress ?? fallback);
        },
        onOutput: (message) => {
          appendText(message.stream === 'diagnostics' ? setDiagnostics : setOutput, message.text);
        },
        onResult: (message) => {
          const note = message.truncated ? ' (output truncated)' : '';
          setStatus(`exit code ${message.exitCode} · ${formatDuration(message.durationMs)}${note}`);
          setRunning(false);
        },
        onError: (message) => {
          setStatus(message.startsWith('Timed out') ? message : `Compile failed: ${message}`);
          setRunning(false);
        },
      },
    );
  };

  const handleExample = (value: string) => {
    setExample(value);
    if (!value || !EXAMPLES[value]) return;
    setCode(EXAMPLES[value].code);
    setStdin(EXAMPLES[value].stdin);
    setOutput('Click Run to see the output.\n');
    setDiagnostics('');
    setStatus('Ready');
  };

  const handleReset = () => {
    runner.cancel();
    setRunning(false);
    handleExample(DEFAULT_EXAMPLE);
  };

  const handleShare = async () => {
    try {
      const hash = await encodeShare(code, stdin);
      const link = `${location.origin}${location.pathname}${hash}`;
      await navigator.clipboard.writeText(link);
      setStatus('Link copied to clipboard');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not create a link');
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">C</span><span>Raunak's Compiler</span></div>
        <div className="header-actions">
          <label className="field-label" htmlFor="example">Example</label>
          <select id="example" value={example} onChange={(event) => handleExample(event.target.value)}>
            <option value="">Custom code</option>
            <option value="hello">Hello world</option>
            <option value="input">Read stdin</option>
            <option value="loops">Loops</option>
            <option value="structs">Structs</option>
          </select>
          <label className="field-label" htmlFor="standard">Standard</label>
          <select id="standard" value={standard} onChange={(event) => setStandard(event.target.value)}>
            {['c89', 'c99', 'c11', 'c17', 'c23'].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
          <button id="share" type="button" onClick={handleShare}>Copy link</button>
          <button id="theme" type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle theme">
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>
          <button id="run" type="button" className="primary" onClick={handleRun} disabled={running}>
            {running ? 'Running…' : 'Run'}
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="pane editor-pane">
          <div className="pane-header"><span className="tab active">main.c</span><button id="reset" type="button" onClick={handleReset}>Reset</button></div>
          <div id="editor" className="editor" ref={editorHost} />
        </section>
        <section className="pane result-pane">
          <div className="pane-header tabs">
            <button id="console" type="button" className={tab === 'console' ? 'tab active' : 'tab'} onClick={() => setTab('console')}>Console</button>
            <button id="io" type="button" className={tab === 'io' ? 'tab active' : 'tab'} onClick={() => setTab('io')}>I/O</button>
          </div>
          {tab === 'console' ? (
            <div className="console">
              <h2>Output</h2>
              <pre id="output" aria-live="polite">{output}</pre>
              <h2>Diagnostics</h2>
              <pre id="diagnostics" className={diagnostics.includes('error:') ? 'has-errors' : ''} aria-live="polite">{diagnostics || 'No diagnostics.'}</pre>
            </div>
          ) : (
            <div className="io-panel">
              <label htmlFor="stdin">STDIN</label>
              <textarea id="stdin" value={stdin} onChange={(event) => setStdin(event.target.value)} spellCheck={false} placeholder="Type input for your program here…" />
              <p className="hint">Input is supplied when the program starts. Interactive prompts do not pause for typing.</p>
            </div>
          )}
          <div id="status" className={`status ${status.startsWith('Compile failed') || status.startsWith('Timed out') ? 'error' : ''}`} role="status">{status}</div>
        </section>
      </main>

      <footer className="footer">
        <span>Runs entirely in your browser — your code is never uploaded.</span>
        <span className="sandbox-note">Browser sandbox: no files or network, wasm32 <code>long</code> is 4 bytes, stdin is a fixed buffer. Limits: 64 KiB source · 16 KiB STDIN · 1 MiB output per stream.</span>
        <span className="footer-link">
          Built by Raunak — <a href="https://raunak.pntr.dev" target="_blank" rel="noreferrer">more projects and notes at raunak.pntr.dev</a>
        </span>
      </footer>
    </div>
  );
}
