export const MAX_CODE_BYTES = 64 * 1024;
export const MAX_STDIN_BYTES = 16 * 1024;

const encoder = new TextEncoder();

/** Returns a user-facing message when a run would exceed the browser sandbox limits. */
export function validateRunInput(code: string, stdin: string): string | null {
  if (encoder.encode(code).byteLength > MAX_CODE_BYTES) {
    return 'Source is too large (64 KiB limit).';
  }
  if (encoder.encode(stdin).byteLength > MAX_STDIN_BYTES) {
    return 'STDIN is too large (16 KiB limit).';
  }
  return null;
}
