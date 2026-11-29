import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));

const isIgnored = (path: string): boolean =>
  spawnSync('git', ['check-ignore', '-q', '--no-index', path], { cwd: repoRoot }).status === 0;

test('git ignores local environment and credential files', () => {
  for (const path of [
    '.env',
    '.env.local',
    '.env.production',
    'config/.env',
    '.npmrc',
    'deploy.pem',
    'private.key',
  ]) {
    assert.equal(isIgnored(path), true, `${path} should be ignored by git`);
  }
});

test('git still tracks example environment templates', () => {
  assert.equal(isIgnored('.env.example'), false);
});

test('no secret-like files are tracked', () => {
  const result = spawnSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
  const files = result.stdout.split('\n').filter(Boolean);
  const suspicious = files.filter((path) =>
    /(^|\/)\.env(\.|$)|(^|\/)\.npmrc$|\.pem$|\.key$|id_rsa|id_ed25519|credentials/i.test(path),
  );
  assert.deepEqual(suspicious, []);
});
