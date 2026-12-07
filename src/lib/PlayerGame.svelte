<script>
    import { fade, scale } from "svelte/transition";
    import {
        Search,
        CheckCircle2,
        Lock,
        MinusCircle,
        ExternalLink,
        Crown,
        Zap,
        XCircle,
        Loader2,
    } from "lucide-svelte";
    import { searchSongs } from "./itunes.js";
    import { submitGuess, submitSkip } from "./roomService.js";
    import SnippetProgress from "./SnippetProgress.svelte";
    import AlbumCover from "./AlbumCover.svelte";

    let { roomCode, roomData, myId, showProgress = true } = $props();

    const BREAKPOINTS = [1, 2, 4, 8, 15, 30];
    const POINTS = [1000, 800, 600, 400, 200, 100];

    let searchQuery = $state("");
    let suggestions = $state([]);
    let isSearching = $state(false);
    let showSkipConfirm = $state(false);
    let debounceTimer;
    let activeController = null;

    // Guard against accidental taps while scrolling suggestions on mobile
    let touchStartY = 0;
    let touchMoved = false;

    // Track last round/snippet so other players' guesses never clear your input
    let lastRoundKey = "";

    let round = $derived(roomData?.currentRound);
    let phase = $derived(round?.phase ?? "idle");
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let gameMode = $derived(roomData?.meta?.settings?.gameMode ?? "classic");
    let raceRule = $derived(roomData?.meta?.settings?.raceRule ?? "ranked");
    let myGuess = $derived(roomData?.guesses?.[myId] ?? null);
    let guesses = $derived(roomData?.guesses ?? {});
    let myScore = $derived(roomData?.players?.[myId]?.score ?? 0);

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    $effect(() => {
        const key = `${round?.roundNumber ?? 0}-${snippetIndex}-${round?.playTrigger && snippetIndex === 0 ? "start" : ""}`;
        const roundSnippetKey = `${round?.roundNumber ?? 0}-${snippetIndex}`;
        if (roundSnippetKey !== lastRoundKey) {
            lastRoundKey = roundSnippetKey;
            clearTimeout(debounceTimer);
            activeController?.abort();
            searchQuery = "";
            suggestions = [];
            isSearching = false;
            showSkipConfirm = false;
        }
    });

    function handleSearchInput(e) {
        searchQuery = e.target.value;
        clearTimeout(debounceTimer);
        activeController?.abort();

        if (searchQuery.trim().length < 4) {
            suggestions = [];
            isSearching = false;
            return;
        }

        debounceTimer = setTimeout(async () => {
            const controller = new AbortController();
            activeController = controller;
            isSearching = true;
            try {
                suggestions = await searchSongs(
                    searchQuery,
                    10,
                    controller.signal,
                );
            } catch (err) {
                if (err?.name !== "AbortError") {
                    suggestions = [];
                }
            } finally {
                if (activeController === controller) {
                    isSearching = false;
                }
            }
        }, 300);
    }

    function handleTouchStart(e) {
        touchStartY = e.touches[0]?.clientY ?? 0;
        touchMoved = false;
    }

    function handleTouchMove(e) {
        const currentY = e.touches[0]?.clientY ?? 0;
        if (Math.abs(currentY - touchStartY) > 8) {
            touchMoved = true;
        }
    }

    async function selectTrack(track) {
        if (touchMoved) {
            touchMoved = false;
            return;
        }
        clearTimeout(debounceTimer);
        activeController?.abort();
        searchQuery = "";
        suggestions = [];
        isSearching = false;
        showSkipConfirm = false;
        await submitGuess(roomCode, myId, {
            snippetIndex,
            trackId: track.trackId,
            title: track.title,
            artist: track.artist,
        });
    }

    async function confirmSkip() {
        clearTimeout(debounceTimer);
        activeController?.abort();
        showSkipConfirm = false;
        searchQuery = "";
        suggestions = [];
        isSearching = false;
        await submitSkip(roomCode, myId, snippetIndex);
    }
</script>

