const SESSION_KEY = "dropguess_active_session_v1";
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

export function getInviteRoomFromUrl() {
    if (typeof window === "undefined") return "";
    const url = new URL(window.location.href);
    const code = (url.searchParams.get("room") || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 4);

    if (code) {
        url.searchParams.delete("room");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
    return code;
}

export function saveActiveSession({ roomCode, role, myId, playerName = "" }) {
    if (typeof window === "undefined" || !roomCode || !role || !myId) return;
    try {
        localStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                roomCode: roomCode.toUpperCase(),
                role,
                myId,
                playerName,
                savedAt: Date.now(),
            })
        );
    } catch {
        // Ignore storage quota / private mode errors
    }
}

export function loadActiveSession() {
    if (typeof window === "undefined") return null;
    try {
        const raw = localStorage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.roomCode || !parsed?.role || !parsed?.myId) return null;
        if (Date.now() - (parsed.savedAt || 0) > SESSION_TTL_MS) {
            localStorage.removeItem(SESSION_KEY);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function clearActiveSession() {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(SESSION_KEY);
    } catch {
        // Ignore storage errors
    }
}