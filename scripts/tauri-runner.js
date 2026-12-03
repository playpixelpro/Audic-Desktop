import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const env = { ...process.env };

const defaultKey = path.join(os.homedir(), '.tauri', 'audic.key');

if (!env.TAURI_SIGNING_PRIVATE_KEY && fs.existsSync(defaultKey)) {
  env.TAURI_SIGNING_PRIVATE_KEY = defaultKey;
}

if (
  env.TAURI_SIGNING_PRIVATE_KEY === defaultKey &&
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === undefined
) {
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = '';
}

const args = process.argv.slice(2);
const isBuildCommand = args[0] === 'build';
const hasNoSignFlag = args.includes('--no-sign');

if (
  isBuildCommand &&
  !env.TAURI_SIGNING_PRIVATE_KEY &&
  !env.CI &&
  !hasNoSignFlag
) {
  console.log(
    '[tauri-runner] No signing key found (TAURI_SIGNING_PRIVATE_KEY or ~/.tauri/audic.key); passing --no-sign for local build.'
  );
  args.push('--no-sign');
}

const result = spawnSync('npx', ['--no-install', 'tauri', ...args], {
  stdio: 'inherit',
  shell: true,
  env,
});

process.exit(result.status ?? 1);
