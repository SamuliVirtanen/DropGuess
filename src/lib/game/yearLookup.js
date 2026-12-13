export function parseYearFromValue(val) {
    if (typeof val === "number" && val >= 1900 && val <= 2100) {
        return Math.trunc(val);
    }
    if (typeof val === "string" && val.length >= 4) {
        const parsed = new Date(val).getUTCFullYear();
        if (Number.isFinite(parsed) && parsed >= 1900 && parsed <= 2100) {
            return parsed;
        }
        const match = val.match(/\b(19\d{2}|20\d{2})\b/);
        if (match) return Number(match[1]);
    }
    return null;
}

export async function resolveTrackReleaseYear(track) {
    if (!track) return null;
    const direct =
        parseYearFromValue(track.releaseYear) ??
        parseYearFromValue(track.releaseDate);
    if (direct) return direct;

    if (track.trackId) {
        try {
            const res = await fetch(
                `https://itunes.apple.com/lookup?id=${encodeURIComponent(track.trackId)}`,
            );
            if (res.ok) {
                const data = await res.json();
                const item = data?.results?.[0];
                const year = parseYearFromValue(item?.releaseDate);
                if (year) return year;
            }
        } catch {
            // Fall through to search lookup
        }
    }

    try {
        const term = encodeURIComponent(
            `${track.artist ?? ""} ${track.title ?? ""}`.trim(),
        );
        const res = await fetch(
            `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=5`,
        );
        if (res.ok) {
            const data = await res.json();
            for (const item of data?.results ?? []) {
                const year = parseYearFromValue(item?.releaseDate);
                if (year) return year;
            }
        }
    } catch {
        // Ignore lookup failures
    }

    return null;
}
