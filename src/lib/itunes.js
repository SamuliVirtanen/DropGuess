// src/lib/itunes.js
import { loadSongCatalog } from './songCatalog.js';

const BANNED_WORDS = /\b(live|acoustic|remix|karaoke|tribute|instrumental|sped up|slowed|demo|medley|unplugged|concert|tour|session|cover|8-bit|lullaby|re-recorded)\b/i;

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 60;
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000; // 60 seconds

// Map<normalizedQuery, { rawItems: Array, exhaustive: boolean, timestamp: number }>
const searchCache = new Map();
// Map<normalizedQuery, Promise<Array>>
const inFlightSearches = new Map();
// Map<normalizedQuery, { track: Object|null, timestamp: number }>
const studioSongCache = new Map();

let rateLimitedUntil = 0;

function normalizeText(str) {
    return (str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function matchesTitleOrArtist(title, artist, rawQuery) {
    const queryWords = normalizeText(rawQuery).split(' ').filter(Boolean);
    if (queryWords.length === 0) return false;

    const targetWords = normalizeText(`${title} ${artist}`)
        .split(' ')
        .filter(Boolean);

    // Every typed word must match the start of a word in the song title or artist name
    return queryWords.every((qWord) =>
        targetWords.some((tWord) => tWord.startsWith(qWord))
    );
}

function normalizeTrack(item) {
    const rawArt = item.artworkUrl100 || item.artworkUrl60 || '';
    return {
        trackId: String(item.trackId),
        title: item.trackName,
        artist: item.artistName,
        albumArt: rawArt ? rawArt.replace(/\/\d+x\d+/, '/600x600') : '',
        albumArtFallback: rawArt,
        previewUrl: item.previewUrl
    };
}

function filterAndDedupeTracks(rawItems, rawQuery, limit) {
    const seen = new Set();
    const results = [];

    for (const item of rawItems || []) {
        if (!item.previewUrl || !item.trackId || !item.trackName || !item.artistName) continue;
        if (!matchesTitleOrArtist(item.trackName, item.artistName, rawQuery)) continue;

        const dedupeKey = `${normalizeText(item.trackName)}::${normalizeText(item.artistName)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        results.push(normalizeTrack(item));

        if (results.length >= limit) break;
    }

    return results;
}

function saveToCache(normKey, rawItems, exhaustive) {
    if (searchCache.has(normKey)) {
        searchCache.delete(normKey);
    } else if (searchCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = searchCache.keys().next().value;
        searchCache.delete(oldestKey);
    }
    searchCache.set(normKey, {
        rawItems,
        exhaustive,
        timestamp: Date.now()
    });
}

function getFromPrefixCache(normQuery, rawQuery, limit) {
    const now = Date.now();

    // 1. Exact match in cache
    const exact = searchCache.get(normQuery);
    if (exact && now - exact.timestamp < CACHE_TTL_MS) {
        return filterAndDedupeTracks(exact.rawItems, rawQuery, limit);
    }

    // 2. Longest cached prefix (e.g., "cold" -> "coldplay")
    let bestEntry = null;
    let bestLen = 0;

    for (const [key, entry] of searchCache.entries()) {
        if (now - entry.timestamp >= CACHE_TTL_MS) {
            searchCache.delete(key);
            continue;
        }
        if (normQuery.startsWith(key) && key.length > bestLen) {
            bestEntry = entry;
            bestLen = key.length;
        }
    }

    if (!bestEntry) return null;

    const filtered = filterAndDedupeTracks(bestEntry.rawItems, rawQuery, limit);

    // Safe to reuse cached prefix if iTunes had no more results for that prefix,
    // OR if we still have plenty of matches (>= 5) so narrower songs aren't hidden.
    const minSafeMatches = Math.min(limit, 5);
    if (bestEntry.exhaustive || filtered.length >= minSafeMatches) {
        return filtered;
    }

    return null;
}

function parseCatalogEntry(item, index) {
    if (item?.title && item?.artist) {
        return {
            trackId: String(item.trackId || `catalog_${index}`),
            title: String(item.title).trim(),
            artist: String(item.artist).trim(),
            albumArt: '',
            albumArtFallback: '',
            previewUrl: ''
        };
    }

    const rawQuery = String(item?.query || '').trim();
    const parts = rawQuery.split(/\s[-–—]\s/);
    const artist = parts.length > 1 ? parts[0].trim() : '';
    const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : rawQuery;

    return {
        trackId: `catalog_${index}_${normalizeText(rawQuery).replace(/\s+/g, '_')}`,
        title,
        artist,
        albumArt: '',
        albumArtFallback: '',
        previewUrl: ''
    };
}

async function searchCatalogFallback(rawQuery, limit) {
    const catalog = await loadSongCatalog();
    const seen = new Set();
    const results = [];

    for (let i = 0; i < catalog.length; i++) {
        const parsed = parseCatalogEntry(catalog[i], i);
        if (!parsed.title) continue;
        if (!matchesTitleOrArtist(parsed.title, parsed.artist, rawQuery)) continue;

        const dedupeKey = `${normalizeText(parsed.title)}::${normalizeText(parsed.artist)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        results.push(parsed);
        if (results.length >= limit) break;
    }

    results.fromCatalogFallback = true;
    return results;
}

export async function searchSongs(query, limit = 10, signal) {
    const clean = (query || '').trim();
    if (clean.length < 4) return [];

    const normQuery = normalizeText(clean);
    if (normQuery.length < 4) return [];

    // Check in-memory prefix cache first
    const cached = getFromPrefixCache(normQuery, clean, limit);
    if (cached) return cached;

    // If iTunes recently rate-limited this network, use songs.json fallback directly
    if (Date.now() < rateLimitedUntil) {
        return searchCatalogFallback(clean, limit);
    }

    const fetchLimit = Math.max(limit * 3, 30);

    // Deduplicate identical concurrent requests without sharing a single AbortSignal
    let pending = inFlightSearches.get(normQuery);
    if (!pending) {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=music&entity=song&limit=${fetchLimit}&country=FI`;
        pending = (async () => {
            const res = await fetch(url);
            if (res.status === 429 || res.status === 403) {
                const err = new Error('iTunes rate limited');
                err.isRateLimit = true;
                throw err;
            }
            if (!res.ok) {
                throw new Error(`iTunes search failed (${res.status})`);
            }
            const data = await res.json();
            const rawItems = data.results || [];
            const exhaustive = rawItems.length < fetchLimit;
            saveToCache(normQuery, rawItems, exhaustive);
            return rawItems;
        })().finally(() => {
            inFlightSearches.delete(normQuery);
        });
        inFlightSearches.set(normQuery, pending);
    }

    try {
        const rawItems = await new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(new DOMException('Aborted', 'AbortError'));
                return;
            }
            const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
            signal?.addEventListener('abort', onAbort, { once: true });
            pending.then(
                (items) => {
                    signal?.removeEventListener('abort', onAbort);
                    resolve(items);
                },
                (err) => {
                    signal?.removeEventListener('abort', onAbort);
                    reject(err);
                }
            );
        });

        return filterAndDedupeTracks(rawItems, clean, limit);
    } catch (err) {
        if (err?.name === 'AbortError') {
            throw err;
        }
        // Network/CORS block or 429/403 rate limit falls back to songs.json
        if (err?.isRateLimit || typeof navigator === 'undefined' || navigator.onLine !== false) {
            rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        }
        return searchCatalogFallback(clean, limit);
    }
}

export async function searchStudioSong(query) {
    const clean = (query || '').trim();
    if (clean.length < 2) return null;

    const normQuery = normalizeText(clean);
    const cached = studioSongCache.get(normQuery);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return cached.track;
    }

    if (Date.now() < rateLimitedUntil) {
        throw new Error('iTunes rate limited — wait a moment before loading next song');
    }

    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=10&country=FI`;
    const res = await fetch(url);

    if (res.status === 429 || res.status === 403) {
        rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        throw new Error('iTunes rate limited');
    }

    if (!res.ok) throw new Error('iTunes search failed');
    const data = await res.json();

    const playable = (data.results || []).filter((item) => item.previewUrl);
    const studio = playable.find(
        (item) =>
            !BANNED_WORDS.test(item.trackName || '') &&
            !BANNED_WORDS.test(item.collectionName || '')
    );

    const track = studio ? normalizeTrack(studio) : null;
    studioSongCache.set(normQuery, { track, timestamp: Date.now() });
    return track;
}