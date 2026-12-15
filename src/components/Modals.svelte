<script>
  import { untrack } from 'svelte';
  import { Check, Code2, Copy, LoaderCircle, Settings2, Sparkles, X } from '@lucide/svelte';
  import example from '../../examples/network.soonotes.json';
  /**
   * @typedef {import('../model.js').Project} Project
   */

  import { externalPrompt, parseProject, schema } from '../model.js';
  /**
   * @typedef {import('../bridge.js').Provider} Provider
   */

  import { backend, isDesktop } from '../bridge.js';
  /**
   * @type {{
      settingsSaving: boolean;
      modal: 'import' | 'generate' | 'settings' | null;
      project: Project;
      provider: Provider;
      apiKey: string;
      topic: string;
      instructions: string;
      jsonDraft: string;
      generating: boolean;
      error: string;
      copied: boolean;
      onClose: () => void;
      onCopy: (value: string) => void;
      onReplace: (next: Project) => Promise<void>;
      onSaveInstructions: (instructions: string) => void;
      onGenerate: () => void;
      onCancelGenerate: () => void;
      onStatus: (text: string) => void;
      onFail: (e: unknown) => void;
    }}
   */
  let { modal = $bindable(), settingsSaving = $bindable(false), project, provider = $bindable(), apiKey = $bindable(), topic = $bindable(), instructions = $bindable(), jsonDraft = $bindable(), generating, error, copied, onClose, onCopy, onReplace, onSaveInstructions, onGenerate, onCancelGenerate, onStatus, onFail, } = $props();
  /** @type {Provider} */
  let providerDraft = $state(untrack(() => ({ ...provider })));
  let appVersion = $state('0.1.0');
  let checkingUpdate = $state(false);
  let installingUpdate = $state(false);
  /** @type {{ currentVersion: string; latestVersion: string; updateAvailable: boolean; downloadUrl: string; assetName: string; statusMessage: string } | null} */
  let updateInfo = $state(null);
  $effect(() => {
      if (modal === 'settings') {
          providerDraft = untrack(() => ({ ...$state.snapshot(provider) }));
          apiKey = '';
          if (isDesktop()) {
              backend.version().then(v => { if (v) appVersion = v; }).catch(() => {});
          }
      }
  });
  let hasSavedKey = $derived(provider.hasKey && providerDraft.baseURL.trim().replace(/\/+$/, '') === provider.baseURL.trim().replace(/\/+$/, ''));
</script>

