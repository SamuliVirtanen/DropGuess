<script>
    let {
        breakpoints = [1, 2, 4, 8, 15, 30],
        snippetIndex = 0,
        playTrigger = 0,
    } = $props();

    let elapsed = $state(0);
    let maxDuration = $derived(breakpoints[breakpoints.length - 1] ?? 30);
    let targetDuration = $derived(breakpoints[snippetIndex] ?? 1);

    let unlockedPercent = $derived((targetDuration / maxDuration) * 100);
    let fillPercent = $derived(Math.min(100, (elapsed / maxDuration) * 100));

    $effect(() => {
        const trigger = playTrigger;
        const duration = targetDuration;

        if (!trigger) {
            elapsed = 0;
            return;
        }

        const alreadyElapsed = Math.max(0, (Date.now() - trigger) / 1000);
        if (alreadyElapsed >= duration) {
            elapsed = 0;
            return;
        }

        const startPerf = performance.now() - alreadyElapsed * 1000;
        let frameId;

        function tick(now) {
            const sec = (now - startPerf) / 1000;
            if (sec >= duration) {
                elapsed = duration;
                return;
            }
            elapsed = sec;
            frameId = requestAnimationFrame(tick);
        }

        frameId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frameId);
    });
</script>

<div class="progress-wrap">
    <div class="bar-track">
        <div class="unlocked-zone" style={`width: ${unlockedPercent}%`}></div>
        <div class="live-fill" style={`width: ${fillPercent}%`}></div>

        {#each breakpoints as sec, i}
            {#if i < breakpoints.length - 1}
                <span class="tick" style={`left: ${(sec / maxDuration) * 100}%`}
                ></span>
            {/if}
        {/each}
    </div>

    <div class="bp-axis">
        {#each breakpoints as sec, i}
            {@const pct = (sec / maxDuration) * 100}
            <span
                class="bp-label"
                class:first={i === 0}
                class:second={i === 1}
                class:last={i === breakpoints.length - 1}
                class:active={i === snippetIndex}
                class:reached={elapsed >= sec || i < snippetIndex}
                style={`left: ${pct}%`}
            >
                {sec}s
            </span>
        {/each}
    </div>
</div>

<style>
    .progress-wrap {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    .bar-track {
        position: relative;
        height: 12px;
        border-radius: 999px;
        background: rgba(7, 11, 20, 0.75);
        border: 1px solid var(--border);
        overflow: hidden;
    }

    .unlocked-zone {
        position: absolute;
        inset: 0 auto 0 0;
        background: rgba(56, 189, 248, 0.16);
        transition: width 0.25s ease;
    }

    .live-fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: linear-gradient(90deg, #0ea5e9, #38bdf8);
        box-shadow: 0 0 12px var(--accent-glow);
        will-change: width;
    }

    .tick {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 2px;
        background: rgba(7, 11, 20, 0.9);
        transform: translateX(-1px);
        z-index: 2;
    }

    .bp-axis {
        position: relative;
        height: 16px;
        width: 100%;
    }

    .bp-label {
        position: absolute;
        top: 0;
        transform: translateX(-50%);
        font-size: 0.66rem;
        font-weight: 700;
        color: #475569;
        white-space: nowrap;
        transition: color 0.18s ease;
    }

    .bp-label.first {
        transform: translateX(-25%);
    }

    .bp-label.second {
        transform: translateX(-10%);
    }

    .bp-label.last {
        transform: translateX(-100%);
    }

    .bp-label.reached {
        color: var(--muted);
    }

    .bp-label.active {
        color: var(--accent);
    }
</style>
