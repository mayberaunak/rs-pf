const encoder = new TextEncoder();

/** Maintains a UTF-8 byte cap incrementally; never splits a character. */
export function createOutputCap(capBytes: number) {
  const used = { bytes: 0, text: '', truncated: false };
  return {
    append(chunk: string): string {
      let added = '';
      for (const character of chunk) {
        const size = encoder.encode(character).byteLength;
        if (used.bytes + size > capBytes) {
          used.truncated = true;
          break;
        }
        used.bytes += size;
        used.text += character;
        added += character;
      }
      return added;
    },
    get text() {
      return used.text;
    },
    get truncated() {
      return used.truncated;
    },
    get bytes() {
      return used.bytes;
    },
  };
}

/** Appends a chunk without exceeding a UTF-8 byte cap; never splits a character. */
export function appendCapped(
  before: string,
  chunk: string,
  capBytes: number,
): { text: string; truncated: boolean } {
  const cap = createOutputCap(capBytes);
  cap.append(before);
  cap.append(chunk);
  return { text: cap.text, truncated: cap.truncated };
}

/** Coalesces small writes into fewer postMessage/React updates. */
export function createBatchedEmitter(send: (text: string) => void, flushBytes = 8192) {
  let buffer = '';
  let bytes = 0;
  return {
    append(text: string) {
      if (!text) return;
      buffer += text;
      bytes += encoder.encode(text).byteLength;
      if (bytes >= flushBytes) this.flush();
    },
    flush() {
      if (!buffer) return;
      send(buffer);
      buffer = '';
      bytes = 0;
    },
  };
}

/** Turns YoWASP's byte counters into a short status string. */
export function formatDownloadProgress(done: number, total: number): string {
  if (!total || total <= 0) return 'Downloading compiler…';
  const percent = Math.min(100, Math.max(0, Math.round((100 * done) / total)));
  return `Downloading compiler ${percent}%`;
}
