import { download, bytesBase64 } from './export.js';
/**
 * @typedef {{ baseURL: string; model: string; structured: boolean; hasKey: boolean }} Provider
 */

export const isDesktop = () => Boolean((/** @type {{ _wails?: unknown }} */
(/** @type {unknown} */
(window)))._wails);
/**
 * @template T
 * @param {string} name
 * @param {...unknown} args
 * @returns {Promise<T>}
 */
async function call(name, ...args) {
    const { Call } = await import('@wailsio/runtime');
    return Call.ByName(`main.Service.${name}`, ...args);
}
export const backend = {
    provider: () => isDesktop() ? /** @type {Promise<Provider>} */
    (call('GetProvider')) : Promise.resolve({ baseURL: 'https://api.openai.com/v1', model: '', structured: false, hasKey: false }),
    saveProvider: /**
     * @param {Provider} p
     * @param {string} key
     */
    (p, key) => /** @type {Promise<void>} */
    (call('SaveProvider', p, key)),
    generate: /**
     * @param {string} topic
     * @param {string} instructions
     */
    (topic, instructions) => /** @type {Promise<string>} */
    (call('Generate', topic, instructions)),
    cancel: () => /** @type {Promise<void>} */
    (call('CancelGeneration')),
    open: () => /** @type {Promise<{ content: string; name: string }>} */
    (call('OpenProject')),
    detach: () => isDesktop() ? /** @type {Promise<void>} */
    (call('DetachProject')) : Promise.resolve(),
    save: /**
     * @param {string} raw
     * @param {boolean} saveAs
     */
    async (raw, saveAs) => {
        if (isDesktop())
            return /** @type {Promise<string>} */
            (call('SaveProject', raw, saveAs));
        download(new TextEncoder().encode(raw), 'Notes.soonotes.json', 'application/json');
        return 'Notes.soonotes.json';
    },
    recovery: () => isDesktop() ? /** @type {Promise<string>} */
    (call('ReadRecovery')) : Promise.resolve(localStorage.getItem('soonotes-recovery') || ''),
    saveRecovery: /**
     * @param {string} raw
     */
    (raw) => isDesktop() ? /** @type {Promise<void>} */
    (call('SaveRecovery', raw)) : Promise.resolve(localStorage.setItem('soonotes-recovery', raw)),
    clearRecovery: () => isDesktop() ? /** @type {Promise<void>} */
    (call('ClearRecovery')) : Promise.resolve(localStorage.removeItem('soonotes-recovery')),
    beginExport: /**
     * @param {string} kind
     * @param {string} title
     */
    (kind, title) => isDesktop() ? /** @type {Promise<string>} */
    (call('BeginExport', kind, title)) : Promise.resolve('browser'),
    writeExport: /**
     * @param {string} token
     * @param {string} name
     * @param {Uint8Array} bytes
     */
    async (token, name, bytes) => {
        if (isDesktop())
            return /** @type {Promise<void>} */
            (call('WriteExport', token, name, bytesBase64(bytes)));
        download(bytes, name, name.endsWith('.pdf') ? 'application/pdf' : 'image/png');
    },
    finishExport: /**
     * @param {string} token
     */
    (token) => isDesktop() ? /** @type {Promise<string>} */
    (call('FinishExport', token)) : Promise.resolve('Downloads'),
};
