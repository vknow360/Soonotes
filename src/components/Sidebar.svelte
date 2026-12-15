<script>
  import { ArrowDown, ArrowUp, Plus, Settings2, Trash2 } from '@lucide/svelte';
  /**
   * @typedef {import('../model.js').Block} Block
   */

  /**
   * @typedef {import('../model.js').Project} Project
   */

  import { id, newBlock } from '../model.js';
  /** @type {Record<Block['type'], string>} */
  const blockNames = {
      paragraph: 'Text',
      heading: 'Heading',
      list: 'List',
      steps: 'Worked steps',
      callout: 'Callout',
      table: 'Table',
      diagram: 'Diagram',
      chart: 'Chart',
      equation: 'Equation',
  };
  const fontOptions = /** @type {const} */
  (['Kalam', 'Patrick Hand', 'Architects Daughter', 'Indie Flower']);
  /**
   * @type {{
      project: Project;
      selected: string;
      sidebar: 'outline' | 'style';
      fontFamily: string;
      aiConnected: boolean;
      providerModel: string;
      onSelectBlock: (blockId: string, scrollToPage?: boolean) => void;
      onEdit: (fn: (p: Project) => void) => void;
      onEditLive: (blockId: string, fn: (p: Project) => void) => void;
      onSelectFont: (family: string) => void;
      onOpenSettings: () => void;
    }}
   */
  let { project, selected, sidebar = $bindable(), fontFamily, aiConnected, providerModel, onSelectBlock, onEdit, onEditLive, onSelectFont, onOpenSettings, } = $props();
</script>

<aside class="left-panel">
  <div class="panel-tabs">
    <button class={sidebar === 'outline' ? 'active' : ''} onclick={() => (sidebar = 'outline')}>Outline</button>
    <button class={sidebar === 'style' ? 'active' : ''} onclick={() => (sidebar = 'style')}>Page style</button>
  </div>
  <div class="left-scroll">
    {#if sidebar === 'outline'}
      <details class="open-doubts">
        <summary>Open doubts ({project.sections.flatMap(s => s.blocks).flatMap(b => b.annotations ?? []).filter(n => n.kind === 'doubt' && n.status === 'open').length})</summary>
        {#each project.sections as section}{#each section.blocks as b}{#each b.annotations ?? [] as note}
          {#if note.kind === 'doubt' && note.status === 'open'}<button onclick={() => onSelectBlock(b.id, true)}>{note.text}</button>{/if}
        {/each}{/each}{/each}
      </details>
      <div class="eyebrow">YOUR NOTEBOOK <span>{project.sections.length} sections</span></div>
      {#each project.sections as s, si (s.id)}
        <div class="outline-section">
          <div class="section-row">
            <button class="section-title" onclick={() => onSelectBlock(s.blocks[0].id)}>{s.title}</button>
            <div class="section-actions">
              <button
                title="Move section up"
                disabled={si === 0}
                onclick={() => onEdit(p => { [p.sections[si - 1], p.sections[si]] = [p.sections[si], p.sections[si - 1]]; })}
              >
                <ArrowUp size={12} />
              </button>
              <button
                title="Move section down"
                disabled={si === project.sections.length - 1}
                onclick={() => onEdit(p => { [p.sections[si + 1], p.sections[si]] = [p.sections[si], p.sections[si + 1]]; })}
              >
                <ArrowDown size={12} />
              </button>
              <button
                title="Delete section"
                disabled={project.sections.length === 1}
                onclick={() => {
                  const nextSelected = project.sections.find(v => v.id !== s.id).blocks[0].id;
                  onEdit(p => { p.sections = p.sections.filter(v => v.id !== s.id); });
                  onSelectBlock(nextSelected);
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
          {#each s.blocks as b (b.id)}
            <button
              class="outline-block {selected === b.id ? 'active' : ''}"
              onclick={() => onSelectBlock(b.id, true)}
            >
              <span class="block-symbol {b.type}">
                {b.type === 'paragraph' ? 'T' : b.type === 'equation' ? 'ƒ' : b.type === 'diagram' ? '◇' : b.type === 'table' ? '▦' : '•'}
              </span>
              <span>
                {'text' in b ? (b.type === 'callout' ? b.title : b.text) : b.type === 'chart' ? b.title : blockNames[b.type]}
                <small>{blockNames[b.type]}{b.annotations?.length ? ` · ${b.annotations.length} annotations` : ''}</small>
              </span>
            </button>
          {/each}
        </div>
      {/each}
      <button
        class="add-section"
        onclick={() => {
          const b = newBlock('paragraph');
          onEdit(p => p.sections.push({ id: id(), title: `Section ${p.sections.length + 1}`, blocks: [b] }));
          onSelectBlock(b.id);
        }}
      >
        <Plus size={15} />Add section
      </button>
    {:else}
      <div class="style-form">
        <div class="eyebrow">MAKE IT YOURS</div>
        <label>
          Notebook title
          <input
            value={project.title}
            oninput={e => {
              const val = e.currentTarget.value;
              if (val) onEdit(p => { p.title = val; });
            }}
          />
        </label>
        <label>
          Handwriting size <span>{project.style.fontSize}px</span>
          <input
            type="range"
            min="13"
            max="23"
            value={project.style.fontSize}
            oninput={e => {
              const val = Number(e.currentTarget.value);
              onEditLive('__style_fontSize__', p => { p.style.fontSize = val; });
            }}
          />
        </label>
        <label>
          Handwriting font
          <select value={fontFamily} onchange={e => onSelectFont(e.currentTarget.value)}>
            {#each fontOptions as f}
              <option value={f}>{f}</option>
            {/each}
          </select>
        </label>
        {#each ['ink', 'highlight', 'accent'] as k}
          <label class="color-field">
            <span>{k}</span>
            <input
              type="color"
              value={project.style[k]}
              oninput={e => {
                const val = e.currentTarget.value;
                onEditLive(`__style_${k}__`, p => { p.style[k] = val; });
              }}
            />
          </label>
        {/each}
        <div class="style-sample" style:color={project.style.ink} style:font-family={`"${fontFamily}"`}>
          Make the complex<br />
          <mark style:background={project.style.highlight}>feel simple.</mark>
        </div>
        <p class="hint">{fontFamily} handwriting · plain white paper<br />A4 landscape · automatic pagination</p>
      </div>
    {/if}
  </div>
  <button
    class="settings-button"
    title={aiConnected ? `Connected · ${providerModel}` : 'Configure AI provider'}
    onclick={onOpenSettings}
  >
    <Settings2 size={17} />AI connection<span class="connection-indicator {aiConnected ? 'connected' : 'unconfigured'}"></span>
  </button>
</aside>
