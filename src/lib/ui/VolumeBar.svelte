<script>
    import { Volume2, VolumeX, Volume1 } from "lucide-svelte";

    let { volume = 0.8, onVolumeChange, onToggleMute } = $props();
</script>

<div class="volume-bar">
    <button
        type="button"
        class="mute-btn"
        class:is-muted={volume === 0}
        onclick={onToggleMute}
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
        oninput={(e) => onVolumeChange?.(parseFloat(e.target.value))}
        aria-label="Volume"
    />
    <span class="vol-pct" class:is-muted={volume === 0}>
        {volume === 0 ? "Muted" : `${Math.round(volume * 100)}%`}
    </span>
</div>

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
</style>
