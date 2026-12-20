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
    vibrate(6);
}

export function hapticSelect() {
    vibrate(10);
}

export function hapticConfirm() {
    vibrate([10, 30, 14]);
}

export function hapticSuccess() {
    vibrate([10, 35, 16]);
}

export function hapticWarning() {
    vibrate([14, 30, 14]);
}

export function hapticError() {
    vibrate([18, 35, 18]);
}
