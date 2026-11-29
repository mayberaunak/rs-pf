const encoder = new TextEncoder();

const byteLength = (text: string) => encoder.encode(text).byteLength;

/** Appends a chunk without exceeding a UTF-8 byte cap; never splits a character. */
export function appendCapped(
  before: string,
  chunk: string,
  capBytes: number,
): { text: string; truncated: boolean } {
  if (byteLength(before) >= capBytes) {
    return { text: before, truncated: chunk.length > 0 };
  }

  let text = before;
  for (const character of chunk) {
    if (byteLength(text) + byteLength(character) > capBytes) {
      return { text, truncated: true };
    }
    text += character;
  }
  return { text, truncated: false };
}
