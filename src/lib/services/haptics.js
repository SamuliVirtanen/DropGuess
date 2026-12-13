// src/lib/haptics.js

function vibrate(durationMs) {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
        return;
    }
    try {
        navigator.vibrate(durationMs);
    } catch {
        // Ignore on unsupported devices or blocked contexts
    }
}

// Light, crisp tick for UI chips, filters, mode cards, and modal cancels
export function hapticTap() {
    vibrate(10);
}

// Deliberate pulse for gameplay actions (locking guess, replay, next clip, reveal)
export function hapticSelect() {
    vibrate(18);
}

// Solid single pulse for copying codes/links, joining/creating rooms, and starting
export function hapticConfirm() {
    vibrate(26);
}

// Clear pulse for correct answers
export function hapticSuccess() {
    vibrate(45);
}

// Firmer pulse for wrong guesses, kicking players, skipping, or leaving a room
export function hapticWarning() {
    vibrate(60);
}

// Firm pulse for validation or network failures
export function hapticError() {
    vibrate(75);
}