import { mkdirSync, writeFileSync } from 'node:fs';
const str = { type: 'string', maxLength: 50000 };
const text = { ...str, minLength: 1 };
const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const array = (items, minItems = 0, maxItems = 1000) => ({ type: 'array', items, minItems, maxItems });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const base = { id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,80}$' }, width: { enum: ['column', 'full'] } };
const annotation = obj({ id: base.id, kind: { enum: ['note', 'doubt'] }, text,
  status: { enum: ['open', 'resolved'] } });
const reference = obj({ sourceId: base.id, pages: array({ type: 'integer', minimum: 1 }, 1, 50) });
const block = (type, props) => obj({ ...base, type: { const: type }, ...props,
  aiGenerated: { type: 'boolean' }, sourceRefs: array(reference, 0, 50), annotations: array(annotation, 0, 200)
}, [...Object.keys(base), 'type', ...Object.keys(props)]);
const blocks = [
  block('paragraph', { text: str }),
  ...['heading', 'equation'].map(type => block(type, { text })),
  block('list', { ordered: { type: 'boolean' }, items: array(text, 1) }),
  block('steps', { items: array(text, 1) }),
  block('callout', { kind: { enum: ['tip', 'mnemonic', 'warning', 'key'] }, title: text, text }),
  block('table', { headers: array(text, 1, 12), rows: array(array(str, 1, 12), 1) }),
  block('diagram', {
    direction: { enum: ['RIGHT', 'DOWN'] },
    nodes: array(obj({ id: base.id, label: text, shape: { enum: ['box', 'ellipse', 'diamond'] } }), 1, 80),
    edges: array(obj({ id: base.id, source: base.id, target: base.id, label: str }), 0, 160)
  }),
  block('chart', { kind: { enum: ['bar', 'line', 'scatter', 'pie'] }, title: text, xLabel: str, yLabel: str,
    points: array(obj({ label: text, x: { type: 'number' }, y: { type: 'number' } }), 1, 200) })
];
const schema = { $schema: 'http://json-schema.org/draft-07/schema#', $id: 'https://soonotes.local/project.schema.json',
  ...obj({ schemaVersion: { const: 1 }, title: { ...text, maxLength: 300 }, instructions: str,
    style: obj({ fontSize: { type: 'number', minimum: 13, maximum: 23 }, ink: color, highlight: color, accent: color, fontFamily: { enum: ['Kalam', 'Patrick Hand', 'Architects Daughter', 'Indie Flower'] } }, ['fontSize', 'ink', 'highlight', 'accent']),
    sources: array(obj({ id: base.id, filename: { ...text, maxLength: 300 }, pages: array(obj({ number: { type: 'integer', minimum: 1 }, text: str }), 1, 50) }), 0, 100),
    sections: array(obj({ id: base.id, title: text, blocks: array({ oneOf: blocks }, 1, 500) }), 1, 100)
  }, ['schemaVersion', 'title', 'instructions', 'style', 'sections']) };
mkdirSync('contract', { recursive: true });
writeFileSync('contract/project.schema.json', JSON.stringify(schema, null, 2) + '\n');
