/**
 * @typedef {import('./render.js').RenderPage} RenderPage
 */

import kalamURL from './assets/fonts/Kalam-Regular.ttf?inline';
import patrickURL from './assets/fonts/PatrickHand-Regular.ttf?inline';
import architectsURL from './assets/fonts/ArchitectsDaughter-Regular.ttf?inline';
import indieURL from './assets/fonts/IndieFlower-Regular.ttf?inline';
/**
 * @param {Uint8Array} bytes
 */
export function bytesBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
}
/** @type {Record<string, string>} */
const FONTS = {
    Kalam: kalamURL.split(',')[1],
    'Patrick Hand': patrickURL.split(',')[1],
    'Architects Daughter': architectsURL.split(',')[1],
    'Indie Flower': indieURL.split(',')[1],
};
// Preload export code so offline exports also work in the browser preview.
const pdfModules = Promise.all([import('jspdf'), import('svg2pdf.js')]);
async function createPDF() {
    const [{ jsPDF }] = await pdfModules;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
    for (const [family, data] of Object.entries(FONTS)) {
        doc.addFileToVFS(`${family}.ttf`, data);
        doc.addFont(`${family}.ttf`, family, 'normal');
    }
    doc.setFont('Kalam');
    return doc;
}
/**
 * @param {string} markup
 * @param {number} width
 * @param {number} height
 * @returns {Promise<Uint8Array>}
 */
async function rasterSVG(markup, width, height, family = 'Kalam') {
    const svg = markup.replace(/(<svg[^>]*>)/, `$1<defs><style>@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${FONTS[family] ?? FONTS.Kalam}) format('truetype');}</style></defs>`);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        const blob = await /** @type {Promise<Blob>} */
        (new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG encoding failed.')), 'image/png')));
        canvas.width = 0;
        canvas.height = 0;
        return new Uint8Array(await blob.arrayBuffer());
    }
    finally {
        URL.revokeObjectURL(url);
    }
}
/**
 * @param {RenderPage} page
 */
export function pagePNG(page) { return rasterSVG(page.svg, 3508, 2480, page.fontFamily); }
/**
 * @param {SVGSVGElement} root
 * @returns {Promise<number>}
 */
async function prepareVisuals(root, family = 'Kalam') {
    let rasterized = 0;
    for (const group of [.../** @type {SVGGElement} */
        (root.querySelectorAll('[data-visual]'))]) {
        const box = group.getBBox();
        const width = box.width + 4, height = box.height + 4, x = box.x - 2, y = box.y - 2;
        const clone = /** @type {SVGGElement} */
        (group.cloneNode(true));
        clone.removeAttribute('transform');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        svg.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
        svg.setAttribute('width', String(width));
        svg.setAttribute('height', String(height));
        svg.append(clone);
        root.parentElement.append(svg);
        try {
            const scratch = await createPDF();
            await scratch.svg(svg, { width: width * .75, height: height * .75 });
        }
        catch {
            const png = await rasterSVG(new XMLSerializer().serializeToString(svg), Math.ceil(width * 300 / 96), Math.ceil(height * 300 / 96), family);
            const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
            image.setAttribute('x', String(x));
            image.setAttribute('y', String(y));
            image.setAttribute('width', String(width));
            image.setAttribute('height', String(height));
            image.setAttribute('href', `data:image/png;base64,${bytesBase64(png)}`);
            group.replaceChildren(image);
            rasterized++;
        }
        finally {
            svg.remove();
        }
    }
    return rasterized;
}
/**
 * @param {RenderPage[]} pages
 * @param {boolean} imageOnly
 * @param {(label: string) => void} progress
 * @returns {Promise<{ bytes: Uint8Array; rasterized: number }>}
 */
export async function exportPDF(pages, imageOnly, progress) {
    const doc = await createPDF();
    let rasterized = 0;
    for (let i = 0; i < pages.length; i++) {
        progress(`Exporting PDF · page ${i + 1} of ${pages.length}`);
        if (i)
            doc.addPage('a4', 'landscape');
        if (imageOnly)
            doc.addImage(await pagePNG(pages[i]), 'PNG', 0, 0, 841.89, 595.28);
        else {
            const host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:-20000px;top:0;pointer-events:none';
            host.innerHTML = pages[i].svg;
            document.body.append(host);
            try {
                const root = host.querySelector('svg');
                rasterized += await prepareVisuals(root, pages[i].fontFamily);
                await doc.svg(root, { x: 0, y: 0, width: 841.89, height: 595.28 });
            }
            catch {
                throw new Error('Vector PDF conversion failed. Your notes are unchanged. Choose “Image PDF” for a faithful fallback.');
            }
            finally {
                host.remove();
            }
        }
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    return { bytes: new Uint8Array(doc.output('arraybuffer')), rasterized };
}
/**
 * @param {Uint8Array} bytes
 * @param {string} name
 * @param {string} mime
 */
export function download(bytes, name, mime) {
    const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}
