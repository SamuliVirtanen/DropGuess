<script>
    import { flip } from "svelte/animate";
    import { fade, slide, fly, scale } from "svelte/transition";
    import confetti from "canvas-confetti";
    import {
        Search,
        CheckCircle2,
        Lock,
        SkipForward,
        Crown,
        ExternalLink,
        Music,
    } from "lucide-svelte";
    import { searchSongs } from "./itunes.js";
    import { submitGuess, submitSkip } from "./roomService.js";
    import SnippetProgress from "./SnippetProgress.svelte";

    let { roomCode, roomData, myId, showProgress = true } = $props();

    const BREAKPOINTS = [1, 2, 4, 8, 15, 30];

    let query = $state("");
    let results = $state([]);
    let isSearching = $state(false);
    let debounceTimer;
    let searchSeq = 0;
    let lastCelebratedRound = 0;

    let round = $derived(roomData?.currentRound);
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let phase = $derived(round?.phase ?? "idle");
    let myGuess = $derived(roomData?.guesses?.[myId] ?? null);
    let myScore = $derived(roomData?.players?.[myId]?.score ?? 0);

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    // Reset search input on new snippet or round
    $effect(() => {
        snippetIndex;
        round?.roundNumber;
        query = "";
        results = [];
        isSearching = false;
    });

    // Fire a subtle confetti burst once per round when marked Correct
    $effect(() => {
        if (
            myGuess?.status === "correct" &&
            round?.roundNumber &&
            round.roundNumber !== lastCelebratedRound
        ) {
            lastCelebratedRound = round.roundNumber;
            confetti({
                particleCount: 45,
                spread: 60,
                origin: { y: 0.65 },
                colors: ["#38bdf8", "#22c55e", "#818cf8"],
            });
        }
    });

    function handleSearchInput(e) {
        query = e.target.value;
        clearTimeout(debounceTimer);

        if (query.trim().length < 2) {
            results = [];
            isSearching = false;
            return;
        }

        isSearching = true;
        const reqId = ++searchSeq;

        debounceTimer = setTimeout(async () => {
            try {
                const tracks = await searchSongs(query, 15);
                if (reqId === searchSeq) {
                    results = tracks;
                }
            } catch (err) {
                console.error(err);
            } finally {
                if (reqId === searchSeq) {
                    isSearching = false;
                }
            }
        }, 220);
    }

    async function handlePickSong(track) {
        await submitGuess(roomCode, myId, {
            snippetIndex,
            trackId: track.trackId,
            title: track.title,
            artist: track.artist,
        });
        results = [];
        query = "";
    }

    async function handleSkip() {
        await submitSkip(roomCode, myId, snippetIndex);
    }
</script>

