import { decoratedProject } from './study.js';
/**
 * @typedef {import("elkjs/lib/elk-api").ElkNode} ElkNode
 */

import ELK from "elkjs/lib/elk-api";
import ELKWorker from "elkjs/lib/elk-worker.min.js?worker";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
/**
 * @typedef {import("./model.js").Block} Block
 */

/**
 * @typedef {import("./model.js").Project} Project
 */

/**
 * @typedef {import("./model.js").Style} Style
 */

/**
 * @typedef {{ svg: string; fontFamily?: string; blockIds: string[] }} RenderPage
 */

/**
 * @typedef {{
  pages: RenderPage[];
  issues: { blockId: string; message: string }[];
  duration: number;
}} RenderResult
 */

export const PAGE_W = 1122.52, PAGE_H = 793.7, MARGIN = 44, GAP = 32;
const INNER = PAGE_W - MARGIN * 2, COL = (INNER - GAP) / 2, BOTTOM = PAGE_H - 42;
const elk = new ELK({ workerFactory: () => new ELKWorker() });
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const math = mathjax.document("", {
    InputJax: new TeX({ packages: ["base", "ams"], maxBuffer: 20000 }),
    OutputJax: new SVG({ fontCache: "none" }),
});
const GLYPH_REPLACEMENTS = /** @type {const} */ ([
    [/[\u2010-\u2014\u2212]/g, "-"],
    [/[\u2018\u2019]/g, "'"],
    [/[\u201c\u201d]/g, '"'],
    [/\u2026/g, "..."],
    [/\u2192/g, "->"],
    [/\u2190/g, "<-"],
    [/\u2194/g, "<->"],
    [/\u2264/g, "<="],
    [/\u2265/g, ">="],
    [/\u2260/g, "!="],
]);
/**
 * Normalize Unicode punctuation/arrows missing from bundled handwriting fonts.
 * @param {string} s
 */
function cleanText(s) {
    let out = s;
    for (const [pattern, replacement] of GLYPH_REPLACEMENTS)
        out = out.replace(pattern, replacement);
    return out;
}
export const esc = /**
 * @param {string} s
 */
(s) => s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
})[c]);
// Each font owns immutable settings and caches, so overlapping layouts cannot mix fonts.
/**
 * @param {string} activeFontFamily
 */
