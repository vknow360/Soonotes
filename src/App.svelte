<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ArrowDown, ArrowUp, Check, LoaderCircle, PanelLeft, PanelRight,
    Trash2, X, ZoomIn, ZoomOut,
  } from '@lucide/svelte';
  import example from '../examples/network.soonotes.json';
  import { type Block, type Project, parseProject } from './model';
  import { renderProject, setRenderFont, type RenderResult } from './render';
  import { exportPDF, pagePNG, setExportFont } from './export';
  import { backend, isDesktop, type Provider } from './bridge';
  import TopBar from './components/TopBar.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import Page from './components/Page.svelte';
  import BlockEditor from './components/BlockEditor.svelte';
  import Modals from './components/Modals.svelte';

  const initial = parseProject(JSON.stringify(example));
  const blockNames: Record<Block['type'], string> = {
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

  let history = $state<{ past: Project[]; present: Project; future: Project[] }>({
    past: [],
    present: initial,
    future: [],
  });
  let project = $derived(history.present);
  let raw = $derived(JSON.stringify(project));
  let saved = $state(JSON.stringify(initial));
  let fileName = $state('Untitled project');
  let selected = $state('intro');
  let result = $state<RenderResult | null>(null);
  let rendering = $state(true);
  let modal = $state<'import' | 'generate' | 'settings' | null>(null);
  let jsonDraft = $state('');
  let provider = $state<Provider>({ baseURL: 'https://api.openai.com/v1', model: '', structured: false, hasKey: false });
  let apiKey = $state('');
  let topic = $state('');
  let instructions = $state(initial.instructions);
  let generating = $state(false);
  let exporting = $state(false);
  let status = $state('Ready for your next big idea');
  let error = $state('');
  let exportMenu = $state(false);
  let zoom = $state(100);
  let recovery = $state('');
  let recoveryReady = $state(false);
  let sidebar = $state<'outline' | 'style'>('outline');
  let leftOpen = $state(true);
  let rightOpen = $state(false);
  let copied = $state(false);
  let fontFamily = $state('Kalam');
  let fontVersion = $state(0);
  let fileInput = $state<HTMLInputElement | null>(null);
  let lastLiveBlockId = '';
  let lastLiveAt = 0;

  let selectedSection = $derived(
    project.sections.find(s => s.blocks.some(b => b.id === selected)) || project.sections[0],
  );
  let block = $derived(selectedSection.blocks.find(b => b.id === selected));
  let dirty = $derived(saved !== raw);
  let aiConnected = $derived(
    Boolean(
      provider.model &&
      (provider.hasKey || provider.baseURL.includes('localhost') || provider.baseURL.includes('127.0.0.1')),
    ),
  );

  function fail(e: unknown) {
    error = e instanceof Error ? e.message : String(e);
    status = 'Needs your attention';
  }

  function commit(next: Project) {
    try {
      parseProject(JSON.stringify(next));
      lastLiveBlockId = '';
      lastLiveAt = 0;
      history = {
        past: [...history.past.slice(-59), $state.snapshot(history.present)],
        present: next,
        future: [],
      };
      error = '';
    } catch (e) {
      fail(e);
    }
  }

  function editLive(blockId: string, fn: (p: Project) => void) {
    const next = structuredClone($state.snapshot(project));
    fn(next);
    try {
      parseProject(JSON.stringify(next));
      const now = performance.now();
      const coalesce = lastLiveBlockId === blockId && now - lastLiveAt < 450 && history.past.length > 0;
      lastLiveBlockId = blockId;
      lastLiveAt = now;
      history = {
        past: coalesce ? history.past : [...history.past.slice(-59), $state.snapshot(history.present)],
        present: next,
        future: [],
      };
      error = '';
    } catch (e) {
      fail(e);
    }
  }

  function edit(fn: (p: Project) => void) {
    const next = structuredClone($state.snapshot(project));
    fn(next);
    commit(next);
  }

  function undo() {
    if (!history.past.length) return;
    lastLiveBlockId = '';
    lastLiveAt = 0;
    history = {
      past: history.past.slice(0, -1),
      present: history.past.at(-1)!,
      future: [history.present, ...history.future],
    };
  }

  function redo() {
    if (!history.future.length) return;
    lastLiveBlockId = '';
    lastLiveAt = 0;
    history = {
      past: [...history.past, history.present],
      present: history.future[0],
      future: history.future.slice(1),
    };
  }

  onMount(() => {
    let live = true;
    backend.provider().then(p => { if (live) provider = p; }).catch(fail);
    backend
      .recovery()
      .then(r => {
        if (!live) return;
        if (r && r !== raw) {
          parseProject(r);
          recovery = r;
        } else {
          if (r) void backend.clearRecovery().catch(() => {});
          recoveryReady = true;
        }
      })
      .catch(e => {
        fail(e);
        recoveryReady = true;
      });

    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (exportMenu) {
          exportMenu = false;
          return;
        }
        if (modal && !generating) {
          closeModal();
          return;
        }
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const lower = e.key.toLowerCase();
      if (lower === 's') {
        e.preventDefault();
        void save(e.shiftKey);
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoom = Math.min(160, zoom + 10);
      }
      if (e.key === '-') {
        e.preventDefault();
        zoom = Math.max(60, zoom - 10);
      }
      if (e.key === '0') {
        e.preventDefault();
        zoom = 100;
      }
      const input = (e.target as HTMLElement).closest('input,textarea');
      if (!input && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if (!input && lower === 'y') {
        e.preventDefault();
        redo();
      }
    }
    function handlePointerDown(e: PointerEvent) {
      if (!(e.target as HTMLElement).closest('.menu-anchor')) {
        exportMenu = false;
      }
    }
    document.addEventListener('keydown', key);
    window.addEventListener('pointerdown', handlePointerDown);

    const desktop = isDesktop();
    const blockPinch = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    const blockMiddleScroll = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
    if (desktop) {
      window.addEventListener('wheel', blockPinch, { passive: false });
      window.addEventListener('mousedown', blockMiddleScroll);
    }

    return () => {
      live = false;
      document.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', handlePointerDown);
      if (desktop) {
        window.removeEventListener('wheel', blockPinch);
        window.removeEventListener('mousedown', blockMiddleScroll);
      }
    };
  });

  $effect(() => {
    void fontVersion;
    const snap = $state.snapshot(project);
    let live = true;
    rendering = true;
    const timer = setTimeout(() => {
      renderProject(snap)
        .then(r => {
          if (live) {
            result = r;
            rendering = false;
          }
        })
        .catch(e => {
          if (live) {
            fail(e);
            rendering = false;
          }
        });
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    if (!recoveryReady) return;
    if (!dirty) {
      void backend.clearRecovery().catch(() => {});
      return;
    }
    const currentRaw = raw;
    const timer = setTimeout(() => {
      backend.saveRecovery(currentRaw).catch(fail);
    }, 700);
    return () => clearTimeout(timer);
  });

  function closeModal() {
    modal = null;
    apiKey = '';
    error = '';
  }

  async function save(saveAs = false) {
    try {
      const saving = raw;
      const name = await backend.save(JSON.stringify(JSON.parse(saving), null, 2), saveAs);
      if (name) {
        saved = saving;
        fileName = name;
        status = 'Project saved · editable anytime';
      }
    } catch (e) {
      fail(e);
    }
  }

  async function replace(next: Project, name = 'Untitled project') {
    await backend.detach();
    commit(next);
    selected = next.sections[0].blocks[0].id;
    fileName = name;
    modal = null;
    recovery = '';
    recoveryReady = true;
  }

  async function open() {
    try {
      if (!isDesktop()) {
        fileInput?.click();
        return;
      }
      const opened = await backend.open();
      if (!opened.content) return;
      const next = parseProject(opened.content);
      commit(next);
      selected = next.sections[0].blocks[0].id;
      fileName = opened.name;
      saved = JSON.stringify(next);
      recovery = '';
      recoveryReady = true;
      status = 'Project opened';
    } catch (e) {
      fail(e);
    }
  }

  async function generate() {
    if (!isDesktop()) {
      error = 'AI generation and secure credentials are available in the Windows app. Use Import JSON to try local rendering in this browser.';
      return;
    }
    generating = true;
    error = '';
    status = 'Waiting for your AI provider…';
    try {
      const content = await backend.generate(topic, instructions);
      await replace(parseProject(content));
      status = 'Notes generated · review and make them yours';
    } catch (e) {
      fail(e);
    } finally {
      generating = false;
    }
  }

  async function runExport(kind: 'png' | 'pdf' | 'image-pdf') {
    if (!result || result.issues.length || rendering) return;
    exportMenu = false;
    exporting = true;
    error = '';
    let token = '';
    try {
      token = await backend.beginExport(kind === 'png' ? 'png' : 'pdf', project.title);
      if (!token) return;
      const start = performance.now();
      if (kind === 'png') {
        for (let i = 0; i < result.pages.length; i++) {
          status = `Exporting PNG · page ${i + 1} of ${result.pages.length}`;
          await backend.writeExport(token, `page-${String(i + 1).padStart(3, '0')}.png`, await pagePNG(result.pages[i]));
        }
      } else {
        const pdf = await exportPDF(result.pages, kind === 'image-pdf', s => { status = s; });
        await backend.writeExport(token, 'Notes.pdf', pdf.bytes);
      }
      const path = await backend.finishExport(token);
      token = '';
      status = `Exported ${result.pages.length} page(s) in ${((performance.now() - start) / 1000).toFixed(1)}s · ${path}`;
    } catch (e) {
      fail(e);
    } finally {
      if (token) await backend.finishExport(token).catch(() => {});
      exporting = false;
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      status = 'Copied to clipboard';
      setTimeout(() => { copied = false; }, 2200);
    } catch {
      jsonDraft = value;
      status = 'Select and copy the text below';
    }
  }

  function selectFont(family: string) {
    setRenderFont(family);
    setExportFont(family);
    fontFamily = family;
    fontVersion++;
    status = `Handwriting font · ${family}`;
  }

  function moveBlock(delta: number) {
    edit(p => {
      const s = p.sections.find(s => s.id === selectedSection.id)!;
      const i = s.blocks.findIndex(b => b.id === selected);
      const j = i + delta;
      if (j >= 0 && j < s.blocks.length) [s.blocks[i], s.blocks[j]] = [s.blocks[j], s.blocks[i]];
    });
  }

  function selectBlock(blockId: string, scrollToPage = false) {
    selected = blockId;
    rightOpen = true;
    if (scrollToPage) {
      const page = result?.pages.findIndex(p => p.blockIds.includes(blockId));
      if (page !== undefined && page >= 0) {
        document.querySelector(`[data-testid="page-${page}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }
</script>

<div class="app-shell">
  <TopBar
    {fileName}
    {dirty}
    canUndo={history.past.length > 0}
    canRedo={history.future.length > 0}
    {rendering}
    {exporting}
    exportDisabled={!result || !!result.issues.length}
    bind:exportMenu
    onOpen={open}
    onSave={save}
    onUndo={undo}
    onRedo={redo}
    onOpenGenerate={() => {
      instructions = project.instructions;
      modal = 'generate';
      error = '';
    }}
    onOpenImport={() => {
      jsonDraft = '';
      copied = false;
      modal = 'import';
      error = '';
    }}
    onExport={runExport}
  />

  <div class="workspace">
    {#if leftOpen}
      <Sidebar
        {project}
        {selected}
        bind:sidebar
        {fontFamily}
        {aiConnected}
        providerModel={provider.model}
        onSelectBlock={selectBlock}
        onEdit={edit}
        onEditLive={editLive}
        onSelectFont={selectFont}
        onOpenSettings={() => {
          apiKey = '';
          modal = 'settings';
          error = '';
        }}
      />
    {/if}

    <main class="canvas-area">
      <div class="canvas-toolbar">
        <div class="canvas-heading">
          <button
            class="panel-toggle {leftOpen ? 'active' : ''}"
            title={leftOpen ? 'Hide outline sidebar' : 'Show outline sidebar'}
            aria-label={leftOpen ? 'Hide outline sidebar' : 'Show outline sidebar'}
            onclick={() => (leftOpen = !leftOpen)}
          >
            <PanelLeft size={16} />
          </button>
          <div>
            <span class="eyebrow">THE STUDY DESK</span>
            <span class="canvas-subtitle">A little structure. A lot more clarity.</span>
          </div>
        </div>
        <div class="canvas-controls">
          <div class="zoom-control">
            <button title="Zoom out (Ctrl+-)" onclick={() => (zoom = Math.max(60, zoom - 10))}><ZoomOut size={15} /></button>
            <span>{zoom}%</span>
            <button title="Zoom in (Ctrl+=)" onclick={() => (zoom = Math.min(160, zoom + 10))}><ZoomIn size={15} /></button>
            <button class="zoom-fit" title="Reset zoom to 100% (Ctrl+0)" onclick={() => (zoom = 100)}>Fit</button>
          </div>
          <button
            class="panel-toggle {rightOpen ? 'active' : ''}"
            title={rightOpen ? 'Hide block editor' : 'Show block editor'}
            aria-label={rightOpen ? 'Hide block editor' : 'Show block editor'}
            onclick={() => (rightOpen = !rightOpen)}
          >
            <PanelRight size={16} />
          </button>
        </div>
      </div>

      {#if recovery}
        <div class="recovery-banner">
          <span>An editable recovery copy is available.</span>
          <button
            onclick={() => {
              try {
                void replace(parseProject(recovery)).catch(fail);
                status = 'Recovery restored';
              } catch (e) {
                fail(e);
              }
            }}
          >
            Restore
          </button>
          <button
            onclick={() => {
              recovery = '';
              recoveryReady = true;
              void backend.clearRecovery().catch(fail);
            }}
          >
            Dismiss
          </button>
        </div>
      {/if}

      {#if error && !modal}
        <div role="alert" class="error-banner">
          <span>{error}</span>
          <button aria-label="Dismiss error" onclick={() => (error = '')}><X size={16} /></button>
        </div>
      {/if}

      {#if result?.issues.length}
        <div class="issue-banner">
          {#each result.issues as issue (issue.blockId)}
            <button onclick={() => selectBlock(issue.blockId, true)}>{issue.blockId}: {issue.message}</button>
          {/each}
          <small>Fix these blocks before exporting.</small>
        </div>
      {/if}

      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class="pages-scroll"
        onclick={e => {
          if (!(e.target as Element).closest('[data-block-id]')) rightOpen = false;
        }}
      >
        <div class="pages" style:width="{zoom}%">
          {#if result}
            {#each result.pages as page, index (index)}
              <Page {page} {index} {selected} select={id => selectBlock(id)} />
            {/each}
          {:else}
            <div class="loading-state">
              <LoaderCircle class="spin" />
              <p>Preparing your study pages…</p>
            </div>
          {/if}
        </div>
      </div>
    </main>

    {#if rightOpen}
      <aside class="right-panel">
        <div class="inspector-heading">
          <span class="eyebrow">BLOCK EDITOR</span>
          <div class="button-row">
            <span class="edit-badge">LIVE</span>
            <button
              class="icon-button"
              title="Close block editor"
              aria-label="Close block editor"
              onclick={() => (rightOpen = false)}
            >
              <X size={15} />
            </button>
          </div>
        </div>
        {#if block}
          <div class="inspector-title">
            <h2>{blockNames[block.type]}</h2>
            <div class="button-row">
              <button
                class="icon-button"
                title="Move block up"
                disabled={selectedSection.blocks[0].id === block.id}
                onclick={() => moveBlock(-1)}
              >
                <ArrowUp size={16} />
              </button>
              <button
                class="icon-button"
                title="Move block down"
                disabled={selectedSection.blocks.at(-1)!.id === block.id}
                onclick={() => moveBlock(1)}
              >
                <ArrowDown size={16} />
              </button>
              <button
                class="icon-button danger"
                title="Delete block"
                disabled={selectedSection.blocks.length === 1}
                onclick={() => {
                  const nextId = selectedSection.blocks.find(b => b.id !== block!.id)!.id;
                  edit(p => {
                    const s = p.sections.find(s => s.id === selectedSection.id)!;
                    s.blocks = s.blocks.filter(b => b.id !== selected);
                  });
                  selected = nextId;
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
          <div class="inspector-scroll">
            {#key selectedSection.id + selectedSection.title}
              <label class="section-name">
                Section heading
                <input
                  value={selectedSection.title}
                  onblur={e => {
                    const val = e.currentTarget.value;
                    if (val && val !== selectedSection.title) {
                      edit(p => { p.sections.find(s => s.id === selectedSection.id)!.title = val; });
                    }
                  }}
                />
              </label>
            {/key}
            <BlockEditor
              {block}
              apply={next => {
                editLive(next.id, p => {
                  const s = p.sections.find(s => s.id === selectedSection.id)!;
                  s.blocks[s.blocks.findIndex(b => b.id === selected)] = next;
                });
              }}
            />
          </div>
        {:else}
          <p class="hint">Select a block on the page or in the outline.</p>
        {/if}
      </aside>
    {/if}
  </div>

  <footer class="statusbar">
    <span>
      {#if rendering || exporting || generating}
        <LoaderCircle size={13} class="spin" />
      {:else}
        <Check size={13} />
      {/if}
      <span role="status">{rendering ? 'Laying out your pages…' : status}</span>
    </span>
    <span>
      {result ? `${result.pages.length} pages · layout ${Math.round(result.duration)} ms` : 'Preparing'}
      <span class="footer-separator">|</span>Rendered locally
    </span>
  </footer>

  <input
    type="file"
    accept=".json"
    bind:this={fileInput}
    hidden
    onchange={async e => {
      const f = e.currentTarget.files?.[0];
      if (!f) return;
      try {
        const next = parseProject(await f.text());
        await replace(next, f.name);
        saved = JSON.stringify(next);
      } catch (err) {
        fail(err);
      }
      e.currentTarget.value = '';
    }}
  />

  <Modals
    bind:modal
    {project}
    bind:provider
    bind:apiKey
    bind:topic
    bind:instructions
    bind:jsonDraft
    {generating}
    {error}
    {copied}
    onClose={closeModal}
    onCopy={copy}
    onReplace={replace}
    onSaveInstructions={nextInstructions => {
      edit(p => { p.instructions = nextInstructions; });
      status = 'Study instructions saved to this project';
    }}
    onGenerate={generate}
    onCancelGenerate={() => backend.cancel().catch(fail)}
    onStatus={s => (status = s)}
    onFail={fail}
  />
</div>
