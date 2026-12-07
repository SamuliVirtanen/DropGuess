// src/lib/itunes.js
const BANNED_WORDS = /\b(live|acoustic|remix|karaoke|tribute|instrumental|sped up|slowed|demo|medley|unplugged|concert|tour|session|cover|8-bit|lullaby|re-recorded)\b/i;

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

export async function searchSongs(query, limit = 6) {
    const clean = query.trim();
    if (clean.length < 2) return [];

    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=${limit}&country=FI`;
    const res = await fetch(url);

    if (!res.ok) throw new Error('iTunes search failed');
    const data = await res.json();

    return data.results
        .filter((item) => item.previewUrl)
        .map(normalizeTrack);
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