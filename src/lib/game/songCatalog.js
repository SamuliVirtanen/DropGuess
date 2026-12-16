// src/lib/game/songCatalog.js

export const ROUND_OPTIONS = [5, 10, 15, 20];

export const REGION_OPTIONS = [
    { id: "finnish", label: "Finnish", labelKey: "region.finnish" },
    { id: "international", label: "International", labelKey: "region.international" },
];

export const GENRE_OPTIONS = [
    { id: "pop", label: "Pop", labelKey: "genre.pop" },
    { id: "rock", label: "Rock", labelKey: "genre.rock" },
    { id: "hiphop", label: "Hip-Hop", labelKey: "genre.hiphop" },
    { id: "electronic", label: "Electronic", labelKey: "genre.electronic" },
    { id: "metal", label: "Metal", labelKey: "genre.metal" },
    { id: "other", label: "Other", labelKey: "genre.other" },
];

export const DECADE_OPTIONS = [
    { id: "pre80s", label: "70s & Older", labelKey: "decade.pre80s" },
    { id: "80s", label: "80s", labelKey: "decade.80s" },
    { id: "90s", label: "90s", labelKey: "decade.90s" },
    { id: "2000s", label: "2000s", labelKey: "decade.2000s" },
    { id: "2010s", label: "2010s", labelKey: "decade.2010s" },
    { id: "2020s", label: "2020s", labelKey: "decade.2020s" },
];

const ALL_REGION_IDS = REGION_OPTIONS.map((o) => o.id);
const ALL_GENRE_IDS = GENRE_OPTIONS.map((o) => o.id);
const ALL_DECADE_IDS = DECADE_OPTIONS.map((o) => o.id);

export const FALLBACK_CATALOG = [
    { query: "Eppu Normaali Tahroja paperilla", region: "finnish", genre: "rock", decade: "90s", year: 1990 },
    { query: "Darude Sandstorm", region: "finnish", genre: "electronic", decade: "90s", year: 1999 },
    { query: "PMMP Rusketusraidat", region: "finnish", genre: "pop", decade: "2000s", year: 2003 },
    { query: "Nightwish Nemo", region: "finnish", genre: "metal", decade: "2000s", year: 2004 },
    { query: "JVG Tarkenee", region: "finnish", genre: "hiphop", decade: "2010s", year: 2015 },
    { query: "a-ha Take On Me", region: "international", genre: "pop", decade: "80s", year: 1985 },
    { query: "Nirvana Smells Like Teen Spirit", region: "international", genre: "rock", decade: "90s", year: 1991 },
    { query: "Eminem Lose Yourself", region: "international", genre: "hiphop", decade: "2000s", year: 2002 },
    { query: "Daft Punk Get Lucky", region: "international", genre: "electronic", decade: "2010s", year: 2013 },
    { query: "Metallica Enter Sandman", region: "international", genre: "metal", decade: "90s", year: 1991 },
];

let cachedCatalog = null;

export async function loadSongCatalog() {
    if (cachedCatalog) return cachedCatalog;

    try {
        const res = await fetch("./songs.json");
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
                cachedCatalog = data
                    .map((s) => ({
                        query: s.q ?? s.query ?? "",
                        region: s.r ?? s.region ?? "international",
                        genre: s.g ?? s.genre ?? "other",
                        decade: s.d ?? s.decade ?? null,
                        year: typeof (s.y ?? s.year) === "number" ? (s.y ?? s.year) : null,
                    }))
                    .filter((s) => Boolean(s.query));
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

    const regions =
        Array.isArray(settings.regions) && settings.regions.length > 0
            ? settings.regions
            : ALL_REGION_IDS;

    const genres =
        Array.isArray(settings.genres) && settings.genres.length > 0
            ? settings.genres
            : ALL_GENRE_IDS;

    const decades =
        Array.isArray(settings.decades) && settings.decades.length > 0
            ? settings.decades
            : ALL_DECADE_IDS;

    const allDecadesSelected = decades.length >= ALL_DECADE_IDS.length;

    return catalog.filter((s) => {
        if (!regions.includes(s.region)) return false;
        if (!genres.includes(s.genre)) return false;
        if (!s.decade) return allDecadesSelected;
        return decades.includes(s.decade);
    });
}