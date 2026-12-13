<script>
    import { Calendar } from "lucide-svelte";
    import { MIN_YEAR, MAX_YEAR, DECADE_PRESETS } from "../game/constants.js";
    import { hapticTap } from "../services/haptics.js";

    let { resetKey = "", onSubmit } = $props();

    let selectedYear = $state(2000);
    let lastResetKey = "";

    $effect(() => {
        if (resetKey !== lastResetKey) {
            lastResetKey = resetKey;
            selectedYear = 2000;
        }
    });

    function clampYear(val) {
        const num = Number(val);
        if (!Number.isFinite(num)) return 2000;
        return Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.trunc(num)));
    }

    function stepYear(delta) {
        hapticTap();
        selectedYear = clampYear(selectedYear + delta);
    }

    function setPresetYear(year) {
        hapticTap();
        selectedYear = clampYear(year);
    }

    function handleYearInput(e) {
        const raw = e.target.value;
        if (raw === "") return;
        const parsed = parseInt(raw, 10);
        if (Number.isFinite(parsed)) {
            selectedYear = parsed;
        }
    }

    function handleYearBlur() {
        selectedYear = clampYear(selectedYear);
    }

    function handleSubmit(e) {
        e.preventDefault();
        const cleanYear = clampYear(selectedYear);
        selectedYear = cleanYear;
        onSubmit?.(cleanYear);
    }
</script>

<form class="year-picker-box" onsubmit={handleSubmit}>
    <div class="decade-row">
        {#each DECADE_PRESETS as preset}
            <button
                type="button"
                class="decade-chip"
                class:active={Math.floor(selectedYear / 10) ===
                    Math.floor(preset.year / 10)}
                onclick={() => setPresetYear(preset.year)}
            >
                {preset.label}
            </button>
        {/each}
    </div>

    <div class="year-stepper-row">
        <button
            type="button"
            class="step-btn"
            onclick={() => stepYear(-5)}
            aria-label="Minus 5 years"
        >
            -5
        </button>
        <button
            type="button"
            class="step-btn"
            onclick={() => stepYear(-1)}
            aria-label="Minus 1 year"
        >
            -1
        </button>

        <input
            type="number"
            class="year-input"
            min={MIN_YEAR}
            max={MAX_YEAR}
            inputmode="numeric"
            value={selectedYear}
            oninput={handleYearInput}
            onblur={handleYearBlur}
            aria-label="Release year"
        />

        <button
            type="button"
            class="step-btn"
            onclick={() => stepYear(1)}
            aria-label="Plus 1 year"
        >
            +1
        </button>
        <button
            type="button"
            class="step-btn"
            onclick={() => stepYear(5)}
            aria-label="Plus 5 years"
        >
            +5
        </button>
    </div>

    <button type="submit" class="btn primary">
        <Calendar size={16} />
        <span>Lock In {clampYear(selectedYear)}</span>
    </button>
</form>

<style>
    .year-picker-box {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .decade-row {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 0.32rem;
    }

    .decade-chip {
        min-height: 34px;
        padding: 0.3rem 0.15rem;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: rgba(7, 11, 20, 0.65);
        color: var(--muted);
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        transition:
            background-color 0.14s ease,
            border-color 0.14s ease,
            color 0.14s ease;
    }

    .decade-chip.active {
        background: rgba(251, 146, 60, 0.18);
        border-color: rgba(251, 146, 60, 0.5);
        color: #fb923c;
    }

    .year-stepper-row {
        display: grid;
        grid-template-columns: 44px 44px 1fr 44px 44px;
        gap: 0.4rem;
        align-items: center;
    }

    .step-btn {
        height: 48px;
        border-radius: 12px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        font-size: 0.85rem;
        font-weight: 800;
        cursor: pointer;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
        transition:
            transform 0.1s ease,
            border-color 0.14s ease;
    }

    .step-btn:active {
        transform: scale(0.95);
        border-color: rgba(251, 146, 60, 0.55);
    }

    .year-input {
        width: 100%;
        height: 52px;
        border-radius: 14px;
        border: 1.5px solid rgba(251, 146, 60, 0.45);
        background: rgba(7, 11, 20, 0.85);
        color: var(--text);
        font-size: 1.5rem;
        font-weight: 800;
        font-family: inherit;
        text-align: center;
        letter-spacing: 0.04em;
        outline: none;
        -moz-appearance: textfield;
    }

    .year-input::-webkit-outer-spin-button,
    .year-input::-webkit-inner-spin-button {
        -webkit-appearance: none;
        margin: 0;
    }

    .year-input:focus {
        border-color: #fb923c;
    }
</style>