<section class="card" in:fade={{ duration: 150 }}>
    {#if phase === "idle" || !round}
        <div class="waiting">
            <h2>Get ready!</h2>
            <p>Waiting for host...</p>
        </div>
    {:else if phase === "guessing"}
        {#if myGuess?.status === "correct" && myGuess?.reveal}
            <div class="reveal" in:fade={{ duration: 200 }}>
                <div class="solved-pill">
                    <CheckCircle2 size={15} />
                    <span>
                        {myGuess.rank
                            ? `#${myGuess.rank} `
                            : ""}+{myGuess.pointsEarned}p
                    </span>
                </div>

                {#if myGuess.reveal.albumArt}
                    <AlbumCover
                        src={round.reveal?.albumArt}
                        fallback={round.reveal?.albumArtFallback}
                        size={184}
                    />
                {/if}

                <h2>{myGuess.reveal.title}</h2>
                <p class="artist">{myGuess.reveal.artist}</p>
                <p class="sub-wait">Waiting...</p>
            </div>
        {:else}
            <div class="header-row">
                <span class="round-tag">#{round.roundNumber}</span>
                {#if gameMode === "race"}
                    <span class="badge race-badge">
                        <Zap size={12} />
                        <span>
                            {raceRule === "first" ? "First Wins" : "Race"}
                        </span>
                    </span>
                {:else}
                    <span class="badge">{POINTS[snippetIndex]}p</span>
                {/if}
            </div>

            {#if showProgress && gameMode === "classic"}
                <SnippetProgress
                    breakpoints={BREAKPOINTS}
                    {snippetIndex}
                    playTrigger={round?.playTrigger ?? 0}
                />
            {/if}

            {#if myGuess?.status === "locked"}
                <div
                    class="locked-box"
                    in:scale={{ duration: 160, start: 0.96 }}
                >
                    <Lock size={18} />
                    <div>
                        <strong>
                            {gameMode === "race" ? "Checking..." : "Locked"}
                        </strong>
                        <p>{myGuess.title} — {myGuess.artist}</p>
                    </div>
                </div>
            {:else if myGuess?.status === "skipped"}
                <div
                    class="locked-box muted"
                    in:scale={{ duration: 160, start: 0.96 }}
                >
                    <MinusCircle size={18} />
                    <div>
                        <strong>Skipped</strong>
                        <p>Waiting...</p>
                    </div>
                </div>
            {:else}
                {#if myGuess?.status === "wrong" && gameMode === "race"}
                    <div class="wrong-banner" in:fade={{ duration: 120 }}>
                        <XCircle size={15} />
                        <span>Nope! Try again</span>
                    </div>
                {/if}

                <div class="search-wrap">
                    <div class="input-box">
                        {#if isSearching}
                            <Loader2 size={16} class="search-icon spin" />
                        {:else}
                            <Search size={16} class="search-icon" />
                        {/if}
                        <input
                            type="text"
                            placeholder="Song or artist..."
                            value={searchQuery}
                            oninput={handleSearchInput}
                            autocomplete="off"
                        />
                    </div>

                    {#if suggestions.length > 0}
                        <ul
                            class="results"
                            ontouchstart={handleTouchStart}
                            ontouchmove={handleTouchMove}
                        >
                            {#each suggestions as track (track.trackId)}
                                <li>
                                    <button
                                        type="button"
                                        class="result-item"
                                        onclick={() => selectTrack(track)}
                                    >
                                        {#if track.albumArtFallback}
                                            <img
                                                src={track.albumArtFallback}
                                                alt=""
                                                referrerpolicy="no-referrer"
                                            />
                                        {/if}
                                        <div class="track-info">
                                            <strong>{track.title}</strong>
                                            <span>{track.artist}</span>
                                        </div>
                                    </button>
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </div>

                <button
                    class="btn secondary skip-btn"
                    onclick={() => (showSkipConfirm = true)}
                >
                    <MinusCircle size={15} />
                    <span>Skip</span>
                </button>
            {/if}
        {/if}
        {#if showProgress}
            <div class="status-list">
                <h3>Players</h3>
                {#each players as p (p.id)}
                    {@const g = guesses[p.id]}
                    <div class="player-row" class:is-me={p.id === myId}>
                        <span class="p-name">{p.name}</span>
                        <span class="pill {g?.status ?? 'thinking'}">
                            {#if g?.status === "correct"}
                                <CheckCircle2 size={13} />
                                <span>
                                    {g.rank
                                        ? `#${g.rank} `
                                        : ""}+{g.pointsEarned}p
                                </span>
                            {:else if g?.status === "locked"}
                                <Lock size={13} />
                                <span>Locked</span>
                            {:else if g?.status === "skipped"}
                                <MinusCircle size={13} />
                                <span>Skip</span>
                            {:else}
                                <span>...</span>
                            {/if}
                        </span>
                    </div>
                {/each}
            </div>
        {/if}
    {:else if phase === "revealing"}
        <div class="reveal" in:fade={{ duration: 200 }}>
            {#if round.reveal?.winnerName}
                <div class="solved-pill">
                    <Zap size={14} />
                    <span>{round.reveal.winnerName} +1000p</span>
                </div>
            {/if}

            {#if round.reveal?.albumArt}
                <AlbumCover
                    src={round.reveal?.albumArt}
                    fallback={round.reveal?.albumArtFallback}
                    size={184}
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
                <span>YouTube</span>
                <ExternalLink size={13} />
            </a>

            <div class="my-score">Score: <strong>{myScore}p</strong></div>

            <div class="leaderboard">
                <h3>Scores</h3>
                {#each players as p, i (p.id)}
                    <div class="lb-row" class:is-me={p.id === myId}>
                        <span class="lb-name">
                            <span class="rank">
                                {#if i === 0}
                                    <Crown size={14} />
                                {:else}
                                    #{i + 1}
                                {/if}
                            </span>
                            {p.name}
                        </span>
                        <strong>{p.score}p</strong>
                    </div>
                {/each}
            </div>
        </div>
    {/if}

    {#if showSkipConfirm}
        <div class="modal-backdrop" transition:fade={{ duration: 120 }}>
            <div
                class="modal"
                transition:scale={{ duration: 150, start: 0.96 }}
            >
                <h3>Skip?</h3>
                <p>You won't be able to guess this clip.</p>
                <div class="modal-actions">
                    <button
                        class="btn secondary"
                        onclick={() => (showSkipConfirm = false)}
                    >
                        Cancel
                    </button>
                    <button class="btn danger" onclick={confirmSkip}>
                        Skip
                    </button>
                </div>
            </div>
        </div>
    {/if}
</section>

<style>
    .waiting {
        text-align: center;
        padding: 1rem 0;
    }

    .waiting h2 {
        margin: 0;
        font-size: 1.15rem;
    }

    .waiting p {
        margin: 0.35rem 0 0;
        color: var(--muted);
        font-size: 0.9rem;
    }

    .header-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .round-tag {
        font-size: 0.9rem;
        font-weight: 700;
    }

    .badge {
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: var(--accent);
        padding: 0.25rem 0.7rem;
        border-radius: 999px;
        font-size: 0.8rem;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
    }

    .race-badge {
        background: rgba(250, 204, 21, 0.14);
        border-color: rgba(250, 204, 21, 0.35);
        color: #facc15;
    }

    .wrong-banner {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.45rem;
        padding: 0.5rem 0.85rem;
        border-radius: 10px;
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(239, 68, 68, 0.32);
        color: #f87171;
        font-size: 0.84rem;
        font-weight: 600;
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

    .input-box :global(.search-icon) {
        position: absolute;
        left: 0.85rem;
        color: var(--muted);
        pointer-events: none;
    }

    .input-box :global(.spin) {
        animation: spin 0.9s linear infinite;
        color: var(--accent);
    }

    @keyframes spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
    }

    .input-box input {
        padding-left: 2.5rem;
    }

    .results {
        list-style: none;
        padding: 0.2rem 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        max-height: 290px;
        overflow-y: auto;
        overscroll-behavior: contain;
        touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
    }

    .result-item {
        width: 100%;
        min-height: 56px;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.65rem 0.75rem;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.8);
        color: var(--text);
        text-align: left;
        cursor: pointer;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
        transition:
            border-color 0.15s ease,
            background-color 0.15s ease;
    }

    .result-item:active {
        border-color: rgba(56, 189, 248, 0.55);
        background: rgba(56, 189, 248, 0.12);
    }

    .result-item img {
        width: 42px;
        height: 42px;
        border-radius: 8px;
        object-fit: cover;
        flex-shrink: 0;
    }

    .track-info {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .track-info strong {
        font-size: 0.92rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-info span {
        font-size: 0.78rem;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .skip-btn {
        margin-top: 0.25rem;
        opacity: 0.75;
        font-size: 0.85rem;
    }

    .locked-box {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.9rem 1rem;
        border-radius: 12px;
        background: rgba(56, 189, 248, 0.1);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: var(--accent);
    }

    .locked-box.muted {
        background: var(--surface-2);
        border-color: var(--border);
        color: var(--muted);
    }

    .locked-box strong {
        display: block;
        font-size: 0.92rem;
    }

    .locked-box p {
        margin: 0.15rem 0 0;
        font-size: 0.82rem;
        color: var(--muted);
    }

    .reveal {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.7rem;
        text-align: center;
    }

    .solved-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.4rem 0.9rem;
        border-radius: 999px;
        background: rgba(34, 197, 94, 0.16);
        border: 1px solid rgba(34, 197, 94, 0.35);
        color: #4ade80;
        font-size: 0.84rem;
        font-weight: 700;
    }

    .cover {
        width: 168px;
        height: 168px;
        border-radius: 16px;
        object-fit: cover;
        border: 1px solid rgba(255, 255, 255, 0.15);
        box-shadow: 0 14px 32px rgba(0, 0, 0, 0.5);
    }

    .reveal h2 {
        margin: 0.15rem 0 0;
        font-size: 1.25rem;
    }

    .artist {
        margin: -0.35rem 0 0;
        color: var(--accent);
        font-weight: 600;
    }

    .sub-wait {
        margin: 0.25rem 0 0;
        font-size: 0.84rem;
        color: var(--muted);
    }

    .yt-link {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.45rem 0.95rem;
        background: rgba(239, 68, 68, 0.15);
        color: #f87171;
        border: 1px solid rgba(239, 68, 68, 0.32);
        text-decoration: none;
        border-radius: 999px;
        font-size: 0.8rem;
        font-weight: 600;
    }

    .my-score {
        font-size: 0.9rem;
        color: var(--muted);
    }

    .my-score strong {
        color: var(--text);
    }

    .leaderboard {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        margin-top: 0.25rem;
    }

    .leaderboard h3 {
        margin: 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
        text-align: left;
    }

    .lb-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 0.65rem 0.9rem;
        border-radius: 10px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        font-size: 0.9rem;
    }

    .lb-row.is-me {
        border-color: rgba(56, 189, 248, 0.45);
    }

    .lb-name {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-weight: 600;
    }

    .rank {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 22px;
        color: var(--muted);
        font-size: 0.8rem;
    }

    .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(4, 7, 14, 0.8);
        backdrop-filter: blur(6px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        z-index: 50;
    }

    .modal {
        background: var(--surface-solid);
        border: 1px solid var(--border-top);
        border-radius: var(--radius);
        padding: 1.5rem;
        max-width: 320px;
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        text-align: center;
        box-shadow: 0 24px 48px rgba(0, 0, 0, 0.6);
    }

    .modal h3 {
        margin: 0;
        font-size: 1.1rem;
    }

    .modal p {
        margin: 0;
        color: var(--muted);
        font-size: 0.9rem;
    }

    .modal-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
        margin-top: 0.4rem;
    }
    .status-list {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        margin-top: 0.5rem;
        padding-top: 0.75rem;
        border-top: 1px solid var(--border);
    }

    .status-list h3 {
        margin: 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
        text-align: left;
    }

    .player-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 0.6rem 0.85rem;
        border-radius: 10px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        font-size: 0.88rem;
    }

    .player-row.is-me {
        border-color: rgba(56, 189, 248, 0.45);
    }

    .p-name {
        font-weight: 600;
    }

    .pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.25rem 0.6rem;
        border-radius: 999px;
    }

    .pill.thinking,
    .pill.wrong {
        background: var(--surface-2);
        color: var(--muted);
    }

    .pill.locked {
        background: rgba(56, 189, 248, 0.16);
        color: var(--accent);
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
