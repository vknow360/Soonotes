import Ajv from 'ajv';
import schema from '../contract/project.schema.json';
export { schema };
/**
 * @typedef {{id: string; kind: 'note' | 'doubt'; text: string; status: 'open' | 'resolved'}} Annotation
 * @typedef {{sourceId: string; pages: number[]}} SourceRef
 * @typedef {{id: string; filename: string; pages: {number: number; text: string}[]}} Source
 * @typedef {{ id: string; width: 'column' | 'full'; aiGenerated?: boolean; sourceRefs?: SourceRef[]; annotations?: Annotation[] }} Base
 */

/**
 * @typedef {Base & (
  | { type: 'paragraph' | 'heading' | 'equation'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'steps'; items: string[] }
  | { type: 'callout'; kind: 'tip' | 'mnemonic' | 'warning' | 'key'; title: string; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'diagram'; direction: 'RIGHT' | 'DOWN'; nodes: { id: string; label: string; shape: 'box' | 'ellipse' | 'diamond' }[]; edges: { id: string; source: string; target: string; label: string }[] }
  | { type: 'chart'; kind: 'bar' | 'line' | 'scatter' | 'pie'; title: string; xLabel: string; yLabel: string; points: { label: string; x: number; y: number }[] }
)} Block
 */

/**
 * @typedef {{ fontFamily?: string; fontSize: number; ink: string; highlight: string; accent: string }} Style
 */

/**
 * @typedef {{ id: string; title: string; blocks: Block[] }} Section
 */

/**
 * @typedef {{ schemaVersion: 1; title: string; instructions: string; style: Style; sources?: Source[]; sections: Section[] }} Project
 */

const validate = new Ajv({ allErrors: true, strict: false, strictNumbers: true }).compile(schema);
/**
 * @param {string} raw
 * @returns {Project}
 */
export function parseProject(raw) {
    if (new TextEncoder().encode(raw).length > 5_000_000)
        throw new Error('Project exceeds the 5 MB input limit.');
    /** @type {unknown} */
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        throw new Error('Invalid JSON. Paste the JSON document without Markdown fences or commentary.');
    }
    if (!validate(data)) {
        const errors = validate.errors ?? [];
        const useful = errors.filter(e => !['const', 'oneOf'].includes(e.keyword));
        throw new Error((useful.length ? useful : errors).slice(0, 6).map(e => `${e.instancePath || '/'}: ${e.message}`).join('\n'));
    }
    const p = /** @type {Project} */
    (data);
    const ids = /** @type {Set<string>} */
    (new Set());
    const unique = /**
     * @param {string} id
     */
    (id) => { if (ids.has(id))
        throw new Error(`Duplicate section/block ID: ${id}`); ids.add(id); };
    const sources = new Map();
    for (const source of p.sources ?? []) {
        unique(source.id);
        if (new Set(source.pages.map(page => page.number)).size !== source.pages.length) throw new Error('Duplicate source page');
        sources.set(source.id, new Set(source.pages.map(page => page.number)));
    }
    for (const s of p.sections) {
        unique(s.id);
        for (const b of s.blocks) {
            unique(b.id);
            for (const note of b.annotations ?? []) unique(note.id);
            for (const ref of b.sourceRefs ?? []) {
                if (!sources.has(ref.sourceId) || ref.pages.some(page => !sources.get(ref.sourceId).has(page))) throw new Error('Missing source page');
            }
            validateBlockSemantics(b);
        }
    }
    return p;
}
export const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
function compactPromptSchema(rawSchema) {
  const copy = JSON.parse(JSON.stringify(rawSchema));
  const oneOf = copy?.properties?.sections?.items?.properties?.blocks?.items?.oneOf;
  if (Array.isArray(oneOf)) {
    for (const variant of oneOf) {
      if (variant?.properties) {
        delete variant.properties.annotations;
        delete variant.properties.sourceRefs;
        delete variant.properties.aiGenerated;
      }
    }
  }
  return copy;
}
export const externalPrompt = `Create deep, self-contained study notes as a single JSON object matching the schema below for a student learning the material for the first time—NOT a brief revision sheet or outline. When the topic is a syllabus unit or lists multiple subtopics, give EVERY subtopic thorough, dedicated coverage across one or more full sections. For each major section, teach from first principles (what it is, why it matters, how it works step by step in full paragraphs) AND include at least one concrete worked example (with illustrative numbers or step-by-step scenario), named methods/algorithms, key equations (defining every variable), comparison tables, and common pitfalls. No Markdown fences, and NO Markdown formatting (**, *, \`) inside any text, title, or list item—use plain text only. Use LaTeX/TeX ONLY inside equation blocks (wrap multi-word labels in \\text{...} and use subscripts like R_{\\text{emp}} instead of \\_); NEVER put TeX commands like \\frac, \\sum, or \\hat{y} inside paragraph, list, steps, callout, or table text—write plain readable text there or use a separate equation block. Use plain ASCII punctuation (-, ->, <=, >=), supported block types, unique IDs, and short diagram node labels (1-4 words). Only use diagrams for true sequential flows, pipelines, or branching hierarchies—never connect parallel categories with arrows. For callout blocks, kind must be one of: tip, mnemonic, warning, key. Never include HTML, SVG, scripts, or coordinates. Use column width for prose, lists, steps, callouts, equations, charts, and compact 2-column tables; reserve full width for wide tables (3+ columns) and diagrams. Avoid redundant heading blocks when the section title already describes it. Keep diagrams to at most 7 nodes (RIGHT for 3-5 step flows, DOWN for longer branching flows). Keep explanations clear, accurate, and exam useful. Preserve the requested language (English or Latin-script Hinglish).\n\n${JSON.stringify(compactPromptSchema(schema))}`;
/**
 * @param {Block['type']} type
 * @returns {Block}
 */
