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
        ListChecks,
        EyeOff,
        Rewind,
        Volume1,
        Volume2,
        VolumeX,
        Headphones,
        Calendar,
        Vote,
        Sparkles,
        XCircle,
        X,
        RotateCcw,
        Loader2,
        Clock,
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
        submitGuess,
        submitSkip,
        clearGuess,
        submitVote,
        clearVote,
    } from "./roomService.js";
    import {
        hapticTap,
        hapticSelect,
        hapticSuccess,
        hapticWarning,
    } from "./haptics.js";
    import SnippetProgress from "./SnippetProgress.svelte";
    import AlbumCover from "./AlbumCover.svelte";

    let { roomCode, roomData, myId, showProgress = true } = $props();

    const BREAKPOINTS = [1, 2, 4, 8, 15, 30];
    const POINTS = [1000, 800, 600, 400, 200, 100];
    const RACE_DURATION_S = 30;
    const LOWPASS_FREQS = [250, 500, 900, 1600, 3500, null];
    const LOWPASS_LABELS = [
        "250 Hz",
        "500 Hz",
        "900 Hz",
        "1.6 kHz",
        "3.5 kHz",
        "Clear",
    ];
    const LOWPASS_CLIP_S = 8;
    const MIN_YEAR = 1950;
    const MAX_YEAR = new Date().getFullYear();
    const DECADE_PRESETS = [
        { label: "60s", year: 1965 },
        { label: "70s", year: 1975 },
        { label: "80s", year: 1985 },
        { label: "90s", year: 1995 },
        { label: "00s", year: 2005 },
        { label: "10s", year: 2015 },
        { label: "20s", year: 2022 },
    ];

    function portal(node) {
        if (typeof document !== "undefined") {
            document.body.appendChild(node);
        }
        return {
            destroy() {
                if (node.parentNode) {
                    node.parentNode.removeChild(node);
                }
            },
        };
    }

    let searchQuery = $state("");
    let suggestions = $state([]);
    let isSearching = $state(false);
    let noResults = $state(false);
    let isFallbackSearch = $state(false);
    let showSkipConfirm = $state(false);
    let isSearchFocused = $state(false);
    let isUnlocking = $state(false);
    let searchWrapEl = $state(null);
    let searchInputEl = $state(null);
    let raceSecondsLeft = $state(RACE_DURATION_S);
    let selectedYear = $state(2000);

    // Remote Audio playback state (only active on non-host devices when remoteAudio is on)
    const savedVol = parseFloat(localStorage.getItem("dg_volume"));
    let volume = $state(Number.isFinite(savedVol) ? savedVol : 0.8);
    let lastNonZeroVolume = $state(
        Number.isFinite(savedVol) && savedVol > 0 ? savedVol : 0.8,
    );
    let audioUnlocked = $state(false);
    let loadedRemoteUrl = "";
    let lastRemoteTrigger = 0;
    let lastRemotePhase = "";

    let debounceTimer;
    let blurTimer;
    let activeController = null;
    let lastTrimmedQuery = "";
    let lastHapticKey = "";

    // Track round + turn key so typed text resets on every new song/turn
    let lastTurnKey = "";

    let round = $derived(roomData?.currentRound);
    let phase = $derived(round?.phase ?? "idle");
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let gameMode = $derived(roomData?.meta?.settings?.gameMode ?? "classic");
    let choicePlayStyle = $derived(
        roomData?.meta?.settings?.choicePlayStyle ?? "steps",
    );
    let reverseInput = $derived(
        roomData?.meta?.settings?.reverseInput ?? "choices",
    );
    let bluffDuration = $derived(roomData?.meta?.settings?.bluffDuration ?? 15);
    let yearDuration = $derived(roomData?.meta?.settings?.yearDuration ?? 15);
    let raceRule = $derived(roomData?.meta?.settings?.raceRule ?? "ranked");
    let remoteAudio = $derived(Boolean(roomData?.meta?.settings?.remoteAudio));
    let isHostDevice = $derived(
        !showProgress ||
            Boolean(roomData?.meta?.hostId && roomData.meta.hostId === myId),
    );
    let shouldPlayRemoteAudio = $derived(remoteAudio && !isHostDevice);
    let choices = $derived(round?.choices ?? []);
    let showChoiceArtists = $derived(
        choices.length > 0 &&
            choices.every((opt) => Boolean(opt?.artist?.trim())),
    );
    let bluffOptions = $derived(
        round?.reveal?.bluffOptions ?? round?.bluffOptions ?? [],
    );
    let myGuess = $derived(roomData?.guesses?.[myId] ?? null);
    let myVote = $derived(roomData?.votes?.[myId] ?? null);
    let guesses = $derived(roomData?.guesses ?? {});
    let votes = $derived(roomData?.votes ?? {});
    let myScore = $derived(roomData?.players?.[myId]?.score ?? 0);
    let isChoiceMode = $derived(
        gameMode === "multipleChoice" ||
            (gameMode === "reverse" && reverseInput === "choices"),
    );
    let isStepBasedMode = $derived(
        gameMode === "classic" ||
            (gameMode === "multipleChoice" && choicePlayStyle === "steps") ||
            gameMode === "lowpass",
    );
    let isRaceStyleMode = $derived(
        gameMode === "race" ||
            gameMode === "reverse" ||
            (gameMode === "multipleChoice" && choicePlayStyle === "full30"),
    );
    let isTurnBased = $derived(
        gameMode !== "bluff" && Boolean(roomData?.meta?.settings?.turnBased),
    );
    let activePlayerId = $derived(
        isTurnBased ? (round?.activePlayerId ?? null) : null,
    );
    let activePlayerName = $derived(
        isTurnBased ? (round?.activePlayerName ?? null) : null,
    );
    let isMyTurn = $derived(
        !isTurnBased || (Boolean(activePlayerId) && activePlayerId === myId),
    );
    let activePlayerGuess = $derived(
        activePlayerId ? (guesses[activePlayerId] ?? null) : null,
    );

    let votedOption = $derived(
        bluffOptions.find((o) => o.id === myVote?.optionId) ?? null,
    );

    let revealOutcome = $derived.by(() => {
        if (!myGuess) return "timeout";
        if (myGuess.outcome) return myGuess.outcome;
        if (myGuess.status === "correct") return "correct";
        if (myGuess.status === "skipped") return "skipped";
        if (myGuess.title) return "wrong";
        return "timeout";
    });

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    function playRemoteModeClip(stepIdx) {
        if (
            gameMode === "race" ||
            (gameMode === "multipleChoice" && choicePlayStyle === "full30")
        ) {
            playSnippet(30, true);
        } else if (gameMode === "reverse") {
            playSnippet(30, true, { reverse: true });
        } else if (gameMode === "bluff") {
            playSnippet(bluffDuration);
        } else if (gameMode === "yearGuess") {
            playSnippet(yearDuration);
        } else if (gameMode === "lowpass") {
            playSnippet(LOWPASS_CLIP_S, false, {
                lowpassFreq: LOWPASS_FREQS[stepIdx],
            });
        } else {
            playSnippet(BREAKPOINTS[stepIdx]);
        }
    }

    async function ensureRemoteLoaded(url) {
        if (!url) return false;
        if (loadedRemoteUrl === url) return true;
        try {
            await loadTrack(url);
            loadedRemoteUrl = url;
            return true;
        } catch (err) {
            console.error("Failed to load remote audio:", err);
            return false;
        }
    }

    async function unlockRemoteAudio() {
        hapticTap();
        audioUnlocked = true;
        setVolume(volume);
        if (round?.previewUrl && (await ensureRemoteLoaded(round.previewUrl))) {
            if (phase === "revealing") {
                continueToLoop();
            } else if (
                phase === "guessing" ||
                phase === "bluffing" ||
                phase === "voting"
            ) {
                playRemoteModeClip(snippetIndex);
            }
        }
    }

    function handleVolumeChange(e) {
        audioUnlocked = true;
        volume = parseFloat(e.target.value);
        if (volume > 0) {
            lastNonZeroVolume = volume;
        }
        localStorage.setItem("dg_volume", String(volume));
        setVolume(volume);
    }

    function toggleMute() {
        hapticTap();
        audioUnlocked = true;
        if (volume > 0) {
            lastNonZeroVolume = volume;
            volume = 0;
        } else {
            volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.8;
        }
        localStorage.setItem("dg_volume", String(volume));
        setVolume(volume);
    }

    // Keep audio volume synced on remote devices
    $effect(() => {
        if (shouldPlayRemoteAudio) {
            setVolume(volume);
        }
    });

    // Sync remote audio playback with host's previewUrl, playTrigger, and phase
    $effect(() => {
        if (!shouldPlayRemoteAudio) return;

        const url = round?.previewUrl ?? "";
        const trigger = round?.playTrigger ?? 0;
        const currentPhase = phase;
        const stepIdx = snippetIndex;

        if (!url || currentPhase === "idle") {
            stopAudio();
            loadedRemoteUrl = "";
            lastRemoteTrigger = 0;
            lastRemotePhase = currentPhase;
            return;
        }

        (async () => {
            const ok = await ensureRemoteLoaded(url);
            if (!ok) return;

            if (currentPhase === "revealing") {
                if (lastRemotePhase !== "revealing") {
                    lastRemotePhase = "revealing";
                    continueToLoop();
                }
            } else if (
                trigger &&
                (trigger !== lastRemoteTrigger ||
                    currentPhase !== lastRemotePhase)
            ) {
                lastRemoteTrigger = trigger;
                lastRemotePhase = currentPhase;
                playRemoteModeClip(stepIdx);
            }
        })();
    });

    function clampYear(val) {
        const num = Number(val);
        if (!Number.isFinite(num)) return 2000;
        return Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.trunc(num)));
    }

    function stepYear(delta) {
        hapticTap();
        selectedYear = clampYear(selectedYear + delta);
    }

    function setPresetYear(year) {
        hapticTap();
        selectedYear = clampYear(year);
    }

    function handleYearInput(e) {
        const raw = e.target.value;
        if (raw === "") return;
        const parsed = parseInt(raw, 10);
        if (Number.isFinite(parsed)) {
            selectedYear = parsed;
        }
    }

    function handleYearBlur() {
        selectedYear = clampYear(selectedYear);
    }

    function scrollSearchIntoView() {
        if (!searchWrapEl) return;
        searchWrapEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function resetSearchState() {
        clearTimeout(debounceTimer);
        activeController?.abort();
        activeController = null;
        searchQuery = "";
        lastTrimmedQuery = "";
        suggestions = [];
        isSearching = false;
        noResults = false;
        isFallbackSearch = false;
    }

    $effect(() => {
        const currentTurnKey = `${round?.roundNumber ?? 0}_${round?.turnIndex ?? 0}_${round?.activePlayerId ?? ""}`;
        if (currentTurnKey !== lastTurnKey) {
            lastTurnKey = currentTurnKey;
            clearTimeout(blurTimer);
            resetSearchState();
            selectedYear = 2000;
            showSkipConfirm = false;
            isSearchFocused = false;
            isUnlocking = false;
            lastHapticKey = "";
        }
    });

    $effect(() => {
        if (phase !== "guessing" && phase !== "bluffing") {
            isSearchFocused = false;
            showSkipConfirm = false;
        }
    });

    // Update integer countdown 4x/sec while the bar animates on the GPU compositor
    $effect(() => {
        if (!isRaceStyleMode || phase !== "guessing" || !round?.playTrigger) {
            raceSecondsLeft = RACE_DURATION_S;
            return;
        }

        const startTs = round.playTrigger;
        const updateSeconds = () => {
            const elapsed = Math.max(0, (Date.now() - startTs) / 1000);
            raceSecondsLeft = Math.max(0, Math.ceil(RACE_DURATION_S - elapsed));
        };

        updateSeconds();
        const interval = setInterval(updateSeconds, 250);
        return () => clearInterval(interval);
    });

    // Haptic pulses on outcome changes
    $effect(() => {
        const roundNum = round?.roundNumber ?? 0;
        const turnIdx = round?.turnIndex ?? 0;
        if (!roundNum) return;

        if (phase === "bluffing") {
            if (
                myGuess?.status === "too_real" ||
                myGuess?.status === "duplicate_bluff"
            ) {
                const key = `${roundNum}_bluff_reject_${myGuess.rejectedTitle}`;
                if (lastHapticKey !== key) {
                    lastHapticKey = key;
                    hapticWarning();
                }
            }
        } else if (phase === "guessing") {
            if (myGuess?.status === "correct") {
                const key = `${roundNum}_${turnIdx}_guessing_correct`;
                if (lastHapticKey !== key) {
                    lastHapticKey = key;
                    hapticSuccess();
                }
            } else if (
                (myGuess?.status === "wrong" ||
                    myGuess?.status === "wrong_locked") &&
                isRaceStyleMode
            ) {
                const key = `${roundNum}_${turnIdx}_wrong_${myGuess.wrongAt ?? myGuess.submittedAt}`;
                if (lastHapticKey !== key) {
                    lastHapticKey = key;
                    hapticWarning();
                }
            }
        } else if (phase === "revealing") {
            if (isTurnBased && !isMyTurn) return;
            if (revealOutcome === "correct" || revealOutcome === "partial") {
                const key = `${roundNum}_${turnIdx}_reveal_correct`;
                if (
                    !lastHapticKey.startsWith(
                        `${roundNum}_${turnIdx}_reveal`,
                    ) &&
                    lastHapticKey !== key
                ) {
                    lastHapticKey = key;
                    hapticSuccess();
                }
            } else if (revealOutcome === "wrong") {
                const key = `${roundNum}_${turnIdx}_reveal_wrong`;
                if (lastHapticKey !== key) {
                    lastHapticKey = key;
                    hapticWarning();
                }
            }
        }
    });

    // Re-align search box once the mobile virtual keyboard finishes resizing the viewport
    $effect(() => {
        if (
            !isSearchFocused ||
            typeof window === "undefined" ||
            !window.visualViewport
        ) {
            return;
        }
        const onViewportResize = () => {
            scrollSearchIntoView();
        };
        window.visualViewport.addEventListener("resize", onViewportResize);
        return () => {
            window.visualViewport.removeEventListener(
                "resize",
                onViewportResize,
            );
        };
    });

    $effect(() => {
        return () => {
            clearTimeout(debounceTimer);
            clearTimeout(blurTimer);
            activeController?.abort();
            if (shouldPlayRemoteAudio) {
                stopAudio();
            }
        };
    });

    function handleSearchFocus() {
        clearTimeout(blurTimer);
        isSearchFocused = true;
        setTimeout(scrollSearchIntoView, 180);
    }

    function handleSearchBlur() {
        blurTimer = setTimeout(() => {
            isSearchFocused = false;
        }, 180);
    }

    function clearSearchInput() {
        hapticTap();
        clearTimeout(blurTimer);
        resetSearchState();
        searchInputEl?.focus();
    }

    function handleSearchInput(e) {
        searchQuery = e.target.value;
        const trimmed = searchQuery.trim();

        if (trimmed === lastTrimmedQuery) {
            return;
        }
        lastTrimmedQuery = trimmed;
        noResults = false;

        clearTimeout(debounceTimer);
        activeController?.abort();
        activeController = null;

        if (trimmed.length < 4) {
            suggestions = [];
            isSearching = false;
            isFallbackSearch = false;
            return;
        }

        debounceTimer = setTimeout(async () => {
            const controller = new AbortController();
            activeController = controller;
            isSearching = true;
            try {
                const results = await searchSongs(
                    trimmed,
                    10,
                    controller.signal,
                );
                if (activeController !== controller) return;
                suggestions = results;
                isFallbackSearch = Boolean(results?.fromCatalogFallback);
                noResults = results.length === 0;
                if (isSearchFocused && results.length > 0) {
                    requestAnimationFrame(scrollSearchIntoView);
                }
            } catch (err) {
                if (
                    err?.name !== "AbortError" &&
                    activeController === controller
                ) {
                    suggestions = [];
                    isFallbackSearch = false;
                    noResults = true;
                }
            } finally {
                if (activeController === controller) {
                    isSearching = false;
                }
            }
        }, 450);
    }

    async function selectTrack(track) {
        if (isTurnBased && !isMyTurn) return;
        audioUnlocked = true;
        clearTimeout(blurTimer);
        resetSearchState();
        isSearchFocused = false;
        showSkipConfirm = false;
        hapticSelect();
        await submitGuess(roomCode, myId, {
            snippetIndex,
            trackId: track.trackId,
            title: track.title,
            artist: track.artist,
        });
    }

    async function selectChoice(option) {
        if (isTurnBased && !isMyTurn) return;
        audioUnlocked = true;
        showSkipConfirm = false;
        hapticSelect();
        await submitGuess(roomCode, myId, {
            snippetIndex,
            choiceId: option.id,
            trackId: option.trackId,
            title: option.title,
            artist: option.artist,
        });
    }

    async function lockInYearGuess(e) {
        if (e) e.preventDefault();
        if (isTurnBased && !isMyTurn) return;
        audioUnlocked = true;
        const cleanYear = clampYear(selectedYear);
        selectedYear = cleanYear;
        showSkipConfirm = false;
        hapticSelect();
        await submitGuess(roomCode, myId, {
            snippetIndex,
            year: cleanYear,
        });
    }

    async function handleVoteOption(option) {
        if (option.authorId === myId) return;
        audioUnlocked = true;
        hapticSelect();
        await submitVote(roomCode, myId, option.id);
    }

    async function handleUnlockGuess() {
        if (isUnlocking || (isTurnBased && !isMyTurn)) return;
        isUnlocking = true;
        hapticSelect();
        try {
            await clearGuess(roomCode, myId);
        } finally {
            isUnlocking = false;
        }
    }

    async function handleUnlockVote() {
        if (isUnlocking) return;
        isUnlocking = true;
        hapticSelect();
        try {
            await clearVote(roomCode, myId);
        } finally {
            isUnlocking = false;
        }
    }

    async function confirmSkip() {
        if (isTurnBased && !isMyTurn) return;
        clearTimeout(blurTimer);
        showSkipConfirm = false;
        resetSearchState();
        isSearchFocused = false;
        hapticWarning();
        await submitSkip(roomCode, myId, snippetIndex);
    }
</script>

<section class="card" in:fade={{ duration: 150 }}>
    {#if shouldPlayRemoteAudio}
        <div class="volume-bar">
            <button
                type="button"
                class="mute-btn"
                class:is-muted={volume === 0}
                onclick={toggleMute}
                aria-label={volume === 0 ? "Unmute audio" : "Mute audio"}
                title={volume === 0 ? "Unmute" : "Mute"}
            >
                {#if volume === 0}
                    <VolumeX size={16} />
                {:else if volume < 0.5}
                    <Volume1 size={16} />
                {:else}
                    <Volume2 size={16} />
                {/if}
            </button>
            <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                oninput={handleVolumeChange}
                aria-label="Volume"
            />
            <span class="vol-pct" class:is-muted={volume === 0}>
                {volume === 0 ? "Muted" : `${Math.round(volume * 100)}%`}
            </span>
        </div>

        {#if !audioUnlocked}
            <button
                type="button"
                class="unlock-audio-btn"
                onclick={unlockRemoteAudio}
            >
                <Headphones size={15} />
                <span>Tap to Enable Audio on This Device</span>
            </button>
        {/if}
    {/if}

    {#if phase === "idle" || !round}
        <div class="waiting">
            <h2>Get ready!</h2>
            <p>Waiting for host...</p>
        </div>
    {:else if phase === "bluffing"}
        <!-- Music Bluff: Step 1 (Submit Decoy) -->
        <div class="header-row">
            <span class="round-tag">#{round.roundNumber}</span>
            <div class="header-badges">
                <span class="badge choice-badge">
                    <EyeOff size={12} />
                    <span>Write Bluff</span>
                </span>
                <span class="badge">+500p / +250p</span>
            </div>
        </div>

        {#if myGuess?.status === "bluff_locked" || myGuess?.status === "locked"}
            <div class="locked-box" in:scale={{ duration: 160, start: 0.96 }}>
                <Lock size={18} class="lock-icon" />
                <div class="locked-copy">
                    <strong>Bluff Locked In</strong>
                    <p>
                        {myGuess.title}{myGuess.artist
                            ? ` — ${myGuess.artist}`
                            : ""}
                    </p>
                </div>
                <button
                    type="button"
                    class="change-btn"
                    onclick={handleUnlockGuess}
                    disabled={isUnlocking}
                >
                    <RotateCcw size={13} />
                    <span>Change</span>
                </button>
            </div>
        {:else if myGuess?.status === "skipped"}
            <div
                class="locked-box muted"
                in:scale={{ duration: 160, start: 0.96 }}
            >
                <MinusCircle size={18} />
                <div class="locked-copy">
                    <strong>Bluff Skipped</strong>
                    <p>You can still vote once voting starts</p>
                </div>
            </div>
        {:else}
            {#if myGuess?.status === "too_real"}
                <div
                    class="bluff-notice"
                    in:scale={{ duration: 150, start: 0.96 }}
                >
                    <Sparkles size={18} />
                    <div>
                        <strong>You found the actual song!</strong>
                        <span>
                            "{myGuess.rejectedTitle}" is the real track — pick a
                            fake one to fool others.
                        </span>
                    </div>
                </div>
            {:else if myGuess?.status === "duplicate_bluff"}
                <div
                    class="bluff-notice"
                    in:scale={{ duration: 150, start: 0.96 }}
                >
                    <Sparkles size={18} />
                    <div>
                        <strong>Already taken!</strong>
                        <span>
                            Another player already picked "{myGuess.rejectedTitle}"
                            — choose a different fake.
                        </span>
                    </div>
                </div>
            {:else}
                <p class="bluff-prompt">
                    Pick a convincing <strong>fake song</strong> to fool other players:
                </p>
            {/if}

            <div class="search-wrap" bind:this={searchWrapEl}>
                <div class="input-box">
                    {#if isSearching}
                        <Loader2 size={16} class="search-icon spin" />
                    {:else}
                        <Search size={16} class="search-icon" />
                    {/if}
                    <input
                        type="text"
                        placeholder="Search a fake song..."
                        bind:this={searchInputEl}
                        value={searchQuery}
                        onfocus={handleSearchFocus}
                        onblur={handleSearchBlur}
                        oninput={handleSearchInput}
                        autocomplete="off"
                    />
                    {#if searchQuery.length > 0}
                        <button
                            type="button"
                            class="clear-btn"
                            onmousedown={(e) => e.preventDefault()}
                            onclick={clearSearchInput}
                            aria-label="Clear search"
                        >
                            <X size={15} />
                        </button>
                    {/if}
                </div>

                {#if isFallbackSearch}
                    <p class="fallback-note">
                        Search busy — showing backup song list
                    </p>
                {/if}

                {#if suggestions.length > 0}
                    <ul class="results">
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
                                        {#if track.artist}
                                            <span>{track.artist}</span>
                                        {/if}
                                    </div>
                                </button>
                            </li>
                        {/each}
                    </ul>
                {:else if noResults && !isSearching && searchQuery.trim().length >= 4}
                    <div class="no-results" in:fade={{ duration: 120 }}>
                        No matching songs found — check spelling or try
                        artist/title
                    </div>
                {/if}
            </div>

            <button
                class="btn secondary skip-btn"
                onclick={() => {
                    hapticTap();
                    showSkipConfirm = true;
                }}
            >
                <MinusCircle size={15} />
                <span>Skip Bluff</span>
            </button>
        {/if}

        {#if showProgress}
            <div
                class="status-list"
                class:mobile-hidden={isSearchFocused &&
                    (suggestions.length > 0 || noResults)}
            >
                <h3>Players</h3>
                {#each players as p (p.id)}
                    {@const g = guesses[p.id]}
                    {@const isMe = p.id === myId}
                    <div class="player-row" class:is-me={isMe}>
                        <span class="p-name">
                            <span>{p.name}</span>
                            {#if isMe}
                                <span class="you-tag">You</span>
                            {/if}
                        </span>
                        <span class="pill {g?.status ?? 'thinking'}">
                            {#if g?.status === "bluff_locked"}
                                <Lock size={13} />
                                <span>Ready</span>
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
    {:else if phase === "voting"}
        <!-- Music Bluff: Step 2 (Vote for the Real Song) -->
        <div class="header-row">
            <span class="round-tag">#{round.roundNumber}</span>
            <span class="badge choice-badge">
                <Vote size={12} />
                <span>Spot the Real Song</span>
            </span>
        </div>

        {#if myVote?.optionId}
            <div class="locked-box" in:scale={{ duration: 160, start: 0.96 }}>
                <Lock size={18} class="lock-icon" />
                <div class="locked-copy">
                    <strong>Vote Locked In</strong>
                    <p>
                        {votedOption?.title ?? "Selected"}{votedOption?.artist
                            ? ` — ${votedOption.artist}`
                            : ""}
                    </p>
                </div>
                <button
                    type="button"
                    class="change-btn"
                    onclick={handleUnlockVote}
                    disabled={isUnlocking}
                >
                    <RotateCcw size={13} />
                    <span>Change</span>
                </button>
            </div>
        {:else}
            <div class="choice-list">
                {#each bluffOptions as option, idx (option.id)}
                    {@const isMine = option.authorId === myId}
                    <button
                        type="button"
                        class="choice-btn"
                        class:own-bluff={isMine}
                        disabled={isMine}
                        onclick={() => handleVoteOption(option)}
                    >
                        <span class="choice-letter">
                            {String.fromCharCode(65 + idx)}
                        </span>
                        <div class="choice-copy">
                            <strong>{option.title}</strong>
                            {#if option.artist}
                                <span>{option.artist}</span>
                            {/if}
                        </div>
                        {#if isMine}
                            <span class="own-tag">Your Bluff</span>
                        {/if}
                    </button>
                {/each}
            </div>
        {/if}

        {#if showProgress}
            <div class="status-list">
                <h3>Votes</h3>
                {#each players as p (p.id)}
                    {@const v = votes[p.id]}
                    {@const isMe = p.id === myId}
                    <div class="player-row" class:is-me={isMe}>
                        <span class="p-name">
                            <span>{p.name}</span>
                            {#if isMe}
                                <span class="you-tag">You</span>
                            {/if}
                        </span>
                        <span
                            class="pill {v?.optionId ? 'correct' : 'thinking'}"
                        >
                            {#if v?.optionId}
                                <CheckCircle2 size={13} />
                                <span>Voted</span>
                            {:else}
                                <span>...</span>
                            {/if}
                        </span>
                    </div>
                {/each}
            </div>
        {/if}
    {:else if phase === "guessing"}
        {#if myGuess?.status === "correct" && myGuess?.reveal && isMyTurn}
            <div class="reveal" in:scale={{ duration: 200, start: 0.95 }}>
                <div class="verdict-banner correct">
                    <div class="verdict-icon">
                        <CheckCircle2 size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            Correct!{myGuess.rank ? ` (#${myGuess.rank})` : ""}
                        </strong>
                        <span>+{myGuess.pointsEarned} points</span>
                    </div>
                </div>

                {#if showProgress && isChoiceMode}
                    <div class="status-list top-status">
                        <h3>Players</h3>
                        {#each players as p (p.id)}
                            {@const g = guesses[p.id]}
                            {@const isMe = p.id === myId}
                            <div class="player-row" class:is-me={isMe}>
                                <span class="p-name">
                                    <span>{p.name}</span>
                                    {#if isMe}
                                        <span class="you-tag">You</span>
                                    {/if}
                                </span>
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
                                    {:else if g?.status === "wrong" || g?.status === "wrong_locked"}
                                        <XCircle size={13} />
                                        <span>Wrong</span>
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

                {#if myGuess.reveal.albumArt}
                    <AlbumCover
                        src={myGuess.reveal.albumArt}
                        fallback={myGuess.reveal.albumArtFallback}
                        size={172}
                    />
                {/if}

                <h2>{myGuess.reveal.title}</h2>
                <p class="artist">{myGuess.reveal.artist}</p>
                <p class="sub-wait">Waiting for host to reveal...</p>
            </div>
        {:else}
            <div class="header-row">
                <span class="round-tag">
                    {#if isTurnBased}
                        R{round.roundNumber} • Turn {(round.turnIndex ?? 0) +
                            1}/{round.turnTotal ?? players.length}
                    {:else}
                        #{round.roundNumber}
                    {/if}
                </span>
                <div class="header-badges">
                    {#if gameMode === "race"}
                        <span class="badge race-badge">
                            <Zap size={12} />
                            <span>
                                {raceRule === "first" ? "First Wins" : "Race"}
                            </span>
                        </span>
                    {:else if gameMode === "reverse"}
                        <span class="badge reverse-badge">
                            <Rewind size={12} />
                            <span>
                                {reverseInput === "choices"
                                    ? "Reverse"
                                    : "Reverse Race"}
                            </span>
                        </span>
                    {:else if gameMode === "multipleChoice" && choicePlayStyle === "full30"}
                        <span class="badge choice-badge">
                            <ListChecks size={12} />
                            <span>Easy 30s</span>
                        </span>
                    {:else if gameMode === "yearGuess"}
                        <span class="badge year-badge">
                            <Calendar size={12} />
                            <span>Year Guess</span>
                        </span>
                    {:else}
                        {#if gameMode === "multipleChoice"}
                            <span class="badge choice-badge">
                                <ListChecks size={12} />
                                <span>Easy</span>
                            </span>
                        {:else if gameMode === "lowpass"}
                            <span class="badge lowpass-badge">
                                <Volume1 size={12} />
                                <span>{LOWPASS_LABELS[snippetIndex]}</span>
                            </span>
                        {/if}
                        <span class="badge">{POINTS[snippetIndex]}p</span>
                    {/if}
                </div>
            </div>

            {#if showProgress}
                {#if gameMode === "lowpass"}
                    <div class="filter-steps">
                        {#each LOWPASS_LABELS as label, idx}
                            <div
                                class="filter-step"
                                class:passed={idx < snippetIndex}
                                class:current={idx === snippetIndex}
                            >
                                <span>{label}</span>
                            </div>
                        {/each}
                    </div>
                {:else if isStepBasedMode}
                    <SnippetProgress
                        breakpoints={BREAKPOINTS}
                        {snippetIndex}
                        playTrigger={round?.playTrigger ?? 0}
                    />
                {:else if isRaceStyleMode}
                    <div class="race-timer">
                        <div class="race-track">
                            {#key round?.playTrigger}
                                <div
                                    class="race-fill"
                                    class:reverse-fill={gameMode === "reverse"}
                                ></div>
                            {/key}
                        </div>
                        <span class="race-time">{raceSecondsLeft}s</span>
                    </div>
                {/if}
            {/if}

            {#if isTurnBased && !isMyTurn}
                <div class="spectator-box" in:fade={{ duration: 150 }}>
                    <span class="spectator-eyebrow">Turn-Based</span>
                    <h3>
                        {activePlayerName
                            ? `${activePlayerName}'s Turn`
                            : "Waiting for turn..."}
                    </h3>
                    <p>
                        {#if activePlayerGuess?.status === "correct"}
                            Got it right! (+{activePlayerGuess.pointsEarned}p)
                        {:else if activePlayerGuess?.status === "locked"}
                            Answer locked in — waiting for reveal...
                        {:else if activePlayerGuess?.status === "wrong_locked"}
                            Missed it — waiting for reveal...
                        {:else if activePlayerGuess?.status === "skipped"}
                            Skipped this song
                        {:else}
                            Listening & guessing...
                        {/if}
                    </p>
                </div>
            {:else}
                {#if isTurnBased && isMyTurn}
                    <div class="your-turn-pill">
                        <span>Your Turn!</span>
                    </div>
                {/if}

                {#if myGuess?.status === "locked"}
                    <div
                        class="locked-box"
                        in:scale={{ duration: 160, start: 0.96 }}
                    >
                        <Lock size={18} class="lock-icon" />
                        <div class="locked-copy">
                            <strong>
                                {isRaceStyleMode ? "Checking..." : "Locked In"}
                            </strong>
                            <p>
                                {#if gameMode === "yearGuess" && typeof myGuess.year === "number"}
                                    Release Year: {myGuess.year}
                                {:else}
                                    {myGuess.title}{myGuess.artist
                                        ? ` — ${myGuess.artist}`
                                        : ""}
                                {/if}
                            </p>
                        </div>
                        {#if isStepBasedMode || gameMode === "yearGuess"}
                            <button
                                type="button"
                                class="change-btn"
                                onclick={handleUnlockGuess}
                                disabled={isUnlocking}
                            >
                                <RotateCcw size={13} />
                                <span>Change</span>
                            </button>
                        {/if}
                    </div>
                {:else if myGuess?.status === "skipped"}
                    <div
                        class="locked-box muted"
                        in:scale={{ duration: 160, start: 0.96 }}
                    >
                        <MinusCircle size={18} />
                        <div class="locked-copy">
                            <strong>Skipped</strong>
                            <p>Waiting for next round...</p>
                        </div>
                    </div>
                {:else if myGuess?.status === "wrong_locked"}
                    <div
                        class="verdict-banner wrong"
                        in:scale={{ duration: 160, start: 0.96 }}
                    >
                        <div class="verdict-icon">
                            <XCircle size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>Wrong! (0p)</strong>
                            <span>
                                {myGuess.title}{myGuess.artist
                                    ? ` — ${myGuess.artist}`
                                    : ""} • Waiting for reveal...
                            </span>
                        </div>
                    </div>
                {:else if gameMode === "yearGuess"}
                    <form class="year-picker-box" onsubmit={lockInYearGuess}>
                        <div class="decade-row">
                            {#each DECADE_PRESETS as preset}
                                <button
                                    type="button"
                                    class="decade-chip"
                                    class:active={Math.floor(
                                        selectedYear / 10,
                                    ) === Math.floor(preset.year / 10)}
                                    onclick={() => setPresetYear(preset.year)}
                                >
                                    {preset.label}
                                </button>
                            {/each}
                        </div>

                        <div class="year-stepper-row">
                            <button
                                type="button"
                                class="step-btn"
                                onclick={() => stepYear(-5)}
                                aria-label="Minus 5 years"
                            >
                                -5
                            </button>
                            <button
                                type="button"
                                class="step-btn"
                                onclick={() => stepYear(-1)}
                                aria-label="Minus 1 year"
                            >
                                -1
                            </button>

                            <input
                                type="number"
                                class="year-input"
                                min={MIN_YEAR}
                                max={MAX_YEAR}
                                inputmode="numeric"
                                value={selectedYear}
                                oninput={handleYearInput}
                                onblur={handleYearBlur}
                                aria-label="Release year"
                            />

                            <button
                                type="button"
                                class="step-btn"
                                onclick={() => stepYear(1)}
                                aria-label="Plus 1 year"
                            >
                                +1
                            </button>
                            <button
                                type="button"
                                class="step-btn"
                                onclick={() => stepYear(5)}
                                aria-label="Plus 5 years"
                            >
                                +5
                            </button>
                        </div>

                        <button type="submit" class="btn primary">
                            <Calendar size={16} />
                            <span>Lock In {clampYear(selectedYear)}</span>
                        </button>
                    </form>

                    <button
                        class="btn secondary skip-btn"
                        onclick={() => {
                            hapticTap();
                            showSkipConfirm = true;
                        }}
                    >
                        <MinusCircle size={15} />
                        <span>Skip</span>
                    </button>
                {:else if isChoiceMode}
                    <div class="choice-list" class:compact={choices.length > 8}>
                        {#each choices as option, idx (option.id)}
                            <button
                                type="button"
                                class="choice-btn"
                                onclick={() => selectChoice(option)}
                            >
                                <span class="choice-letter">
                                    {String.fromCharCode(65 + idx)}
                                </span>
                                <div class="choice-copy">
                                    <strong>{option.title}</strong>
                                    {#if showChoiceArtists && option.artist}
                                        <span>{option.artist}</span>
                                    {/if}
                                </div>
                            </button>
                        {/each}
                    </div>

                    <button
                        class="btn secondary skip-btn"
                        onclick={() => {
                            hapticTap();
                            showSkipConfirm = true;
                        }}
                    >
                        <MinusCircle size={15} />
                        <span>Skip</span>
                    </button>
                {:else}
                    {#if myGuess?.status === "wrong" && isRaceStyleMode}
                        {#key myGuess.wrongAt ?? myGuess.submittedAt}
                            <div class="wrong-alert">
                                <XCircle size={20} />
                                <div class="wrong-copy">
                                    <strong>Wrong! Try again</strong>
                                    {#if myGuess.title}
                                        <span>
                                            {myGuess.title}{myGuess.artist
                                                ? ` — ${myGuess.artist}`
                                                : ""}
                                        </span>
                                    {/if}
                                </div>
                            </div>
                        {/key}
                    {/if}

                    <div class="search-wrap" bind:this={searchWrapEl}>
                        <div class="input-box">
                            {#if isSearching}
                                <Loader2 size={16} class="search-icon spin" />
                            {:else}
                                <Search size={16} class="search-icon" />
                            {/if}
                            <input
                                type="text"
                                placeholder="Song or artist..."
                                bind:this={searchInputEl}
                                value={searchQuery}
                                onfocus={handleSearchFocus}
                                onblur={handleSearchBlur}
                                oninput={handleSearchInput}
                                autocomplete="off"
                            />
                            {#if searchQuery.length > 0}
                                <button
                                    type="button"
                                    class="clear-btn"
                                    onmousedown={(e) => e.preventDefault()}
                                    onclick={clearSearchInput}
                                    aria-label="Clear search"
                                >
                                    <X size={15} />
                                </button>
                            {/if}
                        </div>

                        {#if isFallbackSearch}
                            <p class="fallback-note">
                                Search busy — showing backup song list
                            </p>
                        {/if}

                        {#if suggestions.length > 0}
                            <ul class="results">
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
                                                {#if track.artist}
                                                    <span>{track.artist}</span>
                                                {/if}
                                            </div>
                                        </button>
                                    </li>
                                {/each}
                            </ul>
                        {:else if noResults && !isSearching && searchQuery.trim().length >= 4}
                            <div class="no-results" in:fade={{ duration: 120 }}>
                                No matching songs found — check spelling or try
                                artist/title
                            </div>
                        {/if}
                    </div>

                    <button
                        class="btn secondary skip-btn"
                        onclick={() => {
                            hapticTap();
                            showSkipConfirm = true;
                        }}
                    >
                        <MinusCircle size={15} />
                        <span>Skip</span>
                    </button>
                {/if}
            {/if}
        {/if}
        {#if showProgress && !(myGuess?.status === "correct" && myGuess?.reveal && isChoiceMode && isMyTurn)}
            <div
                class="status-list"
                class:mobile-hidden={isSearchFocused &&
                    (suggestions.length > 0 || noResults)}
            >
                <h3>Players</h3>
                {#each players as p (p.id)}
                    {@const g = guesses[p.id]}
                    {@const isMe = p.id === myId}
                    {@const isActiveTurn =
                        !isTurnBased || p.id === activePlayerId}
                    <div class="player-row" class:is-me={isMe}>
                        <span class="p-name">
                            <span>{p.name}</span>
                            {#if isMe}
                                <span class="you-tag">You</span>
                            {/if}
                        </span>
                        {#if isActiveTurn}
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
                                {:else if g?.status === "wrong" || g?.status === "wrong_locked"}
                                    <XCircle size={13} />
                                    <span>Wrong</span>
                                {:else if g?.status === "skipped"}
                                    <MinusCircle size={13} />
                                    <span>Skip</span>
                                {:else}
                                    <span>...</span>
                                {/if}
                            </span>
                        {:else}
                            <span class="pill thinking">
                                <span>Waiting</span>
                            </span>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
    {:else if phase === "revealing"}
        <div class="reveal" in:fade={{ duration: 200 }}>
            {#if isTurnBased && !isMyTurn}
                <div class="verdict-banner neutral">
                    <div class="verdict-copy">
                        <strong>{activePlayerName}'s Turn</strong>
                        <span>
                            {#if activePlayerGuess?.outcome === "correct"}
                                Correct! (+{activePlayerGuess.pointsEarned ??
                                    0}p)
                            {:else if activePlayerGuess?.outcome === "partial"}
                                Close! (+{activePlayerGuess.pointsEarned ?? 0}p)
                            {:else if activePlayerGuess?.outcome === "wrong"}
                                Missed it (0p)
                            {:else if activePlayerGuess?.outcome === "skipped"}
                                Skipped (0p)
                            {:else}
                                Out of time (0p)
                            {/if}
                        </span>
                    </div>
                </div>
            {:else if gameMode === "bluff"}
                {@const fooledCount = myGuess?.bluffFooledNames?.length ?? 0}
                {@const earned = myGuess?.pointsEarned ?? 0}
                {#if revealOutcome === "correct"}
                    <div
                        class="verdict-banner correct"
                        in:scale={{ duration: 200, start: 0.95 }}
                    >
                        <div class="verdict-icon">
                            <CheckCircle2 size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                {fooledCount > 0
                                    ? `Spotted It & Fooled ${fooledCount}!`
                                    : "Spotted the Real Song!"}
                            </strong>
                            <span>+{earned} points</span>
                        </div>
                    </div>
                {:else if revealOutcome === "partial"}
                    <div
                        class="verdict-banner partial"
                        in:scale={{ duration: 200, start: 0.95 }}
                    >
                        <div class="verdict-icon">
                            <Sparkles size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                Fooled {fooledCount}
                                {fooledCount === 1 ? "Player" : "Players"}! (+{earned}p)
                            </strong>
                            <span>
                                {myGuess?.votedAuthorName
                                    ? `You fell for ${myGuess.votedAuthorName}'s bluff`
                                    : "You missed the real song"}
                            </span>
                        </div>
                    </div>
                {:else if revealOutcome === "wrong"}
                    <div
                        class="verdict-banner wrong"
                        in:scale={{ duration: 200, start: 0.95 }}
                    >
                        <div class="verdict-icon">
                            <XCircle size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>Fooled! (0p)</strong>
                            <span>
                                {myGuess?.votedAuthorName
                                    ? `You voted for ${myGuess.votedAuthorName}'s bluff`
                                    : `You voted for: ${myGuess?.votedTitle ?? ""}`}
                            </span>
                        </div>
                    </div>
                {:else}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <Clock size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>No Vote (0p)</strong>
                            <span>You didn't vote in time</span>
                        </div>
                    </div>
                {/if}
            {:else if gameMode === "yearGuess"}
                {#if typeof myGuess?.year === "number"}
                    {@const diff = myGuess.yearDiff ?? 0}
                    {@const rank = myGuess.yearRank ?? 1}
                    <div
                        class="verdict-banner {diff === 0 ||
                        (rank === 1 && (myGuess.pointsEarned ?? 0) > 0)
                            ? 'correct'
                            : (myGuess.pointsEarned ?? 0) > 0
                              ? 'partial'
                              : 'wrong'}"
                        in:scale={{ duration: 200, start: 0.95 }}
                    >
                        <div class="verdict-icon">
                            <Calendar size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                {#if diff === 0}
                                    Exact Year! {myGuess.year} (+{myGuess.pointsEarned ??
                                        0}p)
                                {:else if isTurnBased}
                                    Guessed {myGuess.year} (+{myGuess.pointsEarned ??
                                        0}p)
                                {:else if rank === 1}
                                    Closest! {myGuess.year} (+{myGuess.pointsEarned ??
                                        0}p)
                                {:else}
                                    #{rank} Closest • {myGuess.year} (+{myGuess.pointsEarned ??
                                        0}p)
                                {/if}
                            </strong>
                            <span>
                                {diff === 0
                                    ? "Spot-on release year!"
                                    : `${diff} ${diff === 1 ? "year" : "years"} off (${round.reveal?.releaseYear})`}
                            </span>
                        </div>
                    </div>
                {:else if revealOutcome === "skipped"}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <MinusCircle size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>Skipped (0p)</strong>
                            <span>You skipped this song</span>
                        </div>
                    </div>
                {:else}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <Clock size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>No Answer (0p)</strong>
                            <span>Time ran out before guessing</span>
                        </div>
                    </div>
                {/if}
            {:else if revealOutcome === "correct"}
                <div
                    class="verdict-banner correct"
                    in:scale={{ duration: 200, start: 0.95 }}
                >
                    <div class="verdict-icon">
                        <CheckCircle2 size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            Correct!{myGuess?.rank ? ` (#${myGuess.rank})` : ""}
                        </strong>
                        <span>+{myGuess?.pointsEarned ?? 0} points</span>
                    </div>
                </div>
            {:else if revealOutcome === "partial"}
                <div
                    class="verdict-banner partial"
                    in:scale={{ duration: 200, start: 0.95 }}
                >
                    <div class="verdict-icon">
                        <CheckCircle2 size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            {myGuess?.partialType === "song"
                                ? "Close! Right Song"
                                : "Close! Right Artist"} (+{myGuess?.pointsEarned ??
                                0}p)
                        </strong>
                        {#if myGuess?.title}
                            <span>
                                You guessed: {myGuess.title}{myGuess.artist
                                    ? ` — ${myGuess.artist}`
                                    : ""}
                            </span>
                        {/if}
                    </div>
                </div>
            {:else if revealOutcome === "wrong"}
                <div
                    class="verdict-banner wrong"
                    in:scale={{ duration: 200, start: 0.95 }}
                >
                    <div class="verdict-icon">
                        <XCircle size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>Wrong! (0p)</strong>
                        {#if myGuess?.title}
                            <span>
                                You guessed: {myGuess.title}{myGuess.artist
                                    ? ` — ${myGuess.artist}`
                                    : ""}
                            </span>
                        {/if}
                    </div>
                </div>
            {:else if revealOutcome === "skipped"}
                <div class="verdict-banner neutral">
                    <div class="verdict-icon">
                        <MinusCircle size={22} />
                    </div>
                    <div class="verdict-copy">
                        <strong>Skipped (0p)</strong>
                        <span>You skipped this song</span>
                    </div>
                </div>
            {:else}
                <div class="verdict-banner neutral">
                    <div class="verdict-icon">
                        <Clock size={22} />
                    </div>
                    <div class="verdict-copy">
                        <strong>No Answer (0p)</strong>
                        <span>Time ran out before guessing</span>
                    </div>
                </div>
            {/if}

            {#if round.reveal?.winnerName && revealOutcome !== "correct"}
                <div class="winner-note">
                    <Zap size={13} />
                    <span>{round.reveal.winnerName} answered first!</span>
                </div>
            {/if}

            {#if round.reveal?.albumArt}
                <AlbumCover
                    src={round.reveal?.albumArt}
                    fallback={round.reveal?.albumArtFallback}
                    size={172}
                />
            {/if}

            <h2>{round.reveal?.title}</h2>
            <p class="artist">{round.reveal?.artist}</p>

            {#if round.reveal?.releaseYear}
                <div class="year-reveal-pill">
                    <Calendar size={14} />
                    <span>Released {round.reveal.releaseYear}</span>
                </div>
            {/if}

            <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${round.reveal?.artist ?? ""} ${round.reveal?.title ?? ""}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                class="yt-link"
                onclick={() => hapticTap()}
            >
                <span>YouTube</span>
                <ExternalLink size={13} />
            </a>

            {#if isChoiceMode}
                <div class="my-score">
                    Total Score: <strong>{myScore}p</strong>
                </div>

                <div class="leaderboard">
                    <h3>Scores</h3>
                    {#each players as p, i (p.id)}
                        {@const g = guesses[p.id]}
                        {@const isMe = p.id === myId}
                        <div class="lb-row rank-{i + 1}" class:is-me={isMe}>
                            <div class="lb-left-col">
                                <span class="lb-name">
                                    <span class="rank">
                                        {#if i === 0}
                                            <Crown size={14} />
                                        {:else}
                                            #{i + 1}
                                        {/if}
                                    </span>
                                    <span class="lb-player-text">{p.name}</span>
                                    {#if isMe}
                                        <span class="you-tag">You</span>
                                    {/if}
                                </span>
                            </div>
                            <div class="lb-end">
                                {#if g?.outcome === "correct"}
                                    <span class="mini-delta correct">
                                        +{g.pointsEarned}p
                                    </span>
                                {:else if g?.outcome === "partial"}
                                    <span class="mini-delta partial">
                                        +{g.pointsEarned}p
                                    </span>
                                {:else if g?.outcome === "wrong"}
                                    <span class="mini-delta wrong">0p</span>
                                {/if}
                                <strong class="lb-pts">{p.score}p</strong>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}

            {#if gameMode === "bluff" && bluffOptions.length > 0}
                <div class="reveal-choices">
                    <h3>Bluffs & Votes</h3>
                    <div class="reveal-choices-list">
                        {#each bluffOptions as opt (opt.id)}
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
                                    <div class="choice-copy">
                                        <strong>{opt.title}</strong>
                                        {#if opt.artist}
                                            <span>{opt.artist}</span>
                                        {/if}
                                    </div>
                                    <span
                                        class="bluff-origin"
                                        class:real-tag={isReal}
                                    >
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
                                                {v.id === myId
                                                    ? `${v.name} (You)`
                                                    : v.name}
                                            </span>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        {/each}
                    </div>
                </div>
            {:else if isChoiceMode && choices.length > 0}
                <div class="reveal-choices">
                    <h3>Options</h3>
                    <div class="reveal-choices-list">
                        {#each choices as option (option.id)}
                            {@const isRight = option.id === "correct"}
                            {@const isMyWrongPick =
                                !isRight &&
                                (myGuess?.choiceId === option.id ||
                                    (myGuess?.title === option.title &&
                                        myGuess?.artist === option.artist))}
                            <div
                                class="reveal-choice-row"
                                class:is-right={isRight}
                                class:is-wrong-pick={isMyWrongPick}
                            >
                                <div class="choice-copy">
                                    <strong>{option.title}</strong>
                                    {#if showChoiceArtists && option.artist}
                                        <span>{option.artist}</span>
                                    {/if}
                                </div>
                                {#if isRight}
                                    <CheckCircle2 size={16} />
                                {:else if isMyWrongPick}
                                    <XCircle size={16} />
                                {/if}
                            </div>
                        {/each}
                    </div>
                </div>
            {/if}

            {#if !isChoiceMode}
                <div class="my-score">
                    Total Score: <strong>{myScore}p</strong>
                </div>

                <div class="leaderboard">
                    <h3>Scores</h3>
                    {#each players as p, i (p.id)}
                        {@const g = guesses[p.id]}
                        {@const isMe = p.id === myId}
                        <div class="lb-row rank-{i + 1}" class:is-me={isMe}>
                            <div class="lb-left-col">
                                <span class="lb-name">
                                    <span class="rank">
                                        {#if i === 0}
                                            <Crown size={14} />
                                        {:else}
                                            #{i + 1}
                                        {/if}
                                    </span>
                                    <span class="lb-player-text">{p.name}</span>
                                    {#if isMe}
                                        <span class="you-tag">You</span>
                                    {/if}
                                </span>
                                {#if gameMode === "yearGuess" && typeof g?.year === "number"}
                                    <span class="lb-sub">
                                        {g.year} ({g.yearDiff === 0
                                            ? "Exact!"
                                            : `${g.yearDiff}y off`})
                                    </span>
                                {/if}
                            </div>
                            <div class="lb-end">
                                {#if g?.outcome === "correct"}
                                    <span class="mini-delta correct">
                                        +{g.pointsEarned}p
                                    </span>
                                {:else if g?.outcome === "partial"}
                                    <span class="mini-delta partial">
                                        +{g.pointsEarned}p
                                    </span>
                                {:else if g?.outcome === "wrong"}
                                    <span class="mini-delta wrong">0p</span>
                                {/if}
                                <strong class="lb-pts">{p.score}p</strong>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    {/if}

    {#if showSkipConfirm}
        <div
            class="modal-backdrop"
            use:portal
            transition:fade={{ duration: 120 }}
        >
            <div
                class="modal"
                transition:scale={{ duration: 150, start: 0.96 }}
            >
                <h3>
                    {gameMode === "bluff" ? "Skip Bluff?" : "Skip?"}
                </h3>
                <p>
                    {gameMode === "bluff"
                        ? "You won't submit a decoy, but you can still vote."
                        : "You won't be able to guess this song."}
                </p>
                <div class="modal-actions">
                    <button
                        class="btn secondary"
                        onclick={() => {
                            hapticTap();
                            showSkipConfirm = false;
                        }}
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
    .volume-bar {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.45rem 0.85rem 0.45rem 0.5rem;
        border-radius: 12px;
        font-size: 0.82rem;
        color: var(--muted);
    }

    .mute-btn {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
        transition:
            transform 0.1s ease,
            background-color 0.15s ease,
            border-color 0.15s ease,
            color 0.15s ease;
    }

    .mute-btn:hover {
        border-color: rgba(56, 189, 248, 0.45);
        color: var(--accent);
    }

    .mute-btn:active {
        transform: scale(0.94);
    }

    .mute-btn.is-muted {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.42);
        color: #f87171;
    }

    .volume-bar input[type="range"] {
        flex: 1;
    }

    .vol-pct {
        min-width: 42px;
        text-align: right;
        font-weight: 600;
        color: var(--text);
        font-variant-numeric: tabular-nums;
    }

    .vol-pct.is-muted {
        color: #f87171;
        font-size: 0.76rem;
    }

    .unlock-audio-btn {
        width: 100%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        padding: 0.58rem 0.9rem;
        border-radius: 11px;
        border: 1px solid rgba(56, 189, 248, 0.45);
        background: rgba(56, 189, 248, 0.14);
        color: var(--accent);
        font-family: inherit;
        font-size: 0.82rem;
        font-weight: 700;
        cursor: pointer;
    }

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

    .header-badges {
        display: flex;
        align-items: center;
        gap: 0.4rem;
    }

    .round-tag {
        font-size: 0.9rem;
        font-weight: 700;
    }

    .spectator-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.35rem;
        padding: 1.35rem 1rem;
        border-radius: 14px;
        background: rgba(7, 11, 20, 0.72);
        border: 1px solid var(--border);
        text-align: center;
    }

    .spectator-eyebrow {
        font-size: 0.7rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--accent);
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.3);
        padding: 0.18rem 0.6rem;
        border-radius: 999px;
    }

    .spectator-box h3 {
        margin: 0.15rem 0 0;
        font-size: 1.15rem;
    }

    .spectator-box p {
        margin: 0;
        font-size: 0.86rem;
        color: var(--muted);
    }

    .your-turn-pill {
        display: flex;
        justify-content: center;
        padding: 0.42rem 0.85rem;
        border-radius: 10px;
        background: rgba(56, 189, 248, 0.16);
        border: 1.5px solid rgba(56, 189, 248, 0.55);
        color: var(--accent);
        font-size: 0.86rem;
        font-weight: 800;
        letter-spacing: 0.02em;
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

    .choice-badge {
        background: rgba(168, 85, 247, 0.15);
        border-color: rgba(168, 85, 247, 0.35);
        color: #c084fc;
    }

    .reverse-badge {
        background: rgba(244, 114, 182, 0.15);
        border-color: rgba(244, 114, 182, 0.35);
        color: #f472b6;
    }

    .lowpass-badge {
        background: rgba(45, 212, 191, 0.15);
        border-color: rgba(45, 212, 191, 0.35);
        color: #2dd4bf;
    }

    .year-badge,
    .year-reveal-pill {
        background: rgba(251, 146, 60, 0.16);
        border: 1px solid rgba(251, 146, 60, 0.38);
        color: #fb923c;
    }

    .year-reveal-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.8rem;
        border-radius: 999px;
        font-size: 0.82rem;
        font-weight: 800;
    }

    /* Year Guess Picker */
    .year-picker-box {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .decade-row {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 0.32rem;
    }

    .decade-chip {
        min-height: 34px;
        padding: 0.3rem 0.15rem;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.65);
        color: var(--muted);
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        transition:
            background-color 0.14s ease,
            border-color 0.14s ease,
            color 0.14s ease;
    }

    .decade-chip.active {
        background: rgba(251, 146, 60, 0.18);
        border-color: rgba(251, 146, 60, 0.5);
        color: #fb923c;
    }

    .year-stepper-row {
        display: grid;
        grid-template-columns: 44px 44px 1fr 44px 44px;
        gap: 0.4rem;
        align-items: center;
    }

    .step-btn {
        height: 48px;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        font-size: 0.85rem;
        font-weight: 800;
        cursor: pointer;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
        transition:
            transform 0.1s ease,
            border-color 0.14s ease;
    }

    .step-btn:active {
        transform: scale(0.95);
        border-color: rgba(251, 146, 60, 0.55);
    }

    .year-input {
        width: 100%;
        height: 52px;
        border-radius: 14px;
        border: 1.5px solid rgba(251, 146, 60, 0.45);
        background: rgba(7, 11, 20, 0.85);
        color: var(--text);
        font-size: 1.5rem;
        font-weight: 800;
        font-family: inherit;
        text-align: center;
        letter-spacing: 0.04em;
        outline: none;
        -moz-appearance: textfield;
    }

    .year-input::-webkit-outer-spin-button,
    .year-input::-webkit-inner-spin-button {
        -webkit-appearance: none;
        margin: 0;
    }

    .year-input:focus {
        border-color: #fb923c;
    }

    /* Nightclub Bathroom Filter Stepper */
    .filter-steps {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 0.3rem;
    }

    .filter-step {
        padding: 0.36rem 0.18rem;
        border-radius: 8px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        color: var(--muted);
        font-size: 0.65rem;
        font-weight: 700;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .filter-step.passed {
        background: rgba(45, 212, 191, 0.12);
        border-color: rgba(45, 212, 191, 0.3);
        color: #5eead4;
    }

    .filter-step.current {
        background: rgba(45, 212, 191, 0.22);
        border-color: rgba(45, 212, 191, 0.6);
        color: #2dd4bf;
    }

    .bluff-prompt {
        margin: 0;
        font-size: 0.86rem;
        color: var(--muted);
        text-align: center;
    }

    .bluff-prompt strong {
        color: var(--text);
    }

    .bluff-notice {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        padding: 0.72rem 0.9rem;
        border-radius: 12px;
        background: rgba(250, 204, 21, 0.15);
        border: 1.5px solid rgba(250, 204, 21, 0.48);
        color: #facc15;
        text-align: left;
    }

    .bluff-notice :global(svg) {
        flex-shrink: 0;
    }

    .bluff-notice strong {
        display: block;
        font-size: 0.9rem;
    }

    .bluff-notice span {
        display: block;
        font-size: 0.78rem;
        opacity: 0.92;
        margin-top: 0.12rem;
    }

    /* Multiple Choice & Bluff Voting Buttons */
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

    .reveal-choices {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        text-align: left;
    }

    .reveal-choices h3 {
        margin: 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .reveal-choices-list {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
    }

    .bluff-reveal-card {
        contain: layout style;
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        padding: 0.65rem 0.85rem;
        border-radius: 10px;
        background: rgba(7, 11, 20, 0.6);
        border: 1px solid var(--border);
    }

    .bluff-reveal-card.is-my-bluff {
        border-color: rgba(56, 189, 248, 0.55);
        background: rgba(56, 189, 248, 0.1);
    }

    .bluff-reveal-card.is-real {
        background: rgba(34, 197, 94, 0.14);
        border-color: rgba(34, 197, 94, 0.42);
    }

    .bluff-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .bluff-origin {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 0.16rem 0.5rem;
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
        gap: 0.3rem;
    }

    .voter-label {
        font-size: 0.7rem;
        color: var(--muted);
    }

    .voter-chip {
        font-size: 0.7rem;
        font-weight: 600;
        padding: 0.1rem 0.45rem;
        border-radius: 999px;
        background: var(--surface-2);
        color: var(--text);
    }

    .voter-chip.is-me {
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
    }

    .reveal-choice-row {
        contain: layout style;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.6rem;
        padding: 0.55rem 0.8rem;
        border-radius: 10px;
        background: rgba(7, 11, 20, 0.55);
        border: 1px solid var(--border);
        color: var(--muted);
        flex-shrink: 0;
    }

    .reveal-choice-row.is-right {
        background: rgba(34, 197, 94, 0.14);
        border-color: rgba(34, 197, 94, 0.45);
        color: #4ade80;
    }

    .reveal-choice-row.is-right .choice-copy span {
        color: rgba(74, 222, 128, 0.85);
    }

    .reveal-choice-row.is-wrong-pick {
        background: rgba(239, 68, 68, 0.14);
        border-color: rgba(239, 68, 68, 0.45);
        color: #f87171;
    }

    .reveal-choice-row.is-wrong-pick .choice-copy span {
        color: rgba(248, 113, 113, 0.85);
    }

    .race-timer {
        display: flex;
        align-items: center;
        gap: 0.65rem;
    }

    .race-track {
        flex: 1;
        height: 7px;
        border-radius: 999px;
        background: var(--surface-2);
        overflow: hidden;
    }

    @keyframes race-bar-fill {
        from {
            transform: scaleX(0);
        }
        to {
            transform: scaleX(1);
        }
    }

    .race-fill {
        width: 100%;
        height: 100%;
        background: linear-gradient(90deg, #facc15, #38bdf8);
        transform-origin: left center;
        animation: race-bar-fill 30s linear forwards;
        will-change: transform;
    }

    .race-fill.reverse-fill {
        background: linear-gradient(90deg, #f472b6, #38bdf8);
    }

    .race-time {
        font-size: 0.76rem;
        font-weight: 700;
        color: var(--muted);
        min-width: 28px;
        text-align: right;
        font-variant-numeric: tabular-nums;
    }

    .verdict-banner {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.8rem 1rem;
        border-radius: 14px;
        text-align: left;
    }

    .verdict-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .verdict-copy {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .verdict-copy strong {
        font-size: 1rem;
        line-height: 1.2;
    }

    .verdict-copy span {
        font-size: 0.8rem;
        opacity: 0.9;
        margin-top: 0.15rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .verdict-banner.correct {
        background: rgba(34, 197, 94, 0.18);
        border: 1.5px solid rgba(34, 197, 94, 0.55);
        color: #4ade80;
    }

    .verdict-banner.partial {
        background: rgba(250, 204, 21, 0.16);
        border: 1.5px solid rgba(250, 204, 21, 0.5);
        color: #facc15;
    }

    .verdict-banner.wrong {
        background: rgba(239, 68, 68, 0.18);
        border: 1.5px solid rgba(239, 68, 68, 0.55);
        color: #f87171;
    }

    .verdict-banner.neutral {
        background: var(--surface-2);
        border: 1px solid var(--border);
        color: var(--muted);
    }

    .wrong-alert {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        padding: 0.7rem 0.9rem;
        border-radius: 12px;
        background: rgba(239, 68, 68, 0.18);
        border: 1.5px solid rgba(239, 68, 68, 0.55);
        color: #f87171;
        animation: shake 0.34s ease-in-out;
    }

    .wrong-copy {
        display: flex;
        flex-direction: column;
        min-width: 0;
        text-align: left;
    }

    .wrong-copy strong {
        font-size: 0.92rem;
    }

    .wrong-copy span {
        font-size: 0.78rem;
        opacity: 0.9;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    @keyframes shake {
        0%,
        100% {
            transform: translateX(0);
        }
        20%,
        60% {
            transform: translateX(-6px);
        }
        40%,
        80% {
            transform: translateX(6px);
        }
    }

    .winner-note {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.75rem;
        border-radius: 999px;
        background: rgba(250, 204, 21, 0.12);
        border: 1px solid rgba(250, 204, 21, 0.3);
        color: #facc15;
        font-size: 0.78rem;
        font-weight: 600;
    }

    .search-wrap {
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
        scroll-margin-top: 0.75rem;
    }

    .fallback-note {
        margin: -0.2rem 0 0;
        font-size: 0.74rem;
        color: var(--muted);
        text-align: center;
    }

    .no-results {
        padding: 0.75rem 0.9rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px dashed var(--border);
        color: var(--muted);
        font-size: 0.82rem;
        text-align: center;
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
        padding-right: 2.4rem;
    }

    .clear-btn {
        position: absolute;
        right: 0.45rem;
        width: 30px;
        height: 30px;
        border-radius: 999px;
        border: none;
        background: var(--surface-2);
        color: var(--muted);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }

    .clear-btn:hover {
        color: var(--text);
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
        touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
    }

    @media (max-width: 640px) {
        .results {
            max-height: min(250px, 36dvh);
        }

        .status-list.mobile-hidden {
            display: none;
        }
    }

    .result-item {
        contain: layout style;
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
        padding: 0.85rem 1rem;
        border-radius: 12px;
        background: rgba(56, 189, 248, 0.1);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: var(--accent);
    }

    .locked-box :global(.lock-icon) {
        flex-shrink: 0;
    }

    .locked-copy {
        flex: 1;
        min-width: 0;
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
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .change-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.42rem 0.75rem;
        border-radius: 999px;
        border: 1px solid rgba(56, 189, 248, 0.4);
        background: rgba(7, 11, 20, 0.75);
        color: var(--accent);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        flex-shrink: 0;
    }

    .change-btn:disabled {
        opacity: 0.5;
        cursor: default;
    }

    .reveal {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.7rem;
        text-align: center;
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
        contain: layout style;
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 0.68rem 0.9rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        font-size: 0.9rem;
    }

    .lb-row.rank-1 .rank {
        color: #facc15;
    }

    .lb-row.rank-2 .rank {
        color: #cbd5e1;
    }

    .lb-row.rank-3 .rank {
        color: #fb923c;
    }

    .lb-row.is-me {
        background: linear-gradient(
            90deg,
            rgba(56, 189, 248, 0.18),
            rgba(56, 189, 248, 0.08)
        );
        border: 1.5px solid rgba(56, 189, 248, 0.75);
    }

    .lb-row.is-me .lb-player-text {
        color: #ffffff;
        font-weight: 700;
    }

    .lb-row.is-me .lb-pts {
        color: var(--accent);
    }

    .lb-left-col {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        min-width: 0;
    }

    .lb-sub {
        font-size: 0.72rem;
        color: var(--muted);
        margin-top: 0.1rem;
        padding-left: 1.7rem;
    }

    .lb-name {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        font-weight: 600;
        min-width: 0;
    }

    .lb-player-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .lb-end {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-shrink: 0;
    }

    .lb-pts {
        min-width: 44px;
        text-align: right;
    }

    .mini-delta {
        font-size: 0.74rem;
        font-weight: 700;
        padding: 0.15rem 0.5rem;
        border-radius: 999px;
    }

    .mini-delta.correct {
        background: rgba(34, 197, 94, 0.18);
        color: #4ade80;
    }

    .mini-delta.partial {
        background: rgba(250, 204, 21, 0.18);
        color: #facc15;
    }

    .mini-delta.wrong {
        background: rgba(239, 68, 68, 0.16);
        color: #f87171;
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
        width: 100vw;
        height: 100dvh;
        background: rgba(4, 7, 14, 0.8);
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        z-index: 9999;
        overflow-y: auto;
    }

    .modal {
        background: var(--surface-solid);
        border: 1px solid var(--border-top);
        border-radius: var(--radius);
        padding: 1.5rem;
        max-width: 320px;
        width: 100%;
        margin: auto;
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

    .status-list.top-status {
        margin-top: 0.1rem;
        padding-top: 0;
        border-top: none;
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
        contain: layout style;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
        padding: 0.6rem 0.85rem;
        border-radius: 11px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        font-size: 0.88rem;
    }

    .player-row.is-me {
        background: linear-gradient(
            90deg,
            rgba(56, 189, 248, 0.16),
            rgba(56, 189, 248, 0.06)
        );
        border: 1.5px solid rgba(56, 189, 248, 0.68);
    }

    .player-row.is-me .p-name {
        color: #ffffff;
        font-weight: 700;
    }

    .p-name {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        font-weight: 600;
        min-width: 0;
    }

    .pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.25rem 0.6rem;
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

    .pill.skipped {
        background: var(--surface-2);
        color: #64748b;
    }

    .pill.correct {
        background: rgba(34, 197, 94, 0.18);
        color: #4ade80;
    }
</style>
