// src/lib/audioPlayer.js

let audioCtx = null;
let trackGain = null;
let compressor = null;
let masterGain = null;
let currentVolume = 0.8;
let currentBuffer = null;
let silenceOffset = 0;
let activeSources = new Set();
let loopTimer = null;

// Track current playback position for seamless reveal continuation
let lastStartTime = 0;
let lastStartOffset = 0;

function getContext() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();

        trackGain = audioCtx.createGain();
        trackGain.gain.value = 1;

        compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 12;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.2;

        masterGain = audioCtx.createGain();
        masterGain.gain.value = currentVolume;

        trackGain.connect(compressor);
        compressor.connect(masterGain);
        masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    return audioCtx;
}

function findSilenceOffset(audioBuffer, threshold = 0.015) {
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;

    for (let i = 0; i < channelData.length; i++) {
        if (Math.abs(channelData[i]) > threshold) {
            return Math.max(0, i / sampleRate - 0.02);
        }
    }
    return 0;
}

function computeTrackGain(audioBuffer, startOffset = 0) {
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const startSample = Math.min(
        audioBuffer.length - 1,
        Math.max(0, Math.floor(startOffset * sampleRate))
    );

    let sumSquares = 0;
    let count = 0;

    for (let ch = 0; ch < numChannels; ch++) {
        const data = audioBuffer.getChannelData(ch);
        for (let i = startSample; i < data.length; i += 4) {
            const sample = data[i];
            sumSquares += sample * sample;
            count++;
        }
    }

    if (count === 0) return 1;
    const rms = Math.sqrt(sumSquares / count);
    if (rms < 0.005) return 1;

    const TARGET_RMS = 0.16;
    const rawGain = TARGET_RMS / rms;
    return Math.min(2.4, Math.max(0.45, rawGain));
}

export async function loadTrack(previewUrl) {
    stopAudio();
    const ctx = getContext();

    const response = await fetch(previewUrl);
    const arrayBuffer = await response.arrayBuffer();
    currentBuffer = await ctx.decodeAudioData(arrayBuffer);
    silenceOffset = findSilenceOffset(currentBuffer);

    const leveledGain = computeTrackGain(currentBuffer, silenceOffset);
    if (trackGain) {
        trackGain.gain.setValueAtTime(leveledGain, ctx.currentTime);
    }

    return currentBuffer.duration;
}

// Fades completely down to silence, pauses briefly, then rises back up
function startFadeLoop(fadeSeconds = 1.5, pauseSeconds = 0.15, isFirstPass = true, startOffset = silenceOffset) {
    if (!currentBuffer) return;

    const ctx = getContext();
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();

    source.buffer = currentBuffer;
    source.connect(gainNode);
    gainNode.connect(trackGain);

    const now = ctx.currentTime;
    const offset = isFirstPass ? startOffset : silenceOffset;
    const playDuration = Math.max(0.5, currentBuffer.duration - offset);
    const fade = Math.min(fadeSeconds, playDuration / 3);

    if (isFirstPass) {
        gainNode.gain.setValueAtTime(1, now);
    } else {
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(1, now + fade);
    }

    gainNode.gain.setValueAtTime(1, now + playDuration - fade);
    gainNode.gain.linearRampToValueAtTime(0, now + playDuration);

    lastStartTime = now;
    lastStartOffset = offset;

    source.start(now, offset, playDuration);
    activeSources.add(source);

    source.onended = () => {
        activeSources.delete(source);
    };

    loopTimer = setTimeout(() => {
        startFadeLoop(fadeSeconds, pauseSeconds, false, silenceOffset);
    }, (playDuration + pauseSeconds) * 1000);
}

export function playSnippet(durationSeconds, loop = false) {
    if (!currentBuffer) return;
    stopAudio();

    if (loop) {
        startFadeLoop(1.5, 0.15, true, silenceOffset);
        return;
    }

    const ctx = getContext();
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();

    source.buffer = currentBuffer;
    source.connect(gainNode);
    gainNode.connect(trackGain);

    const now = ctx.currentTime;
    const maxAvailable = Math.max(0.1, currentBuffer.duration - silenceOffset);
    const playDuration = Math.min(durationSeconds, maxAvailable);

    gainNode.gain.setValueAtTime(1, now);
    if (playDuration > 0.1) {
        gainNode.gain.setValueAtTime(1, now + playDuration - 0.03);
        gainNode.gain.linearRampToValueAtTime(0, now + playDuration);
    }

    lastStartTime = now;
    lastStartOffset = silenceOffset;

    source.start(now, silenceOffset, playDuration);
    activeSources.add(source);

    source.onended = () => {
        activeSources.delete(source);
    };
}

// Continues from the exact current playback position into the reveal fade-loop
export function continueToLoop() {
    if (!currentBuffer) return;

    const ctx = getContext();
    let resumeOffset = silenceOffset;

    if (activeSources.size > 0) {
        const currentPos = lastStartOffset + (ctx.currentTime - lastStartTime);
        if (currentPos > silenceOffset && currentPos < currentBuffer.duration - 0.5) {
            resumeOffset = currentPos;
        }
    }

    stopAudio();
    startFadeLoop(1.5, 0.15, true, resumeOffset);
}

export function stopAudio() {
    if (loopTimer) {
        clearTimeout(loopTimer);
        loopTimer = null;
    }

    for (const source of activeSources) {
        try {
            source.stop();
            source.disconnect();
        } catch {
            // Ignore if already stopped
        }
    }
    activeSources.clear();
}

export function setVolume(value) {
    currentVolume = Math.max(0, Math.min(1, value));
    if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(currentVolume, audioCtx.currentTime, 0.02);
    }
}