<script>
  import BlockEditor from './BlockEditor.svelte';
  let { blocks = $bindable([]), pending = $bindable({}) } = $props();
</script>
<div class="suggestion-list">
  {#each blocks as block, index (block.id)}
    <details open={blocks.length < 4}>
      <summary>{index + 1}. {block.type}</summary>
      <BlockEditor {block} bind:pendingBlocks={pending} apply={next => { blocks = blocks.map(b => b.id === next.id ? next : b); }} />
    </details>
  {/each}
</div>
