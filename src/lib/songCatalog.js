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

export const DECADE_OPTIONS = [
    { id: '80s', label: '80s' },
    { id: '90s', label: '90s' },
    { id: '00s', label: '00s' },
    { id: '10s', label: '10s' },
    { id: '20s', label: '20s' }
];

export const SONG_CATALOG = [
    // Finnish
    { query: 'Eppu Normaali Tahroja paperilla', region: 'finnish', genre: 'rock', decade: '90s' },
    { query: 'Dingo Autiotalo', region: 'finnish', genre: 'rock', decade: '80s' },
    { query: 'Leevi and the Leavings Pohjois-Karjala', region: 'finnish', genre: 'rock', decade: '80s' },
    { query: 'Darude Sandstorm', region: 'finnish', genre: 'electronic', decade: '90s' },
    { query: 'Bomfunk MCs Freestyler', region: 'finnish', genre: 'electronic', decade: '90s' },
    { query: 'PMMP Rusketusraidat', region: 'finnish', genre: 'pop', decade: '00s' },
    { query: 'Nightwish Nemo', region: 'finnish', genre: 'metal', decade: '00s' },
    { query: 'HIM Join Me in Death', region: 'finnish', genre: 'rock', decade: '90s' },
    { query: 'Lordi Hard Rock Hallelujah', region: 'finnish', genre: 'metal', decade: '00s' },
    { query: 'Cheek Timantit on ikuisia', region: 'finnish', genre: 'hiphop', decade: '10s' },
    { query: 'JVG Tarkenee', region: 'finnish', genre: 'hiphop', decade: '10s' },
    { query: 'JVG Ikuinen vappu', region: 'finnish', genre: 'hiphop', decade: '10s' },
    { query: 'Haloo Helsinki! Maailman toisella puolen', region: 'finnish', genre: 'rock', decade: '10s' },
    { query: 'Behm Hei rakas', region: 'finnish', genre: 'pop', decade: '20s' },
    { query: 'Käärijä Cha Cha Cha', region: 'finnish', genre: 'electronic', decade: '20s' },
    { query: 'Mirella Timanttei', region: 'finnish', genre: 'pop', decade: '20s' },

    // International
    { query: 'a-ha Take On Me', region: 'international', genre: 'pop', decade: '80s' },
    { query: 'Michael Jackson Billie Jean', region: 'international', genre: 'pop', decade: '80s' },
    { query: 'Bon Jovi Livin on a Prayer', region: 'international', genre: 'rock', decade: '80s' },
    { query: 'Metallica Enter Sandman', region: 'international', genre: 'metal', decade: '90s' },
    { query: 'Nirvana Smells Like Teen Spirit', region: 'international', genre: 'rock', decade: '90s' },
    { query: 'Coolio Gangstas Paradise', region: 'international', genre: 'hiphop', decade: '90s' },
    { query: 'Eiffel 65 Blue Da Ba Dee', region: 'international', genre: 'electronic', decade: '90s' },
    { query: 'Eminem Lose Yourself', region: 'international', genre: 'hiphop', decade: '00s' },
    { query: 'Linkin Park In the End', region: 'international', genre: 'rock', decade: '00s' },
    { query: 'System of a Down Chop Suey', region: 'international', genre: 'metal', decade: '00s' },
    { query: 'Lady Gaga Poker Face', region: 'international', genre: 'pop', decade: '00s' },
    { query: 'Daft Punk Get Lucky', region: 'international', genre: 'electronic', decade: '10s' },
    { query: 'Avicii Wake Me Up', region: 'international', genre: 'electronic', decade: '10s' },
    { query: 'Kendrick Lamar HUMBLE', region: 'international', genre: 'hiphop', decade: '10s' },
    { query: 'The Weeknd Blinding Lights', region: 'international', genre: 'pop', decade: '20s' },
    { query: 'Dua Lipa Levitating', region: 'international', genre: 'pop', decade: '20s' }
];

export function filterSongs(settings) {
    if (!settings) return SONG_CATALOG;

    const regions = settings.regions ?? ['finnish', 'international'];
    const genres = settings.genres ?? [];
    const decades = settings.decades ?? [];

    const matched = SONG_CATALOG.filter(
        (s) =>
            regions.includes(s.region) &&
            genres.includes(s.genre) &&
            decades.includes(s.decade)
    );

    if (matched.length > 0) return matched;
    return SONG_CATALOG.filter((s) => regions.includes(s.region));
}