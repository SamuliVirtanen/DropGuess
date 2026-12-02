<script>
    import { flip } from "svelte/animate";
    import { fade, scale } from "svelte/transition";
    import {
        Volume2,
        VolumeX,
        RotateCcw,
        SkipForward,
        Eye,
        Play,
        Crown,
        ExternalLink,
        CheckCircle2,
        Lock,
        MinusCircle,
    } from "lucide-svelte";
    import { searchSongs } from "./itunes.js";
    import {
        loadTrack,
        playSnippet,
        continueToLoop,
        stopAudio,
        setVolume,
    } from "./audioPlayer.js";
    import {
        startRound,
        advanceSnippet,
        revealRound,
        triggerReplay,
        finishGame,
    } from "./roomService.js";
    import { filterSongs } from "./songCatalog.js";
    import SnippetProgress from "./SnippetProgress.svelte";

    let { roomCode, roomData } = $props();

    const BREAKPOINTS = [1, 2, 4, 8, 15, 30];
    const POINTS = [1000, 800, 600, 400, 200, 100];

    const trackKey = `dg_track_${roomCode}`;
    let currentTrack = $state(
        JSON.parse(localStorage.getItem(trackKey) || "null"),
    );
    let loadedUrl = $state("");
    let isLoadingTrack = $state(false);
    let isPlayingClip = $state(false);
    let clipTimer;
    let usedSongs = $state([]);
    let volume = $state(0.8);
    let pendingAction = $state(null); // 'next' | 'reveal' | null

    let round = $derived(roomData?.currentRound);
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let phase = $derived(round?.phase ?? "idle");
    let guesses = $derived(roomData?.guesses ?? {});
    let totalRounds = $derived(roomData?.meta?.settings?.totalRounds ?? 10);
    let isLastRound = $derived((round?.roundNumber ?? 0) >= totalRounds);

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    let pendingPlayers = $derived(
        players.filter((p) => p.connected && !guesses[p.id]?.status),
    );

    $effect(() => {
        if (currentTrack) {
            localStorage.setItem(trackKey, JSON.stringify(currentTrack));
        }
    });

    function triggerPlayVisual(seconds) {
        clearTimeout(clipTimer);
        isPlayingClip = true;
        clipTimer = setTimeout(() => {
            isPlayingClip = false;
        }, seconds * 1000);
    }

    function handleVolumeChange(e) {
        volume = parseFloat(e.target.value);
        setVolume(volume);
    }

    async function ensureAudioLoaded() {
        if (!currentTrack?.previewUrl) return false;
        if (loadedUrl === currentTrack.previewUrl) return true;

        isLoadingTrack = true;
        try {
            await loadTrack(currentTrack.previewUrl);
            loadedUrl = currentTrack.previewUrl;
            return true;
        } finally {
            isLoadingTrack = false;
        }
    }

    function norm(str = "") {
        return str
            .toLowerCase()
            .replace(/\(.*?\)|\[.*?\]/g, "")
            .replace(/[^a-z0-9äöå]/g, "");
    }

    function isExactMatch(guess, track) {
        if (!guess?.title || !track) return false;
        return (
            guess.trackId === track.trackId ||
            norm(guess.title) === norm(track.title)
        );
    }

    function isArtistMatch(guess, track) {
        if (!guess?.artist || !track) return false;
        return (
            norm(guess.artist).includes(norm(track.artist)) ||
            norm(track.artist).includes(norm(guess.artist))
        );
    }

    function requestNextSnippet() {
        if (pendingPlayers.length > 0) {
            pendingAction = "next";
            return;
        }
        handleNextSnippet();
    }

    function requestReveal() {
        if (pendingPlayers.length > 0) {
            pendingAction = "reveal";
            return;
        }
        handleReveal();
    }

    async function confirmPendingAction() {
        const action = pendingAction;
        pendingAction = null;
        if (action === "next") {
            await handleNextSnippet();
        } else if (action === "reveal") {
            await handleReveal();
        }
    }

    async function handleNextRound() {
        clearTimeout(clipTimer);
        isPlayingClip = false;
        stopAudio();
        isLoadingTrack = true;

        try {
            const filtered = filterSongs(roomData?.meta?.settings);
            const remaining = filtered.filter(
                (s) => !usedSongs.includes(s.query),
            );
            const pool = remaining.length > 0 ? remaining : filtered;
            const pick = pool[Math.floor(Math.random() * pool.length)];
            usedSongs = [...usedSongs, pick.query];

            const results = await searchSongs(pick.query, 1);
            if (!results.length) throw new Error("Track not found on iTunes");

            currentTrack = results[0];
            await loadTrack(currentTrack.previewUrl);
            loadedUrl = currentTrack.previewUrl;

            const nextRoundNum = (round?.roundNumber ?? 0) + 1;
            await startRound(roomCode, nextRoundNum);
            playSnippet(BREAKPOINTS[0]);
            triggerPlayVisual(BREAKPOINTS[0]);
        } catch (err) {
            console.error("Failed to load round:", err);
        } finally {
            isLoadingTrack = false;
        }
    }

    async function handleReplay() {
        if (await ensureAudioLoaded()) {
            await triggerReplay(roomCode);
            playSnippet(BREAKPOINTS[snippetIndex]);
            triggerPlayVisual(BREAKPOINTS[snippetIndex]);
        }
    }

    async function handleNextSnippet() {
        if (snippetIndex >= BREAKPOINTS.length - 1) {
            await handleReveal();
            return;
        }

        const preserved = {};
        for (const [pid, g] of Object.entries(guesses)) {
            if (g.status === "correct") {
                preserved[pid] = g;
            } else if (g.status === "locked" && isExactMatch(g, currentTrack)) {
                preserved[pid] = {
                    ...g,
                    status: "correct",
                    pointsEarned: POINTS[snippetIndex],
                };
            }
        }

        const nextIdx = snippetIndex + 1;
        await advanceSnippet(
            roomCode,
            nextIdx,
            Object.keys(preserved).length ? preserved : null,
        );
        if (await ensureAudioLoaded()) {
            playSnippet(BREAKPOINTS[nextIdx]);
            triggerPlayVisual(BREAKPOINTS[nextIdx]);
        }
    }

    async function handleReveal() {
        if (!currentTrack) return;
        clearTimeout(clipTimer);
        isPlayingClip = false;

        const updatedPlayers = {};
        for (const p of players) {
            const g = guesses[p.id];
            let earned = 0;

            if (g?.status === "correct") {
                earned = g.pointsEarned;
            } else if (g?.status === "locked") {
                if (isExactMatch(g, currentTrack)) {
                    earned = POINTS[snippetIndex];
                } else if (isArtistMatch(g, currentTrack)) {
                    earned = Math.round(POINTS[snippetIndex] * 0.3);
                }
            }

            updatedPlayers[p.id] = { score: p.score + earned };
        }

        await revealRound(
            roomCode,
            {
                title: currentTrack.title,
                artist: currentTrack.artist,
                albumArt: currentTrack.albumArt,
                albumArtFallback: currentTrack.albumArtFallback,
            },
            updatedPlayers,
        );

        if (await ensureAudioLoaded()) {
            continueToLoop();
        }
    }
