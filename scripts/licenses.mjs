import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
let output = 'Soonotes — Third-party notices\n\nBundled handwriting fonts (Kalam, Patrick Hand, Architects Daughter, Indie Flower): SIL Open Font License (see Fonts-OFL.txt)\n';
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path || pkg.dev) continue;
  let files; try { files = await readdir(path); } catch { continue; }
  output += `\n\n===== ${path} @ ${pkg.version} (${pkg.license || 'See license text'}) =====\n`;
  for (const name of files.filter(n => /^(licen[sc]e|copying|notice)(\.|$)/i.test(n))) {
    try { output += `\n${name}\n${await readFile(join(path, name), 'utf8')}\n`; } catch {}
  }
}
const modules = execFileSync('go', ['list', '-m', '-f', '{{.Path}}|{{.Version}}|{{.Dir}}', 'all'], { encoding: 'utf8' }).trim().split('\n');
for (const line of modules) {
  const [name, version, directory] = line.trim().split('|'); if (!version || !directory) continue;
  let files; try { files = await readdir(directory); } catch { continue; }
  output += `\n\n===== ${name} @ ${version} =====\n`;
  for (const file of files.filter(n => /^(licen[sc]e|copying|notice)(\.|$)/i.test(n))) {
    try { output += `\n${file}\n${await readFile(join(directory, file), 'utf8')}\n`; } catch {}
  }
}
await mkdir('build', { recursive: true });
await writeFile(resolve('build/THIRD-PARTY-LICENSES.txt'), output);
