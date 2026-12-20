<script>
    import { slide, fade } from "svelte/transition";
    import { cubicOut } from "svelte/easing";
    import { Search, Loader2, X } from "lucide-svelte";
    import { searchSongs } from "../services/itunes.js";
    import { hapticTap } from "../services/haptics.js";

    let {
        placeholder = "Song or artist...",
        resetKey = "",
        onSelect,
        onFocusChange,
    } = $props();

    let searchQuery = $state("");
    let suggestions = $state([]);
    let isSearching = $state(false);
    let noResults = $state(false);
    let isFallbackSearch = $state(false);
    let isSearchFocused = $state(false);
    let searchInputEl = $state(null);

    let debounceTimer;
    let blurTimer;
    let activeController = null;
    let lastTrimmedQuery = "";
    let lastResetKey = "";

    let showNoResults = $derived(
        noResults && !isSearching && searchQuery.trim().length >= 4,
    );
    let showDropdown = $derived(suggestions.length > 0 || showNoResults);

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
        if (resetKey !== lastResetKey) {
            lastResetKey = resetKey;
            clearTimeout(blurTimer);
            resetSearchState();
            isSearchFocused = false;
            onFocusChange?.(false);
        }
    });

    $effect(() => {
        return () => {
            clearTimeout(debounceTimer);
            clearTimeout(blurTimer);
            activeController?.abort();
        };
    });

    function handleFocus() {
        clearTimeout(blurTimer);
        isSearchFocused = true;
    }

    function handleBlur() {
        blurTimer = setTimeout(() => {
            isSearchFocused = false;
        }, 180);
    }

    function clearInput() {
        hapticTap();
        clearTimeout(blurTimer);
        resetSearchState();
        searchInputEl?.focus();
    }

    function handleInput(e) {
        searchQuery = e.target.value;
        const trimmed = searchQuery.trim();

        if (trimmed === lastTrimmedQuery) return;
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

    function handleSelect(track) {
        clearTimeout(blurTimer);
        resetSearchState();
        isSearchFocused = false;
        onSelect?.(track);
    }
</script>

<div class="search-wrap">
    <div class="input-box">
        {#if isSearching}
            <Loader2 size={16} class="search-icon spin" />
        {:else}
            <Search size={16} class="search-icon" />
        {/if}
        <input
            type="text"
            {placeholder}
            bind:this={searchInputEl}
            value={searchQuery}
            onfocus={handleFocus}
            onblur={handleBlur}
            oninput={handleInput}
            autocomplete="off"
        />
        {#if searchQuery.length > 0}
            <button
                type="button"
                class="clear-btn"
                onmousedown={(e) => e.preventDefault()}
                onclick={clearInput}
                aria-label="Clear search"
            >
                <X size={15} />
            </button>
        {/if}
    </div>

    {#if showDropdown}
        <div
            class="results-drawer"
            transition:slide={{ duration: 200, easing: cubicOut }}
        >
            {#if isFallbackSearch && suggestions.length > 0}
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
                                onclick={() => handleSelect(track)}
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
            {:else if showNoResults}
                <div class="no-results" in:fade={{ duration: 120 }}>
                    No matching songs found — check spelling or try artist/title
                </div>
            {/if}
        </div>
    {/if}
</div>

<style>
    .search-wrap {
        display: flex;
        flex-direction: column;
    }

    .results-drawer {
        padding-top: 0.55rem;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
    }

    .fallback-note {
        margin: 0;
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
</style>