</script>

<section class="card" in:fade={{ duration: 150 }}>
    {#if phase === "revealing" && round?.reveal?.albumArt}
        <div
            class="reveal-glow"
            style={`background-image: url(${round.reveal.albumArtFallback || round.reveal.albumArt})`}
        ></div>
    {/if}

    <div class="volume-bar">
        <span class="vol-icon">
            {#if volume === 0}
                <VolumeX size={16} />
            {:else}
                <Volume2 size={16} />
            {/if}
        </span>
        <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            oninput={handleVolumeChange}
            aria-label="Volume"
        />
        <span class="vol-pct">{Math.round(volume * 100)}%</span>
    </div>

    {#if !round}
        <div class="idle-state">
            <h2>Ready to start ({totalRounds} songs)</h2>
            <button
                class="btn primary"
                onclick={handleNextRound}
                disabled={isLoadingTrack}
            >
                <Play size={18} fill="currentColor" />
                <span>{isLoadingTrack ? "Loading..." : "Start Round 1"}</span>
            </button>
        </div>
    {:else if phase === "guessing"}
        <div class="round-header">
            <div class="round-left">
                <span class="round-label">
                    Round {round.roundNumber} / {totalRounds}
                </span>
                {#if isPlayingClip}
                    <span class="eq" aria-hidden="true">
                        <i></i><i></i><i></i>
                    </span>
                {/if}
            </div>
            <span class="badge">{POINTS[snippetIndex]} pts</span>
        </div>

        <SnippetProgress
            breakpoints={BREAKPOINTS}
            {snippetIndex}
            playTrigger={round?.playTrigger ?? 0}
        />

        <div class="controls">
            <button
                class="btn secondary"
                onclick={handleReplay}
                disabled={isLoadingTrack}
            >
                <RotateCcw size={16} />
                <span>
                    {isLoadingTrack
                        ? "Loading..."
                        : `Replay ${BREAKPOINTS[snippetIndex]}s`}
                </span>
            </button>
            <button
                class="btn primary"
                onclick={requestNextSnippet}
                disabled={isLoadingTrack}
            >
                {#if snippetIndex < BREAKPOINTS.length - 1}
                    <SkipForward size={16} />
                    <span>Next ({BREAKPOINTS[snippetIndex + 1]}s)</span>
                {:else}
                    <Eye size={16} />
                    <span>Reveal</span>
                {/if}
            </button>
        </div>

        <button
            class="btn ghost compact"
            onclick={requestReveal}
            disabled={isLoadingTrack}
        >
            Reveal now
        </button>

        <div class="status-list">
            <h3>Players</h3>
            {#each players as p (p.id)}
                {@const g = guesses[p.id]}
                <div class="player-row" animate:flip={{ duration: 280 }}>
                    <span class="name">{p.name} <small>{p.score}</small></span>
                    <span class="pill {g?.status ?? 'thinking'}">
                        {#if g?.status === "correct"}
                            <CheckCircle2 size={13} />
                            <span>Correct</span>
                        {:else if g?.status === "locked"}
                            <Lock size={13} />
                            <span>Locked in</span>
                        {:else if g?.status === "skipped"}
                            <MinusCircle size={13} />
                            <span>Skipped</span>
                        {:else}
                            <span>Listening</span>
                        {/if}
                    </span>
                </div>
            {/each}
        </div>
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

            {#if isLastRound}
                <button
                    class="btn primary"
                    onclick={() => {
                        stopAudio();
                        finishGame(roomCode);
                    }}
                >
                    <span>Finish Game</span>
                </button>
            {:else}
                <button
                    class="btn primary"
                    onclick={handleNextRound}
                    disabled={isLoadingTrack}
                >
                    <Play size={18} fill="currentColor" />
                    <span>
                        {isLoadingTrack
                            ? "Loading..."
                            : `Start Round ${round.roundNumber + 1} / ${totalRounds}`}
                    </span>
                </button>
            {/if}
        </div>
    {/if}

    {#if pendingAction}
        <div class="modal-backdrop" transition:fade={{ duration: 120 }}>
            <div
                class="modal"
                transition:scale={{ duration: 150, start: 0.96 }}
            >
                <h3>Continue?</h3>
                <p>
                    {pendingPlayers.length === 1
                        ? `${pendingPlayers[0].name} hasn't answered yet.`
                        : `${pendingPlayers.length} players haven't answered yet.`}
                </p>
                <div class="modal-actions">
                    <button
                        class="btn secondary"
                        onclick={() => (pendingAction = null)}
                    >
                        Wait
                    </button>
                    <button class="btn primary" onclick={confirmPendingAction}>
                        {pendingAction === "reveal" ? "Reveal" : "Continue"}
                    </button>
                </div>
            </div>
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

    .volume-bar {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.55rem 0.9rem;
        border-radius: 12px;
        font-size: 0.82rem;
        color: var(--muted);
    }

    .vol-icon {
        display: flex;
        color: var(--muted);
    }

    .volume-bar input[type="range"] {
        flex: 1;
    }

    .vol-pct {
        min-width: 36px;
        text-align: right;
        font-weight: 600;
        color: var(--text);
    }

    .idle-state {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        text-align: center;
        padding: 0.5rem 0;
    }

    .idle-state h2 {
        margin: 0;
        font-size: 1.15rem;
    }

    .round-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .round-left {
        display: flex;
        align-items: center;
        gap: 0.6rem;
    }

    .round-label {
        font-size: 0.92rem;
        font-weight: 700;
        color: var(--text);
    }

    .eq {
        display: inline-flex;
        align-items: flex-end;
        gap: 2px;
        height: 14px;
    }

    .eq i {
        display: block;
        width: 3px;
        background: var(--accent);
        border-radius: 2px;
        animation: eq-bounce 0.65s ease-in-out infinite alternate;
    }

    .eq i:nth-child(2) {
        animation-delay: 0.18s;
    }

    .eq i:nth-child(3) {
        animation-delay: 0.34s;
    }

    @keyframes eq-bounce {
        from {
            height: 4px;
        }
        to {
            height: 14px;
        }
    }

    .badge {
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: var(--accent);
        padding: 0.28rem 0.75rem;
        border-radius: 999px;
        font-size: 0.82rem;
        font-weight: 700;
    }

    .controls {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
    }

    .compact {
        min-height: 36px;
        padding: 0.35rem;
        font-size: 0.85rem;
    }

    .status-list {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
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

    .name small {
        color: var(--muted);
        font-weight: 500;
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

    .pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.76rem;
        font-weight: 600;
        padding: 0.28rem 0.65rem;
        border-radius: 999px;
    }

    .pill.thinking {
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
        max-width: 340px;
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
        font-size: 0.92rem;
    }

    .modal-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
        margin-top: 0.5rem;
    }
</style>
