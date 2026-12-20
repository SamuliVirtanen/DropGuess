<script>
    import { scale } from "svelte/transition";
    import { Disc3 } from "lucide-svelte";

    let { src = "", fallback = "", size = 184 } = $props();

    const RETRY_DELAYS_MS = [800, 2000];

    let currentSrc = $state("");
    let loaded = $state(false);
    let failed = $state(false);
    let candidateIndex = $state(0);
    let retryRound = $state(0);
    let retryTimer;

    let candidates = $derived.by(() => {
        const list = [];
        if (src) list.push(src);
        if (fallback && fallback !== src) list.push(fallback);
        return list;
    });

    function withRetryParam(url, attempt) {
        if (!url || attempt === 0) return url;
        const sep = url.includes("?") ? "&" : "?";
        return `${url}${sep}dg_retry=${attempt}`;
    }

    $effect(() => {
        const list = candidates;
        clearTimeout(retryTimer);
        candidateIndex = 0;
        retryRound = 0;
        loaded = false;
        currentSrc = list[0] ?? "";
        failed = !currentSrc;

        return () => clearTimeout(retryTimer);
    });

    function handleLoad() {
        loaded = true;
        failed = false;
    }

    function handleError() {
        loaded = false;

        // Try the next candidate URL (e.g. 600x600 -> 100x100 fallback)
        if (candidateIndex + 1 < candidates.length) {
            candidateIndex += 1;
            currentSrc = withRetryParam(candidates[candidateIndex], retryRound);
            return;
        }

        // If all candidates failed, retry after a short delay for flaky mobile networks
        if (retryRound < RETRY_DELAYS_MS.length && candidates.length > 0) {
            const delay = RETRY_DELAYS_MS[retryRound];
            const nextRetry = retryRound + 1;
            retryRound = nextRetry;
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
                candidateIndex = 0;
                currentSrc = withRetryParam(candidates[0], nextRetry);
            }, delay);
            return;
        }

        failed = true;
    }
</script>

<div
    class="cover-wrap"
    style={`width: ${size}px; height: ${size}px;`}
    in:scale={{ duration: 220, start: 0.92 }}
>
    {#if !loaded || failed}
        <div class="cover placeholder">
            <Disc3 size={Math.round(size * 0.35)} />
        </div>
    {/if}

    {#if !failed && currentSrc}
        <img
            src={currentSrc}
            alt="Album cover"
            class="cover cover-img"
            class:is-loaded={loaded}
            referrerpolicy="no-referrer"
            decoding="async"
            onload={handleLoad}
            onerror={handleError}
        />
    {/if}
</div>

<style>
    .cover-wrap {
        position: relative;
        flex-shrink: 0;
        border-radius: 16px;
    }

    .cover {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        border-radius: 16px;
        object-fit: cover;
        border: 1px solid rgba(255, 255, 255, 0.15);
        box-shadow: 0 16px 36px rgba(0, 0, 0, 0.55);
    }

    .cover-img {
        opacity: 0;
        transition: opacity 0.2s ease;
    }

    .cover-img.is-loaded {
        opacity: 1;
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
