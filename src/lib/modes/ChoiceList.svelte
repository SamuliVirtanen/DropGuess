<script>
    let {
        options = [],
        showArtists = true,
        compact = false,
        ownAuthorId = null,
        onSelect,
    } = $props();
</script>

<div class="choice-list" class:compact>
    {#each options as option, idx (option.id)}
        {@const isMine = Boolean(ownAuthorId) && option.authorId === ownAuthorId}
        <button
            type="button"
            class="choice-btn"
            class:own-bluff={isMine}
            disabled={isMine}
            onclick={() => onSelect?.(option)}
        >
            <span class="choice-letter">
                {String.fromCharCode(65 + idx)}
            </span>
            <div class="choice-copy">
                <strong>{option.title}</strong>
                {#if showArtists && option.artist}
                    <span>{option.artist}</span>
                {/if}
            </div>
            {#if isMine}
                <span class="own-tag">Your Bluff</span>
            {/if}
        </button>
    {/each}
</div>

<style>
    .choice-list {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .choice-list.compact {
        gap: 0.4rem;
    }

    .choice-btn {
        contain: layout style;
        width: 100%;
        min-height: 52px;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.6rem 0.8rem;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.78);
        color: var(--text);
        text-align: left;
        cursor: pointer;
        user-select: none;
        flex-shrink: 0;
        -webkit-tap-highlight-color: transparent;
        transition:
            border-color 0.14s ease,
            background-color 0.14s ease,
            transform 0.1s ease;
    }

    .choice-list.compact .choice-btn {
        min-height: 46px;
        padding: 0.48rem 0.72rem;
        gap: 0.65rem;
    }

    .choice-btn:hover:not(:disabled) {
        border-color: rgba(56, 189, 248, 0.45);
    }

    .choice-btn:active:not(:disabled) {
        transform: scale(0.985);
        border-color: rgba(56, 189, 248, 0.65);
        background: rgba(56, 189, 248, 0.14);
    }

    .choice-btn.own-bluff {
        opacity: 0.62;
        cursor: default;
        border-style: dashed;
        border-color: rgba(168, 85, 247, 0.4);
    }

    .own-tag {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 0.18rem 0.55rem;
        border-radius: 999px;
        background: rgba(168, 85, 247, 0.18);
        color: #c084fc;
        flex-shrink: 0;
    }

    .choice-letter {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        background: var(--surface-2);
        border: 1px solid var(--border);
        color: var(--accent);
        font-size: 0.78rem;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .choice-list.compact .choice-letter {
        width: 25px;
        height: 25px;
        font-size: 0.74rem;
    }

    .choice-copy {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .choice-copy strong {
        font-size: 0.92rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .choice-copy span {
        font-size: 0.78rem;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
</style>
