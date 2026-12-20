<script>
    import { fade, fly } from "svelte/transition";
    import { cubicOut } from "svelte/easing";
    import {
        Volume1,
        RotateCcw,
        SkipForward,
        Eye,
        Play,
        ExternalLink,
        X,
        AlertCircle,
        Zap,
        ListChecks,
        EyeOff,
        Rewind,
        Calendar,
        Vote,
        Shuffle,
        Disc3,
    } from "lucide-svelte";
    import { searchStudioSong } from "../services/itunes.js";
    import {
        loadTrack,
        continueToLoop,
        stopAudio,
        setVolume,
    } from "../services/audioPlayer.js";
    import {
        startRound,
        startBluffVoting,
        advanceSnippet,
        revealRound,
        triggerReplay,
        finishGame,
        updateGuess,
    } from "../services/roomService.js";
    import { enableWakeLock } from "../services/wakeAndAudio.js";
    import {
        hapticTap,
        hapticSelect,
        hapticConfirm,
        hapticError,
    } from "../services/haptics.js";
    import {
        BREAKPOINTS,
        POINTS,
        RACE_DURATION_S,
        LOWPASS_LABELS,
    } from "../game/constants.js";
    import {
        FALLBACK_CATALOG,
        loadSongCatalog,
        filterSongs,
    } from "../game/songCatalog.js";
    import {
        norm,
        isTitleMatch,
        isExactMatch,
        isGuessCorrect,
    } from "../game/matching.js";
    import {
        cacheTrackMeta,
        parseCatalogSong,
        shuffleArray,
        buildMultipleChoiceOptions,
    } from "../game/choices.js";
    import { resolveTrackReleaseYear } from "../game/yearLookup.js";
    import { playModeClip } from "../game/playback.js";
    import {
        recordRoundStats,
        buildEndHighlights,
        scoreBluffRound,
        scoreYearGuessRound,
        scoreStandardRound,
    } from "../game/scoring.js";
    import { t } from "../i18n/i18n.svelte.js";
    import SnippetProgress from "../ui/SnippetProgress.svelte";
    import AlbumCover from "../ui/AlbumCover.svelte";
    import VolumeBar from "../ui/VolumeBar.svelte";
    import ConfirmModal from "../ui/ConfirmModal.svelte";
    import PlayerStatusList from "../ui/PlayerStatusList.svelte";
    import Scoreboard from "../ui/Scoreboard.svelte";
    import BluffRevealList from "../modes/BluffRevealList.svelte";

    let { roomCode, roomData, myId = "" } = $props();

    const trackKey = `dg_track_${roomCode}`;
    const statsKey = `dg_stats_${roomCode}`;

    function isAppleMobileDevice() {
        if (typeof navigator === "undefined") return false;
        const ua = navigator.userAgent || "";
        const isClassicIos = /iPad|iPhone|iPod/.test(ua);
        const isIpadOs =
            (navigator.platform === "MacIntel" || /Macintosh/.test(ua)) &&
            (navigator.maxTouchPoints ?? 0) > 1;
        return isClassicIos || isIpadOs;
    }

    function getDefaultVolume() {
        if (typeof navigator === "undefined") return 0.25;
        const ua = navigator.userAgent || "";
        const isMobileOrTablet =
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
                ua,
            ) ||
            (navigator.platform === "MacIntel" &&
                (navigator.maxTouchPoints ?? 0) > 1) ||
            (typeof window !== "undefined" &&
                window.matchMedia?.("(pointer: coarse)")?.matches);
        return isMobileOrTablet ? 0.75 : 0.25;
    }

    let currentTrack = $state(
        JSON.parse(localStorage.getItem(trackKey) || "null"),
    );
    let loadedUrl = $state("");
    let isLoadingTrack = $state(false);
    let loadError = $state("");
    let failedRoundNum = $state(1);
    let failedTurnIdx = $state(0);
    let isPlayingClip = $state(false);
    let raceSecondsLeft = $state(RACE_DURATION_S);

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

    const defaultVol = getDefaultVolume();
    const savedVol = parseFloat(localStorage.getItem("dg_volume"));
    let volume = $state(Number.isFinite(savedVol) ? savedVol : defaultVol);
    let lastNonZeroVolume = $state(
        Number.isFinite(savedVol) && savedVol > 0 ? savedVol : defaultVol,
    );

    const evaluatedSubmissions = new Set();

    let round = $derived(roomData?.currentRound);
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let phase = $derived(round?.phase ?? "idle");
    let guesses = $derived(roomData?.guesses ?? {});
    let votes = $derived(roomData?.votes ?? {});
    let settings = $derived(roomData?.meta?.settings ?? {});
    let totalRounds = $derived(settings.totalRounds ?? 10);
    let gameMode = $derived(settings.gameMode ?? "classic");
    let choiceCount = $derived(
        Math.min(22, Math.max(4, settings.choiceCount ?? 4)),
    );
    let choicePlayStyle = $derived(settings.choicePlayStyle ?? "steps");
    let reverseInput = $derived(settings.reverseInput ?? "choices");
    let raceInput = $derived(settings.raceInput ?? "search");
    let bluffDuration = $derived(settings.bluffDuration ?? 15);
    let yearDuration = $derived(settings.yearDuration ?? 15);
    let raceRule = $derived(settings.raceRule ?? "ranked");
    let autoAdvance = $derived(Boolean(settings.autoAdvance));
    let autoReplayDelay = $derived(
        Math.min(10, Math.max(0, settings.autoReplayDelay ?? 5)),
    );
    let remoteAudio = $derived(Boolean(settings.remoteAudio));
    let matchRule = $derived(settings.matchRule ?? "exact");

    let isChoiceMode = $derived(
        gameMode === "multipleChoice" ||
            (gameMode === "reverse" && reverseInput === "choices") ||
            (gameMode === "race" && raceInput === "choices"),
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
        gameMode !== "bluff" && Boolean(settings.turnBased),
    );
    let activePlayerId = $derived(
        isTurnBased ? (round?.activePlayerId ?? null) : null,
    );
    let activePlayerName = $derived(
        isTurnBased ? (round?.activePlayerName ?? null) : null,
    );

    let players = $derived(
        roomData?.players
            ? Object.entries(roomData.players)
                  .map(([id, p]) => ({ id, ...p }))
                  .sort((a, b) => b.score - a.score)
            : [],
    );

    let connectedPlayers = $derived(players.filter((p) => p.connected));

    // Stable order by player ID so score changes don't scramble turn rotation
    let turnOrderPlayers = $derived(
        [...connectedPlayers].sort((a, b) => a.id.localeCompare(b.id)),
    );

    let currentTurnIndex = $derived(round?.turnIndex ?? 0);
    let currentTurnTotal = $derived(
        Math.max(1, round?.turnTotal ?? turnOrderPlayers.length),
    );
    let hasMoreTurnsInRound = $derived(
        isTurnBased && currentTurnIndex + 1 < turnOrderPlayers.length,
    );
    let nextTurnPlayer = $derived(
        hasMoreTurnsInRound ? turnOrderPlayers[currentTurnIndex + 1] : null,
    );

    let isLastRound = $derived(
        isTurnBased
            ? (round?.roundNumber ?? 0) >= totalRounds && !hasMoreTurnsInRound
            : (round?.roundNumber ?? 0) >= totalRounds,
    );

    let activeRoundPlayers = $derived(
        isTurnBased && activePlayerId
            ? connectedPlayers.filter((p) => p.id === activePlayerId)
            : connectedPlayers,
    );

    let pendingPlayers = $derived(
        activeRoundPlayers.filter((p) => {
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
            if (isRaceStyleMode) {
                return (
                    st !== "correct" &&
                    st !== "skipped" &&
                    st !== "wrong_locked"
                );
            }
            return !st;
        }),
    );

    let allAnsweredCorrectly = $derived(
        activeRoundPlayers.length > 0 &&
            activeRoundPlayers.every(
                (p) => guesses[p.id]?.status === "correct",
            ),
    );

    let allActed = $derived(
        activeRoundPlayers.length > 0 && pendingPlayers.length === 0,
    );

    let modalMessage = $derived.by(() => {
        if (pendingAction === "newSong") {
            return t("modal.newSongConfirm");
        }
        if (pendingAction === "startVoting") {
            return pendingPlayers.length === 1
                ? t("modal.oneMissingBluff", { name: pendingPlayers[0].name })
                : t("modal.manyMissingBluff", { count: pendingPlayers.length });
        }
        return pendingPlayers.length === 1
            ? t("modal.oneMissingAnswer", { name: pendingPlayers[0].name })
            : t("modal.manyMissingAnswer", { count: pendingPlayers.length });
    });

    let modalConfirmLabel = $derived.by(() => {
        if (pendingAction === "newSong") return t("host.newSong");
        if (pendingAction === "startVoting") return t("host.startVoting");
        if (pendingAction === "reveal") return t("host.reveal");
        return t("modal.continue");
    });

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
        const result = playModeClip({
            gameMode,
            choicePlayStyle,
            bluffDuration,
            yearDuration,
            stepIdx,
        });
        if (result.loop) {
            isPlayingClip = true;
        } else {
            triggerPlayVisual(result.duration);
        }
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

    $effect(() => {
        return () => clearAllTimers();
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

        if (gameMode === "yearGuess" || phase !== "guessing") return;

        const entries = Object.entries(guesses);
        let correctCount = entries.filter(
            ([, g]) => g?.status === "correct",
        ).length;

        for (const [pid, g] of entries) {
            if (isTurnBased && activePlayerId && pid !== activePlayerId) {
                continue;
            }
            if (g?.status !== "locked") continue;

            const evalKey = `${round.roundNumber}_${currentTurnIndex}_${pid}_${g.submittedAt}`;
            if (evaluatedSubmissions.has(evalKey)) continue;
            evaluatedSubmissions.add(evalKey);

            const exact = isGuessCorrect(g, currentTrack, {
                isChoiceMode,
                matchRule,
            });
            const revealPayload = {
                title: currentTrack.title,
                artist: currentTrack.artist,
                albumArt: currentTrack.albumArt,
                albumArtFallback: currentTrack.albumArtFallback,
            };

            if (exact) {
                if (gameMode === "race" && raceRule === "first") {
                    handleReveal(pid, { silent: true });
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
                    status: isChoiceMode ? "wrong_locked" : "wrong",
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
                    handleStartBluffVoting({ silent: true });
                }, 900);
            } else if (phase === "voting" && allActed) {
                clearTimeout(autoAdvanceTimer);
                autoAdvanceTimer = setTimeout(() => {
                    handleReveal(null, { silent: true });
                }, 900);
            }
            return;
        }

        if (phase !== "guessing") return;

        if (gameMode === "yearGuess" && allActed) {
            clearTimeout(autoReplayTimer);
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                handleReveal(null, { silent: true });
            }, 900);
        } else if (isStepBasedMode && allActed) {
            clearTimeout(autoReplayTimer);
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                if (allAnsweredCorrectly) {
                    handleReveal(null, { silent: true });
                } else {
                    handleNextSnippet({ silent: true });
                }
            }, 900);
        } else if (
            (gameMode === "race" ||
                gameMode === "reverse" ||
                (gameMode === "multipleChoice" &&
                    choicePlayStyle === "full30")) &&
            allActed
        ) {
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                handleReveal(null, { silent: true });
            }, 900);
        }
    });

    // Auto-reveal in Race + Multiple Choice once every player is locked out
    $effect(() => {
        if (
            !round ||
            isLoadingTrack ||
            phase !== "guessing" ||
            gameMode !== "race" ||
            !isChoiceMode ||
            !allActed
        ) {
            return;
        }

        clearTimeout(autoAdvanceTimer);
        autoAdvanceTimer = setTimeout(() => {
            handleReveal(null, { silent: true });
        }, 900);
    });

    // Auto-Play: Ranked Race / Reverse Race / Full-30s Choice auto-starts next song
    $effect(() => {
        if (
            !autoAdvance ||
            phase !== "revealing" ||
            !(
                (gameMode === "race" && raceRule === "ranked") ||
                gameMode === "reverse" ||
                (gameMode === "multipleChoice" && choicePlayStyle === "full30")
            ) ||
            isLastRound
        ) {
            return;
        }

        clearTimeout(autoNextSongTimer);
        autoNextSongTimer = setTimeout(() => {
            handleNextRound({ silent: true });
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
                ((isStepBasedMode || gameMode === "yearGuess") &&
                    phase === "guessing") ||
                (gameMode === "bluff" && phase === "bluffing");

            if (autoAdvance && canAutoReplay && !allActed) {
                autoReplayTimer = setTimeout(() => {
                    if (
                        (phase === "guessing" || phase === "bluffing") &&
                        !isPlayingClip &&
                        !isLoadingTrack
                    ) {
                        handleReplay({ silent: true });
                    }
                }, autoReplayDelay * 1000);
            }
        }, seconds * 1000);
    }

    function handleVolumeChange(nextVol) {
        volume = nextVol;
        if (volume > 0) lastNonZeroVolume = volume;
        localStorage.setItem("dg_volume", String(volume));
        setVolume(volume);
    }

    function toggleMute() {
        hapticTap();
        if (volume > 0) {
            lastNonZeroVolume = volume;
            volume = 0;
        } else {
            volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : defaultVol;
        }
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
        if (action === "next") await handleNextSnippet();
        else if (action === "startVoting") await handleStartBluffVoting();
        else if (action === "reveal") await handleReveal();
        else if (action === "newSong") await handleNewSongSameRound();
    }

    async function loadAndStartRound(targetRoundNum, targetTurnIdx = 0) {
        enableWakeLock();
        clearAllTimers();
        isPlayingClip = false;
        stopAudio();
        isLoadingTrack = true;
        loadError = "";
        failedRoundNum = targetRoundNum;
        failedTurnIdx = targetTurnIdx;
        evaluatedSubmissions.clear();

        try {
            const catalog = await loadSongCatalog();
            const filtered = filterSongs(settings, catalog);
            if (!filtered.length) {
                throw new Error(t("host.errorNoSongs"));
            }

            let track = null;
            let pickedEntry = null;

            for (let attempt = 0; attempt < 5 && !track; attempt++) {
                const remaining = filtered.filter(
                    (s) => !usedSongs.includes(s.query),
                );
                const pool = remaining.length > 0 ? remaining : filtered;
                const pick = pool[Math.floor(Math.random() * pool.length)];
                usedSongs = [...usedSongs, pick.query];

                const candidate = await searchStudioSong(pick.query);
                if (!candidate) continue;

                pickedEntry = pick;
                cacheTrackMeta(pick.query, candidate.title, candidate.artist);

                if (gameMode === "yearGuess") {
                    const year =
                        pickedEntry?.year ??
                        (await resolveTrackReleaseYear(candidate));
                    if (!year && attempt < 4) continue;
                    track = {
                        ...candidate,
                        releaseYear: year ?? new Date().getFullYear(),
                    };
                } else {
                    track = candidate;
                }
            }

            if (!track) {
                throw new Error(t("host.errorLoadPreview"));
            }

            currentTrack = track;
            await loadTrack(currentTrack.previewUrl);
            loadedUrl = currentTrack.previewUrl;

            let extraRoundData = {};
            if (isChoiceMode) {
                extraRoundData = {
                    choices: buildMultipleChoiceOptions(
                        currentTrack,
                        pickedEntry,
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

            if (remoteAudio && currentTrack.previewUrl) {
                extraRoundData.previewUrl = currentTrack.previewUrl;
            }

            if (isTurnBased && turnOrderPlayers.length > 0) {
                const safeIdx = targetTurnIdx % turnOrderPlayers.length;
                const turnPlayer = turnOrderPlayers[safeIdx];
                extraRoundData.activePlayerId = turnPlayer.id;
                extraRoundData.activePlayerName = turnPlayer.name;
                extraRoundData.turnIndex = safeIdx;
                extraRoundData.turnTotal = turnOrderPlayers.length;
            }

            await startRound(roomCode, targetRoundNum, extraRoundData);
            playCurrentModeClip(0);
        } catch (err) {
            console.error("Failed to load round:", err);
            hapticError();
            loadError = err?.message || t("host.errorLoadPreview");
        } finally {
            isLoadingTrack = false;
        }
    }

    async function handleStartBluffVoting({ silent = false } = {}) {
        if (!currentTrack) return;
        if (!silent) hapticSelect();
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
            const filtered = filterSongs(settings, catalog);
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

    async function handleNextRound({ silent = false } = {}) {
        if (!silent) hapticSelect();
        if (!round) {
            await loadAndStartRound(1, 0);
            return;
        }

        if (isTurnBased) {
            if (currentTurnIndex + 1 < turnOrderPlayers.length) {
                await loadAndStartRound(
                    round.roundNumber,
                    currentTurnIndex + 1,
                );
            } else {
                await loadAndStartRound(round.roundNumber + 1, 0);
            }
            return;
        }

        await loadAndStartRound((round?.roundNumber ?? 0) + 1, 0);
    }

    async function handleNewSongSameRound() {
        hapticSelect();
        await loadAndStartRound(round?.roundNumber ?? 1, currentTurnIndex);
    }

    async function handleReplay({ silent = false } = {}) {
        if (!silent) hapticSelect();
        enableWakeLock();
        if (await ensureAudioLoaded()) {
            await triggerReplay(roomCode);
            playCurrentModeClip(snippetIndex);
        }
    }

    async function handleNextSnippet({ silent = false } = {}) {
        enableWakeLock();
        clearTimeout(autoReplayTimer);
        clearTimeout(autoAdvanceTimer);

        if (allAnsweredCorrectly || snippetIndex >= BREAKPOINTS.length - 1) {
            await handleReveal(null, { silent });
            return;
        }

        if (!silent) hapticSelect();

        const preserved = {};
        for (const [pid, g] of Object.entries(guesses)) {
            if (isTurnBased && activePlayerId && pid !== activePlayerId) {
                continue;
            }
            if (g.status === "correct") {
                preserved[pid] = g;
            } else if (
                g.status === "locked" &&
                isGuessCorrect(g, currentTrack, { isChoiceMode, matchRule })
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

    async function handleReveal(firstWinnerId = null, { silent = false } = {}) {
        if (!currentTrack) return;
        if (!silent) hapticSelect();
        clearAllTimers();
        isPlayingClip = false;

        let revealPayload = {
            title: currentTrack.title,
            artist: currentTrack.artist,
            albumArt: currentTrack.albumArt,
            albumArtFallback: currentTrack.albumArtFallback,
        };
        let scored;

        if (gameMode === "bluff") {
            const options = round?.bluffOptions ?? [];
            scored = scoreBluffRound({ players, votes, options });
            revealPayload.bluffOptions = options;
        } else if (gameMode === "yearGuess") {
            const actualYear =
                (await resolveTrackReleaseYear(currentTrack)) ??
                new Date().getFullYear();
            scored = scoreYearGuessRound({
                players,
                guesses,
                actualYear,
                isTurnBased,
                activePlayerId,
            });
            revealPayload.releaseYear = actualYear;
        } else {
            scored = scoreStandardRound({
                players,
                guesses,
                currentTrack,
                snippetIndex,
                isStepBasedMode,
                isChoiceMode,
                matchRule,
                isTurnBased,
                activePlayerId,
                firstWinnerId,
            });
            revealPayload.winnerName = firstWinnerId
                ? (players.find((p) => p.id === firstWinnerId)?.name ?? null)
                : null;
        }

        recordRoundStats({
            statsKey,
            players,
            roundGuesses: scored.updatedGuesses,
            roundStart: round?.playTrigger ?? 0,
            gameMode,
            isStepBasedMode,
            isRaceStyleMode,
            isTurnBased,
            activePlayerId,
        });

        await revealRound(
            roomCode,
            revealPayload,
            scored.updatedPlayers,
            scored.updatedGuesses,
        );

        if (await ensureAudioLoaded()) {
            continueToLoop();
        }
    }

    async function handleFinishGame() {
        hapticConfirm();
        clearAllTimers();
        stopAudio();
        const highlights = buildEndHighlights({
            statsKey,
            players,
            totalRounds,
            gameMode,
            isStepBasedMode,
            isRaceStyleMode,
        });
        localStorage.removeItem(trackKey);
        localStorage.removeItem(statsKey);
        await finishGame(roomCode, highlights);
    }
</script>

<section class="card" in:fly={{ y: 8, duration: 180, easing: cubicOut }}>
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
            <span>{t("host.loadingSong")}</span>
        </div>
    {/if}

    <VolumeBar
        {volume}
        onVolumeChange={handleVolumeChange}
        onToggleMute={toggleMute}
    />

    {#if showIosAudioTip}
        <div class="ios-tip" transition:fade={{ duration: 120 }}>
            <span>{t("host.iosSilentTip")}</span>
            <button
                type="button"
                class="tip-close"
                onclick={dismissIosTip}
                aria-label={t("host.dismissTip")}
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
                    loadAndStartRound(failedRoundNum, failedTurnIdx);
                }}
                disabled={isLoadingTrack}
            >
                <RotateCcw size={14} />
                <span>{t("host.tryAgain")}</span>
            </button>
        </div>
    {/if}

    {#if !round}
        <div class="idle-state">
            <h2>
                {isTurnBased
                    ? t("host.roundsTurnReady", {
                          rounds: totalRounds,
                          turns: turnOrderPlayers.length,
                      })
                    : t("host.songsReady", { rounds: totalRounds })}
            </h2>
            <button
                class="btn primary"
                onclick={handleNextRound}
                disabled={isLoadingTrack}
            >
                <Play size={18} fill="currentColor" />
                <span>{t("host.start")}</span>
            </button>
        </div>
    {:else if phase === "bluffing" || phase === "voting"}
        {#key `${round.roundNumber}_${phase}`}
            <div
                class="phase-stage"
                in:fly={{ y: 10, duration: 190, easing: cubicOut }}
            >
                <div class="round-header">
                    <div class="round-left">
                        <span class="round-label">
                            {round.roundNumber} / {totalRounds}
                        </span>
                        {#if isPlayingClip}
                            <span
                                class="vinyl-indicator"
                                aria-label={t("game.playingAudio")}
                            >
                                <span class="vinyl-pulse"></span>
                                <Disc3 size={16} class="vinyl-disc" />
                            </span>
                        {/if}
                    </div>
                    <div class="header-badges">
                        <span class="badge bluff-badge">
                            {#if phase === "bluffing"}
                                <EyeOff size={12} />
                                <span>{t("host.writeBluffs")}</span>
                            {:else}
                                <Vote size={12} />
                                <span>{t("host.voting")}</span>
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
                            <span>
                                {t("host.replaySecs", { secs: bluffDuration })}
                            </span>
                        </button>
                        <button
                            class="btn primary"
                            onclick={requestStartBluffVoting}
                            disabled={isLoadingTrack}
                        >
                            <Vote size={16} />
                            <span>{t("host.startVoting")}</span>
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
                        <span>{t("host.newSong")}</span>
                    </button>

                    <PlayerStatusList
                        title={t("host.bluffs")}
                        mode="bluffing"
                        {players}
                        {guesses}
                        {myId}
                        showScore={true}
                    />
                {:else}
                    <div class="controls">
                        <button
                            class="btn secondary"
                            onclick={handleReplay}
                            disabled={isLoadingTrack}
                        >
                            <RotateCcw size={16} />
                            <span>{t("host.replay")}</span>
                        </button>
                        <button
                            class="btn primary"
                            onclick={requestReveal}
                            disabled={isLoadingTrack}
                        >
                            <Eye size={16} />
                            <span>{t("host.reveal")}</span>
                        </button>
                    </div>

                    <PlayerStatusList
                        title={t("host.votes")}
                        mode="voting"
                        {players}
                        {votes}
                        {myId}
                        showScore={true}
                    />
                {/if}
            </div>
        {/key}
    {:else if phase === "guessing"}
        {#key `${round.roundNumber}_${currentTurnIndex}`}
            <div
                class="phase-stage"
                in:fly={{ y: 10, duration: 190, easing: cubicOut }}
            >
                <div class="round-header">
                    <div class="round-left">
                        <span class="round-label">
                            {isTurnBased
                                ? t("host.roundTurnLabel", {
                                      round: round.roundNumber,
                                      total: totalRounds,
                                      turn: currentTurnIndex + 1,
                                      turnTotal: currentTurnTotal,
                                  })
                                : `${round.roundNumber} / ${totalRounds}`}
                        </span>
                        {#if isPlayingClip}
                            <span
                                class="vinyl-indicator"
                                aria-label={t("game.playingAudio")}
                            >
                                <span class="vinyl-pulse"></span>
                                <Disc3 size={16} class="vinyl-disc" />
                            </span>
                        {/if}
                    </div>
                    <div class="header-badges">
                        {#if gameMode === "race"}
                            <span class="badge race-badge">
                                <Zap size={12} />
                                <span>
                                    {raceRule === "first"
                                        ? t("settings.firstWins")
                                        : t("host.race")}{raceInput ===
                                    "choices"
                                        ? ` (${round.choices?.length ?? choiceCount})`
                                        : ""}
                                </span>
                            </span>
                        {:else if gameMode === "reverse"}
                            <span class="badge reverse-badge">
                                <Rewind size={12} />
                                <span>
                                    {reverseInput === "choices"
                                        ? t("host.reverseChoices", {
                                              count:
                                                  round.choices?.length ??
                                                  choiceCount,
                                          })
                                        : t("host.reverseRace")}
                                </span>
                            </span>
                        {:else if gameMode === "multipleChoice" && choicePlayStyle === "full30"}
                            <span class="badge choice-badge">
                                <ListChecks size={12} />
                                <span>
                                    30s ({round.choices?.length ?? choiceCount})
                                </span>
                            </span>
                        {:else if gameMode === "yearGuess"}
                            <span class="badge year-badge">
                                <Calendar size={12} />
                                <span>{t("mode.yearGuess.tag")}</span>
                            </span>
                        {:else}
                            {#if gameMode === "multipleChoice"}
                                <span class="badge choice-badge">
                                    <ListChecks size={12} />
                                    <span>
                                        {round.choices?.length ?? choiceCount}
                                    </span>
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

                {#if isTurnBased && activePlayerName}
                    <div class="turn-banner">
                        <span>{t("game.currentTurn")}</span>
                        <strong>{activePlayerName}</strong>
                    </div>
                {/if}

                {#if gameMode === "yearGuess"}
                    <div class="controls">
                        <button
                            class="btn secondary"
                            onclick={handleReplay}
                            disabled={isLoadingTrack}
                        >
                            <RotateCcw size={16} />
                            <span>
                                {t("host.replaySecs", { secs: yearDuration })}
                            </span>
                        </button>
                        <button
                            class="btn primary"
                            onclick={requestReveal}
                            disabled={isLoadingTrack}
                        >
                            <Eye size={16} />
                            <span>{t("host.reveal")}</span>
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
                        <span>{t("host.newSong")}</span>
                    </button>
                {:else if isStepBasedMode}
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
                            <span>{t("host.replay")}</span>
                        </button>
                        <button
                            class="btn primary"
                            onclick={requestNextSnippet}
                            disabled={isLoadingTrack}
                        >
                            {#if allAnsweredCorrectly || snippetIndex >= BREAKPOINTS.length - 1}
                                <Eye size={16} />
                                <span>{t("host.reveal")}</span>
                            {:else if gameMode === "lowpass"}
                                <SkipForward size={16} />
                                <span>
                                    {t("host.clearer", {
                                        label: LOWPASS_LABELS[snippetIndex + 1],
                                    })}
                                </span>
                            {:else}
                                <SkipForward size={16} />
                                <span>
                                    {t("host.nextSecs", {
                                        secs: BREAKPOINTS[snippetIndex + 1],
                                    })}
                                </span>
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
                            <span>{t("host.reveal")}</span>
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
                            <span>{t("host.newSong")}</span>
                        </button>
                    </div>
                {:else}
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

                    <div class="controls">
                        <button
                            class="btn secondary"
                            onclick={handleReplay}
                            disabled={isLoadingTrack}
                        >
                            <RotateCcw size={16} />
                            <span>{t("host.restart")}</span>
                        </button>
                        <button
                            class="btn primary"
                            onclick={requestReveal}
                            disabled={isLoadingTrack}
                        >
                            <Eye size={16} />
                            <span>{t("host.reveal")}</span>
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
                        <span>{t("host.newSong")}</span>
                    </button>
                {/if}

                <PlayerStatusList
                    mode="guessing"
                    {players}
                    {guesses}
                    {myId}
                    showScore={true}
                    {isTurnBased}
                    {activePlayerId}
                />
            </div>
        {/key}
    {:else if phase === "revealing"}
        <div class="reveal" in:fly={{ y: 12, duration: 200, easing: cubicOut }}>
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

            {#if round.reveal?.releaseYear}
                <div class="year-reveal-pill">
                    <Calendar size={14} />
                    <span>
                        {t("game.releasedYear", {
                            year: round.reveal.releaseYear,
                        })}
                    </span>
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

            {#if gameMode === "bluff"}
                <BluffRevealList
                    title={t("host.bluffBreakdown")}
                    options={round.reveal?.bluffOptions ??
                        round.bluffOptions ??
                        []}
                    {players}
                    {votes}
                    {myId}
                />
            {/if}

            <Scoreboard {players} {guesses} {myId} {gameMode} detailed={true} />

            {#if isLastRound}
                <button class="btn primary" onclick={handleFinishGame}>
                    <span>{t("host.finish")}</span>
                </button>
            {:else}
                <button
                    class="btn primary"
                    onclick={handleNextRound}
                    disabled={isLoadingTrack}
                >
                    <Play size={18} fill="currentColor" />
                    <span>
                        {#if isTurnBased}
                            {#if hasMoreTurnsInRound && nextTurnPlayer}
                                {t("host.nextTurn", {
                                    name: nextTurnPlayer.name,
                                    round: round.roundNumber,
                                    total: totalRounds,
                                })}
                            {:else}
                                {t("host.startRound", {
                                    round: round.roundNumber + 1,
                                    total: totalRounds,
                                })}
                            {/if}
                        {:else}
                            {t("host.nextSong", {
                                round: round.roundNumber + 1,
                                total: totalRounds,
                            })}
                        {/if}
                    </span>
                </button>
            {/if}
        </div>
    {/if}

    <ConfirmModal
        open={Boolean(pendingAction)}
        title={t("modal.areYouSure")}
        message={modalMessage}
        cancelLabel={pendingAction === "newSong"
            ? t("app.cancel")
            : t("modal.wait")}
        confirmLabel={modalConfirmLabel}
        onCancel={() => {
            hapticTap();
            pendingAction = null;
        }}
        onConfirm={confirmPendingAction}
    />
</section>

<style>
    .phase-stage {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .reveal-glow {
        position: absolute;
        inset: -20px;
        background-size: cover;
        background-position: center;
        filter: blur(28px) saturate(1.25);
        opacity: 0.2;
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

    .tip-close:active {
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
        gap: 0.5rem;
    }

    .round-left {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-width: 0;
    }

    .header-badges {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-shrink: 0;
    }

    .round-label {
        font-size: 0.88rem;
        font-weight: 700;
        color: var(--text);
    }

    .turn-banner {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.45rem;
        padding: 0.5rem 0.85rem;
        border-radius: 11px;
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.4);
        color: var(--text);
        font-size: 0.88rem;
    }

    .turn-banner strong {
        color: var(--accent);
        font-weight: 800;
    }

    .vinyl-indicator {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        color: var(--accent);
        flex-shrink: 0;
    }

    .vinyl-pulse {
        position: absolute;
        inset: 0;
        border-radius: 999px;
        border: 2px solid var(--accent);
        opacity: 0.6;
        animation: vinylPulse 1.3s ease-out infinite;
    }

    .vinyl-indicator :global(.vinyl-disc) {
        animation: spin 1.6s linear infinite;
    }

    @keyframes vinylPulse {
        0% {
            transform: scale(0.75);
            opacity: 0.75;
        }
        100% {
            transform: scale(1.45);
            opacity: 0;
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

    .year-badge,
    .year-reveal-pill {
        background: rgba(251, 146, 60, 0.16);
        border: 1px solid rgba(251, 146, 60, 0.38);
        color: #fb923c;
    }

    .year-reveal-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.34rem 0.85rem;
        border-radius: 999px;
        font-size: 0.86rem;
        font-weight: 800;
    }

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

    .controls .btn {
        min-height: 58px;
        padding: 0.85rem 1rem;
        font-size: 0.98rem;
        line-height: 1.2;
    }

    .controls .btn.secondary {
        background: rgba(129, 140, 248, 0.14);
        border-color: rgba(129, 140, 248, 0.34);
        color: #e0e7ff;
    }

    .compact {
        min-height: 40px;
        padding: 0.45rem 0.75rem;
        font-size: 0.84rem;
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
</style>
