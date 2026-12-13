// src/lib/haptics.js

function vibrate(pattern) {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
        return;
    }
    try {
        navigator.vibrate(pattern);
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

// Positive double-tap for copying codes/links, joining/creating rooms, and starting
export function hapticConfirm() {
    vibrate([14, 32, 24]);
}

// Celebratory pulse for correct answers
export function hapticSuccess() {
    vibrate([40, 60, 80]);
}

// Alert pulse for wrong guesses, kicking players, skipping, or leaving a room
export function hapticWarning() {
    vibrate([60, 45, 60]);
}

// Error pulse for validation or network failures
export function hapticError() {
    vibrate([80, 50, 80]);
}