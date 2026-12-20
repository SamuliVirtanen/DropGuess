<script>
    import { fly, slide } from "svelte/transition";
    import { cubicOut } from "svelte/easing";
    import {
        SlidersHorizontal,
        Clock,
        Zap,
        ListChecks,
        EyeOff,
        Rewind,
        Volume1,
        Volume2,
        Headphones,
        Calendar,
        Play,
        Hand,
        Music,
        Globe,
        Disc3,
        Users,
        User,
    } from "lucide-svelte";
    import {
        ROUND_OPTIONS,
        REGION_OPTIONS,
        GENRE_OPTIONS,
        DECADE_OPTIONS,
    } from "../game/songCatalog.js";
    import { hapticTap } from "../services/haptics.js";
    import { t } from "../i18n/i18n.svelte.js";

    const CHOICE_COUNTS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
    const CLIP_DURATIONS = [8, 15, 30];
    const REPLAY_DELAYS = [0, 2, 5, 8, 10];
    const TAB_ORDER = ["mode", "rules", "songs"];

    const GAME_MODES = [
        { id: "classic", icon: Clock },
        { id: "race", icon: Zap },
        { id: "multipleChoice", icon: ListChecks },
        { id: "bluff", icon: EyeOff },
        { id: "reverse", icon: Rewind },
        { id: "lowpass", icon: Volume1 },
        { id: "yearGuess", icon: Calendar },
    ];

    let { settings, matchingSongCount = 0, onApplySetting } = $props();

    let activeTab = $state("mode"); // 'mode' | 'rules' | 'songs'
    let tabDirection = $state(1);

    let gameMode = $derived(settings?.gameMode ?? "classic");
    let activeModeObj = $derived(
        GAME_MODES.find((m) => m.id === gameMode) ?? GAME_MODES[0],
    );
    let choiceCount = $derived(settings?.choiceCount ?? 4);
    let choicePlayStyle = $derived(settings?.choicePlayStyle ?? "steps");
    let reverseInput = $derived(settings?.reverseInput ?? "choices");
    let raceInput = $derived(settings?.raceInput ?? "search");
    let bluffDuration = $derived(settings?.bluffDuration ?? 15);
    let yearDuration = $derived(settings?.yearDuration ?? 15);
    let raceRule = $derived(settings?.raceRule ?? "ranked");
    let matchRule = $derived(settings?.matchRule ?? "exact");
    let totalRounds = $derived(settings?.totalRounds ?? 10);
    let autoAdvance = $derived(Boolean(settings?.autoAdvance));
    let autoReplayDelay = $derived(settings?.autoReplayDelay ?? 5);
    let remoteAudio = $derived(Boolean(settings?.remoteAudio));
    let turnBased = $derived(
        gameMode !== "bluff" && Boolean(settings?.turnBased),
    );
    let selectedRegions = $derived(
        settings?.regions?.length
            ? settings.regions
            : REGION_OPTIONS.map((o) => o.id),
    );
    let selectedGenres = $derived(
        settings?.genres?.length
            ? settings.genres
            : GENRE_OPTIONS.map((o) => o.id),
    );
    let selectedDecades = $derived(
        settings?.decades?.length
            ? settings.decades
            : DECADE_OPTIONS.map((o) => o.id),
    );

    let allRegionsSelected = $derived(
        REGION_OPTIONS.every((opt) => selectedRegions.includes(opt.id)),
    );
    let allGenresSelected = $derived(
        GENRE_OPTIONS.every((opt) => selectedGenres.includes(opt.id)),
    );
    let allDecadesSelected = $derived(
        DECADE_OPTIONS.every((opt) => selectedDecades.includes(opt.id)),
    );

    function applyWithHaptic(partial) {
        hapticTap();
        onApplySetting(partial);
    }

    function setTab(tab) {
        if (tab === activeTab) return;
        hapticTap();
        tabDirection =
            TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(activeTab) ? 1 : -1;
        activeTab = tab;
    }

    function toggleFilter(key, currentList, id) {
        const exists = currentList.includes(id);
        if (exists && currentList.length === 1) return;

        hapticTap();
        const next = exists
            ? currentList.filter((item) => item !== id)
            : [...currentList, id];
        onApplySetting({ [key]: next });
    }

    function selectAllFilters(key, options) {
        hapticTap();
        onApplySetting({ [key]: options.map((opt) => opt.id) });
    }
