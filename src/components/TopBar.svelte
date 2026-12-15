<script>
  import { BookOpen, ChevronDown, Code2, Download, FilePlus2, FolderOpen, Image, Layers3, LoaderCircle, Redo2, Save, Sparkles, Undo2, } from '@lucide/svelte';
  /**
   * @type {{
      fileName: string;
      dirty: boolean;
      canUndo: boolean;
      canRedo: boolean;
      rendering: boolean;
      exporting: boolean;
      exportDisabled: boolean;
      exportMenu: boolean;
      includeAnnotations: boolean;
      onOpen: () => void;
      onSave: (saveAs?: boolean) => void;
      onUndo: () => void;
      onRedo: () => void;
      onOpenGenerate: () => void;
      onOpenImport: () => void;
      onExport: (kind: 'pdf' | 'png' | 'image-pdf') => void;
    }}
   */
  let { fileName, dirty, canUndo, canRedo, rendering, exporting, exportDisabled, exportMenu = $bindable(), includeAnnotations = $bindable(false), onOpen, onSave, onUndo, onRedo, onOpenGenerate, onOpenImport, onExport, } = $props();
</script>

<header class="topbar">
  <div class="project-chip">
    <span class={dirty ? 'dot unsaved' : 'dot'}></span>
    <span>{fileName}</span>
    <small>{dirty ? 'Edited' : 'Saved'}</small>
  </div>
  <div class="top-actions">
    <button class="generate-button" title="Generate notes with AI" onclick={onOpenGenerate}>
      <Sparkles size={16} /><span>Generate</span>
    </button>
    <button title="Import notes" onclick={onOpenImport}>
      <Code2 size={16} /><span>Import</span>
    </button>
    <span class="divider"></span>
    <button title="Open project" onclick={onOpen}><FolderOpen size={16} /><span>Open</span></button>
    <button title="Save project · Ctrl+S" onclick={() => onSave()}><Save size={16} /><span>Save</span></button>
    <button class="icon-button" title="Save a copy" onclick={() => onSave(true)}><FilePlus2 size={16} /></button>
    <span class="divider"></span>
    <button class="icon-button" title="Undo" disabled={!canUndo} onclick={onUndo}><Undo2 size={17} /></button>
    <button class="icon-button" title="Redo" disabled={!canRedo} onclick={onRedo}><Redo2 size={17} /></button>
    <div class="menu-anchor">
      <button
        class="primary"
        disabled={rendering || exporting || exportDisabled}
        onclick={() => (exportMenu = !exportMenu)}
      >
        {#if exporting}
          <LoaderCircle size={16} class="spin" />
        {:else}
          <Download size={16} />
        {/if}
        Export
        <ChevronDown size={14} />
      </button>
      {#if exportMenu}
        <div class="dropdown export-dropdown">
          <label class="export-option"><input type="checkbox" bind:checked={includeAnnotations} />Include personal notes and doubts</label>
          <button onclick={() => onExport('pdf')}>
            <BookOpen size={15} />
            <span>PDF document</span>
          </button>
          <button onclick={() => onExport('png')}>
            <Image size={15} />
            <span>PNG pages</span>
          </button>
          <button onclick={() => onExport('image-pdf')}>
            <Layers3 size={15} />
            <span>Image PDF</span>
          </button>
        </div>
      {/if}
    </div>
  </div>
</header>