<section class="card" in:fade={{ duration: 150 }}>
    {#if phase === "revealing" && round?.reveal?.albumArt}
        <div
            class="reveal-glow"
            style={`background-image: url(${round.reveal.albumArtFallback || round.reveal.albumArt})`}
        ></div>
    {/if}

    <div class="top-bar">
        <span>Round {round?.roundNumber ?? "-"}</span>
        <span class="score">{myScore} pts</span>
    </div>

    {#if !round}
        <p class="muted center">Waiting for host...</p>
    {:else if phase === "guessing"}
        {#if showProgress}
            <SnippetProgress
                breakpoints={BREAKPOINTS}
                {snippetIndex}
                playTrigger={round?.playTrigger ?? 0}
            />
        {/if}

        {#if myGuess?.status === "correct"}
            <div class="status-box success" in:fly={{ y: 8, duration: 200 }}>
                <CheckCircle2 size={24} />
                <strong>Correct</strong>
                <span class="pts-gain">+{myGuess.pointsEarned} pts</span>
            </div>
        {:else if myGuess?.status === "locked"}
            <div class="status-box locked" in:fly={{ y: 8, duration: 200 }}>
                <Lock size={20} />
                <strong>Locked in</strong>
                <p>{myGuess.title} — {myGuess.artist}</p>
            </div>
        {:else if myGuess?.status === "skipped"}
            <div class="status-box skipped" in:fly={{ y: 8, duration: 200 }}>
                <strong>Skipped</strong>
                <p>Waiting for next clip</p>
            </div>
        {:else}
            <div class="search-wrap">
                <div class="input-box">
                    <span class="search-icon"><Search size={17} /></span>
                    <input
                        type="text"
                        placeholder="Search song or artist..."
                        value={query}
                        oninput={handleSearchInput}
                        autocomplete="off"
                        class="search-input"
                    />
                    {#if isSearching}
                        <span class="spinner" aria-label="Searching"></span>
                    {/if}
                </div>

                {#if results.length > 0}
                    <ul
                        class="suggestions"
                        transition:slide={{ duration: 160 }}
                    >
                        {#each results as track (track.trackId)}
                            <li>
                                <button onclick={() => handlePickSong(track)}>
                                    {#if track.albumArtFallback}
                                        <img
                                            src={track.albumArtFallback}
                                            alt=""
                                            class="thumb"
                                            loading="lazy"
                                            referrerpolicy="no-referrer"
                                        />
                                    {:else}
                                        <span class="thumb placeholder">
                                            <Music size={16} />
                                        </span>
                                    {/if}
                                    <div class="track-meta">
                                        <strong>{track.title}</strong>
                                        <span>{track.artist}</span>
                                    </div>
                                </button>
                            </li>
                        {/each}
                    </ul>
                {/if}
            </div>

            <button class="btn secondary" onclick={handleSkip}>
                <SkipForward size={16} />
                <span>Skip</span>
            </button>
        {/if}
    {:else if phase === "revealing"}
        <div class="reveal" in:fade={{ duration: 200 }}>
            {#if round.reveal?.albumArt}
                <img
                    src={round.reveal.albumArt}
                    alt="Album cover"
                    class="cover"
                    referrerpolicy="no-referrer"
                    in:scale={{ duration: 220, start: 0.92 }}
                    onerror={(e) => {
                        const fallback = round.reveal?.albumArtFallback;
                        if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                        } else {
                            e.currentTarget.style.display = "none";
                        }
                    }}
                />
            {/if}
            <h2>{round.reveal?.title}</h2>
            <p class="artist">{round.reveal?.artist}</p>

            <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${round.reveal?.artist ?? ""} ${round.reveal?.title ?? ""}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                class="yt-link"
            >
                <span>Open on YouTube</span>
                <ExternalLink size={13} />
            </a>

            <div class="status-list">
                <h3>Leaderboard</h3>
                {#each players as p, i (p.id)}
                    <div
                        class="player-row rank-{i + 1}"
                        class:is-me={p.id === myId}
                        animate:flip={{ duration: 300 }}
                    >
                        <span class="name">
                            <span class="rank">
                                {#if i === 0}
                                    <Crown size={15} />
                                {:else}
                                    #{i + 1}
                                {/if}
                            </span>
                            {p.name}
                        </span>
                        <strong class="pts">{p.score} pts</strong>
                    </div>
                {/each}
            </div>

            <p class="muted center">Waiting for next round...</p>
        </div>
    {/if}
</section>

<style>
    .reveal-glow {
        position: absolute;
        inset: -20px;
        background-size: cover;
        background-position: center;
        filter: blur(55px) saturate(1.4);
        opacity: 0.22;
        pointer-events: none;
        z-index: 0;
    }

    .card > :not(.reveal-glow) {
        position: relative;
        z-index: 1;
    }

    .top-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 0.9rem;
        font-weight: 700;
        color: var(--muted);
    }

    .score {
        color: var(--accent);
        background: rgba(56, 189, 248, 0.12);
        padding: 0.25rem 0.7rem;
        border-radius: 999px;
        font-size: 0.84rem;
    }

    /* 5-step snippet bar */
    .steps {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 0.4rem;
    }

    .step {
        text-align: center;
        padding: 0.4rem 0;
        border-radius: 10px;
        font-size: 0.8rem;
        font-weight: 700;
        background: rgba(7, 11, 20, 0.6);
        border: 1px solid var(--border);
        color: #64748b;
        transition: all 0.2s ease;
    }

    .step.passed {
        color: var(--muted);
        background: rgba(56, 189, 248, 0.08);
        border-color: rgba(56, 189, 248, 0.2);
    }

    .step.active {
        color: #06101f;
        background: var(--accent);
        border-color: var(--accent);
        box-shadow: 0 0 14px var(--accent-glow);
    }

    .search-wrap {
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
    }

    .input-box {
        position: relative;
        display: flex;
        align-items: center;
    }

    .search-icon {
        position: absolute;
        left: 14px;
        color: #64748b;
        display: flex;
        pointer-events: none;
    }

    .search-input {
        padding-left: 2.6rem;
        padding-right: 2.5rem;
    }

    .spinner {
        position: absolute;
        right: 14px;
        width: 16px;
        height: 16px;
        border: 2px solid var(--border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: spin 0.6s linear infinite;
    }

    @keyframes spin {
        to {
            transform: rotate(360deg);
        }
    }

    .suggestions {
        list-style: none;
        padding: 0;
        margin: 0;
        background: rgba(7, 11, 20, 0.9);
        border: 1px solid var(--border-top);
        border-radius: 14px;
        max-height: 260px;
        overflow-y: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
    }

    .suggestions li + li {
        border-top: 1px solid var(--border);
    }

    .suggestions button {
        width: 100%;
        min-height: 58px;
        text-align: left;
        background: transparent;
        color: var(--text);
        border: none;
        padding: 0.6rem 0.8rem;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        cursor: pointer;
        transition: background-color 0.12s ease;
    }

    .suggestions button:hover,
    .suggestions button:active {
        background: var(--surface-2);
    }

    .thumb {
        width: 40px;
        height: 40px;
        border-radius: 8px;
        object-fit: cover;
        flex-shrink: 0;
        background: var(--surface-2);
    }

    .thumb.placeholder {
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--muted);
    }

    .track-meta {
        display: flex;
        flex-direction: column;
        gap: 0.12rem;
        min-width: 0;
    }

    .track-meta strong {
        font-size: 0.92rem;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-meta span {
        font-size: 0.8rem;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .status-box {
        padding: 1.2rem 1rem;
        border-radius: 14px;
        background: rgba(7, 11, 20, 0.7);
        border: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.35rem;
        text-align: center;
    }

    .status-box p {
        margin: 0;
        font-size: 0.88rem;
        color: var(--muted);
    }

    .status-box.success {
        border-color: rgba(34, 197, 94, 0.45);
        background: rgba(34, 197, 94, 0.1);
        color: #4ade80;
    }

    .pts-gain {
        font-size: 0.92rem;
        font-weight: 700;
        color: #86efac;
    }

    .status-box.locked {
        border-color: rgba(56, 189, 248, 0.4);
        color: var(--accent);
    }

    .status-box.skipped {
        color: var(--muted);
    }

    .reveal {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.75rem;
        text-align: center;
    }

    .reveal h2 {
        margin: 0.25rem 0 0;
        font-size: 1.3rem;
        letter-spacing: -0.3px;
    }

    .cover {
        width: 184px;
        height: 184px;
        border-radius: 16px;
        object-fit: cover;
        border: 1px solid rgba(255, 255, 255, 0.15);
        box-shadow: 0 16px 36px rgba(0, 0, 0, 0.55);
    }

    .artist {
        margin: -0.35rem 0 0;
        color: var(--accent);
        font-size: 1rem;
        font-weight: 600;
    }

    .yt-link {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.48rem 1rem;
        background: rgba(239, 68, 68, 0.15);
        color: #f87171;
        border: 1px solid rgba(239, 68, 68, 0.32);
        text-decoration: none;
        border-radius: 999px;
        font-size: 0.82rem;
        font-weight: 600;
    }

    .status-list {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        text-align: left;
    }

    .status-list h3 {
        margin: 0.25rem 0;
        font-size: 0.75rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .player-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.72rem 0.95rem;
        border-radius: 12px;
        font-size: 0.92rem;
    }

    .player-row.is-me {
        border-color: rgba(56, 189, 248, 0.45);
        background: rgba(56, 189, 248, 0.1);
    }

    .player-row.rank-1 {
        border-color: rgba(250, 204, 21, 0.35);
        background: rgba(250, 204, 21, 0.07);
    }

    .player-row.rank-1 .rank {
        color: #facc15;
    }

    .player-row.rank-2 .rank {
        color: #cbd5e1;
    }

    .player-row.rank-3 .rank {
        color: #fb923c;
    }

    .name {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-weight: 600;
    }

    .rank {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--muted);
        font-size: 0.82rem;
        font-weight: 700;
        min-width: 24px;
    }

    .pts {
        color: var(--accent);
        font-size: 0.9rem;
    }

    .muted {
        color: var(--muted);
        font-size: 0.88rem;
        margin: 0;
    }

    .center {
        text-align: center;
    }
</style>
