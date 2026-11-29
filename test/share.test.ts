import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeShare, encodeShare } from '../src/lib/share.ts';

const makeHash = async (text: string): Promise<string> => {
  const compressed = new Uint8Array(
    await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  );
  let binary = '';
  for (const byte of compressed) binary += String.fromCharCode(byte);
  return `#s=${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
};

test('round-trips code and stdin', async () => {
  const code = '#include <stdio.h>\nint main(void) { puts("hi"); }\n';
  const stdin = 'first\nsecond\n';

  assert.deepEqual(await decodeShare(await encodeShare(code, stdin)), { code, stdin });
});

test('handles unicode', async () => {
  const code = '#include <stdio.h>\nint main(void) { printf("café\\n"); }\n';
  const stdin = 'café\n';

  assert.deepEqual(await decodeShare(await encodeShare(code, stdin)), { code, stdin });
});

test('returns null for a malformed hash', async () => {
  assert.equal(await decodeShare('#not-a-real-share'), null);
});

test('refuses to encode oversized input', async () => {
  await assert.rejects(encodeShare('x'.repeat(64 * 1024 + 1), ''), /too large/i);
  await assert.rejects(encodeShare('', 'y'.repeat(16 * 1024 + 1)), /too large/i);
});

test('rejects a decompressed payload over the safety budget', async () => {
  const hash = await makeHash(JSON.stringify({
    v: 1,
    c: 'x'.repeat(80 * 1024),
    s: 'y'.repeat(16 * 1024),
  }));
  assert.equal(await decodeShare(hash), null);
});
