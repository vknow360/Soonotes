import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { compile } from 'svelte/compiler';

// Syntax and Svelte compilation checks only. JSDoc supplies editor type information.
async function checkDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'assets'].includes(entry.name)) await checkDirectory(filename);
    } else if (filename.endsWith('.svelte')) {
      const result = compile(await readFile(filename, 'utf8'), { filename, generate: false });
      for (const warning of result.warnings) {
        console.warn(`${filename}:${warning.start?.line ?? 1}: ${warning.message}`);
      }
    } else if (/\.(?:js|mjs)$/.test(filename)) {
      const result = spawnSync(process.execPath, ['--check', filename], { stdio: 'inherit' });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(`JavaScript syntax check failed: ${filename}`);
    }
  }
}

for (const directory of ['src', 'scripts', 'tests']) await checkDirectory(directory);
for (const filename of ['vite.config.js', 'vitest.config.js', 'playwright.config.js']) {
  const result = spawnSync(process.execPath, ['--check', filename], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`JavaScript syntax check failed: ${filename}`);
}
console.log('JavaScript syntax and Svelte compilation checks passed.');
