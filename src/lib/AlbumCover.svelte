<script>
    import { scale } from "svelte/transition";
    import { Disc3 } from "lucide-svelte";

    let { src = "", fallback = "", size = 184 } = $props();

    let currentSrc = $state("");
    let failed = $state(false);

    $effect(() => {
        currentSrc = src || fallback || "";
        failed = !currentSrc;
    });

    function handleError() {
        if (fallback && currentSrc !== fallback) {
            currentSrc = fallback;
        } else {
            failed = true;
        }
    }
</script>

{#if !failed && currentSrc}
    <img
        src={currentSrc}
        alt="Album cover"
        class="cover"
        style={`width: ${size}px; height: ${size}px;`}
        referrerpolicy="no-referrer"
        in:scale={{ duration: 220, start: 0.92 }}
        onerror={handleError}
    />
{:else}
    <div
        class="cover placeholder"
        style={`width: ${size}px; height: ${size}px;`}
        in:scale={{ duration: 220, start: 0.92 }}
    >
        <Disc3 size={Math.round(size * 0.35)} />
    </div>
{/if}

<style>
    .cover {
        border-radius: 16px;
        object-fit: cover;
        border: 1px solid rgba(255, 255, 255, 0.15);
        box-shadow: 0 16px 36px rgba(0, 0, 0, 0.55);
    }

    .placeholder {
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(
            135deg,
            rgba(56, 189, 248, 0.14),
            rgba(129, 140, 248, 0.14)
        );
        color: var(--accent);
    }
</style>
