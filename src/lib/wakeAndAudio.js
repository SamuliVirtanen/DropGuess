let wakeLockSentinel = null;
let wakeLockWanted = false;
let visibilityBound = false;

async function acquireWakeLock() {
    if (
        !wakeLockWanted ||
        typeof navigator === "undefined" ||
        !("wakeLock" in navigator) ||
        document.visibilityState !== "visible"
    ) {
        return;
    }
    try {
        wakeLockSentinel = await navigator.wakeLock.request("screen");
        wakeLockSentinel.addEventListener("release", () => {
            wakeLockSentinel = null;
        });
    } catch {
        // Browsers may reject wake lock on low battery or before user gesture
    }
}

export function enableWakeLock() {
    wakeLockWanted = true;
    if (typeof document !== "undefined" && !visibilityBound) {
        visibilityBound = true;
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && wakeLockWanted) {
                acquireWakeLock();
            }
        });
    }
    acquireWakeLock();
}

export async function disableWakeLock() {
    wakeLockWanted = false;
    if (wakeLockSentinel) {
        try {
            await wakeLockSentinel.release();
        } catch {
            // Ignore release errors
        }
        wakeLockSentinel = null;
    }
}

// Web Audio API dynamics compressor to normalize volume across quiet & loud previews
let sharedAudioCtx = null;
const wiredElements = new WeakSet();

export function attachAudioLeveler(audioEl) {
    if (!audioEl || typeof window === "undefined") return;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
    }

    if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume().catch(() => { });
    }

    if (wiredElements.has(audioEl)) return;

    try {
        // Required so cross-origin iTunes preview streams pass through Web Audio unmuted
        audioEl.crossOrigin = "anonymous";

        const source = sharedAudioCtx.createMediaElementSource(audioEl);
        const compressor = sharedAudioCtx.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value = 18;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;

        const makeupGain = sharedAudioCtx.createGain();
        makeupGain.gain.value = 1.35;

        source.connect(compressor);
        compressor.connect(makeupGain);
        makeupGain.connect(sharedAudioCtx.destination);

        wiredElements.add(audioEl);
    } catch {
        // Fallback cleanly to native <audio> output if CORS or Web Audio is blocked
    }
}