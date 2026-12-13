// src/lib/songCatalog.js

export const ROUND_OPTIONS = [5, 10, 15, 20];

export const REGION_OPTIONS = [
    { id: 'finnish', label: 'Finnish' },
    { id: 'international', label: 'International' }
];

export const GENRE_OPTIONS = [
    { id: 'pop', label: 'Pop' },
    { id: 'rock', label: 'Rock' },
    { id: 'hiphop', label: 'Hip-Hop' },
    { id: 'electronic', label: 'Electronic' },
    { id: 'metal', label: 'Metal' }
];

export const FALLBACK_CATALOG = [
    { query: 'Eppu Normaali Tahroja paperilla', region: 'finnish', genre: 'rock' },
    { query: 'Darude Sandstorm', region: 'finnish', genre: 'electronic' },
    { query: 'PMMP Rusketusraidat', region: 'finnish', genre: 'pop' },
    { query: 'Nightwish Nemo', region: 'finnish', genre: 'metal' },
    { query: 'JVG Tarkenee', region: 'finnish', genre: 'hiphop' },
    { query: 'a-ha Take On Me', region: 'international', genre: 'pop' },
    { query: 'Nirvana Smells Like Teen Spirit', region: 'international', genre: 'rock' },
    { query: 'Eminem Lose Yourself', region: 'international', genre: 'hiphop' },
    { query: 'Daft Punk Get Lucky', region: 'international', genre: 'electronic' },
    { query: 'Metallica Enter Sandman', region: 'international', genre: 'metal' }
];

let cachedCatalog = null;

export async function loadSongCatalog() {
    if (cachedCatalog) return cachedCatalog;

    try {
        const res = await fetch('./songs.json');
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
                cachedCatalog = data.map((s) => ({
                    query: s.q,
                    region: s.r,
                    genre: s.g
                }));
                return cachedCatalog;
            }
        }
    } catch {
        // Fall back to starter catalog if songs.json isn't available
    }

    cachedCatalog = FALLBACK_CATALOG;
    return cachedCatalog;
}

export function filterSongs(settings, catalog = cachedCatalog || FALLBACK_CATALOG) {
    if (!settings) return catalog;

    const regions = settings.regions ?? ['finnish', 'international'];
    const genres = settings.genres ?? [];

    const matched = catalog.filter(
        (s) => regions.includes(s.region) && genres.includes(s.genre)
    );

    if (matched.length > 0) return matched;
    return catalog.filter((s) => regions.includes(s.region));
}