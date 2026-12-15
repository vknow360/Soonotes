import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import example from '../../examples/network.soonotes.json' with { type: 'json' };
test('renders, edits, imports safely, and supports undo/redo', async ({ page }) => {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(page.locator('.paper svg').first()).toBeVisible();
    await expect(page.locator('.issue-banner')).toHaveCount(0);
    await expect(page.locator('.outline-block')).toHaveCount(1);
    await expect(page.locator('.paper').first()).not.toContainText('Network Layer');
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
    await page.screenshot({ path: 'test-results/workspace.png', fullPage: true });
    await page.locator('.outline-block').first().click();
    await expect(page.getByLabel('Content', { exact: true })).toHaveValue('');
    await page.getByLabel('Content', { exact: true }).fill('Edited Hinglish: packet aage bhejo.');
    await expect(page.locator('.paper').first()).toContainText('Edited Hinglish');
    await page.getByTitle('Undo', { exact: true }).click();
    await expect(page.getByLabel('Content', { exact: true })).toHaveValue('');
    await page.getByTitle('Redo', { exact: true }).click();
    await expect(page.getByLabel('Content', { exact: true })).toHaveValue(/Edited Hinglish/);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('button', { name: 'JSON', exact: true }).click();
    await page.getByLabel('Structured JSON').fill('{"schemaVersion": 999}');
    await page.getByRole('button', { name: 'Render notes' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByLabel('Content', { exact: true })).toHaveValue(/Edited Hinglish/);
    expect(errors).toEqual([]);
});
test('exports real PNG and selectable multipage PDF with matching page dimensions', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
    const output = await page.evaluate(async (data) => {
        const renderPath = '/src/render.js', exportPath = '/src/export.js';
        const { renderProject } = await import(renderPath);
        const { pagePNG, exportPDF } = await import(exportPath);
        const result = await renderProject(data);
        const png = await pagePNG(result.pages[0]);
        const pdf = await exportPDF(result.pages, false, () => { });
        return { png: Array.from(png), pdf: Array.from(pdf.bytes), pages: result.pages.length, issues: result.issues, layoutMs: result.duration };
    }, example);
    expect(output.issues).toEqual([]);
    await mkdir('test-results', { recursive: true });
    const png = Uint8Array.from(/** @type {number[]} */
    (output.png)), pdf = Uint8Array.from(/** @type {number[]} */
    (output.pdf));
    await writeFile('test-results/sample-page.png', png);
    await writeFile('test-results/sample-notes.pdf', pdf);
    expect(Buffer.from(png).readUInt32BE(16)).toBe(3508);
    expect(Buffer.from(png).readUInt32BE(20)).toBe(2480);
    const loadingTask = getDocument({ data: pdf.slice(), useSystemFonts: true });
    const doc = await loadingTask.promise;
    expect(doc.numPages).toBe(output.pages);
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const view = p.getViewport({ scale: 1 });
        expect(view.width).toBeCloseTo(841.89, 1);
        expect(view.height).toBeCloseTo(595.28, 1);
        text += (await p.getTextContent()).items.map(/**
         * @param {any} v
         */
        (v) => v.str || '').join(' ');
    }
    expect(text).toContain('Network Layer');
    expect(text).toContain('Pehle address');
    expect(text).toContain('Congestion');
    await loadingTask.destroy();
    console.log(`Sample: ${output.pages} pages; cached layout ${output.layoutMs.toFixed(1)} ms; PNG ${png.length} bytes; PDF ${pdf.length} bytes`);
});
test('paginates long tables, flags oversized visuals, and works offline', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
    const results = await page.evaluate(async (data) => {
        const path = '/src/render.js';
        const { renderProject } = await import(path);
        const p = structuredClone(data);
        p.sections = /** @type {any} */
        ([{ id: 'long', title: 'Long table', blocks: [{ id: 'table', type: 'table', width: 'full', headers: ['Repeated header', 'Meaning'], rows: Array.from({ length: 100 }, (_, i) => [`row-${i}`, 'A readable explanation with several words.']) }] }]);
        const start = performance.now();
        const r = await renderProject(p);
        const sample = performance.now() - start;
        const all = r.pages.map(/**
         * @param {any} p
         */
        (p) => p.svg).join(' ');
        const oversize = structuredClone(data);
        oversize.sections = /** @type {any} */
        ([{ id: 'huge', title: 'Oversize', blocks: [{ id: 'huge-table', type: 'table', width: 'full', headers: ['Header'], rows: [['too tall '.repeat(2500)]] }] }]);
        const bad = await renderProject(oversize);
        return { pages: r.pages.length, headers: r.pages.map(/**
             * @param {any} p
             */
            (p) => p.svg.includes('Repeated header')), missing: Array.from({ length: 100 }, (_, i) => `row-${i}`).filter(t => !all.includes(`>${t}</text>`)), issues: r.issues, bad: bad.issues, sample };
    }, example);
    expect(results.pages).toBeGreaterThan(3);
    expect(results.headers.every(Boolean)).toBe(true);
    expect(results.missing).toEqual([]);
    expect(results.issues).toEqual([]);
    expect(results.bad[0].blockId).toBe('huge-table');
    console.log(`Long table: ${results.pages} pages in ${results.sample.toFixed(1)} ms`);
    await context.setOffline(true);
    await page.locator('.outline-block').first().click();
    await page.getByLabel('Content', { exact: true }).fill('Offline edit works.');
    await expect(page.locator('.paper').first()).toContainText('Offline edit works.');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /PDF document/ }).click();
    expect((await download).suggestedFilename()).toBe('Notes.pdf');
});
