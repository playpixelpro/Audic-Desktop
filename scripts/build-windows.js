#!/usr/bin/env node
// scripts/build-windows.js
// Usage:
//   npm run windows:build                -> release audic.exe + NSIS setup .exe + Inno Setup .exe (if ISCC installed)
//   npm run windows:build -- --inno      -> release audic.exe + Inno Setup .exe only
//   npm run windows:build -- --nsis      -> release audic.exe + NSIS setup .exe only
//   npm run windows:build -- --exe-only  -> standalone release audic.exe only (--no-bundle)
//   npm run windows:build -- --all       -> NSIS + MSI + Inno Setup (if ISCC installed)
//   npm run windows:build -- --skip-inno -> skip Inno Setup even if ISCC is installed

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rawArgs = process.argv.slice(2);

if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
  console.log(`Usage: npm run windows:build [-- options]

Options:
  --inno       Build audic.exe (--no-bundle) and compile the Inno Setup installer (.exe)
  --nsis       Build audic.exe and the Tauri NSIS installer (.exe) only
  --exe-only   Build standalone audic.exe only (--no-bundle)
  --all        Build NSIS, MSI (WiX), and Inno Setup (if installed)
  --msi        Alias for --all
  --skip-inno  Skip Inno Setup compilation
  --no-sign    Skip Tauri updater signing
  --debug      Build debug binary instead of release
  -h, --help   Show this help message`);
  process.exit(0);
}

if (process.platform !== 'win32') {
  console.error('[build-windows] Windows .exe builds must be run on Windows.');
  process.exit(1);
}

const scriptFlags = new Set([
  '--inno',
  '--nsis',
  '--exe-only',
  '--all',
  '--msi',
  '--skip-inno',
]);

const useInnoOnly = rawArgs.includes('--inno');
const useNsisOnly = rawArgs.includes('--nsis');
const useExeOnly = rawArgs.includes('--exe-only');
const includeMsi = rawArgs.includes('--all') || rawArgs.includes('--msi');
const skipInno = rawArgs.includes('--skip-inno') || useNsisOnly || useExeOnly;
const isDebug = rawArgs.includes('--debug');

const forwardedArgs = rawArgs.filter((arg) => !scriptFlags.has(arg));

function readAppVersion() {
  try {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join('src-tauri', 'tauri.conf.json'), 'utf8')
    );
    if (tauriConf.version) return tauriConf.version;
  } catch {
    // Fallback to package.json below
  }
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  return pkg.version;
}

function findInnoSetupCompiler() {
  const candidates = [
    process.env.INNO_SETUP_COMPILER,
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Inno Setup 7', 'ISCC.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Inno Setup 7', 'ISCC.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Inno Setup 6', 'ISCC.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Inno Setup 6', 'ISCC.exe'),
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Inno Setup 7', 'ISCC.exe')
      : null,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe')
      : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  const whereRes = spawnSync('where', ['iscc'], { encoding: 'utf8' });
  if (whereRes.status === 0 && whereRes.stdout) {
    const first = whereRes.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (first && fs.existsSync(first)) {
      return first;
    }
  }

  return null;
}

const version = readAppVersion();
const isccPath = skipInno ? null : findInnoSetupCompiler();

if (useInnoOnly && !isccPath) {
  console.error(
    '[build-windows] --inno was requested, but Inno Setup (ISCC.exe) was not found. Install Inno Setup 6/7 or set INNO_SETUP_COMPILER.'
  );
  process.exit(1);
}

const tauriArgs = ['build', ...forwardedArgs];
const hasExplicitBundles = forwardedArgs.some(
  (arg) =>
    arg === '--bundles' ||
    arg === '-b' ||
    arg === '--no-bundle' ||
    arg.startsWith('--bundles=') ||
    arg.startsWith('-b=')
);

if (!hasExplicitBundles) {
  if (useExeOnly || useInnoOnly) {
    tauriArgs.push('--no-bundle');
  } else if (includeMsi) {
    tauriArgs.push('--bundles', 'msi,nsis');
  } else {
    tauriArgs.push('--bundles', 'nsis');
  }
}

console.log(`[build-windows] Building Audic Desktop v${version} for Windows...`);
const tauriRes = spawnSync(
  process.execPath,
  [path.join('scripts', 'tauri-runner.js'), ...tauriArgs],
  { stdio: 'inherit' }
);

if (tauriRes.status !== 0) {
  process.exit(tauriRes.status ?? 1);
}

const profileDir = isDebug ? 'debug' : 'release';
const exePath = path.join('src-tauri', 'target', profileDir, 'audic.exe');
if (!fs.existsSync(exePath)) {
  console.error(`[build-windows] Expected executable not found: ${exePath}`);
  process.exit(1);
}

let innoOutputPath = null;
if (!skipInno) {
  if (isDebug) {
    console.log('[build-windows] Skipping Inno Setup installer for --debug build (requires release audic.exe).');
  } else if (isccPath) {
    const issPath = path.join('packaging', 'windows', 'audic-setup.iss');
    console.log(`[build-windows] Compiling Inno Setup installer using ${isccPath}...`);
    const isccRes = spawnSync(
      isccPath,
      [`/DMyAppVersion=${version}`, issPath],
      { stdio: 'inherit' }
    );
    if (isccRes.status !== 0) {
      process.exit(isccRes.status ?? 1);
    }
    innoOutputPath = path.join(
      'packaging',
      'windows',
      'output',
      `Audic-Desktop-${version}-x64-Setup.exe`
    );
  } else {
    console.log(
      '[build-windows] Inno Setup (ISCC.exe) not found; skipping Inno Setup installer.'
    );
  }
}

console.log('\n[build-windows] Build complete. Generated Windows binaries:');
console.log(`  - App executable: ${path.resolve(exePath)}`);

const nsisDir = path.join('src-tauri', 'target', profileDir, 'bundle', 'nsis');
if (fs.existsSync(nsisDir)) {
  for (const file of fs.readdirSync(nsisDir)) {
    if (file.endsWith('.exe')) {
      console.log(`  - NSIS installer: ${path.resolve(path.join(nsisDir, file))}`);
    }
  }
}

const msiDir = path.join('src-tauri', 'target', profileDir, 'bundle', 'msi');
if (fs.existsSync(msiDir)) {
  for (const file of fs.readdirSync(msiDir)) {
    if (file.endsWith('.msi')) {
      console.log(`  - MSI installer:  ${path.resolve(path.join(msiDir, file))}`);
    }
  }
}

if (innoOutputPath && fs.existsSync(innoOutputPath)) {
  console.log(`  - Inno installer: ${path.resolve(innoOutputPath)}`);
}
