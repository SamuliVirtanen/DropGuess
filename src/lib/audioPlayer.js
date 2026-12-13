// src/lib/audioPlayer.js

let audioCtx = null;
let masterGain = null;
let compressor = null;

let currentBuffer = null;
let reversedBuffer = null;
let currentUrl = "";
let startOffset = 0;
let endOffset = 30;
let trackGainMultiplier = 1.0;
let masterVolume = 0.8;

let activeSource = null;
let activeEnvelopeGain = null;
let stopTimer = null;
let activeLoadController = null;

function ensureAudioContext() {
    if (typeof window === "undefined") return null;

    if (!audioCtx) {
        const AudioContextClass =
            window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;

        audioCtx = new AudioContextClass();

        compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-18, audioCtx.currentTime);
        compressor.knee.setValueAtTime(12, audioCtx.currentTime);
        compressor.ratio.setValueAtTime(4, audioCtx.currentTime);
        compressor.attack.setValueAtTime(0.005, audioCtx.currentTime);
        compressor.release.setValueAtTime(0.15, audioCtx.currentTime);

        masterGain = audioCtx.createGain();
        masterGain.gain.setValueAtTime(masterVolume, audioCtx.currentTime);

        compressor.connect(masterGain);
        masterGain.connect(audioCtx.destination);
    }

    if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => { });
    }

    return audioCtx;
}

function analyzeBuffer(buffer) {
    const sampleRate = buffer.sampleRate;
    const channel = buffer.getChannelData(0);
    const totalSamples = channel.length;
    const windowSize = Math.max(1, Math.floor(sampleRate * 0.05)); // 50ms windows

    let firstAudibleSample = 0;
    const maxStartSample = Math.min(totalSamples, Math.floor(sampleRate * 4));

    for (let i = 0; i < maxStartSample; i += windowSize) {
        let sumSq = 0;
        const end = Math.min(i + windowSize, totalSamples);
        for (let j = i; j < end; j++) {
            const s = channel[j];
            sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / (end - i));
        if (rms > 0.012) {
            firstAudibleSample = i;
            break;
        }
    }

    let lastAudibleSample = totalSamples;
    const minEndSample = Math.min(
        totalSamples,
        firstAudibleSample + Math.floor(sampleRate * 2),
    );

    for (let i = totalSamples - windowSize; i > minEndSample; i -= windowSize) {
        let sumSq = 0;
        const end = Math.min(i + windowSize, totalSamples);
        for (let j = i; j < end; j++) {
            const s = channel[j];
            sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / (end - i));
        if (rms > 0.008) {
            lastAudibleSample = end;
            break;
        }
    }

    // Measure overall RMS loudness across the audible slice for volume leveling
    let totalSumSq = 0;
    const sliceLen = Math.max(1, lastAudibleSample - firstAudibleSample);
    const step = Math.max(1, Math.floor(sliceLen / 40000));
    let count = 0;

    for (let i = firstAudibleSample; i < lastAudibleSample; i += step) {
        const s = channel[i];
        totalSumSq += s * s;
        count++;
    }

    const trackRms = Math.sqrt(totalSumSq / Math.max(1, count));
    const targetRms = 0.16;
    const rawMultiplier = trackRms > 0.005 ? targetRms / trackRms : 1.0;

    return {
        startSec: firstAudibleSample / sampleRate,
        endSec: lastAudibleSample / sampleRate,
        gainMultiplier: Math.min(1.65, Math.max(0.55, rawMultiplier)),
    };
}

function getReversedBuffer(ctx) {
    if (!currentBuffer) return null;
    if (reversedBuffer) return reversedBuffer;

    const sampleRate = currentBuffer.sampleRate;
    const numChannels = currentBuffer.numberOfChannels;
    const startSample = Math.floor(startOffset * sampleRate);
    const endSample = Math.min(
        currentBuffer.length,
        Math.floor(endOffset * sampleRate),
    );
    const sliceLength = Math.max(1, endSample - startSample);

    const rev = ctx.createBuffer(numChannels, sliceLength, sampleRate);

    for (let ch = 0; ch < numChannels; ch++) {
        const src = currentBuffer.getChannelData(ch);
        const dst = rev.getChannelData(ch);
        for (let i = 0; i < sliceLength; i++) {
            dst[i] = src[endSample - 1 - i];
        }
    }

    reversedBuffer = rev;
    return reversedBuffer;
}

