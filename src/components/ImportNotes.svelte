<script>
  import { onDestroy } from 'svelte';
  import { id } from '../model.js';
  import { AI_LIMIT, parseNotes, parsePageSelection, parseSuggestions } from '../study.js';
  import { backend, isDesktop } from '../bridge.js';
  import SuggestionEditor from './SuggestionEditor.svelte';
  let { project, busy = $bindable(false), onImport, onClose, onJSON } = $props();
  let tab = $state('text'), text = $state(''), title = $state('Imported notes'), destination = $state('append');
  let blocks = $state([]), pending = $state({}), error = $state('');
  let doc = null, controller = null, generation = 0;
  let filename = $state(''), totalPages = $state(0), range = $state(''), pages = $state([]), loading = $state(false);
  let sourceId = id();
  const invalidate = () => { blocks = []; pending = {}; error = ''; };
  onDestroy(() => { generation++; controller?.abort(); doc?.loadingTask.destroy(); });
  async function load(file) {
    if (!file) return;
    const version = ++generation;
    controller = new AbortController();
    loading = true; invalidate(); pages = []; totalPages = 0;
    await doc?.loadingTask.destroy(); doc = null;
    try {
      const { openPDF } = await import('../pdf-import.js');
      const opened = await openPDF(file, controller.signal);
      if (version !== generation) { await opened.loadingTask.destroy(); return; }
      doc = opened; filename = file.name; title = file.name.replace(/\.pdf$/i, '');
      totalPages = doc.numPages; range = `1-${Math.min(totalPages, 50)}`; sourceId = id();
    } catch (e) { if (version === generation) error = e.name === 'AbortError' ? 'PDF loading cancelled.' : e.message; }
    finally { if (version === generation) { loading = false; controller = null; } }
  }
  async function extract() {
    error = ''; invalidate(); pages = [];
    try {
      const selected = parsePageSelection(range, totalPages);
      loading = true; controller = new AbortController();
      const { extractPages } = await import('../pdf-import.js');
      pages = await extractPages(doc, selected, controller.signal);
    } catch (e) { error = e.name === 'AbortError' ? 'Extraction cancelled.' : e.message; }
    finally { loading = false; controller = null; }
  }
  function preview() {
    try {
      if (tab === 'pdf') {
        if (!pages.length) throw new Error('Extract the selected pages first.');
        const empty = pages.filter(p => !p.text.trim());
        if (empty.length) throw new Error(`Pages ${empty.map(p => p.number).join(', ')} have no text. Scans are unsupported. Remove those pages from the selection and extract again.`);
        blocks = pages.flatMap(page => parseNotes(page.text).map(b => ({ ...b, sourceRefs: [{ sourceId, pages: [page.number] }] })));
      } else blocks = parseNotes(text);
      if (blocks.length > 500) throw new Error('Import at most 500 blocks at a time.');
      pending = {}; error = '';
    } catch (e) { blocks = []; error = e.message; }
  }
  async function organize() {
    if (!isDesktop()) { error = 'AI organization is available in the Windows app. Local import works here without AI.'; return; }
    preview(); if (!blocks.length) return;
    const context = JSON.stringify(tab === 'pdf' ? { filename, pages } : { text });
    if (context.length + project.instructions.length > AI_LIMIT) { error = 'Choose less text: AI requests are limited to 50,000 characters.'; return; }
    busy = true;
    const version = ++generation;
    try {
      const result = await backend.suggest('organize', context, project.instructions);
      if (version !== generation) return;
      blocks = parseSuggestions(result, project);
      if (tab === 'pdf') blocks = blocks.map(b => ({ ...b, sourceRefs: [{ sourceId, pages: pages.map(p => p.number) }] }));
    } catch (e) { if (version === generation) error = e.message; }
    finally { busy = false; }
  }
  async function accept() {
    try {
      if (!blocks.length || Object.keys(pending).length) throw new Error('Finish the preview edits first.');
      await onImport({ section: { id: id(), title: title.trim() || 'Imported notes', blocks: $state.snapshot(blocks) }, source: tab === 'pdf' ? { id: sourceId, filename, pages: $state.snapshot(pages) } : null, destination });
      onClose();
    } catch (e) { error = e.message; }
  }
</script>

<div class="modal-backdrop">
  <div class="modal wide import-notes" role="dialog" aria-modal="true" aria-labelledby="import-title">
    <div class="modal-heading"><h2 id="import-title">Bring your own notes</h2><button aria-label="Close import" disabled={busy || loading} onclick={onClose}>Close</button></div>
    <div class="button-row">
      <button disabled={busy || loading} aria-pressed={tab === 'text'} onclick={() => { tab = 'text'; invalidate(); }}>Paste notes</button>
      <button disabled={busy || loading} aria-pressed={tab === 'pdf'} onclick={() => { tab = 'pdf'; invalidate(); }}>PDF</button>
      <button disabled={busy || loading} onclick={onJSON}>JSON</button>
    </div>
    <p class="hint">Formatting stays on your device. AI runs only when you choose Organize with AI.</p>
    {#if error}<div role="alert" class="error-banner">{error}</div>{/if}
    <fieldset disabled={busy || loading}>
      <label>Section title<input maxlength="300" bind:value={title} /></label>
      {#if tab === 'text'}
        <label>Paste your notes<textarea class="notes-input" bind:value={text} oninput={invalidate} placeholder="Paste text or Markdown here"></textarea></label>
      {:else}
        <label>Lecture PDF<input type="file" accept=".pdf,application/pdf" onchange={e => load(e.currentTarget.files?.[0])} /></label>
        {#if totalPages}
          <label>Pages to import ({totalPages} pages)<input bind:value={range} oninput={() => { pages = []; invalidate(); }} /></label>
          <button onclick={extract}>Extract selected pages</button>
        {/if}
        {#each pages as page}
          <label>Page {page.number} — review extracted text<textarea value={page.text} maxlength="50000" oninput={e => { page.text = e.currentTarget.value; invalidate(); }}></textarea></label>
          {#if !page.text.trim()}<p role="alert">Page {page.number} has no selectable text. Scanned pages are unsupported.</p>{/if}
        {/each}
      {/if}
      <label>Import into<select bind:value={destination}><option value="append">New section in this project</option><option value="new">New project</option></select></label>
      <div class="button-row"><button onclick={preview}>Preview formatting</button><button onclick={organize}>Organize with AI</button></div>
    </fieldset>
    {#if loading}<p role="status">Reading PDF locally…</p><button onclick={() => controller?.abort()}>Cancel PDF operation</button>{/if}
    {#if busy}<p role="status">Asking your AI provider…</p><button onclick={() => { generation++; backend.cancel().catch(e => error = e.message); }}>Cancel AI request</button>{/if}
    {#if blocks.length}
      <h3>Review before adding</h3>
      <SuggestionEditor bind:blocks bind:pending />
      <button class="primary" disabled={busy || loading || !!Object.keys(pending).length} onclick={accept}>Import notes</button>
    {/if}
  </div>
</div>
