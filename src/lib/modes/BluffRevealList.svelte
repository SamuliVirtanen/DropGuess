<script>
    let {
        title = "Bluff Breakdown",
        options = [],
        players = [],
        votes = {},
        myId = "",
    } = $props();
</script>

{#if options.length > 0}
    <div class="bluff-reveal-wrap">
        <h3>{title}</h3>
        <div class="bluff-reveal-list">
            {#each options as opt (opt.id)}
                {@const isReal = opt.id === "real"}
                {@const isMyBluff = opt.authorId === myId}
                {@const voters = players.filter(
                    (pl) => votes[pl.id]?.optionId === opt.id,
                )}
                <div
                    class="bluff-reveal-card"
                    class:is-real={isReal}
                    class:is-my-bluff={isMyBluff}
                >
                    <div class="bluff-card-top">
                        <div class="bluff-track-col">
                            <strong>{opt.title}</strong>
                            {#if opt.artist}
                                <span>{opt.artist}</span>
                            {/if}
                        </div>
                        <span class="bluff-origin" class:real-tag={isReal}>
                            {isReal
                                ? "REAL SONG"
                                : isMyBluff
                                  ? "Your Bluff"
                                  : `Bluff by ${opt.authorName}`}
                        </span>
                    </div>
                    {#if voters.length > 0}
                        <div class="voter-row">
                            <span class="voter-label">Votes:</span>
                            {#each voters as v (v.id)}
                                <span
                                    class="voter-chip"
                                    class:is-me={v.id === myId}
                                >
                                    {v.id === myId ? `${v.name} (You)` : v.name}
                                </span>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/each}
        </div>
    </div>
{/if}

<style>
    .bluff-reveal-wrap {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        text-align: left;
    }

    .bluff-reveal-wrap h3 {
        margin: 0.15rem 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .bluff-reveal-list {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .bluff-reveal-card {
        contain: layout style;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        padding: 0.7rem 0.9rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
    }

    .bluff-reveal-card.is-my-bluff {
        border-color: rgba(56, 189, 248, 0.55);
        background: rgba(56, 189, 248, 0.1);
    }

    .bluff-reveal-card.is-real {
        background: rgba(34, 197, 94, 0.13);
        border-color: rgba(34, 197, 94, 0.42);
    }

    .bluff-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.6rem;
    }

    .bluff-track-col {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .bluff-track-col strong {
        font-size: 0.9rem;
        color: var(--text);
    }

    .bluff-track-col span {
        font-size: 0.76rem;
        color: var(--muted);
    }

    .bluff-origin {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 0.18rem 0.55rem;
        border-radius: 999px;
        background: rgba(168, 85, 247, 0.16);
        color: #c084fc;
        flex-shrink: 0;
    }

    .bluff-origin.real-tag {
        background: rgba(34, 197, 94, 0.2);
        color: #4ade80;
    }

    .voter-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.35rem;
    }

    .voter-label {
        font-size: 0.72rem;
        color: var(--muted);
    }

    .voter-chip {
        font-size: 0.72rem;
        font-weight: 600;
        padding: 0.12rem 0.5rem;
        border-radius: 999px;
        background: var(--surface-2);
        color: var(--text);
    }

    .voter-chip.is-me {
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
    }
</style>
