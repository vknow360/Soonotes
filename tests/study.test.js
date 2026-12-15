import { describe, it, expect } from 'vitest';
import example from '../examples/network.soonotes.json';
import { parseProject } from '../src/model.js';
import { parseNotes, parsePageSelection, parseSuggestions, decoratedProject, sourceContext } from '../src/study.js';

describe('study imports', () => {
  it('formats supported Markdown while keeping words, math and tables', () => {
    const blocks = parseNotes('# TCP\n\nReliable delivery.\nIn order.\n\n- First\n- Second\n\n1. Connect\n2. Send\n\n| A | B |\n| --- | --- |\n| one | two |\n\n$$\nx = 2\n$$');
    expect(blocks.map(b => b.type)).toEqual(['heading', 'paragraph', 'list', 'list', 'table', 'equation']);
    expect(blocks[1].text).toBe('Reliable delivery.\nIn order.');
    expect(blocks[4].rows).toEqual([['one', 'two']]);
    expect(blocks[5].text).toBe('x = 2');
    expect(new Set(blocks.map(b => b.id)).size).toBe(blocks.length);
  });
  it('preserves unsupported syntax, unclosed equations and nonsequential numbering', () => {
    const blocks = parseNotes('**bold** [link](https://example.org)\n\n$$\nunfinished\n\n5. Fifth');
    expect(blocks[0].text).toContain('**bold**');
    expect(blocks[1].text).toBe('$$\nunfinished');
    expect(blocks[2].text).toBe('5. Fifth');
    expect(parseNotes('```js\n# literal heading\n- literal bullet\n```')[0].text).toBe('```js\n# literal heading\n- literal bullet\n```');
  });
  it('rejects empty and oversized input', () => {
    expect(() => parseNotes(' \n')).toThrow('Paste');
    expect(() => parseNotes('a'.repeat(5_000_001))).toThrow('5 MB');
  });
  it('validates page selection without duplicates or unbounded ranges', () => {
    expect(parsePageSelection('1-3, 2, 8', 10)).toEqual([1, 2, 3, 8]);
    for (const input of ['', '0', '3-1', '11', '1-100000000', 'a']) expect(() => parsePageSelection(input, 10)).toThrow();
  });
});

describe('study document contract', () => {
  const document = () => {
    const p = structuredClone(example);
    p.sources = [{ id: 'lecture', filename: 'lecture.pdf', pages: [{ number: 3, text: 'Original wording' }] }];
    Object.assign(p.sections[0].blocks[0], { aiGenerated: true, sourceRefs: [{ sourceId: 'lecture', pages: [3] }], annotations: [{ id: 'doubt1', kind: 'doubt', status: 'open', text: 'Why?' }] });
    return p;
  };
  it('round trips metadata and resolves the exact source page', () => {
    const p = document();
    expect(parseProject(JSON.stringify(p))).toEqual(p);
    expect(sourceContext(p, p.sections[0].blocks[0])[0].pages[0].number).toBe(3);
  });
  it('rejects dangling references and duplicate annotation/source IDs', () => {
    const p = document(); p.sections[0].blocks[0].sourceRefs[0].pages = [2];
    expect(() => parseProject(JSON.stringify(p))).toThrow('Missing source');
    const q = document(); q.sections[0].blocks[0].annotations[0].id = 'intro';
    expect(() => parseProject(JSON.stringify(q))).toThrow('Duplicate');
    const r = document(); r.sources[0].pages.push({ number: 3, text: 'Again' });
    expect(() => parseProject(JSON.stringify(r))).toThrow('Duplicate source page');
  });
  it('includes source labels and optional personal notes without an AI warning or project changes', () => {
    const p = document(), before = JSON.stringify(p);
    const plain = decoratedProject(p), annotated = decoratedProject(p, true);
    expect(JSON.stringify(plain.sections)).not.toContain('AI-generated');
    expect(plain.sections[0].blocks.some(b => b.text === 'Doubt (open): Why?')).toBe(false);
    expect(annotated.sections[0].blocks.some(b => b.text === 'Doubt (open): Why?')).toBe(true);
    expect(JSON.stringify(p)).toBe(before);
  });
  it('validates suggestion semantics and strips untrusted source/annotation metadata', () => {
    const block = { ...example.sections[0].blocks[0], annotations: [{ text: 'Untrusted' }], sourceRefs: [{ sourceId: 'invented' }] };
    const result = parseSuggestions(JSON.stringify({ blocks: [block] }), example);
    expect(result[0].id).not.toBe(block.id);
    expect(result[0].aiGenerated).toBe(true);
    expect(result[0].sourceRefs).toBeUndefined();
    expect(result[0].annotations).toBeUndefined();
    expect(() => parseSuggestions('{"blocks":[]}', example)).toThrow();
    expect(() => parseSuggestions(JSON.stringify({ blocks: [{ id: 'x', width: 'full', type: 'table', headers: ['a'], rows: [['a', 'b']] }] }), example)).toThrow('table row');
  });
});