export function newBlock(type) {
    const base = { id: id(), width: /** @type {const} */
        ('column') };
    switch (type) {
        case 'list': return { ...base, type, ordered: false, items: ['First point'] };
        case 'steps': return { ...base, type, items: ['First step'] };
        case 'callout': return { ...base, type, kind: 'tip', title: 'Exam tip', text: 'Remember this idea.' };
        case 'table': return { ...base, type, width: 'full', headers: ['Concept', 'Meaning'], rows: [['Term', 'Explanation']] };
        case 'diagram': return { ...base, type, width: 'full', direction: 'RIGHT', nodes: [{ id: 'a', label: 'Start', shape: 'box' }, { id: 'b', label: 'Finish', shape: 'box' }], edges: [{ id: 'ab', source: 'a', target: 'b', label: '' }] };
        case 'chart': return { ...base, type, kind: 'bar', title: 'Comparison', xLabel: 'Category', yLabel: 'Value', points: [{ label: 'A', x: 1, y: 10 }, { label: 'B', x: 2, y: 20 }] };
        default: return { ...base, type, text: type === 'equation' ? 'E = mc^2' : 'Write your notes here.' };
    }
}
/**
 * @param {Block} b
 */
function validateBlockSemantics(b) {
    if (b.type === 'table' && b.rows.some(r => r.length !== b.headers.length))
        throw new Error(`${b.id}: every table row must match its headers.`);
    if (b.type === 'diagram') {
        const nodes = new Set(b.nodes.map(n => n.id));
        if (nodes.size !== b.nodes.length || new Set(b.edges.map(e => e.id)).size !== b.edges.length)
            throw new Error(`${b.id}: diagram node and edge IDs must be unique.`);
        if (b.edges.some(e => !nodes.has(e.source) || !nodes.has(e.target)))
            throw new Error(`${b.id}: connector refers to a missing node.`);
    }
    if (b.type === 'chart' && b.kind === 'pie' && (b.points.some(p => p.y < 0) || b.points.every(p => p.y === 0)))
        throw new Error(`${b.id}: pie values must be nonnegative with at least one positive value.`);
}
const blockValidators = new Map(schema.properties.sections.items.properties.blocks.items.oneOf.map(definition => [definition.properties.type.const, new Ajv({ allErrors: true, strict: false, strictNumbers: true }).compile(definition)]));
/**
 * @param {Block} block
 * @returns {string[]}
 */
export function blockErrors(block) {
    const validator = blockValidators.get(block.type);
    if (!validator(block))
        return (validator.errors ?? []).map(e => `${e.instancePath.slice(1).replaceAll('/', ' / ') || 'Block'}: ${e.message}`);
    try {
        validateBlockSemantics(block);
        return [];
    }
    catch (e) {
        return [e instanceof Error ? e.message : String(e)];
    }
}
