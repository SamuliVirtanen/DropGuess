<script>
    import { flip } from "svelte/animate";
    import { fade, scale } from "svelte/transition";
    import {
        Volume2,
        VolumeX,
        Volume1,
        RotateCcw,
        SkipForward,
        Eye,
        Play,
        Crown,
        ExternalLink,
        CheckCircle2,
        XCircle,
        X,
        AlertCircle,
        Lock,
        MinusCircle,
        Zap,
        ListChecks,
        EyeOff,
        Rewind,
        Vote,
        Shuffle,
        Disc3,
    } from "lucide-svelte";
    import { searchStudioSong } from "./itunes.js";
    import {
        loadTrack,
        playSnippet,
        continueToLoop,
        stopAudio,
        setVolume,
    } from "./audioPlayer.js";
    import {
        startRound,
        startBluffVoting,
        advanceSnippet,
        revealRound,
        triggerReplay,
        finishGame,
        updateGuess,
    } from "./roomService.js";
    import {
        FALLBACK_CATALOG,
        loadSongCatalog,
        filterSongs,
    } from "./songCatalog.js";
    import { enableWakeLock } from "./wakeAndAudio.js";
    import {
        hapticTap,
        hapticSelect,
        hapticConfirm,
        hapticError,
    } from "./haptics.js";
    import SnippetProgress from "./SnippetProgress.svelte";
    import AlbumCover from "./AlbumCover.svelte";

    let { roomCode, roomData } = $props();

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
    const BLUFF_SPOT_POINTS = 500;
    const BLUFF_FOOL_POINTS = 250;

    const trackKey = `dg_track_${roomCode}`;
    const statsKey = `dg_stats_${roomCode}`;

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

    function isAppleMobileDevice() {
        if (typeof navigator === "undefined") return false;
        const ua = navigator.userAgent || "";
        const isClassicIos = /iPad|iPhone|iPod/.test(ua);
        // iPadOS 13+ identifies as Macintosh in Safari, but exposes multi-touch points
        const isIpadOs =
            (navigator.platform === "MacIntel" || /Macintosh/.test(ua)) &&
            (navigator.maxTouchPoints ?? 0) > 1;
        return isClassicIos || isIpadOs;
    }

    let currentTrack = $state(
        JSON.parse(localStorage.getItem(trackKey) || "null"),
    );
    let loadedUrl = $state("");
    let isLoadingTrack = $state(false);
    let loadError = $state("");
    let failedRoundNum = $state(1);
    let isPlayingClip = $state(false);
    let raceElapsed = $state(0);

    let clipTimer;
    let autoReplayTimer;
    let autoAdvanceTimer;
    let autoNextSongTimer;
    let usedSongs = $state([]);
    let pendingAction = $state(null); // 'next' | 'startVoting' | 'reveal' | 'newSong' | null

    let showIosAudioTip = $state(
        typeof localStorage !== "undefined" &&
            isAppleMobileDevice() &&
            localStorage.getItem("dg_hide_ios_tip") !== "1",
    );

    const savedVol = parseFloat(localStorage.getItem("dg_volume"));
    let volume = $state(Number.isFinite(savedVol) ? savedVol : 0.8);

    const evaluatedSubmissions = new Set();

    let round = $derived(roomData?.currentRound);
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let phase = $derived(round?.phase ?? "idle");
    let guesses = $derived(roomData?.guesses ?? {});
    let votes = $derived(roomData?.votes ?? {});
    let totalRounds = $derived(roomData?.meta?.settings?.totalRounds ?? 10);
    let gameMode = $derived(roomData?.meta?.settings?.gameMode ?? "classic");
    let choiceCount = $derived(
        Math.min(16, Math.max(4, roomData?.meta?.settings?.choiceCount ?? 4)),
    );
    let bluffDuration = $derived(roomData?.meta?.settings?.bluffDuration ?? 15);
    let raceRule = $derived(roomData?.meta?.settings?.raceRule ?? "ranked");
    let autoAdvance = $derived(Boolean(roomData?.meta?.settings?.autoAdvance));
    let matchRule = $derived(roomData?.meta?.settings?.matchRule ?? "exact");
    let isLastRound = $derived((round?.roundNumber ?? 0) >= totalRounds);
    let isStepBasedMode = $derived(
        gameMode === "classic" ||
            gameMode === "multipleChoice" ||
            gameMode === "lowpass",
    );
    let isRaceStyleMode = $derived(
        gameMode === "race" || gameMode === "reverse",
    );

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    let connectedPlayers = $derived(players.filter((p) => p.connected));

    let pendingPlayers = $derived(
        connectedPlayers.filter((p) => {
            if (gameMode === "bluff") {
                if (phase === "bluffing") {
                    const st = guesses[p.id]?.status;
                    return st !== "bluff_locked" && st !== "skipped";
                }
                if (phase === "voting") {
                    return !votes[p.id]?.optionId;
                }
                return false;
            }
            const st = guesses[p.id]?.status;
            if (isRaceStyleMode) return st !== "correct" && st !== "skipped";
            return !st;
        }),
    );

    let allAnsweredCorrectly = $derived(
        connectedPlayers.length > 0 &&
            connectedPlayers.every((p) => guesses[p.id]?.status === "correct"),
    );

    let allActed = $derived(
        connectedPlayers.length > 0 && pendingPlayers.length === 0,
    );

    function dismissIosTip() {
        hapticTap();
        showIosAudioTip = false;
        try {
            localStorage.setItem("dg_hide_ios_tip", "1");
        } catch {
            // Ignore storage errors
        }
    }

    function playCurrentModeClip(stepIdx) {
        if (gameMode === "race") {
            playSnippet(30, true);
            isPlayingClip = true;
        } else if (gameMode === "reverse") {
            playSnippet(30, true, { reverse: true });
            isPlayingClip = true;
        } else if (gameMode === "bluff") {
            playSnippet(bluffDuration);
            triggerPlayVisual(bluffDuration);
        } else if (gameMode === "lowpass") {
            playSnippet(LOWPASS_CLIP_S, false, {
                lowpassFreq: LOWPASS_FREQS[stepIdx],
            });
            triggerPlayVisual(LOWPASS_CLIP_S);
        } else {
            playSnippet(BREAKPOINTS[stepIdx]);
            triggerPlayVisual(BREAKPOINTS[stepIdx]);
        }
    }

    function parseCatalogSong(item) {
        if (item?.title && item?.artist) {
            return {
                title: String(item.title).trim(),
                artist: String(item.artist).trim(),
            };
        }
        const raw = String(item?.query || "").trim();
        const parts = raw.split(/\s[-–—]\s/);
        if (parts.length > 1) {
            return {
                artist: parts[0].trim(),
                title: parts.slice(1).join(" - ").trim(),
            };
        }
        return { title: raw, artist: "" };
    }

    function shuffleArray(list) {
        const arr = [...list];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    function buildMultipleChoiceOptions(
        track,
        filteredPool,
        fullCatalog,
        count,
    ) {
        const correctTitleNorm = norm(track.title);
        const seenTitles = new Set([correctTitleNorm]);

        const options = [
            {
                id: "correct",
                trackId: track.trackId,
                title: track.title,
                artist: track.artist,
            },
        ];

        const sources = [
            shuffleArray(filteredPool),
            shuffleArray(fullCatalog),
            shuffleArray(FALLBACK_CATALOG),
        ];

        for (const source of sources) {
            for (const entry of source) {
                if (options.length >= count) break;
                const parsed = parseCatalogSong(entry);
                const titleKey = norm(parsed.title);
                if (!parsed.title || !titleKey || seenTitles.has(titleKey)) {
                    continue;
                }
                seenTitles.add(titleKey);
                options.push({
                    id: `opt_${options.length}_${Math.random().toString(36).slice(2, 6)}`,
                    trackId: null,
                    title: parsed.title,
                    artist: parsed.artist,
                });
            }
            if (options.length >= count) break;
        }

        return shuffleArray(options);
    }

    function loadPlayerStats() {
        try {
            return JSON.parse(localStorage.getItem(statsKey) || "{}");
        } catch {
            return {};
        }
    }

    function savePlayerStats(stats) {
        try {
            localStorage.setItem(statsKey, JSON.stringify(stats));
        } catch {
            // Ignore storage errors
        }
    }

    function recordRoundStats(roundGuesses) {
        const stats = loadPlayerStats();
        const roundStart = round?.playTrigger ?? 0;

        for (const p of players) {
            const g = roundGuesses[p.id];
            const entry = stats[p.id] || {
                correct: 0,
                partial: 0,
                fooledTotal: 0,
                streak: 0,
                bestStreak: 0,
                bestSnippet: null,
                fastestRaceMs: null,
            };

            if (gameMode === "bluff") {
                const fooledCount = g?.bluffFooledNames?.length ?? 0;
                entry.fooledTotal = (entry.fooledTotal ?? 0) + fooledCount;
                if (g?.outcome === "correct") {
                    entry.correct += 1;
                    entry.streak += 1;
                    entry.bestStreak = Math.max(entry.bestStreak, entry.streak);
                } else {
                    entry.streak = 0;
                }
            } else if (g?.outcome === "correct") {
                entry.correct += 1;
                entry.streak += 1;
                entry.bestStreak = Math.max(entry.bestStreak, entry.streak);

                if (isStepBasedMode && typeof g.snippetIndex === "number") {
                    if (
                        entry.bestSnippet === null ||
                        g.snippetIndex < entry.bestSnippet
                    ) {
                        entry.bestSnippet = g.snippetIndex;
                    }
                } else if (isRaceStyleMode && g.submittedAt && roundStart) {
                    const elapsedMs = Math.max(200, g.submittedAt - roundStart);
                    if (
                        entry.fastestRaceMs === null ||
                        elapsedMs < entry.fastestRaceMs
                    ) {
                        entry.fastestRaceMs = elapsedMs;
                    }
                }
            } else if (g?.outcome === "partial") {
                entry.partial += 1;
                entry.streak = 0;
            } else {
                entry.streak = 0;
            }

            stats[p.id] = entry;
        }

        savePlayerStats(stats);
    }

    function buildEndHighlights() {
        const stats = loadPlayerStats();
        const badges = {};

        let fastestPlayerId = null;
        let fastestValue = Infinity;
        let fastestLabel = "";

        let masterBlufferId = null;
        let topFooled = 0;

        let streakPlayerId = null;
        let topStreak = 2; // Require at least 3 in a row for streak badge

        let sharpPlayerId = null;
        let topCorrect = 1;

        let closePlayerId = null;
        let topPartial = 0;

        for (const p of players) {
            const s = stats[p.id];
            if (!s) continue;

            if (gameMode === "bluff" && (s.fooledTotal ?? 0) > topFooled) {
                topFooled = s.fooledTotal;
                masterBlufferId = p.id;
            }

            if (
                isStepBasedMode &&
                s.bestSnippet !== null &&
                s.bestSnippet < fastestValue
            ) {
                fastestValue = s.bestSnippet;
                fastestPlayerId = p.id;
                if (gameMode === "lowpass") {
                    fastestLabel = `Solved at ${LOWPASS_LABELS[s.bestSnippet]}`;
                } else {
                    fastestLabel = `${BREAKPOINTS[s.bestSnippet]}s Clip Wonder`;
                }
            } else if (
                isRaceStyleMode &&
                s.fastestRaceMs !== null &&
                s.fastestRaceMs < fastestValue
            ) {
                fastestValue = s.fastestRaceMs;
                fastestPlayerId = p.id;
                fastestLabel =
                    gameMode === "reverse"
                        ? `Fastest Reverse: ${(s.fastestRaceMs / 1000).toFixed(1)}s`
                        : `Fastest: ${(s.fastestRaceMs / 1000).toFixed(1)}s`;
            }

            if (s.bestStreak > topStreak) {
                topStreak = s.bestStreak;
                streakPlayerId = p.id;
            }

            if (s.correct > topCorrect) {
                topCorrect = s.correct;
                sharpPlayerId = p.id;
            }

            if (s.partial > topPartial) {
                topPartial = s.partial;
                closePlayerId = p.id;
            }
        }

        if (masterBlufferId && topFooled > 0) {
            badges[masterBlufferId] =
                `Fooled ${topFooled} ${topFooled === 1 ? "Player" : "Players"}`;
        }
        if (fastestPlayerId && fastestLabel && !badges[fastestPlayerId]) {
            badges[fastestPlayerId] = fastestLabel;
        }
        if (streakPlayerId && !badges[streakPlayerId]) {
            badges[streakPlayerId] = `${topStreak}x Streak`;
        }
        if (sharpPlayerId && !badges[sharpPlayerId]) {
            badges[sharpPlayerId] = `${topCorrect}/${totalRounds} Exact`;
        }
        if (closePlayerId && !badges[closePlayerId]) {
            badges[closePlayerId] = `Close Call (${topPartial})`;
        }

        for (const p of players) {
            const s = stats[p.id];
            if (!badges[p.id] && s?.correct > 0) {
                badges[p.id] = `${s.correct}/${totalRounds} Exact`;
            }
        }

        return { badges };
    }

    $effect(() => {
        setVolume(volume);
    });

    $effect(() => {
        if (currentTrack) {
            localStorage.setItem(trackKey, JSON.stringify(currentTrack));
        }
    });

    function clearAllTimers() {
        clearTimeout(clipTimer);
        clearTimeout(autoReplayTimer);
        clearTimeout(autoAdvanceTimer);
        clearTimeout(autoNextSongTimer);
    }

    // Cleanup timers on unmount
    $effect(() => {
        return () => clearAllTimers();
    });

    // Live 30s progress bar in Speed Race & Reverse Audio modes
    $effect(() => {
        if (!isRaceStyleMode || phase !== "guessing" || !round?.playTrigger) {
            raceElapsed = 0;
            return;
        }

        const startTs = round.playTrigger;
        let rafId;

        const tick = () => {
            const elapsed = Math.min(
                RACE_DURATION_S,
                Math.max(0, (Date.now() - startTs) / 1000),
            );
            raceElapsed = elapsed;
            if (elapsed < RACE_DURATION_S) {
                rafId = requestAnimationFrame(tick);
            }
        };

        tick();
        return () => cancelAnimationFrame(rafId);
    });

    // Live submission evaluation
    $effect(() => {
        if (!currentTrack || !round) return;

        if (gameMode === "bluff" && phase === "bluffing") {
            const entries = Object.entries(guesses);
            for (const [pid, g] of entries) {
                if (g?.status !== "locked") continue;

                const evalKey = `bluff_${round.roundNumber}_${pid}_${g.submittedAt}`;
                if (evaluatedSubmissions.has(evalKey)) continue;
                evaluatedSubmissions.add(evalKey);

                if (
                    isExactMatch(g, currentTrack) ||
                    isTitleMatch(g, currentTrack)
                ) {
                    updateGuess(roomCode, pid, {
                        status: "too_real",
                        rejectedTitle: g.title,
                    });
                    continue;
                }

                const newTitleKey = norm(g.title);
                const isDuplicate = entries.some(
                    ([otherPid, otherG]) =>
                        otherPid !== pid &&
                        otherG?.status === "bluff_locked" &&
                        norm(otherG.title) === newTitleKey,
                );

                if (isDuplicate) {
                    updateGuess(roomCode, pid, {
                        status: "duplicate_bluff",
                        rejectedTitle: g.title,
                    });
                } else {
                    updateGuess(roomCode, pid, {
                        status: "bluff_locked",
                    });
                }
            }
            return;
        }

        if (phase !== "guessing") return;

        const entries = Object.entries(guesses);
        let correctCount = entries.filter(
            ([, g]) => g?.status === "correct",
        ).length;

        for (const [pid, g] of entries) {
            if (g?.status !== "locked") continue;

            const evalKey = `${round.roundNumber}_${pid}_${g.submittedAt}`;
            if (evaluatedSubmissions.has(evalKey)) continue;
            evaluatedSubmissions.add(evalKey);

            const exact = isGuessCorrect(g, currentTrack);
            const revealPayload = {
                title: currentTrack.title,
                artist: currentTrack.artist,
                albumArt: currentTrack.albumArt,
                albumArtFallback: currentTrack.albumArtFallback,
            };

            if (exact) {
                if (gameMode === "race" && raceRule === "first") {
                    handleReveal(pid);
                    return;
                }

                if (isRaceStyleMode) {
                    const rank = correctCount + 1;
                    const pts = Math.max(100, 1000 - correctCount * 200);
                    correctCount++;
                    updateGuess(roomCode, pid, {
                        status: "correct",
                        rank,
                        pointsEarned: pts,
                        reveal: revealPayload,
                    });
                } else {
                    updateGuess(roomCode, pid, {
                        status: "correct",
                        pointsEarned: POINTS[snippetIndex],
                        reveal: revealPayload,
                    });
                }
            } else if (isRaceStyleMode) {
                updateGuess(roomCode, pid, {
                    status: "wrong",
                    wrongAt: Date.now(),
                });
            }
        }
    });

    // Auto-Play transitions across modes
    $effect(() => {
        if (!autoAdvance || !round || isLoadingTrack) return;

        if (gameMode === "bluff") {
            if (phase === "bluffing" && allActed) {
                clearTimeout(autoReplayTimer);
                clearTimeout(autoAdvanceTimer);
                autoAdvanceTimer = setTimeout(() => {
                    handleStartBluffVoting();
                }, 900);
            } else if (phase === "voting" && allActed) {
                clearTimeout(autoAdvanceTimer);
                autoAdvanceTimer = setTimeout(() => {
                    handleReveal();
                }, 900);
            }
            return;
        }

        if (phase !== "guessing") return;

        if (isStepBasedMode && allActed) {
            clearTimeout(autoReplayTimer);
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                if (allAnsweredCorrectly) {
                    handleReveal();
                } else {
                    handleNextSnippet();
                }
            }, 900);
        } else if (
            ((gameMode === "race" && raceRule === "ranked") ||
                gameMode === "reverse") &&
            allActed
        ) {
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                handleReveal();
            }, 900);
        }
    });

    // Auto-Play: Ranked Race / Reverse Race auto-starts next song after playing out the current one
    $effect(() => {
        if (
            !autoAdvance ||
            phase !== "revealing" ||
            !(
                (gameMode === "race" && raceRule === "ranked") ||
                gameMode === "reverse"
            ) ||
            isLastRound
        ) {
            return;
        }

        clearTimeout(autoNextSongTimer);
        autoNextSongTimer = setTimeout(() => {
            handleNextRound();
        }, 12000);

        return () => clearTimeout(autoNextSongTimer);
    });

    function triggerPlayVisual(seconds) {
        clearTimeout(clipTimer);
        clearTimeout(autoReplayTimer);
        isPlayingClip = true;

        clipTimer = setTimeout(() => {
            isPlayingClip = false;

            const canAutoReplay =
                (isStepBasedMode && phase === "guessing") ||
                (gameMode === "bluff" && phase === "bluffing");

            if (autoAdvance && canAutoReplay && !allActed) {
                autoReplayTimer = setTimeout(() => {
                    if (
                        (phase === "guessing" || phase === "bluffing") &&
                        !isPlayingClip &&
                        !isLoadingTrack
                    ) {
                        handleReplay();
                    }
                }, 5000);
            }
        }, seconds * 1000);
    }

    function handleVolumeChange(e) {
        volume = parseFloat(e.target.value);
        localStorage.setItem("dg_volume", String(volume));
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

    function isTitleMatch(guess, track) {
        const gTitle = norm(guess?.title);
        const tTitle = norm(track?.title);
        if (!gTitle || !tTitle) return false;
        return gTitle === tTitle;
    }

    function isArtistMatch(guess, track) {
        const gArtist = norm(guess?.artist);
        const tArtist = norm(track?.artist);
        if (!gArtist || !tArtist) return false;
        return gArtist.includes(tArtist) || tArtist.includes(gArtist);
    }

    function isExactMatch(guess, track) {
        if (!guess?.title || !track) return false;
        if (guess.trackId === track.trackId) return true;
        return isTitleMatch(guess, track) && isArtistMatch(guess, track);
    }

    function isGuessCorrect(guess, track) {
        if (!guess || !track) return false;
        if (guess.choiceId === "correct") return true;
        if (guess.trackId === track.trackId) return true;
        if (gameMode === "multipleChoice") return isExactMatch(guess, track);
        if (matchRule === "song") return isTitleMatch(guess, track);
        if (matchRule === "artist") return isArtistMatch(guess, track);
        return isExactMatch(guess, track);
    }

    function requestNextSnippet() {
        if (allAnsweredCorrectly) {
            handleReveal();
            return;
        }
        if (pendingPlayers.length > 0) {
            hapticTap();
            pendingAction = "next";
            return;
        }
        handleNextSnippet();
    }

    function requestStartBluffVoting() {
        if (pendingPlayers.length > 0) {
            hapticTap();
            pendingAction = "startVoting";
            return;
        }
        handleStartBluffVoting();
    }

    function requestReveal() {
        if (pendingPlayers.length > 0) {
            hapticTap();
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
        } else if (action === "startVoting") {
            await handleStartBluffVoting();
        } else if (action === "reveal") {
            await handleReveal();
        } else if (action === "newSong") {
            await handleNewSongSameRound();
        }
    }

    async function loadAndStartRound(targetRoundNum) {
        enableWakeLock();
        clearAllTimers();
        isPlayingClip = false;
        stopAudio();
        isLoadingTrack = true;
        loadError = "";
        failedRoundNum = targetRoundNum;
        evaluatedSubmissions.clear();

        try {
            const catalog = await loadSongCatalog();
            const filtered = filterSongs(roomData?.meta?.settings, catalog);
            if (!filtered.length) {
                throw new Error(
                    "No songs match the selected region/genre filters.",
                );
            }

            let track = null;

            for (let attempt = 0; attempt < 5 && !track; attempt++) {
                const remaining = filtered.filter(
                    (s) => !usedSongs.includes(s.query),
                );
                const pool = remaining.length > 0 ? remaining : filtered;
                const pick = pool[Math.floor(Math.random() * pool.length)];
                usedSongs = [...usedSongs, pick.query];

                track = await searchStudioSong(pick.query);
            }

            if (!track) {
                throw new Error(
                    "Could not load a song preview right now. Tap Try Again.",
                );
            }

            currentTrack = track;
            await loadTrack(currentTrack.previewUrl);
            loadedUrl = currentTrack.previewUrl;

            let extraRoundData = {};
            if (gameMode === "multipleChoice") {
                extraRoundData = {
                    choices: buildMultipleChoiceOptions(
                        currentTrack,
                        filtered,
                        catalog,
                        choiceCount,
                    ),
                };
            } else if (gameMode === "bluff") {
                extraRoundData = {
                    phase: "bluffing",
                    bluffOptions: null,
                };
            }

            await startRound(roomCode, targetRoundNum, extraRoundData);
            playCurrentModeClip(0);
        } catch (err) {
            console.error("Failed to load round:", err);
            hapticError();
            loadError =
                err?.message || "Could not load song preview. Tap Try Again.";
        } finally {
            isLoadingTrack = false;
        }
    }

    async function handleStartBluffVoting() {
        if (!currentTrack) return;
        hapticSelect();
        clearTimeout(autoReplayTimer);
        clearTimeout(autoAdvanceTimer);

        const options = [
            {
                id: "real",
                title: currentTrack.title,
                artist: currentTrack.artist,
                authorId: null,
                authorName: null,
            },
        ];

        const seenTitles = new Set([norm(currentTrack.title)]);

        for (const p of players) {
            const g = guesses[p.id];
            if (g?.status !== "bluff_locked" || !g?.title) continue;
            const titleKey = norm(g.title);
            if (seenTitles.has(titleKey)) continue;
            seenTitles.add(titleKey);

            options.push({
                id: `bluff_${p.id}`,
                title: g.title,
                artist: g.artist ?? "",
                authorId: p.id,
                authorName: p.name,
            });
        }

        if (options.length < 2) {
            const catalog = await loadSongCatalog();
            const filtered = filterSongs(roomData?.meta?.settings, catalog);
            const fallbackList = shuffleArray(
                filtered.length ? filtered : FALLBACK_CATALOG,
            );
            for (const entry of fallbackList) {
                const parsed = parseCatalogSong(entry);
                const key = norm(parsed.title);
                if (parsed.title && key && !seenTitles.has(key)) {
                    seenTitles.add(key);
                    options.push({
                        id: "bluff_house",
                        title: parsed.title,
                        artist: parsed.artist,
                        authorId: "house",
                        authorName: "House Bot",
                    });
                    break;
                }
            }
        }

        await startBluffVoting(roomCode, shuffleArray(options));
    }

    async function handleNextRound() {
        hapticSelect();
        const nextRoundNum = (round?.roundNumber ?? 0) + 1;
        await loadAndStartRound(nextRoundNum);
    }

    async function handleNewSongSameRound() {
        hapticSelect();
        const currentRoundNum = round?.roundNumber ?? 1;
        await loadAndStartRound(currentRoundNum);
    }

    async function handleReplay() {
        hapticSelect();
        enableWakeLock();
        if (await ensureAudioLoaded()) {
            await triggerReplay(roomCode);
            playCurrentModeClip(snippetIndex);
        }
    }

    async function handleNextSnippet() {
        enableWakeLock();
        clearTimeout(autoReplayTimer);
        clearTimeout(autoAdvanceTimer);

        if (allAnsweredCorrectly || snippetIndex >= BREAKPOINTS.length - 1) {
            await handleReveal();
            return;
        }

        hapticSelect();

        const preserved = {};
        for (const [pid, g] of Object.entries(guesses)) {
            if (g.status === "correct") {
                preserved[pid] = g;
            } else if (
                g.status === "locked" &&
                isGuessCorrect(g, currentTrack)
            ) {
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
            playCurrentModeClip(nextIdx);
        }
    }

    async function handleReveal(firstWinnerId = null) {
        if (!currentTrack) return;
        hapticSelect();
        clearAllTimers();
        isPlayingClip = false;

        const updatedPlayers = {};
        const updatedGuesses = {};

        if (gameMode === "bluff") {
            const options = round?.bluffOptions ?? [];

            for (const p of players) {
                const votedOptionId = votes[p.id]?.optionId ?? null;
                const spottedReal = votedOptionId === "real";
                const spotPoints = spottedReal ? BLUFF_SPOT_POINTS : 0;

                const myBluffId = `bluff_${p.id}`;
                const fooledNames = players
                    .filter(
                        (other) =>
                            other.id !== p.id &&
                            votes[other.id]?.optionId === myBluffId,
                    )
                    .map((other) => other.name);

                const foolPoints = fooledNames.length * BLUFF_FOOL_POINTS;
                const earned = spotPoints + foolPoints;

                let outcome = "timeout";
                if (spottedReal) {
                    outcome = "correct";
                } else if (foolPoints > 0) {
                    outcome = "partial";
                } else if (votedOptionId) {
                    outcome = "wrong";
                }

                const votedOpt = options.find((o) => o.id === votedOptionId);

                updatedPlayers[p.id] = { score: p.score + earned };
                updatedGuesses[p.id] = {
                    status: outcome,
                    outcome,
                    pointsEarned: earned,
                    bluffSpotPoints: spotPoints,
                    bluffFooledNames: fooledNames,
                    votedOptionId,
                    votedTitle: votedOpt?.title ?? null,
                    votedAuthorName: votedOpt?.authorName ?? null,
                };
            }

            recordRoundStats(updatedGuesses);

            await revealRound(
                roomCode,
                {
                    title: currentTrack.title,
                    artist: currentTrack.artist,
                    albumArt: currentTrack.albumArt,
                    albumArtFallback: currentTrack.albumArtFallback,
                    bluffOptions: options,
                },
                updatedPlayers,
                updatedGuesses,
            );

            if (await ensureAudioLoaded()) {
                continueToLoop();
            }
            return;
        }

        for (const p of players) {
            const g = guesses[p.id];
            let earned = 0;
            let outcome = "timeout";
            let partialType = null;

            if (firstWinnerId) {
                if (p.id === firstWinnerId) {
                    earned = 1000;
                    outcome = "correct";
                } else if (g?.status === "skipped") {
                    outcome = "skipped";
                } else if (g?.title) {
                    outcome = "wrong";
                }
            } else if (g?.status === "correct") {
                earned = g.pointsEarned ?? 0;
                outcome = "correct";
            } else if (g?.status === "skipped") {
                outcome = "skipped";
            } else if (isStepBasedMode && g?.status === "locked") {
                if (isGuessCorrect(g, currentTrack)) {
                    earned = POINTS[snippetIndex];
                    outcome = "correct";
                } else if (
                    gameMode !== "multipleChoice" &&
                    matchRule === "exact"
                ) {
                    if (isTitleMatch(g, currentTrack)) {
                        earned = Math.round(POINTS[snippetIndex] * 0.5);
                        outcome = "partial";
                        partialType = "song";
                    } else if (isArtistMatch(g, currentTrack)) {
                        earned = Math.round(POINTS[snippetIndex] * 0.3);
                        outcome = "partial";
                        partialType = "artist";
                    } else {
                        outcome = "wrong";
                    }
                } else {
                    outcome = "wrong";
                }
            } else if (g?.title) {
                outcome = "wrong";
            }

            updatedPlayers[p.id] = { score: p.score + earned };
            updatedGuesses[p.id] = {
                status: outcome,
                outcome,
                pointsEarned: earned,
                partialType,
                snippetIndex: g?.snippetIndex ?? snippetIndex,
                submittedAt: g?.submittedAt ?? Date.now(),
            };
        }

        recordRoundStats(updatedGuesses);

        const winnerName = firstWinnerId
            ? (players.find((p) => p.id === firstWinnerId)?.name ?? null)
            : null;

        await revealRound(
            roomCode,
            {
                title: currentTrack.title,
                artist: currentTrack.artist,
                albumArt: currentTrack.albumArt,
                albumArtFallback: currentTrack.albumArtFallback,
                winnerName,
            },
            updatedPlayers,
            updatedGuesses,
        );

        if (await ensureAudioLoaded()) {
            continueToLoop();
        }
    }

    async function handleFinishGame() {
        hapticConfirm();
        clearAllTimers();
        stopAudio();
        const highlights = buildEndHighlights();
        localStorage.removeItem(trackKey);
        localStorage.removeItem(statsKey);
        await finishGame(roomCode, highlights);
    }
</script>

<section class="card" in:fade={{ duration: 150 }}>
    {#if phase === "revealing" && round?.reveal?.albumArt}
        <div
            class="reveal-glow"
            style={`background-image: url(${round.reveal.albumArtFallback || round.reveal.albumArt})`}
        ></div>
    {/if}

    {#if isLoadingTrack}
        <div class="loading-overlay" transition:fade={{ duration: 120 }}>
            <div class="spinner">
                <Disc3 size={34} />
            </div>
            <span>Loading song...</span>
        </div>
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

    {#if showIosAudioTip}
        <div class="ios-tip" transition:fade={{ duration: 120 }}>
            <span>
                On iPhone/iPad, turn off Silent Mode so game audio can play.
            </span>
            <button
                type="button"
                class="tip-close"
                onclick={dismissIosTip}
                aria-label="Dismiss tip"
            >
                <X size={13} />
            </button>
        </div>
    {/if}

    {#if loadError}
        <div class="error-banner" in:fade={{ duration: 140 }}>
            <div class="error-top">
                <AlertCircle size={17} />
                <span>{loadError}</span>
            </div>
            <button
                type="button"
                class="btn primary compact"
                onclick={() => {
                    hapticSelect();
                    loadAndStartRound(failedRoundNum);
                }}
                disabled={isLoadingTrack}
            >
                <RotateCcw size={14} />
                <span>Try Again</span>
            </button>
        </div>
    {/if}

    {#if !round}
        <div class="idle-state">
            <h2>{totalRounds} songs ready</h2>
            <button
                class="btn primary"
                onclick={handleNextRound}
                disabled={isLoadingTrack}
            >
                <Play size={18} fill="currentColor" />
                <span>Start</span>
            </button>
        </div>
    {:else if phase === "bluffing" || phase === "voting"}
        <!-- Music Bluff Phases -->
        <div class="round-header">
            <div class="round-left">
                <span class="round-label">
                    {round.roundNumber} / {totalRounds}
                </span>
                {#if isPlayingClip}
                    <span class="eq" aria-hidden="true">
                        <i></i><i></i><i></i>
                    </span>
                {/if}
            </div>
            <div class="header-badges">
                <span class="badge bluff-badge">
                    {#if phase === "bluffing"}
                        <EyeOff size={12} />
                        <span>Write Bluffs</span>
                    {:else}
                        <Vote size={12} />
                        <span>Voting</span>
                    {/if}
                </span>
            </div>
        </div>

        {#if phase === "bluffing"}
            <div class="controls">
                <button
                    class="btn secondary"
                    onclick={handleReplay}
                    disabled={isLoadingTrack}
                >
                    <RotateCcw size={16} />
                    <span>Replay ({bluffDuration}s)</span>
                </button>
                <button
                    class="btn primary"
                    onclick={requestStartBluffVoting}
                    disabled={isLoadingTrack}
                >
                    <Vote size={16} />
                    <span>Start Voting</span>
                </button>
            </div>

            <button
                class="btn secondary compact"
                onclick={() => {
                    hapticTap();
                    pendingAction = "newSong";
                }}
                disabled={isLoadingTrack}
            >
                <Shuffle size={15} />
                <span>New Song</span>
            </button>

            <div class="status-list">
                <h3>Bluffs</h3>
                {#each players as p (p.id)}
                    {@const g = guesses[p.id]}
                    <div class="player-row" animate:flip={{ duration: 280 }}>
                        <span class="name">
                            {p.name} <small>{p.score}p</small>
                        </span>
                        <span class="pill {g?.status ?? 'thinking'}">
                            {#if g?.status === "bluff_locked"}
                                <Lock size={13} />
                                <span>Ready</span>
                            {:else if g?.status === "too_real" || g?.status === "duplicate_bluff"}
                                <AlertCircle size={13} />
                                <span>Retrying</span>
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
        {:else}
            <!-- Voting Phase -->
            <div class="controls">
                <button
                    class="btn secondary"
                    onclick={handleReplay}
                    disabled={isLoadingTrack}
                >
                    <RotateCcw size={16} />
                    <span>Replay</span>
                </button>
                <button
                    class="btn primary"
                    onclick={requestReveal}
                    disabled={isLoadingTrack}
                >
                    <Eye size={16} />
                    <span>Reveal</span>
                </button>
            </div>

            <div class="status-list">
                <h3>Votes</h3>
                {#each players as p (p.id)}
                    {@const v = votes[p.id]}
                    <div class="player-row" animate:flip={{ duration: 280 }}>
                        <span class="name">
                            {p.name} <small>{p.score}p</small>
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
        <div class="round-header">
            <div class="round-left">
                <span class="round-label">
                    {round.roundNumber} / {totalRounds}
                </span>
                {#if isPlayingClip}
                    <span class="eq" aria-hidden="true">
                        <i></i><i></i><i></i>
                    </span>
                {/if}
            </div>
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
                        <span>Reverse Race</span>
                    </span>
                {:else}
                    {#if gameMode === "multipleChoice"}
                        <span class="badge choice-badge">
                            <ListChecks size={12} />
                            <span>{round.choices?.length ?? choiceCount}</span>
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

        {#if isStepBasedMode}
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
            {:else}
                <SnippetProgress
                    breakpoints={BREAKPOINTS}
                    {snippetIndex}
                    playTrigger={round?.playTrigger ?? 0}
                />
            {/if}

            <div class="controls">
                <button
                    class="btn secondary"
                    onclick={handleReplay}
                    disabled={isLoadingTrack}
                >
                    <RotateCcw size={16} />
                    <span>Replay</span>
                </button>
                <button
                    class="btn primary"
                    onclick={requestNextSnippet}
                    disabled={isLoadingTrack}
                >
                    {#if allAnsweredCorrectly || snippetIndex >= BREAKPOINTS.length - 1}
                        <Eye size={16} />
                        <span>Reveal</span>
                    {:else if gameMode === "lowpass"}
                        <SkipForward size={16} />
                        <span>
                            Clearer ({LOWPASS_LABELS[snippetIndex + 1]})
                        </span>
                    {:else}
                        <SkipForward size={16} />
                        <span>Next ({BREAKPOINTS[snippetIndex + 1]}s)</span>
                    {/if}
                </button>
            </div>

            <div class="sub-controls">
                <button
                    class="btn secondary compact"
                    onclick={requestReveal}
                    disabled={isLoadingTrack}
                >
                    <Eye size={15} />
                    <span>Reveal</span>
                </button>
                <button
                    class="btn secondary compact"
                    onclick={() => {
                        hapticTap();
                        pendingAction = "newSong";
                    }}
                    disabled={isLoadingTrack}
                >
                    <Shuffle size={15} />
                    <span>New Song</span>
                </button>
            </div>
        {:else}
            <!-- Speed Race & Reverse Race modes -->
            <div class="race-timer">
                <div class="race-track">
                    <div
                        class="race-fill"
                        class:reverse-fill={gameMode === "reverse"}
                        style={`transform: scaleX(${raceElapsed / RACE_DURATION_S})`}
                    ></div>
                </div>
                <span class="race-time">
                    {Math.max(0, Math.ceil(RACE_DURATION_S - raceElapsed))}s
                </span>
            </div>

            <div class="controls">
                <button
                    class="btn secondary"
                    onclick={handleReplay}
                    disabled={isLoadingTrack}
                >
                    <RotateCcw size={16} />
                    <span>Restart</span>
                </button>
                <button
                    class="btn primary"
                    onclick={requestReveal}
                    disabled={isLoadingTrack}
                >
                    <Eye size={16} />
                    <span>Reveal</span>
                </button>
            </div>

            <button
                class="btn secondary compact"
                onclick={() => {
                    hapticTap();
                    pendingAction = "newSong";
                }}
                disabled={isLoadingTrack}
            >
                <Shuffle size={15} />
                <span>New Song</span>
            </button>
        {/if}

        <div class="status-list">
            <h3>Players</h3>
            {#each players as p (p.id)}
                {@const g = guesses[p.id]}
                <div class="player-row" animate:flip={{ duration: 280 }}>
                    <span class="name">{p.name} <small>{p.score}p</small></span>
                    <span class="pill {g?.status ?? 'thinking'}">
                        {#if g?.status === "correct"}
                            <CheckCircle2 size={13} />
                            <span>
                                {g.rank ? `#${g.rank} ` : ""}+{g.pointsEarned}p
                            </span>
                        {:else if g?.status === "locked"}
                            <Lock size={13} />
                            <span>Locked</span>
                        {:else if g?.status === "wrong"}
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
    {:else if phase === "revealing"}
        <div class="reveal" in:fade={{ duration: 200 }}>
            {#if round.reveal?.winnerName}
                <div class="winner-banner">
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
                onclick={() => hapticTap()}
            >
                <span>YouTube</span>
                <ExternalLink size={13} />
            </a>

            {#if gameMode === "bluff" && (round.reveal?.bluffOptions ?? round.bluffOptions)?.length > 0}
                {@const bluffList =
                    round.reveal?.bluffOptions ?? round.bluffOptions}
                <div class="status-list">
                    <h3>Bluff Breakdown</h3>
                    {#each bluffList as opt (opt.id)}
                        {@const voters = players.filter(
                            (pl) => votes[pl.id]?.optionId === opt.id,
                        )}
                        <div
                            class="bluff-reveal-card"
                            class:is-real={opt.id === "real"}
                        >
                            <div class="bluff-card-top">
                                <div class="bluff-track-col">
                                    <strong>{opt.title}</strong>
                                    {#if opt.artist}
                                        <span>{opt.artist}</span>
                                    {/if}
                                </div>
                                <span
                                    class="bluff-origin"
                                    class:real-tag={opt.id === "real"}
                                >
                                    {opt.id === "real"
                                        ? "REAL SONG"
                                        : `Bluff by ${opt.authorName}`}
                                </span>
                            </div>
                            {#if voters.length > 0}
                                <div class="voter-row">
                                    <span class="voter-label">Votes:</span>
                                    {#each voters as v (v.id)}
                                        <span class="voter-chip">{v.name}</span>
                                    {/each}
                                </div>
                            {/if}
                        </div>
                    {/each}
                </div>
            {/if}

            <div class="status-list">
                <h3>Scores</h3>
                {#each players as p, i (p.id)}
                    {@const g = guesses[p.id]}
                    <div
                        class="player-row rank-{i + 1}"
                        animate:flip={{ duration: 300 }}
                    >
                        <div class="player-info-col">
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
                            {#if gameMode === "bluff" && g?.bluffFooledNames?.length > 0}
                                <span class="guessed-sub">
                                    Fooled: {g.bluffFooledNames.join(", ")}
                                </span>
                            {:else if (g?.outcome === "wrong" || g?.outcome === "partial") && g?.title}
                                <span class="guessed-sub">
                                    Guessed: {g.title}{g.artist
                                        ? ` — ${g.artist}`
                                        : ""}
                                </span>
                            {/if}
                        </div>

                        <div class="score-end">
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
                            <strong class="pts">{p.score}p</strong>
                        </div>
                    </div>
                {/each}
            </div>

            {#if isLastRound}
                <button class="btn primary" onclick={handleFinishGame}>
                    <span>Finish</span>
                </button>
            {:else}
                <button
                    class="btn primary"
                    onclick={handleNextRound}
                    disabled={isLoadingTrack}
                >
                    <Play size={18} fill="currentColor" />
                    <span>
                        Next Song ({round.roundNumber + 1}/{totalRounds})
                    </span>
                </button>
            {/if}
        </div>
    {/if}

    {#if pendingAction}
        <div
            class="modal-backdrop"
            use:portal
            transition:fade={{ duration: 120 }}
        >
            <div
                class="modal"
                transition:scale={{ duration: 150, start: 0.96 }}
            >
                <h3>Are you sure?</h3>
                <p>
                    {#if pendingAction === "newSong"}
                        Swap to a different song for this round? Current guesses
                        will be cleared.
                    {:else if pendingAction === "startVoting"}
                        {pendingPlayers.length === 1
                            ? `${pendingPlayers[0].name} hasn't submitted a bluff yet.`
                            : `${pendingPlayers.length} players haven't submitted a bluff yet.`}
                    {:else}
                        {pendingPlayers.length === 1
                            ? `${pendingPlayers[0].name} hasn't answered yet.`
                            : `${pendingPlayers.length} players haven't answered yet.`}
                    {/if}
                </p>
                <div class="modal-actions">
                    <button
                        class="btn secondary"
                        onclick={() => {
                            hapticTap();
                            pendingAction = null;
                        }}
                    >
                        {pendingAction === "newSong" ? "Cancel" : "Wait"}
                    </button>
                    <button class="btn primary" onclick={confirmPendingAction}>
                        {#if pendingAction === "newSong"}
                            New Song
                        {:else if pendingAction === "startVoting"}
                            Start Voting
                        {:else if pendingAction === "reveal"}
                            Reveal
                        {:else}
                            Continue
                        {/if}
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
        filter: blur(32px) saturate(1.3);
        opacity: 0.22;
        pointer-events: none;
        z-index: 0;
        transform: translateZ(0);
        will-change: transform;
    }

    .card > :not(.reveal-glow):not(.loading-overlay) {
        position: relative;
        z-index: 1;
    }

    .loading-overlay {
        position: absolute;
        inset: 0;
        background: rgba(7, 11, 20, 0.82);
        backdrop-filter: blur(6px);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        z-index: 20;
        border-radius: var(--radius);
        color: var(--muted);
        font-size: 0.9rem;
        font-weight: 600;
    }

    .spinner {
        color: var(--accent);
        display: flex;
        animation: spin 1s linear infinite;
    }

    @keyframes spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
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

    .ios-tip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.45rem 0.75rem;
        border-radius: 10px;
        background: rgba(56, 189, 248, 0.08);
        border: 1px solid rgba(56, 189, 248, 0.22);
        color: var(--muted);
        font-size: 0.75rem;
        line-height: 1.3;
    }

    .tip-close {
        border: none;
        background: transparent;
        color: var(--muted);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0.2rem;
        cursor: pointer;
        flex-shrink: 0;
    }

    .tip-close:hover {
        color: var(--text);
    }

    .error-banner {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        padding: 0.8rem 0.95rem;
        border-radius: 12px;
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(239, 68, 68, 0.35);
        color: #f87171;
        font-size: 0.85rem;
        font-weight: 600;
    }

    .error-top {
        display: flex;
        align-items: center;
        gap: 0.5rem;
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

    .header-badges {
        display: flex;
        align-items: center;
        gap: 0.4rem;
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
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
    }

    .race-badge {
        background: rgba(250, 204, 21, 0.14);
        border-color: rgba(250, 204, 21, 0.35);
        color: #facc15;
    }

    .choice-badge,
    .bluff-badge {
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

    /* Nightclub Bathroom Filter Stepper */
    .filter-steps {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 0.3rem;
    }

    .filter-step {
        padding: 0.38rem 0.2rem;
        border-radius: 8px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        color: var(--muted);
        font-size: 0.66rem;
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

    .race-fill {
        width: 100%;
        height: 100%;
        background: linear-gradient(90deg, #facc15, #38bdf8);
        transform-origin: left center;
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

    .winner-banner {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.45rem 0.9rem;
        border-radius: 999px;
        background: rgba(34, 197, 94, 0.15);
        border: 1px solid rgba(34, 197, 94, 0.35);
        color: #4ade80;
        font-size: 0.84rem;
        font-weight: 700;
    }

    .controls,
    .sub-controls {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
    }

    .compact {
        min-height: 42px;
        padding: 0.5rem 0.75rem;
        font-size: 0.86rem;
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

    .bluff-reveal-card {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        padding: 0.7rem 0.9rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
    }

    .bluff-reveal-card.is-real {
        background: rgba(34, 197, 94, 0.12);
        border-color: rgba(34, 197, 94, 0.4);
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

    .player-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.6rem;
        background: rgba(7, 11, 20, 0.65);
        border: 1px solid var(--border);
        padding: 0.72rem 0.95rem;
        border-radius: 12px;
        font-size: 0.92rem;
    }

    .player-info-col {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .guessed-sub {
        font-size: 0.74rem;
        color: var(--muted);
        margin-top: 0.15rem;
        padding-left: 1.9rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .score-end {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-shrink: 0;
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
        min-width: 44px;
        text-align: right;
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

    .pill.wrong {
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

    .pill.partial {
        background: rgba(250, 204, 21, 0.18);
        color: #facc15;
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
        max-width: 340px;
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
        font-size: 0.92rem;
    }

    .modal-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
        margin-top: 0.5rem;
    }
</style>
