#!/usr/bin/env node
// scripts/build-android.js
// Usage:
//   npm run android:build                       → standard APK build
//   npm run android:build -- --apk --target aarch64
//   npm run android:build -- --playstore        → Play Store AAB (no default registry)
//   npm run android:build -- --playstore --apk  → Play Store APK (no default registry)

import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const args = process.argv.slice(2);
const isPlayStore = args.includes('--playstore');
const tauriArgs = args.filter(a => a !== '--playstore');

// Default to --aab for Play Store builds; leave default tauri behavior otherwise
if (isPlayStore && !tauriArgs.includes('--aab') && !tauriArgs.includes('--apk')) {
  tauriArgs.push('--aab');
}

const env = {
  ...process.env,
  ...(isPlayStore ? { VITE_PLAYSTORE: 'true' } : {}),
};

function findExistingDir(candidates) {
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return null;
}

function getJavaMajorVersion(javaHome) {
  const javaBin = path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  if (!fs.existsSync(javaBin)) return null;
  const res = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
  const output = `${res.stdout || ''}\n${res.stderr || ''}`;
  const match = output.match(/version\s+"(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  const major = Number(match[1]);
  return major === 1 && match[2] ? Number(match[2]) : major;
}

// 1. Auto-detect ANDROID_HOME if unset
if (!env.ANDROID_HOME) {
  const sdkCandidates = [
    env.ANDROID_SDK_ROOT,
    process.platform === 'win32' && env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, 'Android', 'Sdk')
      : null,
    path.join(os.homedir(), 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
  ];
  const detectedSdk = findExistingDir(sdkCandidates);
  if (detectedSdk) {
    env.ANDROID_HOME = detectedSdk;
    env.ANDROID_SDK_ROOT = detectedSdk;
    console.log(`[build-android] Using detected ANDROID_HOME=${detectedSdk}`);
  }
}

// 2. Auto-detect NDK_HOME inside ANDROID_HOME/ndk if unset
if (!env.NDK_HOME && !env.ANDROID_NDK_HOME && env.ANDROID_HOME) {
  const ndkParent = path.join(env.ANDROID_HOME, 'ndk');
  if (fs.existsSync(ndkParent)) {
    const versions = fs
      .readdirSync(ndkParent, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (versions.length > 0) {
      const latestNdk = path.join(ndkParent, versions[versions.length - 1]);
      env.NDK_HOME = latestNdk;
      env.ANDROID_NDK_HOME = latestNdk;
      console.log(`[build-android] Using detected NDK_HOME=${latestNdk}`);
    }
  }
}

// 3. Auto-detect JAVA_HOME (preferring JDK 17-21 for Gradle 8.13 compatibility)
if (!env.JAVA_HOME) {
  const jdkCandidates = [];
  if (process.platform === 'win32') {
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    for (const vendor of ['Eclipse Adoptium', 'Java', 'Microsoft', 'Zulu', 'BellSoft']) {
      const vendorDir = path.join(programFiles, vendor);
      if (fs.existsSync(vendorDir)) {
        for (const entry of fs.readdirSync(vendorDir, { withFileTypes: true })) {
          if (entry.isDirectory()) jdkCandidates.push(path.join(vendorDir, entry.name));
        }
      }
    }
    const userJdks = path.join(os.homedir(), '.jdks');
    if (fs.existsSync(userJdks)) {
      for (const entry of fs.readdirSync(userJdks, { withFileTypes: true })) {
        if (entry.isDirectory()) jdkCandidates.push(path.join(userJdks, entry.name));
      }
    }
    jdkCandidates.push(path.join(programFiles, 'Android', 'Android Studio', 'jbr'));
  }

  let bestJdk = null;
  let fallbackJdk = null;
  for (const candidate of jdkCandidates) {
    if (!fs.existsSync(candidate)) continue;
    const major = getJavaMajorVersion(candidate);
    if (!major) continue;
    if (!fallbackJdk) fallbackJdk = { dir: candidate, major };
    if (major >= 17 && major <= 21) {
      bestJdk = { dir: candidate, major };
      break;
    }
  }

  const chosen = bestJdk || fallbackJdk;
  if (chosen) {
    env.JAVA_HOME = chosen.dir;
    console.log(`[build-android] Using detected JAVA_HOME=${chosen.dir} (Java ${chosen.major})`);
  }
}

// 4. Preflight warnings for common local setup issues
if (!env.ANDROID_HOME) {
  console.warn('[build-android] WARNING: ANDROID_HOME is not set and no Android SDK was found.');
}
if (!env.NDK_HOME && !env.ANDROID_NDK_HOME) {
  console.warn(
    '[build-android] WARNING: Android NDK not found. Install "NDK (Side by side)" in Android Studio SDK Manager (or set NDK_HOME).'
  );
}
if (env.JAVA_HOME) {
  const major = getJavaMajorVersion(env.JAVA_HOME);
  if (major && major > 23) {
    console.warn(
      `[build-android] WARNING: Detected Java ${major} at ${env.JAVA_HOME}. Gradle 8.13 supports Java 17-23; if Gradle fails, install JDK 17 or 21 and set JAVA_HOME.`
    );
  }
}

if (isPlayStore) {
  console.log('[build-android] Play Store mode: VITE_PLAYSTORE=true, default plugin registry removed');
} else {
  console.log('[build-android] Standard Android build');
}

const androidConfigPath = path.join('src-tauri', 'tauri.android.conf.json');
const hasConfigFlag = tauriArgs.includes('-c') || tauriArgs.includes('--config');
if (!hasConfigFlag && fs.existsSync(androidConfigPath)) {
  tauriArgs.push('--config', androidConfigPath);
}

const result = spawnSync(
  process.execPath,
  [path.join('scripts', 'tauri-runner.js'), 'android', 'build', ...tauriArgs],
  { stdio: 'inherit', env }
);

process.exit(result.status ?? 1);
