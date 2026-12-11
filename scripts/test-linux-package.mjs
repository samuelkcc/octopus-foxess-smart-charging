// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// Checks that the Pi package carries every module the server imports.
// A missing file makes the service crash on start, so this runs without a build.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const linuxDir = path.join(root, 'linux');

// Modules an operator runs by hand are not part of the installed package.
const OPERATOR_ONLY = new Set(['inspect-connection.mjs']);

const builderSource = await readFile(path.join(root, 'scripts', 'build-linux.mjs'), 'utf8');
const packaged = new Set();
for (const match of builderSource.matchAll(/cp\(path\.join\(root, 'linux', '([^']+)'\)/g)) {
  packaged.add(match[1]);
}
assert.ok(packaged.has('server.mjs'), 'The builder must copy the server entry point');

const repoModules = (await readdir(linuxDir)).filter(name => name.endsWith('.mjs')).sort();
for (const name of repoModules) {
  if (OPERATOR_ONLY.has(name)) continue;
  assert.ok(packaged.has(name), `linux/${name} is not copied into the Pi package`);
}

// Walk each packaged module and confirm its relative imports are packaged too.
const importPattern = /from\s+'(\.\/[^']+)'|import\('(\.\/[^']+)'\)/g;
const seen = new Set();
const queue = [...packaged].filter(name => name.endsWith('.mjs'));
while (queue.length) {
  const name = queue.pop();
  if (seen.has(name)) continue;
  seen.add(name);
  const source = await readFile(path.join(linuxDir, name), 'utf8');
  for (const match of source.matchAll(importPattern)) {
    const target = match[1] ?? match[2];
    const dep = path.basename(target);
    assert.ok(packaged.has(dep), `linux/${name} imports ./${dep}, which the Pi package does not contain`);
    queue.push(dep);
  }
}

// The signing module loads its wasm asset by name at runtime.
for (const name of seen) {
  const source = await readFile(path.join(linuxDir, name), 'utf8');
  for (const match of source.matchAll(/'([a-z0-9-]+\.wasm)'/g)) {
    assert.ok(packaged.has(match[1]), `linux/${name} loads ${match[1]}, which the Pi package does not contain`);
  }
}

for (const asset of ['tray.py', 'open-dashboard.sh', 'update.sh', 'foxess-signature.wasm']) {
  assert.ok(packaged.has(asset), `The Pi package must contain ${asset}`);
}

// The Windows and macOS editions run the same service, so they inherit this package.
const desktopBuilder = await readFile(path.join(root, 'scripts', 'build-desktop.mjs'), 'utf8');
assert.match(desktopBuilder, /cp\('dist\/linux-package\/octopus-foxess',\s*'dist\/desktop-service'/,
  'The desktop build must ship the same service package');

console.log(`Pi package covers ${repoModules.length} modules and ${seen.size} reachable files.`);
