import Ajv from 'ajv';
import schema from '../contract/project.schema.json';
export { schema };
type Base = { id: string; width: 'column' | 'full' };
export type Block = Base & (
  | { type: 'paragraph' | 'heading' | 'equation'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'steps'; items: string[] }
  | { type: 'callout'; kind: 'tip' | 'mnemonic' | 'warning' | 'key'; title: string; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'diagram'; direction: 'RIGHT' | 'DOWN'; nodes: { id: string; label: string; shape: 'box' | 'ellipse' | 'diamond' }[]; edges: { id: string; source: string; target: string; label: string }[] }
  | { type: 'chart'; kind: 'bar' | 'line' | 'scatter' | 'pie'; title: string; xLabel: string; yLabel: string; points: { label: string; x: number; y: number }[] }
);
export type Style = { fontSize: number; ink: string; highlight: string; accent: string };
export type Section = { id: string; title: string; blocks: Block[] };
export type Project = { schemaVersion: 1; title: string; instructions: string; style: Style; sections: Section[] };
const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
export function parseProject(raw: string): Project {
  if (raw.length > 5_000_000) throw new Error('Project exceeds the 5 MB input limit.');
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error('Invalid JSON. Paste the JSON document without Markdown fences or commentary.'); }
  if (!validate(data)) {
    const errors = validate.errors ?? [];
    const useful = errors.filter(e => !['const', 'oneOf'].includes(e.keyword));
    throw new Error((useful.length ? useful : errors).slice(0, 6).map(e => `${e.instancePath || '/'}: ${e.message}`).join('\n'));
  }
  const p = data as Project;
  const ids = new Set<string>();
  const unique = (id: string) => { if (ids.has(id)) throw new Error(`Duplicate section/block ID: ${id}`); ids.add(id); };
  for (const s of p.sections) {
    unique(s.id);
    for (const b of s.blocks) {
      unique(b.id);
      if (b.type === 'table' && b.rows.some(r => r.length !== b.headers.length)) throw new Error(`${b.id}: every table row must match its headers.`);
      if (b.type === 'diagram') {
        const nodes = new Set(b.nodes.map(n => n.id));
        if (nodes.size !== b.nodes.length || new Set(b.edges.map(e => e.id)).size !== b.edges.length) throw new Error(`${b.id}: diagram node and edge IDs must be unique.`);
        if (b.edges.some(e => !nodes.has(e.source) || !nodes.has(e.target))) throw new Error(`${b.id}: connector refers to a missing node.`);
      }
      if (b.type === 'chart' && b.kind === 'pie' && (b.points.some(p => p.y < 0) || b.points.every(p => p.y === 0))) throw new Error(`${b.id}: pie values must be nonnegative with at least one positive value.`);
    }
  }
  return p;
}
export const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
export const externalPrompt = `Create study notes as a single JSON object matching the schema below. No Markdown fences. Use plain text, supported block types, unique IDs, and short diagram labels. Never include HTML, SVG, scripts, or coordinates. Use column width for prose and full width for wide visuals. Keep explanations concise, accurate, and exam useful. Preserve the requested language (English or Latin-script Hinglish).\n\n${JSON.stringify(schema, null, 2)}`;
export function newBlock(type: Block['type']): Block {
  const base = { id: id(), width: 'column' as const };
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
