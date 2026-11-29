const PREFIX = '#s=';
const MAX_CODE_BYTES = 64 * 1024;
const MAX_STDIN_BYTES = 16 * 1024;
const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (value: string): Uint8Array => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const compress = async (text: string): Promise<Uint8Array> => {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

const decompress = async (bytes: Uint8Array): Promise<string> => {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
};

export async function encodeShare(code: string, stdin: string): Promise<string> {
  const payload = JSON.stringify({ v: 1, c: code, s: stdin });
  return PREFIX + toBase64Url(await compress(payload));
}

export async function decodeShare(hash: string): Promise<{ code: string; stdin: string } | null> {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const json = await decompress(fromBase64Url(hash.slice(PREFIX.length)));
    const data: unknown = JSON.parse(json);
    if (typeof data !== 'object' || data === null) return null;
    const { v, c, s } = data as Record<string, unknown>;
    if (v !== 1 || typeof c !== 'string' || typeof s !== 'string') return null;
    if (encoder.encode(c).byteLength > MAX_CODE_BYTES) return null;
    if (encoder.encode(s).byteLength > MAX_STDIN_BYTES) return null;
    return { code: c, stdin: s };
  } catch {
    return null;
  }
}
