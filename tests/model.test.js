import { describe, expect, it } from 'vitest';
import example from '../examples/network.soonotes.json';
import { parseProject } from '../src/model';
const clone = () => /** @type {any} */
(structuredClone(example));
describe('project contract', () => {
    it('round trips a complete project including instructions and styles', () => {
        expect(parseProject(JSON.stringify(example))).toEqual(example);
    });
    it('rejects versions, credentials, and executable properties', () => {
        for (const mutate of [/**
             * @param {any} p
             */
            (p) => p.schemaVersion = 2, /**
             * @param {any} p
             */
            (p) => p.apiKey = 'secret', /**
             * @param {any} p
             */
            (p) => p.sections[0].blocks[0].html = '<script/>']) {
            const p = clone();
            mutate(p);
            expect(() => parseProject(JSON.stringify(p))).toThrow();
        }
    });
    it('rejects broken graph references and duplicate IDs', () => {
        const p = clone();
        p.sections[0].blocks[3].edges[0].target = 'missing';
        expect(() => parseProject(JSON.stringify(p))).toThrow('missing node');
        const q = clone();
        q.sections[0].blocks[1].id = q.sections[0].blocks[0].id;
        expect(() => parseProject(JSON.stringify(q))).toThrow('Duplicate');
    });
    it('rejects ragged tables and invalid pie data', () => {
        const p = clone();
        p.sections[1].blocks[3].rows[0].pop();
        expect(() => parseProject(JSON.stringify(p))).toThrow('table row');
        const q = clone();
        q.sections[1].blocks[4].kind = 'pie';
        q.sections[1].blocks[4].points[0].y = -1;
        expect(() => parseProject(JSON.stringify(q))).toThrow('pie values');
    });
    it('keeps text literal and provides useful malformed-input errors', () => {
        const p = clone();
        p.sections[0].blocks[0].text = '<script>alert(1)</script>';
        expect(parseProject(JSON.stringify(p)).sections[0].blocks[0]).toHaveProperty('text', '<script>alert(1)</script>');
        expect(() => parseProject('```json')).toThrow('Invalid JSON');
    });
});
