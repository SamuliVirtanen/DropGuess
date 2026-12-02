<script>
    let {
        breakpoints = [1, 2, 4, 8, 15, 30],
        snippetIndex = 0,
        playTrigger = 0,
    } = $props();

    let elapsed = $state(0);
    let maxDuration = $derived(breakpoints[breakpoints.length - 1] ?? 30);
    let targetDuration = $derived(breakpoints[snippetIndex] ?? 1);

    // True linear percentages so playback speed is constant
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
        <!-- Unlocked portion for the current round -->
        <div class="unlocked-zone" style={`width: ${unlockedPercent}%`}></div>

        <!-- Constant-speed live playback fill -->
        <div class="live-fill" style={`width: ${fillPercent}%`}></div>

        <!-- Proportional breakpoint ticks -->
        {#each breakpoints as sec, i}
            {#if i < breakpoints.length - 1}
                <span
                    class="tick"
                    class:passed={i <= snippetIndex}
                    style={`left: ${(sec / maxDuration) * 100}%`}
                ></span>
            {/if}
        {/each}
    </div>

    <!-- Non-overlapping breakpoint labels -->
    <div class="meta-row">
        <div class="bp-list">
            {#each breakpoints as sec, i}
                <span
                    class="bp-label"
                    class:active={i === snippetIndex}
                    class:reached={elapsed >= sec || i < snippetIndex}
                >
                    {sec}s
                </span>
            {/each}
        </div>
    </div>
</div>

<style>
    .progress-wrap {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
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

    .meta-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
    }

    .bp-list {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        flex-wrap: wrap;
    }

    .bp-label {
        font-size: 0.74rem;
        font-weight: 700;
        color: #475569;
        transition: color 0.18s ease;
    }

    .bp-label.reached {
        color: var(--muted);
    }

    .bp-label.active {
        color: var(--accent);
    }

    .timer {
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--muted);
        white-space: nowrap;
    }
</style>
