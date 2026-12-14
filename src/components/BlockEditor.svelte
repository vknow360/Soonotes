<script>
  import { Plus, Trash2 } from '@lucide/svelte';
  /**
   * @typedef {import('../model.js').Block} Block
   */

  import { id, blockErrors } from '../model.js';
  /** @type {{ block: Block; apply: (b: Block) => void; pendingBlocks: Record<string, Block> }} */
  let { block, apply, pendingBlocks = $bindable() } = $props();
  let draft = $derived(pendingBlocks[block.id] ?? block);
  let errors = $derived(blockErrors(draft));
  /**
   * @param {Partial<Block> & Record<string, unknown>} data
   */
  function patch(data) {
      const next = /** @type {Block} */
      ({ ...$state.snapshot(draft), ...data });
      if (blockErrors(next).length)
          pendingBlocks = { ...pendingBlocks, [block.id]: next };
      else {
          const remaining = { ...pendingBlocks };
          delete remaining[block.id];
          pendingBlocks = remaining;
          apply(next);
      }
  }
</script>

<form
  onsubmit={e => {
    e.preventDefault();
  }}
  class="block-form"
>
  {#if errors.length}
    <div class="draft-errors" role="status">
      <strong>Finish this edit</strong>
      {#each errors as message}<p>{message}</p>{/each}
      <button type="button" onclick={() => { const remaining = { ...pendingBlocks }; delete remaining[block.id]; pendingBlocks = remaining; }}>Discard unfinished changes</button>
    </div>
  {/if}
  <label>
    Page placement
    <select value={draft.width} onchange={e => patch({ width: e.currentTarget.value })}>
      <option value="column">Column</option>
      <option value="full">Full width</option>
    </select>
  </label>

  {#if 'text' in draft}
    {#if draft.type === 'callout'}
      <label>
        Callout style
        <select value={draft.kind} onchange={e => patch({ kind: e.currentTarget.value })}>
          {#each ['tip', 'mnemonic', 'warning', 'key'] as k}
            <option value={k}>{k}</option>
          {/each}
        </select>
      </label>
      <label>
        Label
        <input value={draft.title} oninput={e => patch({ title: e.currentTarget.value })} />
      </label>
    {/if}
    <label>
      {draft.type === 'equation' ? 'Equation · TeX' : 'Content'}
      <textarea
        aria-label={draft.type === 'equation' ? 'Equation · TeX' : 'Content'}
        rows={draft.type === 'equation' ? 4 : 9}
        value={draft.text}
        oninput={e => patch({ text: e.currentTarget.value })}
      ></textarea>
    </label>
  {/if}

  {#if 'items' in draft}
    {#if draft.type === 'list'}
      <label class="check">
        <input
          type="checkbox"
          checked={draft.ordered}
          onchange={e => patch({ ordered: e.currentTarget.checked })}
        />
        Numbered list
      </label>
    {/if}
    <label>
      One item per line
      <textarea
        rows={10}
        value={draft.items.join('\n')}
        oninput={e => patch({ items: e.currentTarget.value.split('\n') })}
      ></textarea>
    </label>
  {/if}

  {#if draft.type === 'table'}
    <p class="hint">Edit each cell. Headers repeat when the table continues onto another page.</p>
    {#each draft.headers as header, i (i)}
      <div class="field-card">
        <label>
          Column {i + 1}
          <input
            value={header}
            oninput={e => {
              if (draft.type !== 'table') return;
              const val = e.currentTarget.value;
              patch({ headers: draft.headers.map((h, j) => (j === i ? val : h)) });
            }}
          />
        </label>
        {#each draft.rows as row, ri (ri)}
          <input
            aria-label="Row {ri + 1}, column {i + 1}"
            value={row[i]}
            oninput={e => {
              if (draft.type !== 'table') return;
              const val = e.currentTarget.value;
              patch({
                rows: draft.rows.map((r, j) => (j === ri ? r.map((v, ci) => (ci === i ? val : v)) : r)),
              });
            }}
          />
        {/each}
        <button
          type="button"
          class="text-button danger"
          disabled={draft.headers.length === 1}
          onclick={() => {
            if (draft.type !== 'table') return;
            patch({
              headers: draft.headers.filter((_, j) => j !== i),
              rows: draft.rows.map(r => r.filter((_, j) => j !== i)),
            });
          }}
        >
          Remove column
        </button>
      </div>
    {/each}
    <div class="button-row">
      <button
        type="button"
        onclick={() => {
          if (draft.type !== 'table') return;
          patch({ rows: [...draft.rows, draft.headers.map(() => '')] });
        }}
      >
        + Row
      </button>
      <button
        type="button"
        onclick={() => {
          if (draft.type !== 'table') return;
          patch({ headers: [...draft.headers, 'Column'], rows: draft.rows.map(r => [...r, '']) });
        }}
      >
        + Column
      </button>
    </div>
    <button
      type="button"
      class="text-button"
      disabled={draft.rows.length === 1}
      onclick={() => {
        if (draft.type !== 'table') return;
        patch({ rows: draft.rows.slice(0, -1) });
      }}
    >
      Remove last row
    </button>
  {/if}

  {#if draft.type === 'diagram'}
    <label>
      Direction
      <select value={draft.direction} onchange={e => patch({ direction: e.currentTarget.value })}>
        <option value="RIGHT">Left to right</option>
        <option value="DOWN">Top to bottom</option>
      </select>
    </label>
    <span class="field-title">Nodes</span>
    {#each draft.nodes as n, i (n.id)}
      <div class="field-card">
        <label>
          {n.id}
          <input
            aria-label="Node {i + 1} label"
            value={n.label}
            oninput={e => {
              if (draft.type !== 'diagram') return;
              const val = e.currentTarget.value;
              patch({ nodes: draft.nodes.map((v, j) => (i === j ? { ...v, label: val } : v)) });
            }}
          />
        </label>
        <div class="button-row">
          <select
            value={n.shape}
            aria-label="Node {i + 1} shape"
            onchange={e => {
              if (draft.type !== 'diagram') return;
              const val = e.currentTarget.value;
              patch({ nodes: draft.nodes.map((v, j) => (i === j ? { ...v, shape: val } : v)) });
            }}
          >
            {#each ['box', 'ellipse', 'diamond'] as s}
              <option value={s}>{s}</option>
            {/each}
          </select>
          <button
            type="button"
            title="Remove node"
            disabled={draft.nodes.length === 1}
            onclick={() => {
              if (draft.type !== 'diagram') return;
              patch({
                nodes: draft.nodes.filter(v => v.id !== n.id),
                edges: draft.edges.filter(edge => edge.source !== n.id && edge.target !== n.id),
              });
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    {/each}
    <button
      type="button"
      onclick={() => {
        if (draft.type !== 'diagram') return;
        patch({ nodes: [...draft.nodes, { id: id(), label: 'Node', shape: 'box' }] });
      }}
    >
      <Plus size={14} /> Add node
    </button>

    <span class="field-title">Connections</span>
    {#each draft.edges as edge, i (edge.id)}
      <div class="field-card">
        {#each ['source', 'target'] as key}
          <label>
            {key}
            <select
              value={edge[key]}
              onchange={e => {
                if (draft.type !== 'diagram') return;
                const val = e.currentTarget.value;
                patch({ edges: draft.edges.map((v, j) => (j === i ? { ...v, [key]: val } : v)) });
              }}
            >
              {#each draft.nodes as node (node.id)}
                <option value={node.id}>{node.label}</option>
              {/each}
            </select>
          </label>
        {/each}
        <input
          aria-label="Connection {i + 1} label"
          placeholder="Connection label"
          value={edge.label}
          oninput={e => {
            if (draft.type !== 'diagram') return;
            const val = e.currentTarget.value;
            patch({ edges: draft.edges.map((v, j) => (j === i ? { ...v, label: val } : v)) });
          }}
        />
        <button
          type="button"
          class="text-button danger"
          onclick={() => {
            if (draft.type !== 'diagram') return;
            patch({ edges: draft.edges.filter((_, j) => i !== j) });
          }}
        >
          Remove connection
        </button>
      </div>
    {/each}
    <button
      type="button"
      onclick={() => {
        if (draft.type !== 'diagram') return;
        patch({
          edges: [
            ...draft.edges,
            { id: id(), source: draft.nodes[0].id, target: draft.nodes.at(-1).id, label: '' },
          ],
        });
      }}
    >
      <Plus size={14} /> Add connection
    </button>
  {/if}

  {#if draft.type === 'chart'}
    <label>
      Chart type
      <select value={draft.kind} onchange={e => patch({ kind: e.currentTarget.value })}>
        {#each ['bar', 'line', 'scatter', 'pie'] as k}
          <option value={k}>{k}</option>
        {/each}
      </select>
    </label>
    {#each ['title', 'xLabel', 'yLabel'] as key}
      <label>
        {key === 'title' ? 'Chart title' : key === 'xLabel' ? 'X-axis label' : 'Y-axis label'}
        <input value={draft[key]} oninput={e => patch({ [key]: e.currentTarget.value })} />
      </label>
    {/each}
    {#each draft.points as p, i (i)}
      <div class="field-card">
        <input
          aria-label="Point {i + 1} label"
          value={p.label}
          oninput={e => {
            if (draft.type !== 'chart') return;
            const val = e.currentTarget.value;
            patch({ points: draft.points.map((v, j) => (i === j ? { ...v, label: val } : v)) });
          }}
        />
        <div class="button-row">
          {#each ['x', 'y'] as key}
            <label>
              {key.toUpperCase()}
              <input
                type="number"
                step="any"
                value={Number.isFinite(p[key]) ? p[key] : undefined}
                oninput={e => {
                  if (draft.type !== 'chart') return;
                  const val = e.currentTarget.valueAsNumber;
                  patch({ points: draft.points.map((v, j) => (i === j ? { ...v, [key]: val } : v)) });
                }}
              />
            </label>
          {/each}
        </div>
        <button
          type="button"
          class="text-button danger"
          disabled={draft.points.length === 1}
          onclick={() => {
            if (draft.type !== 'chart') return;
            patch({ points: draft.points.filter((_, j) => i !== j) });
          }}
        >
          Remove point
        </button>
      </div>
    {/each}
    <button
      type="button"
      onclick={() => {
        if (draft.type !== 'chart') return;
        patch({ points: [...draft.points, { label: 'New', x: draft.points.length + 1, y: 1 }] });
      }}
    >
      <Plus size={14} /> Add point
    </button>
  {/if}

</form>

<style>
.draft-errors { padding: 12px; border: 1px solid #d6a241; border-radius: 8px; font-size: 12px; }
.draft-errors p { margin: 6px 0; }
</style>
