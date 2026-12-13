// src/lib/itunes.js
import { FALLBACK_CATALOG, loadSongCatalog } from "../game/songCatalog.js";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const SEARCH_CACHE_KEY = "dg_itunes_search_v1";
const STUDIO_CACHE_KEY = "dg_itunes_studio_v1";
const SONG_META_CACHE_KEY = "dg_song_meta_v1";
const COOLDOWN_KEY = "dg_itunes_cooldown_until";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 160;
const DEFAULT_COOLDOWN_MS = 60 * 1000; // 60 seconds on HTTP 403/429
const FETCH_TIMEOUT_MS = 8000;

const memorySearchCache = new Map();
const memoryStudioCache = new Map();
const inflightSearches = new Map();
const inflightStudio = new Map();

let rateLimitedUntil = loadCooldownTimestamp();

function loadCooldownTimestamp() {
    if (typeof localStorage === "undefined") return 0;
    try {
        const val = Number(localStorage.getItem(COOLDOWN_KEY) || 0);
        return Number.isFinite(val) ? val : 0;
    } catch {
        return 0;
    }
}

function setRateLimitCooldown(retryAfterHeader = null) {
    let cooldownMs = DEFAULT_COOLDOWN_MS;

    if (retryAfterHeader) {
        const numeric = Number(retryAfterHeader);
        if (Number.isFinite(numeric) && numeric > 0) {
            // Handle either delta-seconds or epoch milliseconds
            const deltaMs = numeric > 1e11 ? numeric - Date.now() : numeric * 1000;
            if (deltaMs > 0) {
                cooldownMs = Math.min(120 * 1000, Math.max(20 * 1000, deltaMs));
            }
        }
    }

    rateLimitedUntil = Date.now() + cooldownMs;
    try {
        localStorage.setItem(COOLDOWN_KEY, String(rateLimitedUntil));
    } catch {
        // Ignore storage errors
    }
}

export function isItunesRateLimited() {
    if (rateLimitedUntil <= Date.now()) {
        rateLimitedUntil = 0;
        return false;
    }
    return true;
}

export function getItunesCooldownSeconds() {
    if (!isItunesRateLimited()) return 0;
    return Math.max(1, Math.ceil((rateLimitedUntil - Date.now()) / 1000));
}

function normalizeQuery(str = "") {
    return String(str)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeKey(str = "") {
    return String(str)
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/[^a-z0-9äöå]/g, "");
}

function parseReleaseYear(releaseDate) {
    if (typeof releaseDate === "number" && releaseDate >= 1900 && releaseDate <= 2100) {
        return Math.trunc(releaseDate);
    }
    if (typeof releaseDate !== "string" || releaseDate.length < 4) {
        return null;
    }
    const parsed = new Date(releaseDate).getUTCFullYear();
    if (Number.isFinite(parsed) && parsed >= 1900 && parsed <= 2100) {
        return parsed;
    }
    const match = releaseDate.match(/\b(19\d{2}|20\d{2})\b/);
    return match ? Number(match[1]) : null;
}

function upgradeArtworkUrl(url, size = 600) {
    if (!url || typeof url !== "string") return null;
    return url
        .replace(/^http:\/\//i, "https://")
        .replace(/\/\d+x\d+bb\./i, `/${size}x${size}bb.`);
}

function mapItunesTrack(item) {
    if (!item?.trackName || !item?.artistName) return null;
    const rawArt = item.artworkUrl100 || item.artworkUrl60 || null;
    const releaseDate = item.releaseDate ?? null;

    return {
        trackId: item.trackId ?? `${item.artistName}_${item.trackName}`,
        title: String(item.trackName).trim(),
        artist: String(item.artistName).trim(),
        previewUrl: item.previewUrl ?? null,
        albumArt: upgradeArtworkUrl(rawArt, 600),
        albumArtFallback: rawArt ? rawArt.replace(/^http:\/\//i, "https://") : null,
        releaseDate,
        releaseYear: parseReleaseYear(releaseDate),
    };
}

function readPersistentCache(storageKey, memoryMap) {
    if (memoryMap.size > 0 || typeof localStorage === "undefined") return;
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        const now = Date.now();
        for (const [k, entry] of Object.entries(parsed)) {
            if (entry && now - entry.ts < CACHE_TTL_MS) {
                memoryMap.set(k, entry);
            }
        }
    } catch {
        // Ignore corrupted cache
    }
}

function writePersistentCache(storageKey, memoryMap) {
    if (typeof localStorage === "undefined") return;
    try {
        while (memoryMap.size > MAX_CACHE_ENTRIES) {
            const oldestKey = memoryMap.keys().next().value;
            memoryMap.delete(oldestKey);
        }
        const obj = Object.fromEntries(memoryMap.entries());
        localStorage.setItem(storageKey, JSON.stringify(obj));
    } catch {
        // Ignore quota errors
    }
}

function getCachedEntry(storageKey, memoryMap, key) {
    readPersistentCache(storageKey, memoryMap);
    const entry = memoryMap.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts >= CACHE_TTL_MS) {
        memoryMap.delete(key);
        return null;
    }
    return entry.data;
}

