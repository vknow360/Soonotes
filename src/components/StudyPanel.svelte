<script>
  import { id } from '../model.js';
  import { backend, isDesktop } from '../bridge.js';
  import { AI_LIMIT, parseSuggestions, sourceContext } from '../study.js';
  import SuggestionEditor from './SuggestionEditor.svelte';
  let { project, block, section, busy = $bindable(false), disabled, onEdit, onFail } = $props();
  let suggestions = $state([]), pending = $state({}), target = $state(''), snapshot = $state('');
  let noteText = $state(''), noteKind = $state('note');
  let requestVersion = 0;
  let stale = $derived(target && (block.id !== target || JSON.stringify(block) !== snapshot));
  $effect(() => { block.id; noteText = ''; noteKind = 'note'; });
  async function ask(operation) {
    if (busy || disabled) return;
    if (!isDesktop()) { onFail(new Error('AI help is available in the Windows app. Connect your provider in AI connection.')); return; }
    const context = JSON.stringify({ block, section: section.title, sources: sourceContext(project, block) });
    if (context.length + project.instructions.length > AI_LIMIT) { onFail(new Error('Selected content exceeds the 50,000 character AI limit.')); return; }
    target = block.id; snapshot = JSON.stringify(block); suggestions = []; pending = {};
    busy = true;
    const version = ++requestVersion;
    try {
      const raw = await backend.suggest(operation, context, project.instructions);
      if (version === requestVersion) suggestions = parseSuggestions(raw, project);
    } catch (e) { if (version === requestVersion) onFail(e); }
    finally { busy = false; }
  }
  function accept() {
    if (stale || disabled || Object.keys(pending).length) return;
    const accepted = onEdit(p => {
      const s = p.sections.find(s => s.blocks.some(b => b.id === target));
      if (!s || JSON.stringify(s.blocks.find(b => b.id === target)) !== snapshot) throw new Error('The block changed. Generate a fresh suggestion.');
      s.blocks.splice(s.blocks.findIndex(b => b.id === target) + 1, 0, ...$state.snapshot(suggestions));
    });
    if (accepted) { suggestions = []; target = ''; }
  }
  function updateAnnotation(annotationId, fn) {
    onEdit(p => fn(p.sections.flatMap(s => s.blocks).find(b => b.id === block.id), annotationId));
  }
</script>

<section class="study-tools">
  <h3>Understand this block</h3>
  <div class="button-row">
    <button disabled={busy || disabled} onclick={() => ask('explain')}>Explain simply</button>
    <button disabled={busy || disabled} onclick={() => ask('example')}>Add an example</button>
  </div>
  {#if busy && target}
    <p role="status">Asking your AI provider…</p>
    <button onclick={() => { requestVersion++; backend.cancel().catch(onFail); }}>Cancel AI request</button>
  {/if}
  {#if suggestions.length}
    {#if stale}<p role="alert">The selected block changed. Dismiss this result and generate a fresh one.</p>{/if}
    <SuggestionEditor bind:blocks={suggestions} bind:pending />
    <div class="button-row">
      <button disabled={!!stale || disabled || !!Object.keys(pending).length} onclick={accept}>Add to notes</button>
      <button onclick={() => { suggestions = []; pending = {}; target = ''; }}>Dismiss suggestion</button>
    </div>
  {/if}

  {#each sourceContext(project, block) as source}
    <details class="source-reference">
      <summary>Source: {source.filename}, page {source.pages.map(p => p.number).join(', ')}</summary>
      <p class="hint">Original extracted text. A reference does not verify AI accuracy.</p>
      {#each source.pages as page}<h4>Page {page.number}</h4><pre>{page.text}</pre>{/each}
    </details>
  {/each}

  <h3>My notes ({block.annotations?.length ?? 0})</h3>
  {#each block.annotations ?? [] as note (note.id)}
    <div class="annotation">
      <strong>{note.kind === 'doubt' ? `Doubt · ${note.status}` : 'Personal note'}</strong>
      <textarea aria-label="Edit personal note" maxlength="50000" value={note.text} onblur={e => {
        const text = e.currentTarget.value.trim();
        if (text && text !== note.text) updateAnnotation(note.id, b => { b.annotations.find(n => n.id === note.id).text = text; });
        else e.currentTarget.value = note.text;
      }}></textarea>
      <div class="button-row">
        {#if note.kind === 'doubt'}<button onclick={() => updateAnnotation(note.id, b => { b.annotations.find(n => n.id === note.id).status = note.status === 'open' ? 'resolved' : 'open'; })}>{note.status === 'open' ? 'Mark resolved' : 'Reopen doubt'}</button>{/if}
        <button onclick={() => updateAnnotation(note.id, b => { b.annotations = b.annotations.filter(n => n.id !== note.id); })}>Delete annotation</button>
      </div>
    </div>
  {/each}
  <label>Annotation type<select bind:value={noteKind}><option value="note">Personal note</option><option value="doubt">Doubt</option></select></label>
  <label>Your thought or question<textarea maxlength="50000" bind:value={noteText}></textarea></label>
  <button disabled={!noteText.trim()} onclick={() => {
    const text = noteText.trim();
    updateAnnotation('', b => { (b.annotations ??= []).push({ id: id(), kind: noteKind, text, status: 'open' }); });
    noteText = '';
  }}>Add annotation</button>
</section>
