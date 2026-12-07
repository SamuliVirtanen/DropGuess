// src/lib/itunes.js
const BANNED_WORDS = /\b(live|acoustic|remix|karaoke|tribute|instrumental|sped up|slowed|demo|medley|unplugged|concert|tour|session|cover|8-bit|lullaby|re-recorded)\b/i;

function normalizeText(str) {
    return (str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function matchesTitleOrArtist(item, rawQuery) {
    const queryWords = normalizeText(rawQuery).split(' ').filter(Boolean);
    if (queryWords.length === 0) return false;

    const targetWords = normalizeText(`${item.trackName} ${item.artistName}`)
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

export async function searchSongs(query, limit = 10, signal) {
    const clean = (query || '').trim();
    if (clean.length < 4) return [];

    const fetchLimit = Math.max(limit * 3, 30);
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=music&entity=song&limit=${fetchLimit}&country=FI`;
    const res = await fetch(url, { signal });

    if (!res.ok) throw new Error('iTunes search failed');
    const data = await res.json();

    const seen = new Set();
    const results = [];

    for (const item of data.results || []) {
        if (!item.previewUrl || !item.trackId || !item.trackName || !item.artistName) continue;
        if (!matchesTitleOrArtist(item, clean)) continue;

        const dedupeKey = `${normalizeText(item.trackName)}::${normalizeText(item.artistName)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        results.push(normalizeTrack(item));

        if (results.length >= limit) break;
    }

    return results;
}

export async function searchStudioSong(query) {
    const clean = query.trim();
    if (clean.length < 2) return null;

    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=10&country=FI`;
    const res = await fetch(url);

    if (!res.ok) throw new Error('iTunes search failed');
    const data = await res.json();

    const playable = (data.results || []).filter((item) => item.previewUrl);
    if (!playable.length) return null;

    const studio = playable.find(
        (item) =>
            !BANNED_WORDS.test(item.trackName || '') &&
            !BANNED_WORDS.test(item.collectionName || '')
    );

    return studio ? normalizeTrack(studio) : null;
}