export function setVolume(value) {
    const clamped = Math.min(1, Math.max(0, Number(value) || 0));
    masterVolume = clamped;

    if (audioCtx && masterGain) {
        masterGain.gain.setTargetAtTime(clamped, audioCtx.currentTime, 0.02);
    }
}

export function stopAudio() {
    clearTimeout(stopTimer);
    stopTimer = null;

    if (activeSource) {
        try {
            activeSource.onended = null;
            activeSource.stop();
            activeSource.disconnect();
        } catch {
            // Already stopped
        }
        activeSource = null;
    }

    if (activeEnvelopeGain) {
        try {
            activeEnvelopeGain.disconnect();
        } catch {
            // Already disconnected
        }
        activeEnvelopeGain = null;
    }
}

export async function loadTrack(previewUrl) {
    if (!previewUrl) {
        throw new Error("Missing preview URL.");
    }

    const ctx = ensureAudioContext();
    if (!ctx) {
        throw new Error("Web Audio is not supported in this browser.");
    }

    if (currentBuffer && currentUrl === previewUrl) {
        return true;
    }

    activeLoadController?.abort();
    const controller = new AbortController();
    activeLoadController = controller;

    stopAudio();
    currentBuffer = null;
    reversedBuffer = null;
    currentUrl = "";

    const response = await fetch(previewUrl, { signal: controller.signal });
    if (!response.ok) {
        throw new Error(`Audio fetch failed (${response.status})`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);

    if (activeLoadController !== controller) {
        return false;
    }

    const analysis = analyzeBuffer(decoded);
    currentBuffer = decoded;
    reversedBuffer = null;
    currentUrl = previewUrl;
    startOffset = analysis.startSec;
    endOffset = analysis.endSec;
    trackGainMultiplier = analysis.gainMultiplier;

    return true;
}

/**
 * Plays a snippet of the loaded track.
 * @param {number} seconds - Clip duration in seconds
 * @param {boolean} isLoop - Whether to loop continuously
 * @param {{ reverse?: boolean, lowpassFreq?: number | null }} options
 */
export function playSnippet(seconds, isLoop = false, options = {}) {
    const ctx = ensureAudioContext();
    if (!ctx || !currentBuffer) return;

    stopAudio();

    const useReverse = Boolean(options?.reverse);
    const lowpassFreq =
        typeof options?.lowpassFreq === "number" && options.lowpassFreq > 0
            ? options.lowpassFreq
            : null;

    const buffer = useReverse ? getReversedBuffer(ctx) : currentBuffer;
    if (!buffer) return;

    const offset = useReverse ? 0 : startOffset;
    const availableDuration = Math.max(0.25, buffer.duration - offset);
    const playDuration = isLoop
        ? availableDuration
        : Math.min(seconds, availableDuration);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = Boolean(isLoop);

    if (isLoop) {
        source.loopStart = offset;
        source.loopEnd = useReverse
            ? buffer.duration
            : Math.max(offset + 1, endOffset);
    }

    const envelopeGain = ctx.createGain();
    const now = ctx.currentTime;
    const targetGain = trackGainMultiplier;

    envelopeGain.gain.setValueAtTime(0.0001, now);
    envelopeGain.gain.linearRampToValueAtTime(targetGain, now + 0.025);

    if (!isLoop) {
        const fadeOutDuration = Math.min(0.14, playDuration * 0.25);
        const fadeOutStart = Math.max(now + 0.03, now + playDuration - fadeOutDuration);
        envelopeGain.gain.setValueAtTime(targetGain, fadeOutStart);
        envelopeGain.gain.linearRampToValueAtTime(0.0001, now + playDuration);
    }

    if (lowpassFreq) {
        const filterNode = ctx.createBiquadFilter();
        filterNode.type = "lowpass";
        filterNode.frequency.setValueAtTime(lowpassFreq, now);
        filterNode.Q.setValueAtTime(1.15, now);

        source.connect(filterNode);
        filterNode.connect(envelopeGain);
    } else {
        source.connect(envelopeGain);
    }

    envelopeGain.connect(compressor);

    activeSource = source;
    activeEnvelopeGain = envelopeGain;

    source.onended = () => {
        if (activeSource === source) {
            activeSource = null;
            activeEnvelopeGain = null;
        }
    };

    source.start(now, offset);

    if (!isLoop) {
        source.stop(now + playDuration + 0.03);
        stopTimer = setTimeout(() => {
            if (activeSource === source) {
                stopAudio();
            }
        }, (playDuration + 0.06) * 1000);
    }
}

export function continueToLoop() {
    playSnippet(30, true, { reverse: false, lowpassFreq: null });
}