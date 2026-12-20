<script>
    import { scale } from "svelte/transition";
    import { cubicOut } from "svelte/easing";
    import {
        CheckCircle2,
        Lock,
        XCircle,
        MinusCircle,
        AlertCircle,
        Flame,
    } from "lucide-svelte";
    import { t } from "../i18n/i18n.svelte.js";

    let {
        title = "",
        mode = "guessing", // 'guessing' | 'bluffing' | 'voting'
        players = [],
        guesses = {},
        votes = {},
        myId = "",
        showScore = false,
        isTurnBased = false,
        activePlayerId = null,
        topBorder = false,
        mobileHidden = false,
    } = $props();
</script>

<div
    class="status-list"
    class:top-border={topBorder}
    class:mobile-hidden={mobileHidden}
>
    <h3>{title || t("game.players")}</h3>
    {#each players as p (p.id)}
        {@const g = guesses[p.id]}
        {@const v = votes[p.id]}
        {@const isMe = p.id === myId}
        {@const isActiveTurn =
            mode !== "guessing" || !isTurnBased || p.id === activePlayerId}
        {@const pillKey =
            mode === "voting"
                ? v?.optionId
                    ? "voted"
                    : "thinking"
                : mode === "bluffing"
                  ? (g?.status ?? "thinking")
                  : isActiveTurn
                    ? `${g?.status ?? "thinking"}_${g?.wrongAt ?? ""}`
                    : "waiting"}
        <div class="player-row" class:is-me={isMe}>
            <span class="name">
                <span class="player-name-text">{p.name}</span>
                {#if (p.streak ?? 0) >= 2}
                    <span class="streak-badge" title="Streak">
                        <Flame size={11} />
                        <span>{p.streak}x</span>
                    </span>
                {/if}
                {#if isMe}
                    <span class="you-tag">{t("game.you")}</span>
                {/if}
                {#if showScore}
                    <small>{p.score}p</small>
                {/if}
            </span>

            {#key pillKey}
                {#if mode === "voting"}
                    <span
                        class="pill {v?.optionId ? 'correct' : 'thinking'}"
                        in:scale={{
                            duration: 160,
                            start: 0.84,
                            easing: cubicOut,
                        }}
                    >
                        {#if v?.optionId}
                            <CheckCircle2 size={13} />
                            <span>{t("game.voted")}</span>
                        {:else}
                            <span>...</span>
                        {/if}
                    </span>
                {:else if mode === "bluffing"}
                    <span
                        class="pill {g?.status ?? 'thinking'}"
                        in:scale={{
                            duration: 160,
                            start: 0.84,
                            easing: cubicOut,
                        }}
                    >
                        {#if g?.status === "bluff_locked"}
                            <Lock size={13} />
                            <span>{t("game.ready")}</span>
                        {:else if g?.status === "too_real" || g?.status === "duplicate_bluff"}
                            <AlertCircle size={13} />
                            <span>Retrying</span>
                        {:else if g?.status === "skipped"}
                            <MinusCircle size={13} />
                            <span>{t("game.skip")}</span>
                        {:else}
                            <span>...</span>
                        {/if}
                    </span>
                {:else if isActiveTurn}
                    <span
                        class="pill {g?.status ?? 'thinking'}"
                        in:scale={{
                            duration: 160,
                            start: 0.84,
                            easing: cubicOut,
                        }}
                    >
                        {#if g?.status === "correct"}
                            <CheckCircle2 size={13} />
                            <span>
                                {g.rank ? `#${g.rank} ` : ""}+{g.pointsEarned}p
                            </span>
                        {:else if g?.status === "locked"}
                            <Lock size={13} />
                            <span>{t("game.locked")}</span>
                        {:else if g?.status === "wrong" || g?.status === "wrong_locked"}
                            <XCircle size={13} />
                            <span>{t("game.wrong")}</span>
                        {:else if g?.status === "skipped"}
                            <MinusCircle size={13} />
                            <span>{t("game.skip")}</span>
                        {:else}
                            <span>...</span>
                        {/if}
                    </span>
                {:else}
                    <span
                        class="pill thinking"
                        in:scale={{
                            duration: 160,
                            start: 0.84,
                            easing: cubicOut,
                        }}
                    >
                        <span>{t("game.waiting")}</span>
                    </span>
                {/if}
            {/key}
        </div>
    {/each}
</div>

<style>
    .status-list {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        text-align: left;
    }

    .status-list.top-border {
        margin-top: 0.4rem;
        padding-top: 0.75rem;
        border-top: 1px solid var(--border);
    }

    .status-list h3 {
        margin: 0.15rem 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    @media (max-width: 640px) {
        .status-list.mobile-hidden {
            display: none;
        }
    }

    .player-row {
        contain: layout style;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.6rem;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.65rem 0.9rem;
        border-radius: 12px;
        font-size: 0.9rem;
    }

    .player-row.is-me {
        background: linear-gradient(
            90deg,
            rgba(56, 189, 248, 0.18),
            rgba(56, 189, 248, 0.08)
        );
        border: 1.5px solid rgba(56, 189, 248, 0.72);
    }

    .player-row.is-me .player-name-text {
        color: #ffffff;
        font-weight: 700;
    }

    .name {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        font-weight: 600;
        min-width: 0;
    }

    .player-name-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .name small {
        color: var(--muted);
        font-weight: 500;
    }

    .streak-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.15rem;
        padding: 0.12rem 0.42rem;
        border-radius: 999px;
        background: rgba(251, 146, 60, 0.2);
        border: 1px solid rgba(251, 146, 60, 0.45);
        color: #fb923c;
        font-size: 0.68rem;
        font-weight: 800;
        flex-shrink: 0;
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

    .pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.26rem 0.62rem;
        border-radius: 999px;
        flex-shrink: 0;
    }

    .pill.thinking {
        background: var(--surface-2);
        color: var(--muted);
    }

    .pill.wrong,
    .pill.wrong_locked {
        background: rgba(239, 68, 68, 0.18);
        color: #f87171;
    }

    .pill.locked,
    .pill.bluff_locked {
        background: rgba(56, 189, 248, 0.16);
        color: var(--accent);
    }

    .pill.too_real,
    .pill.duplicate_bluff {
        background: rgba(250, 204, 21, 0.18);
        color: #facc15;
    }

    .pill.skipped {
        background: var(--surface-2);
        color: #64748b;
    }

    .pill.correct {
        background: rgba(34, 197, 94, 0.18);
        color: #4ade80;
    }
</style>
