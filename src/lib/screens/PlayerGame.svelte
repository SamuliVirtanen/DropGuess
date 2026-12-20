<script>
    import { fade, scale, fly } from "svelte/transition";
    import { cubicOut } from "svelte/easing";
    import {
        CheckCircle2,
        Lock,
        MinusCircle,
        ExternalLink,
        Zap,
        ListChecks,
        EyeOff,
        Rewind,
        Volume1,
        Headphones,
        Calendar,
        Vote,
        Sparkles,
        XCircle,
        RotateCcw,
        Clock,
    } from "lucide-svelte";
    import {
        loadTrack,
        continueToLoop,
        stopAudio,
        setVolume,
    } from "../services/audioPlayer.js";
    import {
        submitGuess,
        submitSkip,
        clearGuess,
        submitVote,
        clearVote,
    } from "../services/roomService.js";
    import {
        hapticTap,
        hapticSelect,
        hapticSuccess,
        hapticWarning,
    } from "../services/haptics.js";
    import {
        BREAKPOINTS,
        POINTS,
        RACE_DURATION_S,
        LOWPASS_LABELS,
    } from "../game/constants.js";
    import { playModeClip } from "../game/playback.js";
    import { t } from "../i18n/i18n.svelte.js";
    import SnippetProgress from "../ui/SnippetProgress.svelte";
    import AlbumCover from "../ui/AlbumCover.svelte";
    import VolumeBar from "../ui/VolumeBar.svelte";
    import ConfirmModal from "../ui/ConfirmModal.svelte";
    import PlayerStatusList from "../ui/PlayerStatusList.svelte";
    import Scoreboard from "../ui/Scoreboard.svelte";
    import SongSearch from "../modes/SongSearch.svelte";
    import ChoiceList from "../modes/ChoiceList.svelte";
    import YearPicker from "../modes/YearPicker.svelte";
    import BluffRevealList from "../modes/BluffRevealList.svelte";

    let { roomCode, roomData, myId, showProgress = true } = $props();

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

    let showSkipConfirm = $state(false);
    let isSearchResultsVisible = $state(false);
    let isUnlocking = $state(false);
    let raceSecondsLeft = $state(RACE_DURATION_S);

    // Remote Audio playback state (only active on non-host devices when remoteAudio is on)
    const defaultVol = getDefaultVolume();
    const savedVol = parseFloat(localStorage.getItem("dg_volume"));
    let volume = $state(Number.isFinite(savedVol) ? savedVol : defaultVol);
    let lastNonZeroVolume = $state(
        Number.isFinite(savedVol) && savedVol > 0 ? savedVol : defaultVol,
    );
    let audioUnlocked = $state(false);
    let loadedRemoteUrl = "";
    let lastRemoteTrigger = 0;
    let lastRemotePhase = "";

    let lastHapticKey = "";
    let lastTurnKey = "";

    let round = $derived(roomData?.currentRound);
    let phase = $derived(round?.phase ?? "idle");
    let snippetIndex = $derived(round?.snippetIndex ?? 0);
    let settings = $derived(roomData?.meta?.settings ?? {});
    let gameMode = $derived(settings.gameMode ?? "classic");
    let choicePlayStyle = $derived(settings.choicePlayStyle ?? "steps");
    let reverseInput = $derived(settings.reverseInput ?? "choices");
    let raceInput = $derived(settings.raceInput ?? "search");
    let bluffDuration = $derived(settings.bluffDuration ?? 15);
    let yearDuration = $derived(settings.yearDuration ?? 15);
    let raceRule = $derived(settings.raceRule ?? "ranked");
    let remoteAudio = $derived(Boolean(settings.remoteAudio));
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
    let isMyTurn = $derived(
        !isTurnBased || (Boolean(activePlayerId) && activePlayerId === myId),
    );
    let activePlayerGuess = $derived(
        activePlayerId ? (guesses[activePlayerId] ?? null) : null,
    );

    let turnResetKey = $derived(
        `${round?.roundNumber ?? 0}_${round?.turnIndex ?? 0}_${round?.activePlayerId ?? ""}`,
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
        playModeClip({
            gameMode,
            choicePlayStyle,
            bluffDuration,
            yearDuration,
            stepIdx,
        });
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

    function handleVolumeChange(nextVol) {
        audioUnlocked = true;
        volume = nextVol;
        if (volume > 0) lastNonZeroVolume = volume;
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
            volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : defaultVol;
        }
        localStorage.setItem("dg_volume", String(volume));
        setVolume(volume);
    }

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

    $effect(() => {
        if (turnResetKey !== lastTurnKey) {
            lastTurnKey = turnResetKey;
            showSkipConfirm = false;
            isSearchResultsVisible = false;
            isUnlocking = false;
            lastHapticKey = "";
        }
    });

    $effect(() => {
        if (phase !== "guessing" && phase !== "bluffing") {
            isSearchResultsVisible = false;
            showSkipConfirm = false;
        }
    });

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

    $effect(() => {
        return () => {
            if (shouldPlayRemoteAudio) {
                stopAudio();
            }
        };
    });

    async function selectTrack(track) {
        if (isTurnBased && !isMyTurn) return;
        audioUnlocked = true;
        isSearchResultsVisible = false;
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

    async function lockInYearGuess(cleanYear) {
        if (isTurnBased && !isMyTurn) return;
        audioUnlocked = true;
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
        showSkipConfirm = false;
        isSearchResultsVisible = false;
        hapticWarning();
        await submitSkip(roomCode, myId, snippetIndex);
    }
</script>

<section class="card" in:fly={{ y: 8, duration: 180, easing: cubicOut }}>
    {#if shouldPlayRemoteAudio}
        <VolumeBar
            {volume}
            onVolumeChange={handleVolumeChange}
            onToggleMute={toggleMute}
        />

        {#if !audioUnlocked}
            <button
                type="button"
                class="unlock-audio-btn"
                onclick={unlockRemoteAudio}
            >
                <Headphones size={15} />
                <span>{t("player.enableAudio")}</span>
            </button>
        {/if}
    {/if}

    {#if phase === "idle" || !round}
        <div class="waiting">
            <h2>{t("player.getReady")}</h2>
            <p>{t("lobby.waitingHost")}</p>
        </div>
    {:else if phase === "bluffing"}
        {#key `${turnResetKey}_bluffing`}
            <div
                class="phase-stage"
                in:fly={{ y: 10, duration: 190, easing: cubicOut }}
            >
                <div class="header-row">
                    <span class="round-tag">#{round.roundNumber}</span>
                    <div class="header-badges">
                        <span class="badge choice-badge">
                            <EyeOff size={12} />
                            <span>{t("player.writeBluff")}</span>
                        </span>
                        <span class="badge">+500p / +250p</span>
                    </div>
                </div>

                {#if myGuess?.status === "bluff_locked" || myGuess?.status === "locked"}
                    <div
                        class="locked-box"
                        in:scale={{
                            duration: 160,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <Lock size={18} class="lock-icon" />
                        <div class="locked-copy">
                            <strong>{t("player.bluffLocked")}</strong>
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
                            <span>{t("player.change")}</span>
                        </button>
                    </div>
                {:else if myGuess?.status === "skipped"}
                    <div
                        class="locked-box muted"
                        in:scale={{
                            duration: 160,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <MinusCircle size={18} />
                        <div class="locked-copy">
                            <strong>{t("player.bluffSkipped")}</strong>
                            <p>{t("player.canStillVote")}</p>
                        </div>
                    </div>
                {:else}
                    {#if myGuess?.status === "too_real"}
                        <div
                            class="bluff-notice"
                            in:scale={{
                                duration: 150,
                                start: 0.96,
                                easing: cubicOut,
                            }}
                        >
                            <Sparkles size={18} />
                            <div>
                                <strong>{t("player.tooRealTitle")}</strong>
                                <span>
                                    {t("player.tooRealDesc", {
                                        title: myGuess.rejectedTitle ?? "",
                                    })}
                                </span>
                            </div>
                        </div>
                    {:else if myGuess?.status === "duplicate_bluff"}
                        <div
                            class="bluff-notice"
                            in:scale={{
                                duration: 150,
                                start: 0.96,
                                easing: cubicOut,
                            }}
                        >
                            <Sparkles size={18} />
                            <div>
                                <strong>{t("player.dupBluffTitle")}</strong>
                                <span>
                                    {t("player.dupBluffDesc", {
                                        title: myGuess.rejectedTitle ?? "",
                                    })}
                                </span>
                            </div>
                        </div>
                    {:else}
                        <p class="bluff-prompt">{t("player.bluffPrompt")}</p>
                    {/if}

                    <SongSearch
                        placeholder={t("player.searchFake")}
                        resetKey={turnResetKey}
                        onSelect={selectTrack}
                        onFocusChange={(v) => (isSearchResultsVisible = v)}
                    />

                    <button
                        class="btn secondary skip-btn"
                        onclick={() => {
                            hapticTap();
                            showSkipConfirm = true;
                        }}
                    >
                        <MinusCircle size={15} />
                        <span>{t("player.skipBluff")}</span>
                    </button>
                {/if}

                {#if showProgress}
                    <PlayerStatusList
                        mode="bluffing"
                        {players}
                        {guesses}
                        {myId}
                        topBorder={true}
                        mobileHidden={isSearchResultsVisible}
                    />
                {/if}
            </div>
        {/key}
    {:else if phase === "voting"}
        {#key `${turnResetKey}_voting`}
            <div
                class="phase-stage"
                in:fly={{ y: 10, duration: 190, easing: cubicOut }}
            >
                <div class="header-row">
                    <span class="round-tag">#{round.roundNumber}</span>
                    <span class="badge choice-badge">
                        <Vote size={12} />
                        <span>{t("player.spotReal")}</span>
                    </span>
                </div>

                {#if myVote?.optionId}
                    <div
                        class="locked-box"
                        in:scale={{
                            duration: 160,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <Lock size={18} class="lock-icon" />
                        <div class="locked-copy">
                            <strong>{t("player.voteLocked")}</strong>
                            <p>
                                {votedOption?.title ??
                                    t("player.selected")}{votedOption?.artist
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
                            <span>{t("player.change")}</span>
                        </button>
                    </div>
                {:else}
                    <ChoiceList
                        options={bluffOptions}
                        showArtists={true}
                        ownAuthorId={myId}
                        onSelect={handleVoteOption}
                    />
                {/if}

                {#if showProgress}
                    <PlayerStatusList
                        title={t("host.votes")}
                        mode="voting"
                        {players}
                        {votes}
                        {myId}
                        topBorder={true}
                    />
                {/if}
            </div>
        {/key}
    {:else if phase === "guessing"}
        {#key `${turnResetKey}_guessing`}
            <div
                class="phase-stage"
                in:fly={{ y: 10, duration: 190, easing: cubicOut }}
            >
                {#if myGuess?.status === "correct" && myGuess?.reveal && isMyTurn}
                    <div
                        class="reveal"
                        in:scale={{
                            duration: 190,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <div class="verdict-banner correct">
                            <div class="verdict-icon">
                                <CheckCircle2 size={24} />
                            </div>
                            <div class="verdict-copy">
                                <strong>
                                    {t("player.correct")}{myGuess.rank
                                        ? ` (#${myGuess.rank})`
                                        : ""}
                                </strong>
                                <span>
                                    {t("player.plusPoints", {
                                        points: myGuess.pointsEarned ?? 0,
                                    })}
                                </span>
                            </div>
                        </div>

                        {#if showProgress && isChoiceMode}
                            <PlayerStatusList
                                mode="guessing"
                                {players}
                                {guesses}
                                {myId}
                                {isTurnBased}
                                {activePlayerId}
                            />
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
                        <p class="sub-wait">{t("player.waitingReveal")}</p>
                    </div>
                {:else}
                    <div class="header-row">
                        <span class="round-tag">
                            {#if isTurnBased}
                                R{round.roundNumber} • {(round.turnIndex ?? 0) +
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
                                        {raceRule === "first"
                                            ? t("settings.firstWins")
                                            : t("host.race")}
                                    </span>
                                </span>
                            {:else if gameMode === "reverse"}
                                <span class="badge reverse-badge">
                                    <Rewind size={12} />
                                    <span>
                                        {reverseInput === "choices"
                                            ? t("player.reverse")
                                            : t("host.reverseRace")}
                                    </span>
                                </span>
                            {:else if gameMode === "multipleChoice" && choicePlayStyle === "full30"}
                                <span class="badge choice-badge">
                                    <ListChecks size={12} />
                                    <span>{t("player.easy30")}</span>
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
                                        <span>{t("player.easy")}</span>
                                    </span>
                                {:else if gameMode === "lowpass"}
                                    <span class="badge lowpass-badge">
                                        <Volume1 size={12} />
                                        <span>
                                            {LOWPASS_LABELS[snippetIndex]}
                                        </span>
                                    </span>
                                {/if}
                                <span class="badge">
                                    {POINTS[snippetIndex]}p
                                </span>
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
                                            class:reverse-fill={gameMode ===
                                                "reverse"}
                                        ></div>
                                    {/key}
                                </div>
                                <span class="race-time">
                                    {raceSecondsLeft}s
                                </span>
                            </div>
                        {/if}
                    {/if}

                    {#if isTurnBased && !isMyTurn}
                        <div class="spectator-box" in:fade={{ duration: 150 }}>
                            <span class="spectator-eyebrow">
                                {t("settings.turnBased")}
                            </span>
                            <h3>
                                {activePlayerName
                                    ? t("game.playerTurn", {
                                          name: activePlayerName,
                                      })
                                    : t("player.waitingTurn")}
                            </h3>
                            <p>
                                {#if activePlayerGuess?.status === "correct"}
                                    {t("player.turnGotRight", {
                                        points:
                                            activePlayerGuess.pointsEarned ?? 0,
                                    })}
                                {:else if activePlayerGuess?.status === "locked"}
                                    {t("player.turnLocked")}
                                {:else if activePlayerGuess?.status === "wrong_locked"}
                                    {t("player.turnMissed")}
                                {:else if activePlayerGuess?.status === "skipped"}
                                    {t("player.turnSkipped")}
                                {:else}
                                    {t("player.turnListening")}
                                {/if}
                            </p>
                        </div>
                    {:else}
                        {#if isTurnBased && isMyTurn}
                            <div class="your-turn-pill">
                                <span>{t("game.yourTurn")}</span>
                            </div>
                        {/if}

                        {#if myGuess?.status === "locked"}
                            <div
                                class="locked-box"
                                in:scale={{
                                    duration: 160,
                                    start: 0.96,
                                    easing: cubicOut,
                                }}
                            >
                                <Lock size={18} class="lock-icon" />
                                <div class="locked-copy">
                                    <strong>
                                        {isRaceStyleMode
                                            ? t("player.checking")
                                            : t("player.lockedIn")}
                                    </strong>
                                    <p>
                                        {#if gameMode === "yearGuess" && typeof myGuess.year === "number"}
                                            {t("player.releaseYearVal", {
                                                year: myGuess.year,
                                            })}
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
                                        <span>{t("player.change")}</span>
                                    </button>
                                {/if}
                            </div>
                        {:else if myGuess?.status === "skipped"}
                            <div
                                class="locked-box muted"
                                in:scale={{
                                    duration: 160,
                                    start: 0.96,
                                    easing: cubicOut,
                                }}
                            >
                                <MinusCircle size={18} />
                                <div class="locked-copy">
                                    <strong>{t("player.skipped")}</strong>
                                    <p>{t("player.waitingNextRound")}</p>
                                </div>
                            </div>
                        {:else if myGuess?.status === "wrong_locked"}
                            <div
                                class="verdict-banner wrong"
                                in:scale={{
                                    duration: 160,
                                    start: 0.96,
                                    easing: cubicOut,
                                }}
                            >
                                <div class="verdict-icon">
                                    <XCircle size={22} />
                                </div>
                                <div class="verdict-copy">
                                    <strong>{t("player.wrongZero")}</strong>
                                    <span>
                                        {myGuess.title}{myGuess.artist
                                            ? ` — ${myGuess.artist}`
                                            : ""} • {t(
                                            "player.waitingRevealShort",
                                        )}
                                    </span>
                                </div>
                            </div>
                        {:else if gameMode === "yearGuess"}
                            <YearPicker
                                resetKey={turnResetKey}
                                onSubmit={lockInYearGuess}
                            />

                            <button
                                class="btn secondary skip-btn"
                                onclick={() => {
                                    hapticTap();
                                    showSkipConfirm = true;
                                }}
                            >
                                <MinusCircle size={15} />
                                <span>{t("game.skip")}</span>
                            </button>
                        {:else if isChoiceMode}
                            <ChoiceList
                                options={choices}
                                showArtists={showChoiceArtists}
                                compact={choices.length > 8}
                                onSelect={selectChoice}
                            />

                            <button
                                class="btn secondary skip-btn"
                                onclick={() => {
                                    hapticTap();
                                    showSkipConfirm = true;
                                }}
                            >
                                <MinusCircle size={15} />
                                <span>{t("game.skip")}</span>
                            </button>
                        {:else}
                            {#if myGuess?.status === "wrong" && isRaceStyleMode}
                                {#key myGuess.wrongAt ?? myGuess.submittedAt}
                                    <div class="wrong-alert">
                                        <XCircle size={20} />
                                        <div class="wrong-copy">
                                            <strong>
                                                {t("player.wrongTryAgain")}
                                            </strong>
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

                            <SongSearch
                                placeholder={t("player.searchPlaceholder")}
                                resetKey={turnResetKey}
                                onSelect={selectTrack}
                                onFocusChange={(v) =>
                                    (isSearchResultsVisible = v)}
                            />

                            <button
                                class="btn secondary skip-btn"
                                onclick={() => {
                                    hapticTap();
                                    showSkipConfirm = true;
                                }}
                            >
                                <MinusCircle size={15} />
                                <span>{t("game.skip")}</span>
                            </button>
                        {/if}
                    {/if}
                {/if}

                {#if showProgress && !(myGuess?.status === "correct" && myGuess?.reveal && isChoiceMode && isMyTurn)}
                    <PlayerStatusList
                        mode="guessing"
                        {players}
                        {guesses}
                        {myId}
                        {isTurnBased}
                        {activePlayerId}
                        topBorder={true}
                        mobileHidden={isSearchResultsVisible}
                    />
                {/if}
            </div>
        {/key}
    {:else if phase === "revealing"}
        <div class="reveal" in:fly={{ y: 12, duration: 200, easing: cubicOut }}>
            {#if isTurnBased && !isMyTurn}
                <div class="verdict-banner neutral">
                    <div class="verdict-copy">
                        <strong>
                            {t("game.playerTurn", {
                                name: activePlayerName ?? "",
                            })}
                        </strong>
                        <span>
                            {#if activePlayerGuess?.outcome === "correct"}
                                {t("player.correct")} (+{activePlayerGuess.pointsEarned ??
                                    0}p)
                            {:else if activePlayerGuess?.outcome === "partial"}
                                {t("player.turnClose", {
                                    points: activePlayerGuess.pointsEarned ?? 0,
                                })}
                            {:else if activePlayerGuess?.outcome === "wrong"}
                                {t("player.turnMissedZero")}
                            {:else if activePlayerGuess?.outcome === "skipped"}
                                {t("player.skippedZero")}
                            {:else}
                                {t("player.turnTimeoutZero")}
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
                        in:scale={{
                            duration: 190,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <div class="verdict-icon">
                            <CheckCircle2 size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                {fooledCount > 0
                                    ? t("player.spottedAndFooled", {
                                          count: fooledCount,
                                      })
                                    : t("player.spottedReal")}
                            </strong>
                            <span>
                                {t("player.plusPoints", { points: earned })}
                            </span>
                        </div>
                    </div>
                {:else if revealOutcome === "partial"}
                    <div
                        class="verdict-banner partial"
                        in:scale={{
                            duration: 190,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <div class="verdict-icon">
                            <Sparkles size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                {fooledCount === 1
                                    ? t("player.fooledOne", { points: earned })
                                    : t("player.fooledMany", {
                                          count: fooledCount,
                                          points: earned,
                                      })}
                            </strong>
                            <span>
                                {myGuess?.votedAuthorName
                                    ? t("player.fellForBluff", {
                                          name: myGuess.votedAuthorName,
                                      })
                                    : t("player.missedReal")}
                            </span>
                        </div>
                    </div>
                {:else if revealOutcome === "wrong"}
                    <div
                        class="verdict-banner wrong"
                        in:scale={{
                            duration: 190,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <div class="verdict-icon">
                            <XCircle size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>{t("player.fooledZero")}</strong>
                            <span>
                                {myGuess?.votedAuthorName
                                    ? t("player.votedForBluff", {
                                          name: myGuess.votedAuthorName,
                                      })
                                    : t("player.votedForTitle", {
                                          title: myGuess?.votedTitle ?? "",
                                      })}
                            </span>
                        </div>
                    </div>
                {:else}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <Clock size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>{t("player.noVote")}</strong>
                            <span>{t("player.noVoteDesc")}</span>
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
                        in:scale={{
                            duration: 190,
                            start: 0.96,
                            easing: cubicOut,
                        }}
                    >
                        <div class="verdict-icon">
                            <Calendar size={24} />
                        </div>
                        <div class="verdict-copy">
                            <strong>
                                {#if diff === 0}
                                    {t("player.exactYear", {
                                        year: myGuess.year,
                                        points: myGuess.pointsEarned ?? 0,
                                    })}
                                {:else if isTurnBased}
                                    {t("player.guessedYear", {
                                        year: myGuess.year,
                                        points: myGuess.pointsEarned ?? 0,
                                    })}
                                {:else if rank === 1}
                                    {t("player.closestYear", {
                                        year: myGuess.year,
                                        points: myGuess.pointsEarned ?? 0,
                                    })}
                                {:else}
                                    {t("player.rankClosestYear", {
                                        rank,
                                        year: myGuess.year,
                                        points: myGuess.pointsEarned ?? 0,
                                    })}
                                {/if}
                            </strong>
                            <span>
                                {#if diff === 0}
                                    {t("player.spotOnYear")}
                                {:else if diff === 1}
                                    {t("player.yearOff", {
                                        year: round.reveal?.releaseYear ?? "",
                                    })}
                                {:else}
                                    {t("player.yearsOff", {
                                        diff,
                                        year: round.reveal?.releaseYear ?? "",
                                    })}
                                {/if}
                            </span>
                        </div>
                    </div>
                {:else if revealOutcome === "skipped"}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <MinusCircle size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>{t("player.skippedZero")}</strong>
                            <span>{t("player.youSkipped")}</span>
                        </div>
                    </div>
                {:else}
                    <div class="verdict-banner neutral">
                        <div class="verdict-icon">
                            <Clock size={22} />
                        </div>
                        <div class="verdict-copy">
                            <strong>{t("player.noAnswer")}</strong>
                            <span>{t("player.timeRanOut")}</span>
                        </div>
                    </div>
                {/if}
            {:else if revealOutcome === "correct"}
                <div
                    class="verdict-banner correct"
                    in:scale={{
                        duration: 190,
                        start: 0.96,
                        easing: cubicOut,
                    }}
                >
                    <div class="verdict-icon">
                        <CheckCircle2 size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            {t("player.correct")}{myGuess?.rank
                                ? ` (#${myGuess.rank})`
                                : ""}
                        </strong>
                        <span>
                            {t("player.plusPoints", {
                                points: myGuess?.pointsEarned ?? 0,
                            })}
                        </span>
                    </div>
                </div>
            {:else if revealOutcome === "partial"}
                <div
                    class="verdict-banner partial"
                    in:scale={{
                        duration: 190,
                        start: 0.96,
                        easing: cubicOut,
                    }}
                >
                    <div class="verdict-icon">
                        <CheckCircle2 size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            {myGuess?.partialType === "song"
                                ? t("player.closeSong")
                                : t("player.closeArtist")} (+{myGuess?.pointsEarned ??
                                0}p)
                        </strong>
                        {#if myGuess?.title}
                            <span>
                                {t("player.youGuessed", {
                                    guess: `${myGuess.title}${myGuess.artist ? ` — ${myGuess.artist}` : ""}`,
                                })}
                            </span>
                        {/if}
                    </div>
                </div>
            {:else if revealOutcome === "wrong"}
                <div
                    class="verdict-banner wrong"
                    in:scale={{
                        duration: 190,
                        start: 0.96,
                        easing: cubicOut,
                    }}
                >
                    <div class="verdict-icon">
                        <XCircle size={24} />
                    </div>
                    <div class="verdict-copy">
                        <strong>{t("player.wrongZero")}</strong>
                        {#if myGuess?.title}
                            <span>
                                {t("player.youGuessed", {
                                    guess: `${myGuess.title}${myGuess.artist ? ` — ${myGuess.artist}` : ""}`,
                                })}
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
                        <strong>{t("player.skippedZero")}</strong>
                        <span>{t("player.youSkipped")}</span>
                    </div>
                </div>
            {:else if round.reveal?.winnerName}
                <div class="verdict-banner neutral">
                    <div class="verdict-icon">
                        <Zap size={22} />
                    </div>
                    <div class="verdict-copy">
                        <strong>
                            {t("player.answeredFirst", {
                                name: round.reveal.winnerName,
                            })}
                        </strong>
                        <span>0p</span>
                    </div>
                </div>
            {:else}
                <div class="verdict-banner neutral">
                    <div class="verdict-icon">
                        <Clock size={22} />
                    </div>
                    <div class="verdict-copy">
                        <strong>{t("player.noAnswer")}</strong>
                        <span>{t("player.timeRanOut")}</span>
                    </div>
                </div>
            {/if}

            {#if round.reveal?.winnerName && revealOutcome !== "correct" && revealOutcome !== "timeout"}
                <div class="winner-note">
                    <Zap size={13} />
                    <span>
                        {t("player.answeredFirst", {
                            name: round.reveal.winnerName,
                        })}
                    </span>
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

            {#if isChoiceMode}
                <div class="my-score">
                    {t("player.totalScore")} <strong>{myScore}p</strong>
                </div>
                <Scoreboard {players} {guesses} {myId} {gameMode} />
            {/if}

            {#if gameMode === "bluff"}
                <BluffRevealList
                    title={t("player.bluffsAndVotes")}
                    options={bluffOptions}
                    {players}
                    {votes}
                    {myId}
                />
            {:else if isChoiceMode && choices.length > 0}
                <div class="reveal-choices">
                    <h3>{t("player.options")}</h3>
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
                    {t("player.totalScore")} <strong>{myScore}p</strong>
                </div>
                <Scoreboard {players} {guesses} {myId} {gameMode} />
            {/if}
        </div>
    {/if}

    <ConfirmModal
        open={showSkipConfirm}
        title={gameMode === "bluff"
            ? t("modal.skipBluffTitle")
            : t("modal.skipTitle")}
        message={gameMode === "bluff"
            ? t("modal.skipBluffDesc")
            : t("modal.skipDesc")}
        cancelLabel={t("app.cancel")}
        confirmLabel={t("game.skip")}
        confirmVariant="danger"
        onCancel={() => {
            hapticTap();
            showSkipConfirm = false;
        }}
        onConfirm={confirmSkip}
    />
</section>

<style>
    .phase-stage {
        display: flex;
        flex-direction: column;
        gap: 1rem;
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

    .choice-copy {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .choice-copy strong {
        font-size: 0.9rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .choice-copy span {
        font-size: 0.76rem;
        color: var(--muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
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
</style>
