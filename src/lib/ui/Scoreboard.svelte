<script>
    import { flip } from "svelte/animate";
    import { Crown, CheckCircle2, XCircle, MinusCircle } from "lucide-svelte";

    let {
        title = "Scores",
        players = [],
        guesses = {},
        myId = "",
        gameMode = "classic",
        detailed = false,
    } = $props();
</script>

<div class="scoreboard">
    <h3>{title}</h3>
    {#each players as p, i (p.id)}
        {@const g = guesses[p.id]}
        {@const isMe = p.id === myId}
        <div
            class="score-row rank-{i + 1}"
            class:is-me={isMe}
            animate:flip={{ duration: 280 }}
        >
            <div class="info-col">
                <span class="name">
                    <span class="rank">
                        {#if i === 0}
                            <Crown size={15} />
                        {:else}
                            #{i + 1}
                        {/if}
                    </span>
                    <span class="player-name-text">{p.name}</span>
                    {#if isMe}
                        <span class="you-tag">You</span>
                    {/if}
                </span>

                {#if gameMode === "yearGuess" && typeof g?.year === "number"}
                    <span class="sub-info">
                        {detailed ? `Guessed ${g.year}` : g.year} ({g.yearDiff === 0
                            ? "Exact!"
                            : detailed
                              ? `${g.yearDiff} ${g.yearDiff === 1 ? "yr" : "yrs"} off`
                              : `${g.yearDiff}y off`})
                    </span>
                {:else if detailed && gameMode === "bluff" && g?.bluffFooledNames?.length > 0}
                    <span class="sub-info">
                        Fooled: {g.bluffFooledNames.join(", ")}
                    </span>
                {:else if detailed && (g?.outcome === "wrong" || g?.outcome === "partial") && g?.title}
                    <span class="sub-info">
                        Guessed: {g.title}{g.artist ? ` — ${g.artist}` : ""}
                    </span>
                {/if}
            </div>

            <div class="score-end">
                {#if detailed}
                    {#if g?.outcome === "correct"}
                        <span class="pill correct">
                            <CheckCircle2 size={12} />
                            <span>+{g.pointsEarned}p</span>
                        </span>
                    {:else if g?.outcome === "partial"}
                        <span class="pill partial">
                            <CheckCircle2 size={12} />
                            <span>+{g.pointsEarned}p</span>
                        </span>
                    {:else if g?.outcome === "wrong"}
                        <span class="pill wrong">
                            <XCircle size={12} />
                            <span>Wrong</span>
                        </span>
                    {:else if g?.outcome === "skipped"}
                        <span class="pill skipped">
                            <MinusCircle size={12} />
                            <span>Skip</span>
                        </span>
                    {/if}
                {:else if g?.outcome === "correct"}
                    <span class="mini-delta correct">+{g.pointsEarned}p</span>
                {:else if g?.outcome === "partial"}
                    <span class="mini-delta partial">+{g.pointsEarned}p</span>
                {:else if g?.outcome === "wrong"}
                    <span class="mini-delta wrong">0p</span>
                {/if}
                <strong class="pts">{p.score}p</strong>
            </div>
        </div>
    {/each}
</div>

<style>
    .scoreboard {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        text-align: left;
    }

    .scoreboard h3 {
        margin: 0.15rem 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .score-row {
        contain: layout style;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.6rem;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.7rem 0.92rem;
        border-radius: 12px;
        font-size: 0.9rem;
    }

    .score-row.rank-1 {
        border-color: rgba(250, 204, 21, 0.35);
        background: rgba(250, 204, 21, 0.07);
    }

    .score-row.rank-1 .rank {
        color: #facc15;
    }

    .score-row.rank-2 .rank {
        color: #cbd5e1;
    }

    .score-row.rank-3 .rank {
        color: #fb923c;
    }

    .score-row.is-me {
        background: linear-gradient(
            90deg,
            rgba(56, 189, 248, 0.18),
            rgba(56, 189, 248, 0.08)
        );
        border: 1.5px solid rgba(56, 189, 248, 0.75);
    }

    .score-row.is-me .player-name-text {
        color: #ffffff;
        font-weight: 700;
    }

    .info-col {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .name {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-weight: 600;
        min-width: 0;
    }

    .player-name-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .sub-info {
        font-size: 0.73rem;
        color: var(--muted);
        margin-top: 0.14rem;
        padding-left: 1.8rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .rank {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--muted);
        font-size: 0.8rem;
        font-weight: 700;
        min-width: 22px;
    }

    .you-tag {
        display: inline-flex;
        align-items: center;
        padding: 0.12rem 0.48rem;
        border-radius: 999px;
        background: rgba(56, 189, 248, 0.22);
        border: 1px solid rgba(56, 189, 248, 0.45);
        color: var(--accent);
        font-size: 0.66rem;
        font-weight: 800;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        flex-shrink: 0;
    }

    .score-end {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-shrink: 0;
    }

    .pts {
        color: var(--accent);
        font-size: 0.9rem;
        min-width: 44px;
        text-align: right;
    }

    .pill {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        font-size: 0.74rem;
        font-weight: 600;
        padding: 0.24rem 0.6rem;
        border-radius: 999px;
    }

    .pill.correct,
    .mini-delta.correct {
        background: rgba(34, 197, 94, 0.18);
        color: #4ade80;
    }

    .pill.partial,
    .mini-delta.partial {
        background: rgba(250, 204, 21, 0.18);
        color: #facc15;
    }

    .pill.wrong,
    .mini-delta.wrong {
        background: rgba(239, 68, 68, 0.18);
        color: #f87171;
    }

    .pill.skipped {
        background: var(--surface-2);
        color: #64748b;
    }

    .mini-delta {
        font-size: 0.74rem;
        font-weight: 700;
        padding: 0.15rem 0.5rem;
        border-radius: 999px;
    }
</style>
