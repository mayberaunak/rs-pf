import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeShare, encodeShare } from '../src/lib/share.ts';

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
