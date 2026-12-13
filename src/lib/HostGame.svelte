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
        Calendar,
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

    let { roomCode, roomData, myId = "" } = $props();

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
    const YEAR_EXACT_BONUS = 200;

    const trackKey = `dg_track_${roomCode}`;
    const statsKey = `dg_stats_${roomCode}`;
    const SONG_META_CACHE_KEY = "dg_song_meta_v1";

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

    const savedVol = parseFloat(localStorage.getItem("dg_volume"));
    let volume = $state(Number.isFinite(savedVol) ? savedVol : 0.8);
    let lastNonZeroVolume = $state(
        Number.isFinite(savedVol) && savedVol > 0 ? savedVol : 0.8,
    );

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
    let choicePlayStyle = $derived(
        roomData?.meta?.settings?.choicePlayStyle ?? "steps",
    );
    let reverseInput = $derived(
        roomData?.meta?.settings?.reverseInput ?? "choices",
    );
    let bluffDuration = $derived(roomData?.meta?.settings?.bluffDuration ?? 15);
    let yearDuration = $derived(roomData?.meta?.settings?.yearDuration ?? 15);
    let raceRule = $derived(roomData?.meta?.settings?.raceRule ?? "ranked");
    let autoAdvance = $derived(Boolean(roomData?.meta?.settings?.autoAdvance));
    let remoteAudio = $derived(Boolean(roomData?.meta?.settings?.remoteAudio));
    let matchRule = $derived(roomData?.meta?.settings?.matchRule ?? "exact");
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

    function dismissIosTip() {
        hapticTap();
        showIosAudioTip = false;
        try {
            localStorage.setItem("dg_hide_ios_tip", "1");
        } catch {
            // Ignore storage errors
        }
    }

    function parseYearFromValue(val) {
        if (typeof val === "number" && val >= 1900 && val <= 2100) {
            return Math.trunc(val);
        }
        if (typeof val === "string" && val.length >= 4) {
            const parsed = new Date(val).getUTCFullYear();
            if (Number.isFinite(parsed) && parsed >= 1900 && parsed <= 2100) {
                return parsed;
            }
            const match = val.match(/\b(19\d{2}|20\d{2})\b/);
            if (match) return Number(match[1]);
        }
        return null;
    }

    async function resolveTrackReleaseYear(track) {
        if (!track) return null;
        const direct =
            parseYearFromValue(track.releaseYear) ??
            parseYearFromValue(track.releaseDate);
        if (direct) return direct;

        if (track.trackId) {
            try {
                const res = await fetch(
                    `https://itunes.apple.com/lookup?id=${encodeURIComponent(track.trackId)}`,
                );
                if (res.ok) {
                    const data = await res.json();
                    const item = data?.results?.[0];
                    const year = parseYearFromValue(item?.releaseDate);
                    if (year) return year;
                }
            } catch {
                // Fall through to search lookup
            }
        }

        try {
            const term = encodeURIComponent(
                `${track.artist ?? ""} ${track.title ?? ""}`.trim(),
            );
            const res = await fetch(
                `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=5`,
            );
            if (res.ok) {
                const data = await res.json();
                for (const item of data?.results ?? []) {
                    const year = parseYearFromValue(item?.releaseDate);
                    if (year) return year;
                }
            }
        } catch {
            // Ignore lookup failures
        }

        return null;
    }

    function playCurrentModeClip(stepIdx) {
        if (
            gameMode === "race" ||
            (gameMode === "multipleChoice" && choicePlayStyle === "full30")
        ) {
            playSnippet(30, true);
            isPlayingClip = true;
        } else if (gameMode === "reverse") {
            playSnippet(30, true, { reverse: true });
            isPlayingClip = true;
        } else if (gameMode === "bluff") {
            playSnippet(bluffDuration);
            triggerPlayVisual(bluffDuration);
        } else if (gameMode === "yearGuess") {
            playSnippet(yearDuration);
            triggerPlayVisual(yearDuration);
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

    function loadSongMetaCache() {
        try {
            return JSON.parse(
                localStorage.getItem(SONG_META_CACHE_KEY) || "{}",
            );
        } catch {
            return {};
        }
    }

    function saveSongMetaCache(cache) {
        try {
            const keys = Object.keys(cache);
            if (keys.length > 600) {
                for (const k of keys.slice(0, keys.length - 600)) {
                    delete cache[k];
                }
            }
            localStorage.setItem(SONG_META_CACHE_KEY, JSON.stringify(cache));
        } catch {
            // Ignore storage errors
        }
    }

    function parseCatalogSong(item, metaCache = null) {
        if (item?.title && item?.artist) {
            return {
                title: String(item.title).trim(),
                artist: String(item.artist).trim(),
                rawQuery: String(
                    item.query || `${item.artist} - ${item.title}`,
                ).trim(),
            };
        }

        const raw = String(item?.query || "").trim();
        if (metaCache) {
            const cached = metaCache[norm(raw)];
            if (cached?.title && cached?.artist) {
                return {
                    title: cached.title,
                    artist: cached.artist,
                    rawQuery: raw,
                };
            }
        }

        const parts = raw.split(/\s[-–—]\s/);
        if (parts.length > 1) {
            return {
                artist: parts[0].trim(),
                title: parts.slice(1).join(" - ").trim(),
                rawQuery: raw,
            };
        }

        return { title: raw, artist: "", rawQuery: raw };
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
        pickedEntry,
        filteredPool,
        fullCatalog,
        count,
    ) {
        const correctTitleNorm = norm(track.title);
        const correctFullNorm = norm(`${track.artist} ${track.title}`);
        const seenKeys = new Set([correctTitleNorm, correctFullNorm]);
        const metaCache = loadSongMetaCache();

        const targetRegion = pickedEntry?.region ?? null;
        const targetGenre = pickedEntry?.genre ?? null;

        const exactMatchPool = filteredPool.filter(
            (s) =>
                (!targetRegion || s.region === targetRegion) &&
                (!targetGenre || s.genre === targetGenre),
        );

        const partialMatchPool = filteredPool.filter(
            (s) =>
                (targetRegion && s.region === targetRegion) ||
                (targetGenre && s.genre === targetGenre),
        );

        const sources = [
            shuffleArray(exactMatchPool),
            shuffleArray(partialMatchPool),
            shuffleArray(filteredPool),
            shuffleArray(fullCatalog),
            shuffleArray(FALLBACK_CATALOG),
        ];

        const decoys = [];

        for (const source of sources) {
            for (const entry of source) {
                if (decoys.length >= count - 1) break;

                const parsed = parseCatalogSong(entry, metaCache);
                const titleKey = norm(parsed.title);
                const fullKey = norm(`${parsed.artist} ${parsed.title}`);

                if (
                    !parsed.title ||
                    !titleKey ||
                    seenKeys.has(titleKey) ||
                    (fullKey && seenKeys.has(fullKey))
                ) {
                    continue;
                }

                seenKeys.add(titleKey);
                if (fullKey) seenKeys.add(fullKey);

                decoys.push({
                    id: `opt_${decoys.length + 1}`,
                    trackId: null,
                    title: parsed.title,
                    artist: parsed.artist,
                    rawQuery:
                        parsed.rawQuery ||
                        (parsed.artist
                            ? `${parsed.artist} - ${parsed.title}`
                            : parsed.title),
                });
            }
            if (decoys.length >= count - 1) break;
        }

        const allHaveArtist =
            Boolean(track.artist?.trim()) &&
            decoys.every((d) => Boolean(d.artist?.trim()));

        if (allHaveArtist) {
            return shuffleArray([
                {
                    id: "correct",
                    trackId: track.trackId,
                    title: track.title,
                    artist: track.artist,
                },
                ...decoys.map(({ id, trackId, title, artist }) => ({
                    id,
                    trackId,
                    title,
                    artist,
                })),
            ]);
        }

        return shuffleArray([
            {
                id: "correct",
                trackId: track.trackId,
                title: track.artist
                    ? `${track.artist} - ${track.title}`
                    : track.title,
                artist: "",
            },
            ...decoys.map((d) => ({
                id: d.id,
                trackId: null,
                title: d.rawQuery || d.title,
                artist: "",
            })),
        ]);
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
            if (isTurnBased && activePlayerId && p.id !== activePlayerId) {
                continue;
            }
            const g = roundGuesses[p.id];
            const entry = stats[p.id] || {
                correct: 0,
                partial: 0,
                fooledTotal: 0,
                exactYears: 0,
                closestYearWins: 0,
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
            } else if (gameMode === "yearGuess") {
                if (g?.yearDiff === 0) {
                    entry.exactYears = (entry.exactYears ?? 0) + 1;
                    entry.correct += 1;
                }
                if (g?.yearRank === 1 && (g?.pointsEarned ?? 0) > 0) {
                    entry.closestYearWins = (entry.closestYearWins ?? 0) + 1;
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

        let exactYearPlayerId = null;
        let topExactYears = 0;

        let closestYearPlayerId = null;
        let topClosestWins = 0;

        let streakPlayerId = null;
        let topStreak = 2;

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

            if (gameMode === "yearGuess") {
                if ((s.exactYears ?? 0) > topExactYears) {
                    topExactYears = s.exactYears;
                    exactYearPlayerId = p.id;
                }
                if ((s.closestYearWins ?? 0) > topClosestWins) {
                    topClosestWins = s.closestYearWins;
                    closestYearPlayerId = p.id;
                }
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
        if (exactYearPlayerId && topExactYears > 0) {
            badges[exactYearPlayerId] =
                topExactYears === 1
                    ? "Exact Year Hit"
                    : `${topExactYears}x Exact Year`;
        }
        if (
            closestYearPlayerId &&
            topClosestWins > 0 &&
            !badges[closestYearPlayerId]
        ) {
            badges[closestYearPlayerId] =
                topClosestWins === 1
                    ? "Closest Year"
                    : `Closest ${topClosestWins}x`;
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

        if (gameMode === "yearGuess" && allActed) {
            clearTimeout(autoReplayTimer);
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                handleReveal();
            }, 900);
        } else if (isStepBasedMode && allActed) {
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
                gameMode === "reverse" ||
                (gameMode === "multipleChoice" &&
                    choicePlayStyle === "full30")) &&
            allActed
        ) {
            clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
                handleReveal();
            }, 900);
        }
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
                        handleReplay();
                    }
                }, 5000);
            }
        }, seconds * 1000);
    }

    function handleVolumeChange(e) {
        volume = parseFloat(e.target.value);
        if (volume > 0) {
            lastNonZeroVolume = volume;
        }
        localStorage.setItem("dg_volume", String(volume));
        setVolume(volume);
    }

    function toggleMute() {
        hapticTap();
        if (volume > 0) {
            lastNonZeroVolume = volume;
            volume = 0;
        } else {
            volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.8;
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
        if (isChoiceMode) return isExactMatch(guess, track);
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
            const filtered = filterSongs(roomData?.meta?.settings, catalog);
            if (!filtered.length) {
                throw new Error(
                    "No songs match the selected region/genre filters.",
                );
            }

            let track = null;
            let pickedEntry = null;
            let resolvedYear = null;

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

                if (candidate.title && candidate.artist && pick.query) {
                    const cache = loadSongMetaCache();
                    const key = norm(pick.query);
                    if (key) {
                        cache[key] = {
                            title: candidate.title,
                            artist: candidate.artist,
                        };
                        saveSongMetaCache(cache);
                    }
                }

                if (gameMode === "yearGuess") {
                    const year = await resolveTrackReleaseYear(candidate);
                    if (!year && attempt < 4) {
                        continue;
                    }
                    resolvedYear = year ?? new Date().getFullYear();
                    track = { ...candidate, releaseYear: resolvedYear };
                } else {
                    track = candidate;
                }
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

        const nextRoundNum = (round?.roundNumber ?? 0) + 1;
        await loadAndStartRound(nextRoundNum, 0);
    }

    async function handleNewSongSameRound() {
        hapticSelect();
        const currentRoundNum = round?.roundNumber ?? 1;
        await loadAndStartRound(currentRoundNum, currentTurnIndex);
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
            if (isTurnBased && activePlayerId && pid !== activePlayerId) {
                continue;
            }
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

        if (gameMode === "yearGuess") {
            const actualYear =
                (await resolveTrackReleaseYear(currentTrack)) ??
                new Date().getFullYear();

            if (isTurnBased && activePlayerId) {
                for (const p of players) {
                    if (p.id !== activePlayerId) {
                        updatedPlayers[p.id] = { score: p.score };
                        continue;
                    }

                    const g = guesses[p.id];
                    if (
                        g?.status === "locked" &&
                        typeof g?.year === "number" &&
                        Number.isFinite(g.year)
                    ) {
                        const guessedYear = Math.trunc(g.year);
                        const diff = Math.abs(guessedYear - actualYear);
                        let earned = 0;
                        if (diff === 0) earned = 1000;
                        else if (diff === 1) earned = 800;
                        else if (diff === 2) earned = 650;
                        else if (diff <= 5) earned = 450;
                        else if (diff <= 10) earned = 250;

                        const outcome =
                            diff === 0
                                ? "correct"
                                : earned > 0
                                  ? "partial"
                                  : "wrong";

                        updatedPlayers[p.id] = { score: p.score + earned };
                        updatedGuesses[p.id] = {
                            status: outcome,
                            outcome,
                            pointsEarned: earned,
                            year: guessedYear,
                            yearDiff: diff,
                            yearRank: 1,
                        };
                    } else if (g?.status === "skipped") {
                        updatedPlayers[p.id] = { score: p.score };
                        updatedGuesses[p.id] = {
                            status: "skipped",
                            outcome: "skipped",
                            pointsEarned: 0,
                        };
                    } else {
                        updatedPlayers[p.id] = { score: p.score };
                        updatedGuesses[p.id] = {
                            status: "timeout",
                            outcome: "timeout",
                            pointsEarned: 0,
                        };
                    }
                }
            } else {
                const validEntries = players
                    .map((p) => {
                        const g = guesses[p.id];
                        if (
                            g?.status === "locked" &&
                            typeof g?.year === "number" &&
                            Number.isFinite(g.year)
                        ) {
                            return {
                                playerId: p.id,
                                guessedYear: Math.trunc(g.year),
                                diff: Math.abs(Math.trunc(g.year) - actualYear),
                            };
                        }
                        return null;
                    })
                    .filter(Boolean)
                    .sort((a, b) => a.diff - b.diff);

                const RANK_POINTS = [800, 625, 450, 275, 150];
                const scoredByPlayer = {};
                let currentRank = 1;

                for (let i = 0; i < validEntries.length; i++) {
                    const entry = validEntries[i];
                    if (i > 0 && entry.diff > validEntries[i - 1].diff) {
                        currentRank = i + 1;
                    }
                    const rankIdx = Math.min(
                        currentRank - 1,
                        RANK_POINTS.length - 1,
                    );
                    const basePoints = RANK_POINTS[rankIdx];
                    const exactBonus = entry.diff === 0 ? YEAR_EXACT_BONUS : 0;
                    scoredByPlayer[entry.playerId] = {
                        rank: currentRank,
                        diff: entry.diff,
                        guessedYear: entry.guessedYear,
                        earned: basePoints + exactBonus,
                    };
                }

                for (const p of players) {
                    const g = guesses[p.id];
                    const result = scoredByPlayer[p.id];

                    if (result) {
                        const outcome =
                            result.diff === 0 || result.rank === 1
                                ? "correct"
                                : "partial";
                        updatedPlayers[p.id] = {
                            score: p.score + result.earned,
                        };
                        updatedGuesses[p.id] = {
                            status: outcome,
                            outcome,
                            pointsEarned: result.earned,
                            year: result.guessedYear,
                            yearDiff: result.diff,
                            yearRank: result.rank,
                        };
                    } else if (g?.status === "skipped") {
                        updatedPlayers[p.id] = { score: p.score };
                        updatedGuesses[p.id] = {
                            status: "skipped",
                            outcome: "skipped",
                            pointsEarned: 0,
                        };
                    } else {
                        updatedPlayers[p.id] = { score: p.score };
                        updatedGuesses[p.id] = {
                            status: "timeout",
                            outcome: "timeout",
                            pointsEarned: 0,
                        };
                    }
                }
            }

            recordRoundStats(updatedGuesses);

            await revealRound(
                roomCode,
                {
                    title: currentTrack.title,
                    artist: currentTrack.artist,
                    albumArt: currentTrack.albumArt,
                    albumArtFallback: currentTrack.albumArtFallback,
                    releaseYear: actualYear,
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
            if (isTurnBased && activePlayerId && p.id !== activePlayerId) {
                updatedPlayers[p.id] = { score: p.score };
                continue;
            }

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
                } else if (!isChoiceMode && matchRule === "exact") {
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
                    loadAndStartRound(failedRoundNum, failedTurnIdx);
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
            <h2>
                {isTurnBased
                    ? `${totalRounds} rounds (${turnOrderPlayers.length} turns/round)`
                    : `${totalRounds} songs ready`}
            </h2>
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
                    {@const isMe = p.id === myId}
                    <div
                        class="player-row"
                        class:is-me={isMe}
                        animate:flip={{ duration: 280 }}
                    >
                        <span class="name">
                            <span>{p.name}</span>
                            {#if isMe}
                                <span class="you-tag">You</span>
                            {/if}
                            <small>{p.score}p</small>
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
                    {@const isMe = p.id === myId}
                    <div
                        class="player-row"
                        class:is-me={isMe}
                        animate:flip={{ duration: 280 }}
                    >
                        <span class="name">
                            <span>{p.name}</span>
                            {#if isMe}
                                <span class="you-tag">You</span>
                            {/if}
                            <small>{p.score}p</small>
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
                    {isTurnBased
                        ? `Round ${round.roundNumber}/${totalRounds} • Turn ${currentTurnIndex + 1}/${currentTurnTotal}`
                        : `${round.roundNumber} / ${totalRounds}`}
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
                        <span>
                            {reverseInput === "choices"
                                ? `Reverse (${round.choices?.length ?? choiceCount})`
                                : "Reverse Race"}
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
                        <span>Year Guess</span>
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

        {#if isTurnBased && activePlayerName}
            <div class="turn-banner">
                <span>Current Turn:</span>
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
                    <span>Replay ({yearDuration}s)</span>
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
            <!-- Speed Race, Reverse Race & Full-30s Multiple Choice -->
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
                {@const isMe = p.id === myId}
                {@const isActiveTurn = !isTurnBased || p.id === activePlayerId}
                <div
                    class="player-row"
                    class:is-me={isMe}
                    animate:flip={{ duration: 280 }}
                >
                    <span class="name">
                        <span>{p.name}</span>
                        {#if isMe}
                            <span class="you-tag">You</span>
                        {/if}
                        <small>{p.score}p</small>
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

            {#if gameMode === "bluff" && (round.reveal?.bluffOptions ?? round.bluffOptions)?.length > 0}
                {@const bluffList =
                    round.reveal?.bluffOptions ?? round.bluffOptions}
                <div class="status-list">
                    <h3>Bluff Breakdown</h3>
                    {#each bluffList as opt (opt.id)}
                        {@const isMyBluff = opt.authorId === myId}
                        {@const voters = players.filter(
                            (pl) => votes[pl.id]?.optionId === opt.id,
                        )}
                        <div
                            class="bluff-reveal-card"
                            class:is-real={opt.id === "real"}
                            class:is-my-bluff={isMyBluff}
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
            {/if}

            <div class="status-list">
                <h3>Scores</h3>
                {#each players as p, i (p.id)}
                    {@const g = guesses[p.id]}
                    {@const isMe = p.id === myId}
                    <div
                        class="player-row rank-{i + 1}"
                        class:is-me={isMe}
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
                                <span class="player-name-text">{p.name}</span>
                                {#if isMe}
                                    <span class="you-tag">You</span>
                                {/if}
                            </span>
                            {#if gameMode === "yearGuess" && typeof g?.year === "number"}
                                <span class="guessed-sub">
                                    Guessed {g.year} ({g.yearDiff === 0
                                        ? "Exact!"
                                        : `${g.yearDiff} ${g.yearDiff === 1 ? "yr" : "yrs"} off`})
                                </span>
                            {:else if gameMode === "bluff" && g?.bluffFooledNames?.length > 0}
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
                        {#if isTurnBased}
                            {#if hasMoreTurnsInRound && nextTurnPlayer}
                                Next Turn ({nextTurnPlayer.name} • R{round.roundNumber}/{totalRounds})
                            {:else}
                                Start Round {round.roundNumber +
                                    1}/{totalRounds}
                            {/if}
                        {:else}
                            Next Song ({round.roundNumber + 1}/{totalRounds})
                        {/if}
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

    .voter-chip.is-me {
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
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

    .player-row {
        contain: layout style;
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

    .player-row.is-me {
        background: linear-gradient(
            90deg,
            rgba(56, 189, 248, 0.18),
            rgba(56, 189, 248, 0.08)
        );
        border: 1.5px solid rgba(56, 189, 248, 0.75);
    }

    .player-row.is-me .player-name-text {
        color: #ffffff;
        font-weight: 700;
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
