import { download, bytesBase64 } from './export.js';
/**
 * @typedef {{ baseURL: string; model: string; structured: boolean; hasKey: boolean }} Provider
 */

export const isDesktop = () => Boolean((/** @type {{ _wails?: unknown }} */
(/** @type {unknown} */
(window)))._wails || window.location.hostname === 'wails.localhost' || window.location.protocol === 'wails:');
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
    /** @param {'organize' | 'explain' | 'example'} operation @param {string} context @param {string} instructions */
    suggest: (operation, context, instructions) => call('Suggest', operation, context, instructions),
    cancel: () => /** @type {Promise<void>} */
    (call('CancelGeneration')),
    open: () => /** @type {Promise<{ content: string; name: string }>} */
    (call('OpenProject')),
    detach: () => isDesktop() ? /** @type {Promise<void>} */
    (call('DetachProject')) : Promise.resolve(),
    save: /**
     * @param {string} raw
     * @param {boolean} saveAs
     * @returns {Promise<string>}
     */
    async (raw, saveAs) => {
        if (isDesktop())
            return call('SaveProject', raw, saveAs);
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
     * @returns {Promise<void>}
     */
    async (token, name, bytes) => {
        if (isDesktop()) {
            await call('WriteExport', token, name, bytesBase64(bytes));
            return;
        }
        download(bytes, name, name.endsWith('.pdf') ? 'application/pdf' : 'image/png');
    },
    finishExport: /**
     * @param {string} token
     */
    (token) => isDesktop() ? /** @type {Promise<string>} */
    (call('FinishExport', token)) : Promise.resolve('Downloads'),
    version: () => isDesktop() ? /** @type {Promise<string>} */
    (call('GetVersion')) : Promise.resolve('0.1.0'),
    checkForUpdate: () => isDesktop() ? /** @type {Promise<{ currentVersion: string; latestVersion: string; updateAvailable: boolean; releaseName: string; releaseNotes: string; releaseUrl: string; downloadUrl: string; assetName: string; assetSize: number; statusMessage: string }>} */
    (call('CheckForUpdate')) : Promise.reject(new Error('Open the Windows app to check for updates.')),
    installUpdate: /**
     * @param {string} downloadUrl
     * @param {string} assetName
     */
    (downloadUrl, assetName) => isDesktop() ? /** @type {Promise<void>} */
    (call('InstallUpdate', downloadUrl, assetName)) : Promise.reject(new Error('Open the Windows app to install updates.')),
    restartApp: () => isDesktop() ? /** @type {Promise<void>} */
    (call('RestartApp')) : Promise.resolve(),
};
