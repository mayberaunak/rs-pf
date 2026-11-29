import { cp, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packageDir = join(root, 'node_modules', '@yowasp', 'clang');
const version = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')).version;
const source = join(packageDir, 'gen');
const destination = join(root, 'public', 'toolchain', 'clang', version);

await rm(destination, { recursive: true, force: true });
await cp(source, destination, { recursive: true });

const entries = await readdirRecursive(destination);
const bytes = (await Promise.all(entries.map((entry) => stat(entry))))
  .reduce((total, info) => total + info.size, 0);
console.log(`Copied Clang ${version} toolchain (${(bytes / 1e6).toFixed(1)} MB) to ${destination}`);

async function readdirRecursive(directory) {
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) paths.push(...(await readdirRecursive(path)));
    else paths.push(path);
  }
  return paths;
}
