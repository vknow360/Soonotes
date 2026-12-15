import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
GlobalWorkerOptions.workerSrc = workerURL;

/** @param {File} file @param {AbortSignal} [signal] */
export async function openPDF(file, signal) {
  if (file.size > 25 * 1024 * 1024) throw new Error('PDF exceeds the 25 MB limit.');
  signal?.throwIfAborted();
  const data = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const task = getDocument({ data, isEvalSupported: false });
  const cancel = () => { void task.destroy(); };
  signal?.addEventListener('abort', cancel, { once: true });
  try { return await task.promise; }
  catch (error) { await task.destroy(); signal?.throwIfAborted(); throw new Error(error.name === 'PasswordException' ? 'Password-protected PDFs are unsupported. Export an unlocked copy first.' : 'Could not read this PDF. It may be damaged.'); }
  finally { signal?.removeEventListener('abort', cancel); }
}

/** @param {any} doc @param {number[]} pages @param {AbortSignal} signal */
export async function extractPages(doc, pages, signal) {
  const results = [];
  for (const number of pages) {
    signal.throwIfAborted();
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    let text = '', lastY;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = item.transform[5];
      if (lastY !== undefined && Math.abs(lastY - y) > 3 && !text.endsWith('\n')) text += '\n';
      text += item.str + (item.hasEOL ? '\n' : ' ');
      lastY = y;
    }
    page.cleanup();
    signal.throwIfAborted();
    text = text.trim();
    if (text.length > 50_000) throw new Error(`Page ${number} exceeds the 50,000 character page limit. Choose a smaller source.`);
    results.push({ number, text });
  }
  return results;
}