{#if modal}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="modal-backdrop"
    onclick={e => {
      if (e.target === e.currentTarget && !generating && !settingsSaving) onClose();
    }}
  >
    <div role="dialog" aria-modal="true" aria-labelledby="modal-title" class="modal {modal === 'import' ? 'wide' : ''}">
      <div class="modal-heading">
        <div class="modal-symbol">
          {#if modal === 'generate'}
            <Sparkles />
          {:else if modal === 'settings'}
            <Settings2 />
          {:else}
            <Code2 />
          {/if}
        </div>
        <button aria-label="Close dialog" disabled={generating || settingsSaving} onclick={onClose}>
          <X size={20} />
        </button>
      </div>

      <h2 id="modal-title">
        {modal === 'generate'
          ? 'What are we learning today?'
          : modal === 'import'
            ? 'Bring your own notes'
            : 'Your model. Your API key.'}
      </h2>
      <p class="modal-description">
        {modal === 'generate'
          ? 'Your AI writes the content. Soonotes gives it a place on the page.'
          : modal === 'import'
            ? 'Paste a document in the Soonotes JSON format. Rendering happens entirely on your device.'
            : 'Connect an OpenAI-compatible provider. Your key stays in Windows Credential Manager.'}
      </p>

      {#if error}
        <div class="error-banner" role="alert">{error}</div>
      {/if}

      {#if modal === 'import'}
        <div class="button-row contract-actions">
          <button class={copied ? 'copy-ok' : ''} onclick={() => onCopy(externalPrompt)}>
            {#if copied}
              <Check size={14} />Copied to clipboard
            {:else}
              <Copy size={14} />Copy AI prompt + schema
            {/if}
          </button>
          <button
            onclick={() => {
              jsonDraft = JSON.stringify(schema, null, 2);
              onStatus('Showing schema reference · use Example for an importable document');
            }}
          >
            View schema
          </button>
          <button onclick={() => (jsonDraft = JSON.stringify(example, null, 2))}>Load example</button>
          <button onclick={() => (jsonDraft = JSON.stringify(project, null, 2))}>Current notes</button>
        </div>
        <textarea
          class="json-input"
          aria-label="Structured JSON"
          placeholder={'{\n  "schemaVersion": 1,\n  "title": "Your topic",\n  ...\n}'}
          bind:value={jsonDraft}
        ></textarea>
        <div class="modal-footer">
          <span>Import stays reversible with Undo.</span>
          <button
            class="primary"
            onclick={async () => {
              try {
                await onReplace(parseProject(jsonDraft));
                onStatus('Notes imported');
              } catch (e) {
                onFail(e);
              }
            }}
          >
            Render notes
          </button>
        </div>
      {/if}

      {#if modal === 'settings'}
        <form
          onsubmit={async e => {
            e.preventDefault();
            if (settingsSaving) return;
            settingsSaving = true;
            try {
              if (!isDesktop()) throw new Error('Open the Windows app to securely configure your API connection.');
              await backend.saveProvider($state.snapshot(providerDraft), apiKey);
              provider = await backend.provider();
              apiKey = '';
              modal = null;
              onStatus('AI connection saved securely');
            } catch (err) {
              onFail(err);
            } finally { settingsSaving = false; }
          }}
        >
          <label>
            API base URL
            <input
              required
              type="url"
              disabled={settingsSaving}
              value={providerDraft.baseURL}
              oninput={e => (providerDraft = { ...providerDraft, baseURL: e.currentTarget.value })}
            />
          </label>
          <label>
            Model name
            <input
              required
              placeholder="Your provider’s model ID"
              disabled={settingsSaving}
              value={providerDraft.model}
              oninput={e => (providerDraft = { ...providerDraft, model: e.currentTarget.value })}
            />
          </label>
          <label>
            API key
            <span>{hasSavedKey ? 'A key is saved · leave blank to keep it' : 'Optional for local providers'}</span>
            <input
              type="password"
              autocomplete="off"
              disabled={settingsSaving}
              bind:value={apiKey}
              placeholder={hasSavedKey ? '•••••••• (stored securely)' : 'Paste your API key'}
            />
          </label>
          <label class="check">
            <input
              type="checkbox"
              disabled={settingsSaving}
              checked={providerDraft.structured}
              onchange={e => (providerDraft = { ...providerDraft, structured: e.currentTarget.checked })}
            />
            Request JSON mode (provider must support it)
          </label>
          <div class="modal-footer">
            <span>No automatic paid retries.</span>
            <button type="submit" class="primary" disabled={settingsSaving || installingUpdate}>{settingsSaving ? 'Saving…' : 'Save connection'}</button>
          </div>
        </form>
        <div class="modal-footer" style="margin-top: 12px; padding-top: 12px; border-top: 1px solid #e5e7eb;">
          <span>{updateInfo ? updateInfo.statusMessage : `Soonotes v${appVersion}`}</span>
          <div style="display: flex; gap: 8px;">
            <button
              type="button"
              disabled={checkingUpdate || installingUpdate}
              onclick={async () => {
                checkingUpdate = true;
                try {
                  updateInfo = await backend.checkForUpdate();
                } catch (err) {
                  onFail(err);
                } finally { checkingUpdate = false; }
              }}
            >{checkingUpdate ? 'Checking…' : 'Check for updates'}</button>
            {#if updateInfo?.updateAvailable}
              <button
                type="button"
                class="primary"
                disabled={installingUpdate}
                onclick={async () => {
                  if (!updateInfo) return;
                  installingUpdate = true;
                  try {
                    await backend.installUpdate(updateInfo.downloadUrl, updateInfo.assetName);
                    onStatus('Update installed, restarting Soonotes…');
                    await backend.restartApp();
                  } catch (err) {
                    onFail(err);
                  } finally { installingUpdate = false; }
                }}
              >{installingUpdate ? 'Installing…' : `Install v${updateInfo.latestVersion}`}</button>
            {/if}
          </div>
        </div>
      {/if}

      {#if modal === 'generate'}
        <label>
          Topic
          <textarea
            rows={3}
            placeholder="e.g. Network layer: routing, forwarding, and congestion"
            bind:value={topic}
            disabled={generating}
          ></textarea>
        </label>
        <label>
          Study instructions <span>Editable</span>
          <textarea rows={6} bind:value={instructions} disabled={generating}></textarea>
        </label>
        <p class="hint">
          The document format is enforced separately. Generated notes replace the preview and remain reversible with Undo.
        </p>
        <div class="provider-line">
          <span>{provider.model || 'No model configured'}</span>
          <button disabled={generating} onclick={() => (modal = 'settings')}>Change connection</button>
          <button disabled={generating} onclick={() => onSaveInstructions(instructions)}>Save instructions</button>
        </div>
        <div class="modal-footer">
          {#if generating}
            <span class="waiting"><LoaderCircle size={16} class="spin" />Waiting for your provider…</span>
            <button onclick={onCancelGenerate}>Cancel generation</button>
          {:else}
            <span>English & Hinglish · your choice</span>
            <button class="primary" disabled={!topic.trim()} onclick={onGenerate}>
              <Sparkles size={16} />Generate notes
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/if}
