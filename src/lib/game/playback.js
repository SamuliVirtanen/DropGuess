import { playSnippet } from "../services/audioPlayer.js";
import { BREAKPOINTS, LOWPASS_FREQS, LOWPASS_CLIP_S } from "./constants.js";

/**
 * Plays the appropriate audio clip for the active game mode and returns
 * `{ loop, duration }` so the caller can update play indicators/timers.
 */
export function playModeClip({
    gameMode,
    choicePlayStyle = "steps",
    bluffDuration = 15,
    yearDuration = 15,
    stepIdx = 0,
}) {
    if (
        gameMode === "race" ||
        (gameMode === "multipleChoice" && choicePlayStyle === "full30")
    ) {
        playSnippet(30, true);
        return { loop: true, duration: 30 };
    }
    if (gameMode === "reverse") {
        playSnippet(30, true, { reverse: true });
        return { loop: true, duration: 30 };
    }
    if (gameMode === "bluff") {
        playSnippet(bluffDuration);
        return { loop: false, duration: bluffDuration };
    }
    if (gameMode === "yearGuess") {
        playSnippet(yearDuration);
        return { loop: false, duration: yearDuration };
    }
    if (gameMode === "lowpass") {
        playSnippet(LOWPASS_CLIP_S, false, {
            lowpassFreq: LOWPASS_FREQS[stepIdx],
        });
        return { loop: false, duration: LOWPASS_CLIP_S };
    }

    const duration = BREAKPOINTS[stepIdx] ?? 1;
    playSnippet(duration);
    return { loop: false, duration };
}