function createRenderer(activeFontFamily) {
    const textSVG = /**
     * @param {string} text
     * @param {number} x
     * @param {number} y
     * @param {number} size
     * @param {string} color
     */
    (text, x, y, size, color, anchor = "start") => `<text x="${x}" y="${y}" font-family="${esc(activeFontFamily)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" xml:space="preserve">${esc(cleanText(text))}</text>`;
    /** @type {CanvasRenderingContext2D} */
    let context;
    const widthCache = /** @type {Map<string, number>} */
    (new Map());
    /**
     * @param {string} text
     * @param {number} size
     */
    function measure(text, size) {
        const normalized = cleanText(text);
        const key = `${activeFontFamily}:${size}:${normalized}`;
        if (widthCache.has(key))
            return widthCache.get(key);
        context ??= document.createElement("canvas").getContext("2d");
        context.font = `${size}px "${activeFontFamily}"`;
        const w = context.measureText(normalized).width;
        if (widthCache.size > 12000)
            widthCache.clear();
        widthCache.set(key, w);
        return w;
    }
    /**
     * @param {string} text
     * @param {number} width
     * @param {number} size
     * @returns {string[]}
     */
    function wrap(text, width, size) {
        /** @type {string[]} */
        const lines = [];
        for (const paragraph of cleanText(text).split("\n")) {
            let line = "";
            for (const word of paragraph.split(/\s+/).filter(Boolean)) {
                if (line && measure(line + " " + word, size) > width) {
                    lines.push(line);
                    line = "";
                }
                if (measure(word, size) > width) {
                    for (const char of word) {
                        if (line && measure(line + char, size) > width) {
                            lines.push(line);
                            line = "";
                        }
                        line += char;
                    }
                }
                else
                    line += (line ? " " : "") + word;
            }
            lines.push(line);
        }
        return lines;
    }
    /**
     * @typedef {{
        height: number;
        svg: string;
        visual?: boolean;
        keepNext?: boolean;
        header?: { height: number; svg: string };
      }} Fragment
     */
    ;
    /**
     * @typedef {{ fragments: Fragment[] }} RenderedBlock
     */
    ;
    const blockCache = /** @type {Map<string, RenderedBlock>} */
    (new Map());
    const palette = ["#436ba5", "#d894b5", "#dfba57", "#82aca0", "#9488b9"];
    /**
     * @param {string} text
     * @param {number} w
     * @param {Style} style
     * @returns {Fragment[]}
     */
    function lines(text, w, style, x = 0, size = style.fontSize) {
        return wrap(text, w - x, size).map((t) => ({
            height: size * 1.55,
            svg: textSVG(t, x, size * 1.12, size, style.ink),
        }));
    }
    /**
     * @param {string[]} cells
     * @param {number} w
     * @param {Style} s
     * @param {boolean} header
     * @returns {Fragment}
     */
    function tableRow(cells, w, s, header) {
        const cw = w / cells.length, pad = 10;
        const wrapped = cells.map((c) => wrap(c, cw - pad * 2, s.fontSize));
        const height = Math.max(...wrapped.map((c) => c.length)) * s.fontSize * 1.5 + 16;
        let svg = `<rect x="0" y="0" width="${w}" height="${height}" fill="${header ? "#eaf0f8" : "#ffffff"}" stroke="${s.ink}" stroke-width="0.8"/>`;
        wrapped.forEach((cell, i) => {
            if (i)
                svg += `<path d="M${i * cw} 0V${height}" stroke="${s.ink}" stroke-width="0.8"/>`;
            cell.forEach((t, j) => {
                svg += textSVG(t, i * cw + pad, 9 + s.fontSize + j * s.fontSize * 1.5, s.fontSize, s.ink);
            });
        });
        return { height, svg };
    }
    /**
     * @param {Extract<Block, { type: "diagram" }>} b
     * @param {number} w
     * @param {Style} s
     * @returns {Promise<Fragment>}
     */
    async function diagram(b, w, s) {
        const sizes = new Map(b.nodes.map((n) => {
            const label = wrap(n.label, 155, s.fontSize);
            const textW = Math.max(0, ...label.map((line) => measure(line, s.fontSize)));
            const width = Math.max(105, Math.min(185, Math.ceil(textW + (n.shape === "diamond" ? 44 : 28))));
            return [
                n.id,
                {
                    label,
                    width,
                    height: Math.max(70, label.length * s.fontSize * 1.5 + 30) +
                        (n.shape === "diamond" ? 30 : 0),
                },
            ];
        }));
        /** @type {ElkNode} */
        const graph = await elk.layout({
            id: b.id,
            layoutOptions: {
                "elk.algorithm": "layered",
                "elk.direction": b.direction,
                "elk.spacing.nodeNode": "35",
                "elk.layered.spacing.nodeNodeBetweenLayers": "55",
                "elk.padding": "[top=20,left=15,bottom=20,right=15]",
            },
            children: b.nodes.map((n) => ({
                id: n.id,
                width: sizes.get(n.id).width,
                height: sizes.get(n.id).height,
            })),
            edges: b.edges.map((e) => ({
                id: e.id,
                sources: [e.source],
                targets: [e.target],
                labels: e.label
                    ? [
                        {
                            text: e.label,
                            width: measure(e.label, s.fontSize - 2) + 12,
                            height: s.fontSize + 8,
                        },
                    ]
                    : [],
            })),
        });
        const scale = Math.min(1, w / (graph.width || w));
        if (scale < 0.72)
            throw new Error("Diagram is too wide to read. Use full width, change direction, or split it into smaller diagrams.");
        let svg = "";
        graph.edges?.forEach((e) => {
            e.sections?.forEach((section) => {
                const points = [
                    section.startPoint,
                    ...(section.bendPoints || []),
                    section.endPoint,
                ];
                svg += `<path d="${points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ")}" fill="none" stroke="${s.ink}" stroke-width="1.8"/>`;
                const end = points.at(-1), prev = points.at(-2);
                const angle = Math.atan2(end.y - prev.y, end.x - prev.x);
                const ax = end.x - 9 * Math.cos(angle - 0.5), ay = end.y - 9 * Math.sin(angle - 0.5);
                const bx = end.x - 9 * Math.cos(angle + 0.5), by = end.y - 9 * Math.sin(angle + 0.5);
                svg += `<path d="M${ax} ${ay} L${end.x} ${end.y} L${bx} ${by}" fill="none" stroke="${s.ink}" stroke-width="1.8"/>`;
            });
            e.labels?.forEach((label) => {
                svg += textSVG(label.text || "", (label.x || 0) + 6, (label.y || 0) + s.fontSize, s.fontSize - 2, s.ink);
            });
        });
        graph.children?.forEach((n) => {
            const original = b.nodes.find((v) => v.id === n.id);
            const size = sizes.get(n.id);
            const x = n.x || 0, y = n.y || 0, nw = n.width, nh = n.height;
            const attrs = `fill="#edf3fb" stroke="${s.ink}" stroke-width="1.6"`;
            if (original.shape === "ellipse")
                svg += `<ellipse cx="${x + nw / 2}" cy="${y + nh / 2}" rx="${nw / 2}" ry="${nh / 2}" ${attrs}/>`;
            else if (original.shape === "diamond")
                svg += `<path d="M${x + nw / 2} ${y}L${x + nw} ${y + nh / 2}L${x + nw / 2} ${y + nh}L${x} ${y + nh / 2}Z" ${attrs}/>`;
            else
                svg += `<rect x="${x}" y="${y}" width="${nw}" height="${nh}" rx="9" ${attrs}/>`;
            size.label.forEach((t, i) => {
                svg += textSVG(t, x + nw / 2, y +
                    nh / 2 -
                    (size.label.length - 1) * s.fontSize * 0.75 +
                    i * s.fontSize * 1.5 +
                    s.fontSize * 0.35, s.fontSize, s.ink, "middle");
            });
        });
        return {
            height: (graph.height || 100) * scale + 14,
            svg: `<g transform="scale(${scale})">${svg}</g>`,
        };
    }
    /**
     * @param {Extract<Block, { type: "chart" }>} b
     * @param {number} w
     * @param {Style} s
     * @returns {Fragment}
     */
    function chart(b, w, s) {
        const f = Math.max(13, s.fontSize - 2), titleLines = wrap(b.title, w, s.fontSize + 1);
        const top = titleLines.length * (s.fontSize + 7) + 18;
        let svg = titleLines
            .map((t, i) => textSVG(t, 0, s.fontSize + i * (s.fontSize + 7), s.fontSize + 1, s.ink))
            .join("");
        if (b.kind === "pie") {
            const r = Math.min(w * 0.22, 110), cx = r + 10, cy = top + r;
            let angle = -Math.PI / 2;
            const total = b.points.reduce((sum, p) => sum + p.y, 0);
            let legendY = top;
            b.points.forEach((p, i) => {
                const next = angle + (p.y / total) * Math.PI * 2;
                if (p.y === total)
                    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${palette[i % 5]}"/>`;
                else if (p.y > 0)
                    svg += `<path d="M${cx} ${cy}L${cx + r * Math.cos(angle)} ${cy + r * Math.sin(angle)} A${r} ${r} 0 ${next - angle > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(next)} ${cy + r * Math.sin(next)}Z" fill="${palette[i % 5]}"/>`;
                angle = next;
                const lx = r * 2 + 30;
                const labels = wrap(`${p.label}: ${p.y}`, w - lx - 22, f);
                svg += `<rect x="${lx}" y="${legendY + 5}" width="10" height="10" fill="${palette[i % 5]}"/>`;
                labels.forEach((t, j) => {
                    svg += textSVG(t, lx + 18, legendY + f + j * (f + 6), f, s.ink);
                });
                legendY += labels.length * (f + 6) + 5;
            });
            return { height: Math.max(top + r * 2, legendY) + 20, svg };
        }
        const left = 60, right = w - 24, bottom = top + 190;
        const minY = Math.min(0, ...b.points.map((p) => p.y)), maxY = Math.max(0, ...b.points.map((p) => p.y));
        const spanY = maxY - minY || 1;
        const py = /**
         * @param {number} y
         */
        (y) => bottom - ((y - minY) / spanY) * 190;
        const minX = Math.min(...b.points.map((p) => p.x)), maxX = Math.max(...b.points.map((p) => p.x));
        const px = /**
         * @param {number} x
         */
        (x) => left + ((x - minX) / (maxX - minX || 1)) * (right - left);
        for (let i = 0; i <= 4; i++) {
            const v = minY + (spanY * i) / 4, y = py(v);
            svg +=
                `<path d="M${left} ${y}H${right}" stroke="#dde4ed"/>` +
                    textSVG(Number(v.toPrecision(3)).toString(), left - 8, y + 5, f - 1, s.ink, "end");
        }
        svg += `<path d="M${left} ${top}V${bottom}H${right} M${left} ${py(0)}H${right}" fill="none" stroke="${s.ink}"/>`;
        if (b.kind === "bar") {
            const step = (right - left) / b.points.length;
            if (step < 18)
                throw new Error("Too many bars for readable labels. Use full width or fewer data points.");
            b.points.forEach((p, i) => {
                const x = left + step * i;
                svg += `<rect x="${x + step * 0.2}" y="${Math.min(py(p.y), py(0))}" width="${step * 0.6}" height="${Math.max(0.5, Math.abs(py(p.y) - py(0)))}" rx="2" fill="${palette[i % 5]}"/>`;
                wrap(p.label, step - 4, f)
                    .slice(0, 3)
                    .forEach((t, j) => {
                    svg += textSVG(t, x + step / 2, bottom + 22 + j * (f + 3), f, s.ink, "middle");
                });
                if (wrap(p.label, step - 4, f).length > 3)
                    throw new Error("Chart labels are too long. Shorten labels or use full width.");
            });
        }
        else {
            const points = b.kind === "line" ? [...b.points].sort((a, b) => a.x - b.x) : b.points;
            if (b.kind === "line")
                svg += `<path d="${points.map((p, i) => `${i ? "L" : "M"}${px(p.x)} ${py(p.y)}`).join(" ")}" stroke="${s.accent}" stroke-width="2" fill="none"/>`;
            points.forEach((p) => {
                svg += `<circle cx="${px(p.x)}" cy="${py(p.y)}" r="4" fill="${s.accent}"><title>${esc(p.label)}</title></circle>`;
            });
            for (let i = 0; i <= 4; i++) {
                const v = minX + ((maxX - minX || 1) * i) / 4;
                svg += textSVG(Number(v.toPrecision(3)).toString(), left + ((right - left) * i) / 4, bottom + 24, f, s.ink, "middle");
            }
        }
        svg += textSVG(b.yLabel, left, top - 8, f, s.ink);
        svg += textSVG(b.xLabel, (left + right) / 2, bottom + 88, f, s.ink, "middle");
        return { height: bottom + 105, svg };
    }
    /**
     * @param {Block} b
     * @param {number} w
     * @param {Style} s
     * @returns {Promise<RenderedBlock>}
     */
    async function compileBlock(b, w, s) {
        const key = JSON.stringify([b, w, s, activeFontFamily]);
        if (blockCache.has(key))
            return blockCache.get(key);
        /** @type {Fragment[]} */
        let fragments = [];
        switch (b.type) {
            case "paragraph":
                fragments = lines(b.text, w, s);
                break;
            case "heading":
                fragments = lines(b.text, w, s, 0, s.fontSize + 4).map((f) => ({
                    ...f,
                    keepNext: true,
                }));
                break;
            case "list":
            case "steps":
                b.items.forEach((item, index) => {
                    const fs = lines(item, w, s, 28);
                    fs[0].svg +=
                        b.type === "steps" || b.ordered
                            ? textSVG(`${index + 1}.`, 0, s.fontSize * 1.12, s.fontSize, s.accent)
                            : `<circle cx="7" cy="${s.fontSize * 0.8}" r="3.5" fill="${s.accent}"/>`;
                    fs.at(-1).height += 4;
                    fragments.push(...fs);
                });
                break;
            case "callout": {
                const head = lines(b.title, w - 24, s, 0, s.fontSize + 1);
                fragments = [
                    ...head.map((f) => ({ ...f, keepNext: true })),
                    ...lines(b.text, w - 24, s),
                ];
                const keepShort = fragments.length <= 6;
                fragments = fragments.map((f, i) => ({
                    ...f,
                    keepNext: f.keepNext || (keepShort && i < fragments.length - 1),
                    svg: `<rect width="${w}" height="${f.height + 1}" fill="${b.kind === "warning" ? "#fff0ee" : "#fff8e7"}"/><path d="M0 0V${f.height + 1}" stroke="${s.accent}" stroke-width="3"/><g transform="translate(12 0)">${f.svg}</g>`,
                }));
                break;
            }
            case "table": {
                const header = tableRow(b.headers, w, s, true);
                fragments = [
                    { ...header, keepNext: true },
                    ...b.rows.map((row) => ({ ...tableRow(row, w, s, false), header })),
                ];
                break;
            }
            case "diagram":
                fragments = [await diagram(b, w, s)];
                break;
            case "chart":
                fragments = [chart(b, w, s)];
                break;
            case "equation": {
                const result = math.convert(b.text, { display: true });
                let svg = adaptor.innerHTML(result);
                if (svg.includes("data-mjx-error"))
                    throw new Error("Equation could not be typeset. Check the TeX expression.");
                const view = svg.match(/viewBox="([^"]+)"/);
                if (!view)
                    throw new Error("Equation has no renderable output.");
                const [, , vw, vh] = view[1].split(/\s+/).map(Number);
                const desiredH = Math.max(30, (vh / 1000) * s.fontSize * 1.3), desiredW = (vw / vh) * desiredH;
                if (desiredW > w * 1.4)
                    throw new Error("Equation is too wide. Use full width or split it.");
                const scale = Math.min(1, w / desiredW);
                svg = svg
                    .replace(/width="[^"]*"/, `width="${desiredW * scale}"`)
                    .replace(/height="[^"]*"/, `height="${desiredH * scale}"`)
                    .replace(/style="[^"]*"/g, "")
                    .replaceAll("currentColor", s.ink);
                fragments = [
                    {
                        height: desiredH * scale + 20,
                        svg: `<g transform="translate(${(w - desiredW * scale) / 2} 8)">${svg}</g>`,
                    },
                ];
                break;
            }
        }
        if (fragments.length)
            fragments.at(-1).height += 12;
        if (["diagram", "chart", "equation"].includes(b.type))
            fragments = fragments.map(f => ({ ...f, visual: true }));
        const compiled = { fragments };
        if (blockCache.size > 600)
            blockCache.clear();
        blockCache.set(key, compiled);
        return compiled;
    }
    /**
     * @param {Project} p
     * @returns {Promise<RenderResult>}
     */
    async function renderProject(p) {
        const started = performance.now();
        await document.fonts.load(`${p.style.fontSize}px "${activeFontFamily}"`);
        const pages = [], issues = [];
        let content = "", blockIds = /** @type {Set<string>} */
        (new Set()), y = [MARGIN, MARGIN], col = 0, columnLimit = BOTTOM;
        const finish = () => {
            const footer = textSVG(`${pages.length + 1}`, PAGE_W - MARGIN, PAGE_H - 19, 12, "#8793a5", "end");
            pages.push({
                fontFamily: activeFontFamily,
                svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}"><rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>${content}${footer}</svg>`,
                blockIds: [...blockIds],
            });
            content = "";
            blockIds = new Set();
            y = [MARGIN, MARGIN];
            col = 0;
            columnLimit = BOTTOM;
        };
        const advance = /**
         * @param {boolean} full
         */
        (full) => {
            if (!full && col === 0)
                col = 1;
            else
                finish();
        };
        /**
         * @param {Fragment} f
         * @param {boolean} full
         * @param {string} blockId
         */
        function place(f, full, blockId, reserve = 0) {
            const w = full ? INNER : COL;
            if (full) {
                y[0] = y[1] = Math.max(...y);
                col = 0;
                columnLimit = BOTTOM;
            }
            let at = full ? y[0] : y[col];
            if (f.height + reserve + (f.header?.height || 0) > BOTTOM - MARGIN)
                throw new Error("This block is too tall to fit legibly. Split its content into smaller blocks.");
            let continued = false;
            // A column transition may still leave too little room below a full-width row.
            // Recheck each destination before placing an indivisible visual or table row.
            while (at + f.height + reserve + (continued ? f.header?.height || 0 : 0) >
                (!full && col === 0 ? columnLimit : BOTTOM)) {
                advance(full);
                at = full ? y[0] : y[col];
                continued = true;
            }
            if (continued && f.header) {
                content += `<g transform="translate(${MARGIN + (full ? 0 : col * (COL + GAP))} ${at})">${f.header.svg}</g>`;
                at += f.header.height;
            }
            const x = MARGIN + (full ? 0 : col * (COL + GAP));
            content += `<g data-block-id="${esc(blockId)}"${f.visual ? ' data-visual="true"' : ''} transform="translate(${x} ${at})"><rect width="${w}" height="${f.height}" fill="#ffffff" fill-opacity="0"/>${f.svg}</g>`;
            if (blockId)
                blockIds.add(blockId);
            if (full)
                y = [at + f.height, at + f.height];
            else
                y[col] = at + f.height;
        }
        const titleLines = wrap(p.title, INNER - 24, 30);
        titleLines.forEach((t) => place({
            height: 44,
            svg: `<rect x="-8" y="2" width="${Math.min(INNER, measure(t, 30) + 24)}" height="37" rx="5" fill="#f6d6e6"/>${textSVG(t, 0, 32, 30, p.style.ink)}`,
        }, true, ""));
        y = y.map((v) => v + 20);
        const ordered = p.sections.flatMap(section => section.blocks.map((block, index) => ({ block, section, first: index === 0 })));
        let blockIndex = 0;
        for (const section of p.sections) {
            for (let bi = 0; bi < section.blocks.length; bi++) {
                const b = section.blocks[bi], full = b.width === "full", w = full ? INNER : COL;
                // Balance short runs before a full-width visual at block boundaries, preserving reading order.
                if (!full && (blockIndex === 0 || ordered[blockIndex - 1].block.width === "full")) {
                    const run = /** @type {{ height: number; keepNext: boolean }[]} */
                    ([]);
                    try {
                        for (let j = blockIndex; j < ordered.length && ordered[j].block.width === "column"; j++) {
                            const item = ordered[j];
                            const compiled = await compileBlock(item.block, COL, p.style);
                            const heading = item.first ? wrap(item.section.title, COL - 18, p.style.fontSize + 4).length * (p.style.fontSize + 13) + 10 : 0;
                            run.push({ height: heading + compiled.fragments.reduce((h, f) => h + f.height, 0), keepNext: item.block.type === "heading" });
                        }
                        const total = run.reduce((h, item) => h + item.height, 0), available = BOTTOM - y[0];
                        if (total <= available * 2 && run.length > 1) {
                            let left = 0, best = Infinity, split = available;
                            for (let j = 0; j < run.length - 1; j++) {
                                left += run[j].height;
                                const right = total - left;
                                if (!run[j].keepNext && left <= available && right <= available && Math.max(left, right) < best) {
                                    best = Math.max(left, right);
                                    split = left;
                                }
                            }
                            if (best !== Infinity)
                                columnLimit = y[0] + split + 0.01;
                        }
                    }
                    catch { /* The regular block pass reports actionable renderer errors. */ }
                }
                blockIndex++;
                try {
                    const { fragments } = await compileBlock(b, w, p.style);
                    const nextBlockHeight = async () => {
                        const next = section.blocks[bi + 1];
                        if (!next || next.width !== b.width)
                            return 0;
                        return (await compileBlock(next, w, p.style)).fragments[0]?.height || 0;
                    };
                    if (bi === 0) {
                        const headingLines = wrap(section.title, w - 18, p.style.fontSize + 4);
                        const hh = headingLines.length * (p.style.fontSize + 13) + 10;
                        const hs = headingLines
                            .map((t, i) => `<rect x="-3" y="${i * (p.style.fontSize + 13)}" width="${Math.min(w, measure(t, p.style.fontSize + 4) + 14)}" height="${p.style.fontSize + 11}" rx="4" fill="${p.style.highlight}"/>${textSVG(t, 4, (i + 1) * (p.style.fontSize + 13) - 7, p.style.fontSize + 4, p.style.ink)}`)
                            .join("");
                        const first = fragments[0];
                        let reserve = first?.height || 0;
                        if (first?.keepNext)
                            reserve += fragments[1]?.height ?? await nextBlockHeight();
                        place({ height: hh, svg: hs }, full, b.id, reserve);
                    }
                    for (let i = 0; i < fragments.length; i++) {
                        let reserve = fragments[i].keepNext
                            ? fragments[i + 1]?.height ?? await nextBlockHeight()
                            : 0;
                        place(fragments[i], full, b.id, reserve);
                    }
                }
                catch (error) {
                    issues.push({ blockId: b.id, message: (/** @type {Error} */
                        (error)).message });
                    const msg = lines(`Needs editing: ${b.id}. ${(/** @type {Error} */
                    (error)).message}`, w - 20, { ...p.style, ink: "#b34343" });
                    for (const f of msg)
                        place(f, full, b.id);
                }
            }
        }
        finish();
        return { pages, issues, duration: performance.now() - started };
    }
    return renderProject;
}
const renderers = /** @type {Map<string, ReturnType<typeof createRenderer>>} */
(new Map());
/**
 * @param {Project} project
 * @returns {Promise<RenderResult>}
 */
export function renderProject(project, includeAnnotations = false) {
    const family = project.style.fontFamily ?? "Kalam";
    if (!renderers.has(family))
        renderers.set(family, createRenderer(family));
    return renderers.get(family)(decoratedProject(project, includeAnnotations));
}
