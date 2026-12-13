import { FALLBACK_CATALOG } from "./songCatalog.js";
import { norm } from "./matching.js";

const SONG_META_CACHE_KEY = "dg_song_meta_v1";

export function loadSongMetaCache() {
    if (typeof localStorage === "undefined") return {};
    try {
        return JSON.parse(localStorage.getItem(SONG_META_CACHE_KEY) || "{}");
    } catch {
        return {};
    }
}

export function saveSongMetaCache(cache) {
    if (typeof localStorage === "undefined") return;
    try {
        const keys = Object.keys(cache);
        if (keys.length > 600) {
            for (const k of keys.slice(0, keys.length - 600)) {
                delete cache[k];
            }
        }
        localStorage.setItem(SONG_META_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Ignore storage errors
    }
}

export function cacheTrackMeta(rawQuery, title, artist) {
    if (!rawQuery || !title || !artist) return;
    const key = norm(rawQuery);
    if (!key) return;
    const cache = loadSongMetaCache();
    cache[key] = { title, artist };
    saveSongMetaCache(cache);
}

export function parseCatalogSong(item, metaCache = null) {
    if (item?.title && item?.artist) {
        return {
            title: String(item.title).trim(),
            artist: String(item.artist).trim(),
            rawQuery: String(item.query || `${item.artist} - ${item.title}`).trim(),
        };
    }

    const raw = String(item?.query || "").trim();
    if (metaCache) {
        const cached = metaCache[norm(raw)];
        if (cached?.title && cached?.artist) {
            return {
                title: cached.title,
                artist: cached.artist,
                rawQuery: raw,
            };
        }
    }

    const parts = raw.split(/\s[-–—]\s/);
    if (parts.length > 1) {
        return {
            artist: parts[0].trim(),
            title: parts.slice(1).join(" - ").trim(),
            rawQuery: raw,
        };
    }

    return { title: raw, artist: "", rawQuery: raw };
}

export function shuffleArray(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

export function buildMultipleChoiceOptions(
    track,
    pickedEntry,
    filteredPool,
    fullCatalog,
    count,
) {
    const correctTitleNorm = norm(track.title);
    const correctFullNorm = norm(`${track.artist} ${track.title}`);
    const seenKeys = new Set([correctTitleNorm, correctFullNorm]);
    const metaCache = loadSongMetaCache();

    const targetRegion = pickedEntry?.region ?? null;
    const targetGenre = pickedEntry?.genre ?? null;

    const exactMatchPool = filteredPool.filter(
        (s) =>
            (!targetRegion || s.region === targetRegion) &&
            (!targetGenre || s.genre === targetGenre),
    );

    const partialMatchPool = filteredPool.filter(
        (s) =>
            (targetRegion && s.region === targetRegion) ||
            (targetGenre && s.genre === targetGenre),
    );

    const sources = [
        shuffleArray(exactMatchPool),
        shuffleArray(partialMatchPool),
        shuffleArray(filteredPool),
        shuffleArray(fullCatalog),
        shuffleArray(FALLBACK_CATALOG),
    ];

    const decoys = [];

    for (const source of sources) {
        for (const entry of source) {
            if (decoys.length >= count - 1) break;

            const parsed = parseCatalogSong(entry, metaCache);
            const titleKey = norm(parsed.title);
            const fullKey = norm(`${parsed.artist} ${parsed.title}`);

            if (
                !parsed.title ||
                !titleKey ||
                seenKeys.has(titleKey) ||
                (fullKey && seenKeys.has(fullKey))
            ) {
                continue;
            }

            seenKeys.add(titleKey);
            if (fullKey) seenKeys.add(fullKey);

            decoys.push({
                id: `opt_${decoys.length + 1}`,
                trackId: null,
                title: parsed.title,
                artist: parsed.artist,
                rawQuery:
                    parsed.rawQuery ||
                    (parsed.artist
                        ? `${parsed.artist} - ${parsed.title}`
                        : parsed.title),
            });
        }
        if (decoys.length >= count - 1) break;
    }

    const allHaveArtist =
        Boolean(track.artist?.trim()) &&
        decoys.every((d) => Boolean(d.artist?.trim()));

    if (allHaveArtist) {
        return shuffleArray([
            {
                id: "correct",
                trackId: track.trackId,
                title: track.title,
                artist: track.artist,
            },
            ...decoys.map(({ id, trackId, title, artist }) => ({
                id,
                trackId,
                title,
                artist,
            })),
        ]);
    }

    return shuffleArray([
        {
            id: "correct",
            trackId: track.trackId,
            title: track.artist
                ? `${track.artist} - ${track.title}`
                : track.title,
            artist: "",
        },
        ...decoys.map((d) => ({
            id: d.id,
            trackId: null,
            title: d.rawQuery || d.title,
            artist: "",
        })),
    ]);
}
