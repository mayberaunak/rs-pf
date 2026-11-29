const STANDARDS = new Set(['c89', 'c99', 'c11', 'c17', 'c23']);
const ALLOWED_EXTRAS = new Set(['-Wall', '-Wextra', '-O0', '-O2']);

/** Builds the fixed clang invocation used for every run. */
export function buildClangArgs(standard: string, flags: string[]): string[] {
  const selected = STANDARDS.has(standard) ? standard : 'c17';
  const allowed = flags.filter((flag) => ALLOWED_EXTRAS.has(flag));
  const optimisation = allowed.includes('-O0') || allowed.includes('-O2')
    ? allowed.filter((flag) => flag.startsWith('-O'))[0]
    : '-O2';
  const extras = allowed.filter(
    (flag) => !flag.startsWith('-O') && flag !== '-Wall',
  );

  return [
    `-std=${selected}`,
    optimisation,
    '-Wall',
    ...new Set(extras),
    '-fno-color-diagnostics',
    'main.c',
    '-lm',
    '-o',
    'main.wasm',
  ];
}
