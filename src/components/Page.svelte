<script>
  /**
   * @typedef {import('../render.js').RenderPage} RenderPage
   */

  /**
   * @type {{
      page: RenderPage;
      index: number;
      selected: string;
      select: (id: string) => void;
    }}
   */
  let { page, index, selected, select } = $props();
  /** @type {HTMLDivElement | null} */
  let ref = $state(null);
  let visible = $state(false);
  $effect(() => {
      if (index === 0)
          visible = true;
  });
  $effect(() => {
      if (!ref)
          return;
      const observer = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; }, { rootMargin: '500px' });
      observer.observe(ref);
      return () => observer.disconnect();
  });
  $effect(() => {
      void visible;
      void page;
      const sel = selected;
      ref?.querySelectorAll('[data-block-id]').forEach(g => {
          g.classList.toggle('selected-block', g.getAttribute('data-block-id') === sel);
      });
  });
  /**
   * @param {MouseEvent} e
   */
  function handleClick(e) {
      const group = (/** @type {Element} */
      (e.target)).closest('[data-block-id]');
      const blockId = group?.getAttribute('data-block-id');
      if (blockId)
          select(blockId);
  }
  export {};
</script>

<div class="page-item">
  <div class="page-meta">
    <span>PAGE {String(index + 1).padStart(2, '0')}</span>
    <span>A4 · LANDSCAPE</span>
  </div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    bind:this={ref}
    class="paper"
    data-testid="page-{index}"
    onclick={handleClick}
  >
    {@html visible ? page.svg : ''}
  </div>
</div>