function setCachedEntry(storageKey, memoryMap, key, data) {
    readPersistentCache(storageKey, memoryMap);
    memoryMap.delete(key);
    memoryMap.set(key, { ts: Date.now(), data });
    writePersistentCache(storageKey, memoryMap);
}

function loadMetaCache() {
    if (typeof localStorage === "undefined") return {};
    try {
        return JSON.parse(localStorage.getItem(SONG_META_CACHE_KEY) || "{}");
    } catch {
        return {};
    }
}

function parseCatalogEntry(item, metaCache) {
    if (item?.title && item?.artist) {
        return {
            title: String(item.title).trim(),
            artist: String(item.artist).trim(),
        };
    }

    const raw = String(item?.query || "").trim();
    const cached = metaCache[normalizeKey(raw)];
    if (cached?.title && cached?.artist) {
        return { title: cached.title, artist: cached.artist };
    }

    const parts = raw.split(/\s[-–—]\s/);
    if (parts.length > 1) {
        return {
            artist: parts[0].trim(),
            title: parts.slice(1).join(" - ").trim(),
        };
    }

    return { title: raw, artist: "" };
}

async function searchLocalCatalog(query, limit = 10) {
    const tokens = normalizeQuery(query).split(" ").filter(Boolean);
    let catalog = FALLBACK_CATALOG;
    try {
        catalog = await loadSongCatalog();
    } catch {
        // Use FALLBACK_CATALOG
    }

    const metaCache = loadMetaCache();
    const matches = [];
    const seen = new Set();

    for (let i = 0; i < catalog.length; i++) {
        const entry = catalog[i];
        const parsed = parseCatalogEntry(entry, metaCache);
        const haystack = normalizeQuery(
            `${entry?.query ?? ""} ${parsed.title} ${parsed.artist}`,
        );

        if (!haystack) continue;
        const isMatch =
            tokens.length === 0 || tokens.every((tok) => haystack.includes(tok));
        if (!isMatch) continue;

        const dedupeKey = normalizeKey(`${parsed.title}_${parsed.artist}`);
        if (!dedupeKey || seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        matches.push({
            trackId: `cat_${i}_${dedupeKey.slice(0, 16)}`,
            title: parsed.title,
            artist: parsed.artist,
            previewUrl: null,
            albumArt: null,
            albumArtFallback: null,
            releaseDate: null,
            releaseYear: null,
        });

        if (matches.length >= limit) break;
    }

    matches.fromCatalogFallback = true;
    return matches;
}

async function fetchItunesJson(params, externalSignal = null) {
    const url = `${ITUNES_SEARCH_URL}?${new URLSearchParams(params).toString()}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
        if (externalSignal.aborted) {
            clearTimeout(timeoutId);
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            throw abortErr;
        }
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
        const res = await fetch(url, { signal: controller.signal });

        if (res.status === 403 || res.status === 429) {
            setRateLimitCooldown(res.headers.get("Retry-After"));
            const rateErr = new Error(`iTunes rate limit (${res.status})`);
            rateErr.isRateLimit = true;
            throw rateErr;
        }

        if (!res.ok) {
            throw new Error(`iTunes HTTP ${res.status}`);
        }

        return await res.json();
    } catch (err) {
        if (externalSignal?.aborted) {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            throw abortErr;
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
        externalSignal?.removeEventListener("abort", onExternalAbort);
    }
}

/**
 * Searches songs for player guess autocomplete & Music Bluff decoy selection.
 * Uses local caching, deduplication, and automatic fallback to the local catalog
 * when rate-limited (HTTP 403/429) or offline.
 */
export async function searchSongs(query, limit = 10, signal = null) {
    const cleanQuery = String(query || "").trim();
    if (cleanQuery.length < 2) return [];

    const norm = normalizeQuery(cleanQuery);
    const cacheKey = `${limit}:${norm}`;

    const cached = getCachedEntry(SEARCH_CACHE_KEY, memorySearchCache, cacheKey);
    if (cached) {
        return cached;
    }

    if (isItunesRateLimited()) {
        return searchLocalCatalog(cleanQuery, limit);
    }

    // Deduplicate concurrent identical searches unless caller passes a custom AbortSignal
    if (!signal && inflightSearches.has(cacheKey)) {
        return inflightSearches.get(cacheKey);
    }

    const requestPromise = (async () => {
        try {
            const data = await fetchItunesJson(
                {
                    term: cleanQuery,
                    media: "music",
                    entity: "song",
                    limit: String(Math.min(25, Math.max(limit * 2, 12))),
                },
                signal,
            );

            const results = [];
            const seen = new Set();

            for (const item of data?.results ?? []) {
                const mapped = mapItunesTrack(item);
                if (!mapped) continue;

                const dedupeKey = normalizeKey(`${mapped.title}_${mapped.artist}`);
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);

                results.push(mapped);
                if (results.length >= limit) break;
            }

            if (results.length > 0) {
                setCachedEntry(SEARCH_CACHE_KEY, memorySearchCache, cacheKey, results);
                return results;
            }

            // If iTunes returned 0 matches, check local catalog before reporting empty
            const localMatches = await searchLocalCatalog(cleanQuery, limit);
            if (localMatches.length > 0) {
                return localMatches;
            }

            return [];
        } catch (err) {
            if (err?.name === "AbortError") {
                throw err;
            }
            return searchLocalCatalog(cleanQuery, limit);
        } finally {
            inflightSearches.delete(cacheKey);
        }
    })();

    if (!signal) {
        inflightSearches.set(cacheKey, requestPromise);
    }

    return requestPromise;
}

const NON_STUDIO_PATTERN =
    /\b(live|karaoke|tribute|instrumental|cover|acapella|a cappella|nightcore|sped up|slowed)\b/i;

/**
 * Fetches a playable 30-second studio track with `releaseYear` included
 * so Release Year Guess does not need an extra `/lookup` API request.
 */
export async function searchStudioSong(query, signal = null) {
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) return null;

    const cacheKey = normalizeQuery(cleanQuery);
    const cached = getCachedEntry(STUDIO_CACHE_KEY, memoryStudioCache, cacheKey);
    if (cached?.previewUrl) {
        return cached;
    }

    if (isItunesRateLimited()) {
        const waitSec = getItunesCooldownSeconds();
        throw new Error(
            `Music search is cooling down (${waitSec}s). Tap Try Again shortly.`,
        );
    }

    if (!signal && inflightStudio.has(cacheKey)) {
        return inflightStudio.get(cacheKey);
    }

    const requestPromise = (async () => {
        try {
            const data = await fetchItunesJson(
                {
                    term: cleanQuery,
                    media: "music",
                    entity: "song",
                    limit: "10",
                },
                signal,
            );

            const playable = (data?.results ?? [])
                .map(mapItunesTrack)
                .filter((t) => Boolean(t?.previewUrl));

            if (playable.length === 0) {
                return null;
            }

            const studioMatch =
                playable.find((t) => !NON_STUDIO_PATTERN.test(t.title)) ??
                playable[0];

            setCachedEntry(
                STUDIO_CACHE_KEY,
                memoryStudioCache,
                cacheKey,
                studioMatch,
            );
            return studioMatch;
        } catch (err) {
            if (err?.isRateLimit) {
                const waitSec = getItunesCooldownSeconds();
                throw new Error(
                    `Music search is cooling down (${waitSec}s). Tap Try Again shortly.`,
                );
            }
            throw err;
        } finally {
            inflightStudio.delete(cacheKey);
        }
    })();

    if (!signal) {
        inflightStudio.set(cacheKey, requestPromise);
    }

    return requestPromise;
}