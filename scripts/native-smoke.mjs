import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const directory = resolve('test-results/native');
await mkdir(directory, { recursive: true });
const fixture = await readFile('examples/network.soonotes.json', 'utf8');
let requests = 0;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    requests++;
    assert.equal(req.url, '/v1/chat/completions');
    const payload = JSON.parse(body);
    assert.equal(payload.model, 'local-test');
    const suggestion = payload.messages[0].content.includes('Treat all supplied source text');
    const content = suggestion ? JSON.stringify({ blocks: [{ id: 'suggestion', type: 'paragraph', width: 'column', text: 'An illustrative example explained simply.' }] }) : fixture;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const providerURL = `http://127.0.0.1:${server.address().port}/v1`;
const child = spawn(resolve(process.env.SOONOTES_EXE || 'build/bin/Soonotes-debug.exe'), [], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, SOONOTES_TEST_MODE: '1', SOONOTES_DATA_DIR: directory, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9237' },
});
let log = '';
child.stdout.on('data', c => log += c); child.stderr.on('data', c => log += c);
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`App exited ${child.exitCode}: ${log}`);
    try { const r = await fetch('http://127.0.0.1:9237/json/version'); ready = r.ok; } catch {}
    if (ready) break;
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(ready, `WebView2 debug port unavailable: ${log}`);
  browser = await chromium.connectOverCDP('http://127.0.0.1:9237');
  const context = browser.contexts()[0];
  let page;
  for (let i = 0; i < 50; i++) {
    page = context.pages().find(p => p.url().includes('wails'));
    if (page) break;
    await new Promise(r => setTimeout(r, 100));
  }
  page ??= context.pages()[0];
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.locator('.paper > svg').first().waitFor({ timeout: 30000 });
  const result = await page.evaluate(async ({ fixture, providerURL }) => {
    const { Call } = await import('/wails/runtime.js');
    const call = (name, ...args) => Call.ByName(`main.Service.${name}`, ...args);
    const environment = window._wails.environment;
    const initial = await call('GetProvider');
    await call('SaveProvider', { baseURL: providerURL, model: 'local-test', structured: true, hasKey: false }, '');
    const configured = await call('GetProvider');
    await call('SaveRecovery', fixture);
    const recovery = await call('ReadRecovery');
    const generated = await call('Generate', 'network layer', 'Hinglish for exam revision');
    const suggestions = [];
    for (const operation of ['organize', 'explain', 'example']) suggestions.push(await call('Suggest', operation, 'TCP network concept', 'Simple English'));
    const invalidToken = await call('WriteExport', 'invalid', 'page-001.png', '').then(() => false, () => true);
    return { environment, initial, configured, recovery, generated, invalidToken, suggestions };
  }, { fixture, providerURL });
  assert.equal(result.configured.model, 'local-test');
  assert.deepEqual(JSON.parse(result.recovery), JSON.parse(fixture));
  assert.equal(JSON.parse(result.generated).instructions, 'Hinglish for exam revision');
  assert.equal(result.invalidToken, true); assert.equal(requests, 4);
  assert.ok(result.suggestions.every(s => JSON.parse(s).blocks[0].aiGenerated));
  assert.equal(await page.locator('.error-banner').count(), 0);
  await page.reload();
  await page.locator('.outline-block').first().dispatchEvent('click');
  await page.getByRole('button', { name: 'Explain simply', exact: true }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Add to notes', exact: true }).waitFor();
  const before = await page.locator('.outline-block').count();
  await page.locator('.suggestion-list').getByLabel('Content', { exact: true }).fill('My reviewed explanation.');
  await page.getByRole('button', { name: 'Add to notes', exact: true }).dispatchEvent('click');
  assert.equal(await page.locator('.outline-block').count(), before + 1);
  await page.getByRole('button', { name: 'Add an example', exact: true }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Add to notes', exact: true }).waitFor();
  await page.locator('.inspector-scroll > .block-form').getByLabel('Content', { exact: true }).fill('Changed while reviewing an AI example.');
  assert.equal(await page.getByRole('button', { name: 'Add to notes', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Dismiss suggestion' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Add an example', exact: true }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Add to notes', exact: true }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Import', exact: true }).dispatchEvent('click');
  await page.getByLabel('Paste your notes').fill('Class notes for organization.');
  await page.getByRole('button', { name: 'Organize with AI' }).dispatchEvent('click');
  await page.waitForFunction(() => document.querySelector('.import-notes .suggestion-list textarea')?.value === 'An illustrative example explained simply.');
  await page.getByRole('button', { name: 'Import notes', exact: true }).dispatchEvent('click');
  await page.getByLabel('Annotation type').selectOption('doubt');
  await page.getByLabel('Your thought or question').fill('My study doubt');
  await page.getByRole('button', { name: 'Add annotation' }).dispatchEvent('click');
  await page.getByRole('button', { name: 'Mark resolved' }).dispatchEvent('click');
  await writeFile('test-results/native-desktop.html', await page.content());
  assert.deepEqual(errors, []);
  console.log('PASS: packaged WebView2 rendering, Go bindings, local provider, all study AI actions, editable previews, stale-result protection, annotations, recovery, export-token boundary.');
} finally {
  await writeFile(resolve(directory, 'native.log'), log);
  if (browser) await browser.close().catch(() => {});
  child.kill();
  server.closeAllConnections(); await new Promise(r => server.close(r));
}
