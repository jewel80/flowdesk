// `npm test` entry point that works with or without devDependencies:
//   - jest resolvable (dev checkout) -> `npm run test:unit -- <args>`
//   - jest missing (production image) -> `node --test scripts/smoke.test.mjs`
// Exits with the child's exit code.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function hasJest() {
  try {
    createRequire(join(apiDir, 'package.json')).resolve('jest');
    return true;
  } catch {
    return false;
  }
}

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, { cwd: apiDir, stdio: 'inherit', ...opts });
  if (res.error) {
    console.error(res.error.message);
    return 1;
  }
  return res.status ?? 1; // null status => killed by a signal
}

let code;
if (hasJest()) {
  const npmArgs = ['run', 'test:unit', ...(args.length ? ['--', ...args] : [])];
  // Reuse the npm that invoked us when available (avoids npm.cmd/shell issues on Windows).
  code = process.env.npm_execpath
    ? run(process.execPath, [process.env.npm_execpath, ...npmArgs])
    : run('npm', npmArgs, { shell: process.platform === 'win32' });
} else {
  console.log('jest not installed (production image); running runtime smoke test.');
  code = run(process.execPath, ['--test', join('scripts', 'smoke.test.mjs')]);
}
process.exit(code);
