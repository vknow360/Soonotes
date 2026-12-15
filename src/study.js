import { id, parseProject } from './model.js';

export const AI_LIMIT = 50_000;

/** Parse a deliberately small Markdown subset without rewriting words.
 * @param {string} text
 * @returns {import('./model.js').Block[]}
 */
export function parseNotes(text) {
  if (!text.trim()) throw new Error('Paste some notes first.');
  if (new TextEncoder().encode(text).length > 5_000_000) throw new Error('Notes exceed the 5 MB limit.');
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  const add = (type, props) => blocks.push({ id: id(), width: 'column', type, ...props });
  const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(v => v.trim());
  const list = line => line.match(/^\s*(?:(\d+)[.)]|([-+*]))\s+(.+)$/);
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      let end = i + 1;
      while (end < lines.length && !lines[end].trim().startsWith(fence[1])) end++;
      if (end < lines.length) end++;
      add('paragraph', { text: lines.slice(i, end).join('\n') }); i = end; continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) { add('heading', { text: heading[1] }); i++; continue; }
    if (line.trim().startsWith('$$')) {
      const same = line.trim().match(/^\$\$(.+)\$\$$/);
      if (same) { add('equation', { text: same[1].trim() }); i++; continue; }
      if (line.trim() === '$$') {
        const end = lines.findIndex((v, j) => j > i && v.trim() === '$$');
        if (end > i + 1) { add('equation', { text: lines.slice(i + 1, end).join('\n') }); i = end + 1; continue; }
      }
    }
    if (line.includes('|') && lines[i + 1]?.includes('|') && cells(lines[i + 1]).every(c => /^:?-{3,}:?$/.test(c))) {
      const headers = cells(line), rows = [];
      let end = i + 2;
      while (end < lines.length && lines[end].includes('|') && lines[end].trim()) rows.push(cells(lines[end++]));
      if (rows.length && headers.length <= 12 && rows.every(r => r.length === headers.length)) {
        add('table', { headers, rows, width: headers.length > 2 ? 'full' : 'column' }); i = end; continue;
      }
    }
    const match = list(line);
    if (match) {
      const ordered = Boolean(match[1]), items = [];
      // Preserve non-sequential numbered lists literally rather than changing their numbers.
      let end = i, expected = 1;
      while (end < lines.length) {
        const m = list(lines[end]);
        if (!m || Boolean(m[1]) !== ordered || (ordered && Number(m[1]) !== expected)) break;
        items.push(m[3]); end++; expected++;
      }
      if (items.length) { add('list', { ordered, items }); i = end; continue; }
    }
    const paragraph = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*([-+*]|\d+[.)])\s|\s*\$\$)/.test(lines[i]) && !(lines[i].includes('|') && lines[i + 1]?.includes('---'))) paragraph.push(lines[i++]);
    add('paragraph', { text: paragraph.join('\n') });
  }
  if (blocks.length > 500) throw new Error('Import at most 500 blocks at a time.');
  return blocks;
}

/** @param {string} value @param {number} total */
export function parsePageSelection(value, total) {
  const pages = new Set();
  for (const part of value.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error('Enter pages such as 1-5, 8.');
    const start = Number(m[1]), end = Number(m[2] ?? m[1]);
    if (start < 1 || end < start || end > total || end - start >= 50) throw new Error('Choose up to 50 valid pages.');
    for (let page = start; page <= end; page++) pages.add(page);
    if (pages.size > 50) throw new Error('Choose up to 50 pages.');
  }
  return [...pages].sort((a, b) => a - b);
}

/** @param {import('./model.js').Project} project @param {import('./model.js').Block} block */
export function sourceContext(project, block) {
  return (block.sourceRefs ?? []).map(ref => {
    const source = project.sources?.find(s => s.id === ref.sourceId);
    return { filename: source.filename, pages: source.pages.filter(p => ref.pages.includes(p.number)) };
  });
}

/** Validate suggestions with the same block contract used by the editor.
 * @param {string} raw @param {import('./model.js').Project} project
 */
export function parseSuggestions(raw, project) {
  const value = JSON.parse(raw);
  if (!value || Object.keys(value).join() !== 'blocks' || !Array.isArray(value.blocks) || !value.blocks.length) throw new Error('AI returned invalid suggestions.');
  const blocks = value.blocks.map(b => {
    const { annotations, sourceRefs, ...rest } = b;
    return { ...rest, id: id(), aiGenerated: true };
  });
  parseProject(JSON.stringify({ ...project, sources: [], sections: [{ id: id(), title: 'Suggestions', blocks }] }));
  return blocks;
}

/** @param {import('./model.js').Project} project @param {boolean} includeAnnotations */
export function decoratedProject(project, includeAnnotations = false) {
  const copy = structuredClone(project);
  for (const section of copy.sections) {
    section.blocks = section.blocks.flatMap(b => {
      const extras = [];
      const add = text => extras.push({ id: b.id, type: 'paragraph', width: b.width, text });
      for (const ref of b.sourceRefs ?? []) {
        const source = copy.sources?.find(s => s.id === ref.sourceId);
        if (source) add(`Source: ${source.filename}, page ${ref.pages.join(', ')}`);
      }
      if (includeAnnotations) for (const note of b.annotations ?? []) add(`${note.kind === 'doubt' ? `Doubt (${note.status})` : 'Personal note'}: ${note.text}`);
      return [b, ...extras];
    });
  }
  return copy;
}