</script>

<div class="settings-panel">
    <div class="panel-header">
        <div class="section-title">
            <SlidersHorizontal size={14} />
            <h3>{t("settings.title")}</h3>
        </div>
        <span
            class="pool-pill"
            class:low-pool={matchingSongCount < totalRounds}
        >
            <Music size={12} />
            <span>
                {t("settings.songsCount", { count: matchingSongCount })}
            </span>
        </span>
    </div>

    <!-- Compact Summary Strip -->
    <div class="summary-strip">
        <span>{t(`mode.${gameMode}.title`)}</span>
        <span>•</span>
        <span>{totalRounds} {t("settings.rounds")}</span>
        <span>•</span>
        <span>
            {remoteAudio ? t("settings.allDevices") : t("settings.hostOnly")}
        </span>
    </div>

    <!-- 3-Tab Navigation -->
    <div class="segmented three-col tab-bar">
        <button
            type="button"
            class="seg-btn"
            class:selected={activeTab === "mode"}
            onclick={() => setTab("mode")}
        >
            {t("settings.tabMode")}
        </button>
        <button
            type="button"
            class="seg-btn"
            class:selected={activeTab === "rules"}
            onclick={() => setTab("rules")}
        >
            {t("settings.tabRules")}
        </button>
        <button
            type="button"
            class="seg-btn"
            class:selected={activeTab === "songs"}
            onclick={() => setTab("songs")}
        >
            {t("settings.tabSongs")}
        </button>
    </div>

    {#key activeTab}
        <div
            class="tab-content"
            in:fly={{ x: tabDirection * 14, duration: 170, easing: cubicOut }}
        >
            {#if activeTab === "mode"}
                <!-- Active Mode Explanation (above selection grid) -->
                {@const ActiveIcon = activeModeObj.icon}
                {#key gameMode}
                    <div
                        class="mode-desc-card"
                        in:fly={{ y: 6, duration: 160, easing: cubicOut }}
                    >
                        <div class="mode-desc-icon">
                            <ActiveIcon size={18} />
                        </div>
                        <div class="mode-desc-copy">
                            <strong>{t(`mode.${gameMode}.title`)}</strong>
                            <p>{t(`mode.${gameMode}.desc`)}</p>
                        </div>
                    </div>
                {/key}

                <!-- Compact 2-Column Mode Grid -->
                <div class="mode-grid">
                    {#each GAME_MODES as mode (mode.id)}
                        {@const Icon = mode.icon}
                        {@const active = gameMode === mode.id}
                        <button
                            type="button"
                            class="mode-tile"
                            class:selected={active}
                            onclick={() =>
                                applyWithHaptic({ gameMode: mode.id })}
                        >
                            <div class="mode-icon">
                                <Icon size={16} />
                            </div>
                            <div class="mode-tile-text">
                                <strong>{t(`mode.${mode.id}.title`)}</strong>
                                <span class="mode-tag">
                                    {t(`mode.${mode.id}.tag`)}
                                </span>
                            </div>
                        </button>
                    {/each}
                </div>

                <!-- Contextual Mode Rules -->
                {#key gameMode}
                    <div
                        class="mode-rules-box"
                        in:fly={{ y: 6, duration: 170, easing: cubicOut }}
                    >
                        {#if gameMode === "multipleChoice"}
                            <div class="sub-group">
                                <span class="block-label">
                                    {t("settings.clipPlayback")}
                                </span>
                                <div class="segmented two-col">
                                    <button
                                        type="button"
                                        class="seg-btn"
                                        class:selected={choicePlayStyle ===
                                            "steps"}
                                        onclick={() =>
                                            applyWithHaptic({
                                                choicePlayStyle: "steps",
                                            })}
                                    >
                                        {t("settings.steps")}
                                    </button>
                                    <button
                                        type="button"
                                        class="seg-btn"
                                        class:selected={choicePlayStyle ===
                                            "full30"}
                                        onclick={() =>
                                            applyWithHaptic({
                                                choicePlayStyle: "full30",
                                            })}
                                    >
                                        {t("settings.full30")}
                                    </button>
                                </div>
                            </div>

                            <div class="sub-group">
                                <span class="block-label">
                                    {t("settings.songOptions")}
                                </span>
                                <div class="choice-chip-grid">
                                    {#each CHOICE_COUNTS as count}
                                        <button
                                            type="button"
                                            class="choice-chip"
                                            class:selected={choiceCount ===
                                                count}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    choiceCount: count,
                                                })}
                                        >
                                            {count}
                                        </button>
                                    {/each}
                                </div>
                            </div>
                        {:else if gameMode === "reverse"}
                            <div class="sub-group">
                                <span class="block-label">
                                    {t("settings.answerStyle")}
                                </span>
                                <div class="segmented two-col">
                                    <button
                                        type="button"
                                        class="seg-btn"
                                        class:selected={reverseInput ===
                                            "choices"}
                                        onclick={() =>
                                            applyWithHaptic({
                                                reverseInput: "choices",
                                            })}
                                    >
                                        {t("settings.multipleChoice")}
                                    </button>
                                    <button
                                        type="button"
                                        class="seg-btn"
                                        class:selected={reverseInput ===
                                            "search"}
                                        onclick={() =>
                                            applyWithHaptic({
                                                reverseInput: "search",
                                            })}
                                    >
                                        {t("settings.searchType")}
                                    </button>
                                </div>
                            </div>

                            {#if reverseInput === "choices"}
                                <div
                                    class="sub-group"
                                    transition:slide={{
                                        duration: 160,
                                        easing: cubicOut,
                                    }}
                                >
                                    <span class="block-label">
                                        {t("settings.songOptions")}
                                    </span>
                                    <div class="choice-chip-grid">
                                        {#each CHOICE_COUNTS as count}
                                            <button
                                                type="button"
                                                class="choice-chip"
                                                class:selected={choiceCount ===
                                                    count}
                                                onclick={() =>
                                                    applyWithHaptic({
                                                        choiceCount: count,
                                                    })}
                                            >
                                                {count}
                                            </button>
                                        {/each}
                                    </div>
                                </div>
                            {:else}
                                <div
                                    class="sub-group"
                                    transition:slide={{
                                        duration: 160,
                                        easing: cubicOut,
                                    }}
                                >
                                    <span class="block-label">
                                        {t("settings.acceptedAnswer")}
                                    </span>
                                    <div class="segmented three-col">
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "exact"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "exact",
                                                })}
                                        >
                                            {t("settings.exact")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "song"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "song",
                                                })}
                                        >
                                            {t("settings.song")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "artist"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "artist",
                                                })}
                                        >
                                            {t("settings.artist")}
                                        </button>
                                    </div>
                                </div>
                            {/if}
                        {:else if gameMode === "bluff"}
                            <div class="sub-group">
                                <span class="block-label">
                                    {t("settings.clipLength")}
                                </span>
                                <div class="segmented three-col">
                                    {#each CLIP_DURATIONS as secs}
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={bluffDuration ===
                                                secs}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    bluffDuration: secs,
                                                })}
                                        >
                                            {secs}s
                                        </button>
                                    {/each}
                                </div>
                            </div>
                        {:else if gameMode === "yearGuess"}
                            <div class="sub-group">
                                <span class="block-label">
                                    {t("settings.clipLength")}
                                </span>
                                <div class="segmented three-col">
                                    {#each CLIP_DURATIONS as secs}
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={yearDuration ===
                                                secs}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    yearDuration: secs,
                                                })}
                                        >
                                            {secs}s
                                        </button>
                                    {/each}
                                </div>
                            </div>
                        {:else}
                            {#if gameMode === "race"}
                                <div class="sub-group">
                                    <span class="block-label">
                                        {t("settings.raceRule")}
                                    </span>
                                    <div class="segmented two-col">
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={raceRule ===
                                                "ranked"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    raceRule: "ranked",
                                                })}
                                        >
                                            {t("settings.orderOfFinish")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={raceRule ===
                                                "first"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    raceRule: "first",
                                                })}
                                        >
                                            {t("settings.firstWins")}
                                        </button>
                                    </div>
                                </div>

                                <div class="sub-group">
                                    <span class="block-label">
                                        {t("settings.answerStyle")}
                                    </span>
                                    <div class="segmented two-col">
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={raceInput ===
                                                "choices"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    raceInput: "choices",
                                                })}
                                        >
                                            {t("settings.multipleChoice")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={raceInput ===
                                                "search"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    raceInput: "search",
                                                })}
                                        >
                                            {t("settings.searchType")}
                                        </button>
                                    </div>
                                </div>
                            {/if}

                            {#if gameMode === "race" && raceInput === "choices"}
                                <div
                                    class="sub-group"
                                    transition:slide={{
                                        duration: 160,
                                        easing: cubicOut,
                                    }}
                                >
                                    <span class="block-label">
                                        {t("settings.songOptions")}
                                    </span>
                                    <div class="choice-chip-grid">
                                        {#each CHOICE_COUNTS as count}
                                            <button
                                                type="button"
                                                class="choice-chip"
                                                class:selected={choiceCount ===
                                                    count}
                                                onclick={() =>
                                                    applyWithHaptic({
                                                        choiceCount: count,
                                                    })}
                                            >
                                                {count}
                                            </button>
                                        {/each}
                                    </div>
                                </div>
                            {:else}
                                <div class="sub-group">
                                    <span class="block-label">
                                        {t("settings.acceptedAnswer")}
                                    </span>
                                    <div class="segmented three-col">
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "exact"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "exact",
                                                })}
                                        >
                                            {t("settings.exact")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "song"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "song",
                                                })}
                                        >
                                            {t("settings.song")}
                                        </button>
                                        <button
                                            type="button"
                                            class="seg-btn"
                                            class:selected={matchRule ===
                                                "artist"}
                                            onclick={() =>
                                                applyWithHaptic({
                                                    matchRule: "artist",
                                                })}
                                        >
                                            {t("settings.artist")}
                                        </button>
                                    </div>
                                </div>
                            {/if}
                        {/if}
                    </div>
                {/key}
            {:else if activeTab === "rules"}
                <div class="settings-block">
                    <span class="block-label">{t("settings.rounds")}</span>
                    <div class="segmented four-col">
                        {#each ROUND_OPTIONS as count}
                            <button
                                type="button"
                                class="seg-btn"
                                class:selected={totalRounds === count}
                                onclick={() =>
                                    applyWithHaptic({ totalRounds: count })}
                            >
                                {count}
                            </button>
                        {/each}
                    </div>
                </div>

                <div class="settings-block">
                    <div class="label-row">
                        <span class="block-label">
                            {t("settings.playStyle")}
                        </span>
                        <span class="sub-hint">
                            {#if gameMode === "bluff"}
                                {t("settings.bluffNoTurn")}
                            {:else if turnBased}
                                {t("settings.turnBasedHint")}
                            {:else}
                                {t("settings.everyoneHint")}
                            {/if}
                        </span>
                    </div>
                    <div class="segmented two-col">
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={!turnBased}
                            onclick={() =>
                                applyWithHaptic({ turnBased: false })}
                        >
                            <Users size={14} />
                            <span>{t("settings.everyone")}</span>
                        </button>
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={turnBased}
                            disabled={gameMode === "bluff"}
                            onclick={() => applyWithHaptic({ turnBased: true })}
                        >
                            <User size={14} />
                            <span>{t("settings.turnBased")}</span>
                        </button>
                    </div>
                </div>

                <div class="settings-block">
                    <div class="label-row">
                        <span class="block-label">
                            {t("settings.audioOutput")}
                        </span>
                        <span class="sub-hint">
                            {remoteAudio
                                ? t("settings.allDevicesHint")
                                : t("settings.hostOnlyHint")}
                        </span>
                    </div>
                    <div class="segmented two-col">
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={!remoteAudio}
                            onclick={() =>
                                applyWithHaptic({ remoteAudio: false })}
                        >
                            <Volume2 size={14} />
                            <span>{t("settings.hostOnly")}</span>
                        </button>
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={remoteAudio}
                            onclick={() =>
                                applyWithHaptic({ remoteAudio: true })}
                        >
                            <Headphones size={14} />
                            <span>{t("settings.allDevices")}</span>
                        </button>
                    </div>
                </div>

                <div class="settings-block">
                    <div class="label-row">
                        <span class="block-label">
                            {t("settings.roundFlow")}
                        </span>
                        <span class="sub-hint">
                            {autoAdvance
                                ? t("settings.autoPlayHint")
                                : t("settings.manualHint")}
                        </span>
                    </div>
                    <div class="segmented two-col">
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={!autoAdvance}
                            onclick={() =>
                                applyWithHaptic({ autoAdvance: false })}
                        >
                            <Hand size={14} />
                            <span>{t("settings.manual")}</span>
                        </button>
                        <button
                            type="button"
                            class="seg-btn with-icon"
                            class:selected={autoAdvance}
                            onclick={() =>
                                applyWithHaptic({ autoAdvance: true })}
                        >
                            <Play size={14} />
                            <span>{t("settings.autoPlay")}</span>
                        </button>
                    </div>

                    {#if autoAdvance}
                        <div
                            class="sub-menu"
                            transition:slide={{
                                duration: 180,
                                easing: cubicOut,
                            }}
                        >
                            <div class="label-row">
                                <span class="block-label">
                                    {t("settings.replayDelay")}
                                </span>
                                <span class="sub-hint">
                                    {autoReplayDelay === 0
                                        ? t("settings.instant")
                                        : `${autoReplayDelay}s`}
                                </span>
                            </div>
                            <div class="segmented five-col">
                                {#each REPLAY_DELAYS as secs}
                                    <button
                                        type="button"
                                        class="seg-btn"
                                        class:selected={autoReplayDelay ===
                                            secs}
                                        onclick={() =>
                                            applyWithHaptic({
                                                autoReplayDelay: secs,
                                            })}
                                    >
                                        {secs === 0
                                            ? t("settings.instant")
                                            : `${secs}s`}
                                    </button>
                                {/each}
                            </div>
                        </div>
                    {/if}
                </div>
            {:else}
                <div class="pool-section">
                    <div class="sub-group">
                        <div class="label-row">
                            <span class="block-label icon-label">
                                <Globe size={13} />
                                <span>{t("settings.region")}</span>
                            </span>
                            {#if !allRegionsSelected}
                                <button
                                    type="button"
                                    class="reset-link"
                                    onclick={() =>
                                        selectAllFilters(
                                            "regions",
                                            REGION_OPTIONS,
                                        )}
                                >
                                    {t("settings.all")}
                                </button>
                            {/if}
                        </div>
                        <div class="pill-wrap">
                            {#each REGION_OPTIONS as opt}
                                <button
                                    type="button"
                                    class="filter-pill"
                                    class:selected={selectedRegions.includes(
                                        opt.id,
                                    )}
                                    onclick={() =>
                                        toggleFilter(
                                            "regions",
                                            selectedRegions,
                                            opt.id,
                                        )}
                                >
                                    {t(opt.labelKey)}
                                </button>
                            {/each}
                        </div>
                    </div>

                    <div class="sub-group">
                        <div class="label-row">
                            <span class="block-label icon-label">
                                <Disc3 size={13} />
                                <span>{t("settings.genres")}</span>
                            </span>
                            {#if !allGenresSelected}
                                <button
                                    type="button"
                                    class="reset-link"
                                    onclick={() =>
                                        selectAllFilters(
                                            "genres",
                                            GENRE_OPTIONS,
                                        )}
                                >
                                    {t("settings.all")}
                                </button>
                            {/if}
                        </div>
                        <div class="pill-wrap">
                            {#each GENRE_OPTIONS as opt}
                                <button
                                    type="button"
                                    class="filter-pill"
                                    class:selected={selectedGenres.includes(
                                        opt.id,
                                    )}
                                    onclick={() =>
                                        toggleFilter(
                                            "genres",
                                            selectedGenres,
                                            opt.id,
                                        )}
                                >
                                    {t(opt.labelKey)}
                                </button>
                            {/each}
                        </div>
                    </div>

                    <div class="sub-group">
                        <div class="label-row">
                            <span class="block-label icon-label">
                                <Calendar size={13} />
                                <span>{t("settings.decades")}</span>
                            </span>
                            {#if !allDecadesSelected}
                                <button
                                    type="button"
                                    class="reset-link"
                                    onclick={() =>
                                        selectAllFilters(
                                            "decades",
                                            DECADE_OPTIONS,
                                        )}
                                >
                                    {t("settings.all")}
                                </button>
                            {/if}
                        </div>
                        <div class="pill-wrap">
                            {#each DECADE_OPTIONS as opt}
                                <button
                                    type="button"
                                    class="filter-pill"
                                    class:selected={selectedDecades.includes(
                                        opt.id,
                                    )}
                                    onclick={() =>
                                        toggleFilter(
                                            "decades",
                                            selectedDecades,
                                            opt.id,
                                        )}
                                >
                                    {t(opt.labelKey)}
                                </button>
                            {/each}
                        </div>
                    </div>
                </div>
            {/if}
        </div>
    {/key}
</div>

<style>
    .settings-panel {
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
        padding-top: 0.9rem;
        border-top: 1px solid var(--border);
        text-align: left;
    }

    .tab-content {
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
    }

    .panel-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .section-title {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        color: var(--muted);
    }

    .section-title h3 {
        margin: 0;
        font-size: 0.78rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .summary-strip {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.76rem;
        font-weight: 600;
        color: var(--muted);
        padding: 0.42rem 0.7rem;
        border-radius: 10px;
        background: rgba(7, 11, 20, 0.55);
        border: 1px solid var(--border);
    }

    .pool-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.22rem 0.65rem;
        border-radius: 999px;
        background: rgba(56, 189, 248, 0.12);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: var(--accent);
        font-size: 0.74rem;
        font-weight: 700;
    }

    .pool-pill.low-pool {
        background: rgba(250, 204, 21, 0.14);
        border-color: rgba(250, 204, 21, 0.35);
        color: #facc15;
    }

    .mode-desc-card {
        display: flex;
        align-items: flex-start;
        gap: 0.65rem;
        padding: 0.72rem 0.85rem;
        border-radius: 12px;
        background: linear-gradient(
            135deg,
            rgba(56, 189, 248, 0.14),
            rgba(56, 189, 248, 0.05)
        );
        border: 1px solid rgba(56, 189, 248, 0.38);
    }

    .mode-desc-icon {
        width: 32px;
        height: 32px;
        border-radius: 9px;
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        margin-top: 0.05rem;
    }

    .mode-desc-copy {
        display: flex;
        flex-direction: column;
        gap: 0.16rem;
        min-width: 0;
    }

    .mode-desc-copy strong {
        font-size: 0.86rem;
        font-weight: 800;
        color: var(--text);
        line-height: 1.2;
    }

    .mode-desc-copy p {
        margin: 0;
        font-size: 0.8rem;
        color: var(--text);
        opacity: 0.88;
        line-height: 1.38;
    }

    .mode-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 0.45rem;
    }

    .mode-tile {
        display: flex;
        align-items: center;
        gap: 0.55rem;
        padding: 0.55rem 0.65rem;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.65);
        color: var(--text);
        text-align: left;
        cursor: pointer;
        transition:
            border-color 0.15s ease,
            background-color 0.15s ease;
    }

    .mode-tile.selected {
        background: rgba(56, 189, 248, 0.14);
        border-color: rgba(56, 189, 248, 0.55);
    }

    .mode-icon {
        width: 30px;
        height: 30px;
        border-radius: 9px;
        background: var(--surface-2);
        color: var(--muted);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .mode-tile.selected .mode-icon {
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
    }

    .mode-tile-text {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .mode-tile-text strong {
        font-size: 0.82rem;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .mode-tag {
        font-size: 0.66rem;
        color: var(--muted);
    }

    .mode-tile.selected .mode-tag {
        color: var(--accent);
    }

    .settings-block,
    .sub-group {
        display: flex;
        flex-direction: column;
        gap: 0.42rem;
    }

    .sub-menu {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        margin-top: 0.15rem;
        margin-left: 0.45rem;
        padding: 0.65rem 0.75rem;
        border-left: 2px solid rgba(56, 189, 248, 0.55);
        border-top: 1px solid var(--border);
        border-right: 1px solid var(--border);
        border-bottom: 1px solid var(--border);
        border-radius: 0 11px 11px 0;
        background: rgba(7, 11, 20, 0.42);
    }

    .label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .block-label {
        font-size: 0.76rem;
        color: var(--muted);
        font-weight: 600;
    }

    .icon-label {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
    }

    .sub-hint {
        font-size: 0.72rem;
        color: var(--muted);
        opacity: 0.85;
    }

    .reset-link {
        border: none;
        background: transparent;
        color: var(--accent);
        font-size: 0.72rem;
        font-weight: 700;
        padding: 0;
        cursor: pointer;
    }

    .mode-rules-box {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 0.75rem 0.85rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.45);
        border: 1px solid var(--border);
    }

    .segmented {
        display: grid;
        gap: 0.35rem;
        padding: 0.22rem;
        border-radius: 11px;
        background: rgba(7, 11, 20, 0.75);
        border: 1px solid var(--border);
    }

    .segmented.two-col {
        grid-template-columns: repeat(2, 1fr);
    }

    .segmented.three-col {
        grid-template-columns: repeat(3, 1fr);
    }

    .segmented.four-col {
        grid-template-columns: repeat(4, 1fr);
    }

    .segmented.five-col {
        grid-template-columns: repeat(5, 1fr);
    }

    .choice-chip-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 0.4rem;
    }

    .choice-chip {
        min-height: 38px;
        padding: 0.35rem 0.25rem;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        font-size: 0.84rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
        transition:
            transform 0.1s ease,
            background-color 0.14s ease,
            border-color 0.14s ease,
            color 0.14s ease,
            box-shadow 0.14s ease;
    }

    .choice-chip:hover {
        border-color: rgba(148, 163, 184, 0.42);
    }

    .choice-chip.selected {
        background: rgba(56, 189, 248, 0.2);
        border-color: rgba(56, 189, 248, 0.7);
        color: var(--accent);
        box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.25);
    }

    .seg-btn {
        min-height: 34px;
        padding: 0.38rem 0.35rem;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--muted);
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.35rem;
        transition:
            background-color 0.14s ease,
            border-color 0.14s ease,
            color 0.14s ease;
    }

    .seg-btn.selected {
        background: rgba(56, 189, 248, 0.18);
        border-color: rgba(56, 189, 248, 0.45);
        color: var(--accent);
    }

    .seg-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }

    .pool-section {
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
    }

    .pill-wrap {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
    }

    .filter-pill {
        padding: 0.4rem 0.72rem;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.65);
        color: var(--muted);
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
    }

    .filter-pill.selected {
        background: rgba(56, 189, 248, 0.16);
        border-color: rgba(56, 189, 248, 0.48);
        color: var(--accent);
    }
</style>
