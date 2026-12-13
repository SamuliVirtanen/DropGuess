<script>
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
    } from "../game/songCatalog.js";
    import { hapticTap } from "../services/haptics.js";

    const CHOICE_COUNTS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const CLIP_DURATIONS = [8, 15, 30];

    const GAME_MODES = [
        {
            id: "classic",
            title: "Classic",
            tag: "1s–30s",
            description:
                "Clips get longer each step — faster guesses score more",
            icon: Clock,
        },
        {
            id: "race",
            title: "Speed Race",
            tag: "30s Sprint",
            description: "Full clip plays — race everyone to answer first",
            icon: Zap,
        },
        {
            id: "multipleChoice",
            title: "Multiple Choice",
            tag: "Party Easy",
            description:
                "Pick from 4–16 song buttons — step-by-step or full 30s",
            icon: ListChecks,
        },
        {
            id: "bluff",
            title: "Music Bluff",
            tag: "Fibbage-Style",
            description:
                "Submit a fake song to fool friends, then spot the real one",
            icon: EyeOff,
        },
        {
            id: "reverse",
            title: "Reverse Audio",
            tag: "30s Backwards",
            description:
                "Full 30s plays backwards — multiple choice or search race",
            icon: Rewind,
        },
        {
            id: "lowpass",
            title: "Nightclub Bathroom",
            tag: "Low-Pass",
            description:
                "Muffled through a club wall — each step clears the sound",
            icon: Volume1,
        },
        {
            id: "yearGuess",
            title: "Release Year",
            tag: "Year Guess",
            description: "Guess when the song came out — closest scores most",
            icon: Calendar,
        },
    ];

    let { settings, matchingSongCount = 0, onApplySetting } = $props();

    let gameMode = $derived(settings?.gameMode ?? "classic");
    let choiceCount = $derived(settings?.choiceCount ?? 4);
    let choicePlayStyle = $derived(settings?.choicePlayStyle ?? "steps");
    let reverseInput = $derived(settings?.reverseInput ?? "choices");
    let bluffDuration = $derived(settings?.bluffDuration ?? 15);
    let yearDuration = $derived(settings?.yearDuration ?? 15);
    let raceRule = $derived(settings?.raceRule ?? "ranked");
    let matchRule = $derived(settings?.matchRule ?? "exact");
    let totalRounds = $derived(settings?.totalRounds ?? 10);
    let autoAdvance = $derived(Boolean(settings?.autoAdvance));
    let remoteAudio = $derived(Boolean(settings?.remoteAudio));
    let turnBased = $derived(
        gameMode !== "bluff" && Boolean(settings?.turnBased),
    );
    let selectedRegions = $derived(settings?.regions ?? []);
    let selectedGenres = $derived(settings?.genres ?? []);

    let allRegionsSelected = $derived(
        REGION_OPTIONS.every((opt) => selectedRegions.includes(opt.id)),
    );
    let allGenresSelected = $derived(
        GENRE_OPTIONS.every((opt) => selectedGenres.includes(opt.id)),
    );

    function applyWithHaptic(partial) {
        hapticTap();
        onApplySetting(partial);
    }

    function toggleFilter(key, id) {
        const current = settings?.[key] ?? [];
        const exists = current.includes(id);
        if (exists && current.length === 1) return;

        hapticTap();
        const next = exists
            ? current.filter((item) => item !== id)
            : [...current, id];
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
            <h3>Game Settings</h3>
        </div>
        <span
            class="pool-pill"
            class:low-pool={matchingSongCount < totalRounds}
        >
            <Music size={12} />
            <span>{matchingSongCount} songs</span>
        </span>
    </div>

    <!-- 1. Game Mode Cards -->
    <div class="settings-block">
        <span class="block-label">Game Mode</span>
        <div class="mode-list">
            {#each GAME_MODES as mode (mode.id)}
                {@const Icon = mode.icon}
                {@const active = gameMode === mode.id}
                <button
                    type="button"
                    class="mode-card"
                    class:selected={active}
                    onclick={() => applyWithHaptic({ gameMode: mode.id })}
                >
                    <div class="mode-icon">
                        <Icon size={17} />
                    </div>
                    <div class="mode-copy">
                        <div class="mode-top">
                            <strong>{mode.title}</strong>
                            <span class="mode-tag">{mode.tag}</span>
                        </div>
                        <p>{mode.description}</p>
                    </div>
                </button>
            {/each}
        </div>
    </div>

    <!-- 2. Mode-Specific Rules -->
    <div class="mode-rules-box">
        {#if gameMode === "multipleChoice"}
            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Clip Playback</span>
                    <span class="sub-hint">
                        {choicePlayStyle === "full30"
                            ? "Full 30s ranked race"
                            : "Step-by-step (1s–30s)"}
                    </span>
                </div>
                <div class="segmented two-col">
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={choicePlayStyle === "steps"}
                        onclick={() =>
                            applyWithHaptic({ choicePlayStyle: "steps" })}
                    >
                        Steps (1s–30s)
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={choicePlayStyle === "full30"}
                        onclick={() =>
                            applyWithHaptic({ choicePlayStyle: "full30" })}
                    >
                        Full 30s
                    </button>
                </div>
            </div>

            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Song Options per Round</span>
                    <span class="sub-hint">
                        1 right + {choiceCount - 1} decoys
                    </span>
                </div>
                <div class="segmented choice-grid">
                    {#each CHOICE_COUNTS as count}
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={choiceCount === count}
                            onclick={() =>
                                applyWithHaptic({ choiceCount: count })}
                        >
                            {count}
                        </button>
                    {/each}
                </div>
            </div>
        {:else if gameMode === "reverse"}
            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Answer Style</span>
                    <span class="sub-hint">
                        {reverseInput === "choices"
                            ? "Pick from song buttons"
                            : "Type & search song"}
                    </span>
                </div>
                <div class="segmented two-col">
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={reverseInput === "choices"}
                        onclick={() =>
                            applyWithHaptic({ reverseInput: "choices" })}
                    >
                        Multiple Choice
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={reverseInput === "search"}
                        onclick={() =>
                            applyWithHaptic({ reverseInput: "search" })}
                    >
                        Search / Type
                    </button>
                </div>
            </div>

            {#if reverseInput === "choices"}
                <div class="sub-group">
                    <div class="label-row">
                        <span class="block-label">Song Options per Round</span>
                        <span class="sub-hint">
                            1 right + {choiceCount - 1} decoys
                        </span>
                    </div>
                    <div class="segmented choice-grid">
                        {#each CHOICE_COUNTS as count}
                            <button
                                type="button"
                                class="seg-btn"
                                class:selected={choiceCount === count}
                                onclick={() =>
                                    applyWithHaptic({ choiceCount: count })}
                            >
                                {count}
                            </button>
                        {/each}
                    </div>
                </div>
            {:else}
                <div class="sub-group">
                    <div class="label-row">
                        <span class="block-label">Accepted Answer</span>
                        <span class="sub-hint">
                            {#if matchRule === "exact"}
                                Title + Artist
                            {:else if matchRule === "song"}
                                Title only
                            {:else}
                                Artist only
                            {/if}
                        </span>
                    </div>
                    <div class="segmented three-col">
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={matchRule === "exact"}
                            onclick={() =>
                                applyWithHaptic({ matchRule: "exact" })}
                        >
                            Exact
                        </button>
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={matchRule === "song"}
                            onclick={() =>
                                applyWithHaptic({ matchRule: "song" })}
                        >
                            Song
                        </button>
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={matchRule === "artist"}
                            onclick={() =>
                                applyWithHaptic({ matchRule: "artist" })}
                        >
                            Artist
                        </button>
                    </div>
                </div>
            {/if}
        {:else if gameMode === "bluff"}
            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Clip Length</span>
                    <span class="sub-hint">+500p spot • +250p per fool</span>
                </div>
                <div class="segmented three-col">
                    {#each CLIP_DURATIONS as secs}
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={bluffDuration === secs}
                            onclick={() =>
                                applyWithHaptic({ bluffDuration: secs })}
                        >
                            {secs}s
                        </button>
                    {/each}
                </div>
            </div>
        {:else if gameMode === "yearGuess"}
            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Clip Length</span>
                    <span class="sub-hint">
                        Closest wins • Exact +200p bonus
                    </span>
                </div>
                <div class="segmented three-col">
                    {#each CLIP_DURATIONS as secs}
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={yearDuration === secs}
                            onclick={() =>
                                applyWithHaptic({ yearDuration: secs })}
                        >
                            {secs}s
                        </button>
                    {/each}
                </div>
            </div>
        {:else}
            {#if gameMode === "race"}
                <div class="sub-group">
                    <span class="block-label">Race Win Rule</span>
                    <div class="segmented two-col">
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={raceRule === "ranked"}
                            onclick={() =>
                                applyWithHaptic({ raceRule: "ranked" })}
                        >
                            Order of Finish
                        </button>
                        <button
                            type="button"
                            class="seg-btn"
                            class:selected={raceRule === "first"}
                            onclick={() =>
                                applyWithHaptic({ raceRule: "first" })}
                        >
                            First Wins
                        </button>
                    </div>
                </div>
            {/if}

            <div class="sub-group">
                <div class="label-row">
                    <span class="block-label">Accepted Answer</span>
                    <span class="sub-hint">
                        {#if matchRule === "exact"}
                            Title + Artist
                        {:else if matchRule === "song"}
                            Title only
                        {:else}
                            Artist only
                        {/if}
                    </span>
                </div>
                <div class="segmented three-col">
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={matchRule === "exact"}
                        onclick={() => applyWithHaptic({ matchRule: "exact" })}
                    >
                        Exact
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={matchRule === "song"}
                        onclick={() => applyWithHaptic({ matchRule: "song" })}
                    >
                        Song
                    </button>
                    <button
                        type="button"
                        class="seg-btn"
                        class:selected={matchRule === "artist"}
                        onclick={() => applyWithHaptic({ matchRule: "artist" })}
                    >
                        Artist
                    </button>
                </div>
            </div>
        {/if}
    </div>

    <!-- 3. Rounds, Play Style, Audio Output & Flow -->
    <div class="settings-block">
        <span class="block-label">Rounds</span>
        <div class="segmented four-col">
            {#each ROUND_OPTIONS as count}
                <button
                    type="button"
                    class="seg-btn"
                    class:selected={totalRounds === count}
                    onclick={() => applyWithHaptic({ totalRounds: count })}
                >
                    {count}
                </button>
            {/each}
        </div>
    </div>

    <div class="settings-block">
        <div class="label-row">
            <span class="block-label">Play Style</span>
            <span class="sub-hint">
                {#if gameMode === "bluff"}
                    Music Bluff requires all players
                {:else if turnBased}
                    1 player per song (rotates each turn)
                {:else}
                    Everyone guesses together
                {/if}
            </span>
        </div>
        <div class="segmented two-col">
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={!turnBased}
                onclick={() => applyWithHaptic({ turnBased: false })}
            >
                <Users size={14} />
                <span>Everyone</span>
            </button>
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={turnBased}
                disabled={gameMode === "bluff"}
                onclick={() => applyWithHaptic({ turnBased: true })}
            >
                <User size={14} />
                <span>Turn-Based</span>
            </button>
        </div>
    </div>

    <div class="settings-block">
        <div class="label-row">
            <span class="block-label">Audio Output</span>
            <span class="sub-hint">
                {remoteAudio
                    ? "Plays on every player's device (Remote)"
                    : "Plays on host speaker only (Same room)"}
            </span>
        </div>
        <div class="segmented two-col">
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={!remoteAudio}
                onclick={() => applyWithHaptic({ remoteAudio: false })}
            >
                <Volume2 size={14} />
                <span>Host Only</span>
            </button>
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={remoteAudio}
                onclick={() => applyWithHaptic({ remoteAudio: true })}
            >
                <Headphones size={14} />
                <span>All Devices</span>
            </button>
        </div>
    </div>

    <div class="settings-block">
        <div class="label-row">
            <span class="block-label">Round Flow</span>
            <span class="sub-hint">
                {autoAdvance ? "Advances automatically" : "Host advances steps"}
            </span>
        </div>
        <div class="segmented two-col">
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={!autoAdvance}
                onclick={() => applyWithHaptic({ autoAdvance: false })}
            >
                <Hand size={14} />
                <span>Manual</span>
            </button>
            <button
                type="button"
                class="seg-btn with-icon"
                class:selected={autoAdvance}
                onclick={() => applyWithHaptic({ autoAdvance: true })}
            >
                <Play size={14} />
                <span>Auto-Play</span>
            </button>
        </div>
    </div>

    <!-- 4. Song Pool Filters -->
    <div class="pool-section">
        <div class="sub-group">
            <div class="label-row">
                <span class="block-label icon-label">
                    <Globe size={13} />
                    <span>Region</span>
                </span>
                {#if !allRegionsSelected}
                    <button
                        type="button"
                        class="reset-link"
                        onclick={() =>
                            selectAllFilters("regions", REGION_OPTIONS)}
                    >
                        All
                    </button>
                {/if}
            </div>
            <div class="pill-wrap">
                {#each REGION_OPTIONS as opt}
                    <button
                        type="button"
                        class="filter-pill"
                        class:selected={selectedRegions.includes(opt.id)}
                        onclick={() => toggleFilter("regions", opt.id)}
                    >
                        {opt.label}
                    </button>
                {/each}
            </div>
        </div>

        <div class="sub-group">
            <div class="label-row">
                <span class="block-label icon-label">
                    <Disc3 size={13} />
                    <span>Genres</span>
                </span>
                {#if !allGenresSelected}
                    <button
                        type="button"
                        class="reset-link"
                        onclick={() =>
                            selectAllFilters("genres", GENRE_OPTIONS)}
                    >
                        All
                    </button>
                {/if}
            </div>
            <div class="pill-wrap">
                {#each GENRE_OPTIONS as opt}
                    <button
                        type="button"
                        class="filter-pill"
                        class:selected={selectedGenres.includes(opt.id)}
                        onclick={() => toggleFilter("genres", opt.id)}
                    >
                        {opt.label}
                    </button>
                {/each}
            </div>
        </div>
    </div>
</div>

<style>
    .settings-panel {
        display: flex;
        flex-direction: column;
        gap: 0.95rem;
        padding-top: 1rem;
        border-top: 1px solid var(--border);
        text-align: left;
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

    .settings-block,
    .sub-group {
        display: flex;
        flex-direction: column;
        gap: 0.42rem;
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

    .reset-link:hover {
        text-decoration: underline;
    }

    /* Mode Selector Cards */
    .mode-list {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .mode-card {
        contain: layout style;
        width: 100%;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.65rem 0.8rem;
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

    .mode-card:hover {
        border-color: rgba(56, 189, 248, 0.3);
    }

    .mode-card.selected {
        background: rgba(56, 189, 248, 0.13);
        border-color: rgba(56, 189, 248, 0.55);
    }

    .mode-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: var(--surface-2);
        color: var(--muted);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition:
            background-color 0.15s ease,
            color 0.15s ease;
    }

    .mode-card.selected .mode-icon {
        background: rgba(56, 189, 248, 0.2);
        color: var(--accent);
    }

    .mode-copy {
        flex: 1;
        min-width: 0;
    }

    .mode-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
    }

    .mode-top strong {
        font-size: 0.9rem;
        font-weight: 700;
    }

    .mode-tag {
        font-size: 0.68rem;
        font-weight: 700;
        padding: 0.14rem 0.5rem;
        border-radius: 999px;
        background: var(--surface-2);
        color: var(--muted);
        flex-shrink: 0;
    }

    .mode-card.selected .mode-tag {
        background: rgba(56, 189, 248, 0.22);
        color: var(--accent);
    }

    .mode-copy p {
        margin: 0.15rem 0 0;
        font-size: 0.75rem;
        color: var(--muted);
        line-height: 1.25;
    }

    /* Contextual Mode Rules Container */
    .mode-rules-box {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 0.75rem 0.85rem;
        border-radius: 12px;
        background: rgba(7, 11, 20, 0.45);
        border: 1px solid var(--border);
    }

    /* Segmented Controls */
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

    .segmented.choice-grid {
        grid-template-columns: repeat(7, 1fr);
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

    /* Song Pool Section */
    .pool-section {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding-top: 0.75rem;
        border-top: 1px dashed var(--border);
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
        transition:
            background-color 0.14s ease,
            border-color 0.14s ease,
            color 0.14s ease;
    }

    .filter-pill.selected {
        background: rgba(56, 189, 248, 0.16);
        border-color: rgba(56, 189, 248, 0.48);
        color: var(--accent);
    }
</style>
