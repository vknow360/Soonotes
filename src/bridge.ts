import { download, bytesBase64 } from './export';
export type Provider = { baseURL: string; model: string; structured: boolean; hasKey: boolean };
export const isDesktop = () => Boolean((window as unknown as { _wails?: unknown })._wails);
async function call<T>(name: string, ...args: unknown[]): Promise<T> {
  const { Call } = await import('@wailsio/runtime');
  return Call.ByName(`main.Service.${name}`, ...args);
}
export const backend = {
  provider: () => isDesktop() ? call<Provider>('GetProvider') : Promise.resolve({ baseURL: 'https://api.openai.com/v1', model: '', structured: false, hasKey: false }),
  saveProvider: (p: Provider, key: string) => call<void>('SaveProvider', p, key),
  generate: (topic: string, instructions: string) => call<string>('Generate', topic, instructions),
  cancel: () => call<void>('CancelGeneration'),
  open: () => call<{ content: string; name: string }>('OpenProject'),
  detach: () => isDesktop() ? call<void>('DetachProject') : Promise.resolve(),
  save: async (raw: string, saveAs: boolean) => {
    if (isDesktop()) return call<string>('SaveProject', raw, saveAs);
    download(new TextEncoder().encode(raw), 'Notes.soonotes.json', 'application/json'); return 'Notes.soonotes.json';
  },
  recovery: () => isDesktop() ? call<string>('ReadRecovery') : Promise.resolve(localStorage.getItem('soonotes-recovery') || ''),
  saveRecovery: (raw: string) => isDesktop() ? call<void>('SaveRecovery', raw) : Promise.resolve(localStorage.setItem('soonotes-recovery', raw)),
  clearRecovery: () => isDesktop() ? call<void>('ClearRecovery') : Promise.resolve(localStorage.removeItem('soonotes-recovery')),
  beginExport: (kind: string, title: string) => isDesktop() ? call<string>('BeginExport', kind, title) : Promise.resolve('browser'),
  writeExport: async (token: string, name: string, bytes: Uint8Array) => {
    if (isDesktop()) return call<void>('WriteExport', token, name, bytesBase64(bytes));
    download(bytes, name, name.endsWith('.pdf') ? 'application/pdf' : 'image/png');
  },
  finishExport: (token: string) => isDesktop() ? call<string>('FinishExport', token) : Promise.resolve('Downloads'),
};
