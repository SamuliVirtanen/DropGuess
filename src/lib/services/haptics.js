const HAPTIC_MS = 4;

function vibrate(pattern) {
    if (
        typeof navigator !== "undefined" &&
        typeof navigator.vibrate === "function"
    ) {
        try {
            navigator.vibrate(pattern);
        } catch {
            // Ignore unsupported environments
        }
    }
}

export function hapticTap() {
    vibrate(HAPTIC_MS);
}

export function hapticSelect() {
    vibrate(HAPTIC_MS);
}

export function hapticConfirm() {
    vibrate(HAPTIC_MS);
}

export function hapticSuccess() {
    vibrate(HAPTIC_MS);
}

export function hapticWarning() {
    vibrate(HAPTIC_MS);
}

export function hapticError() {
    vibrate(HAPTIC_MS);
}
