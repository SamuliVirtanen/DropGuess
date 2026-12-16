// scripts/buildSongs.mjs
import fs from 'node:fs';
import path from 'node:path';

const PLAYLISTS_DIR = path.resolve('playlists');
const OUTPUT_FILE = path.resolve('public/songs.json');

const VALID_REGIONS = new Set(['finnish', 'international']);
const VALID_GENRES = new Set(['pop', 'rock', 'hiphop', 'electronic', 'metal', 'other']);
const VALID_DECADES = new Set(['pre80s', '80s', '90s', '2000s', '2010s', '2020s']);

const BANNED_WORDS =
    /\b(live|acoustic|remix|karaoke|tribute|instrumental|sped up|slowed|demo|medley|unplugged|concert|tour|session|cover|8-bit|lullaby|re-recorded)\b/i;

const FINNISH_GENRE_HINT = /\b(suom|finnish|iskelmä|suomirap|suomipop|suomirock|suomimetalli)/i;

// Ordered by specificity (e.g. "rap-metalli" -> metal, "pop punk" -> rock)
const GENRE_RULES = [
    {
        genre: 'metal',
        pattern: /\b(metal|metalli|metalcore|deathcore|grindcore|djent|thrash|heavy metal|nu metal|folk metal|power metal|black metal|death metal|industrial metal)/i
    },
    {
        genre: 'electronic',
        pattern: /\b(electronic|elektroninen|edm|house|techno|trance|dubstep|drum and bass|dnb|synthwave|electro|dance|eurodance|hardstyle|club|hyperpop|uk garage|big room|progressive house)/i
    },
    {
        genre: 'rock',
        pattern: /\b(rock|punk|grunge|emo|indie|shoegaze|post-hardcore|vaihtoehto|alternative|britpop|brittipop|garage|new wave|hardcore)/i
    },
    {
        genre: 'hiphop',
        pattern: /\b(hip hop|hip-hop|hiphop|rap|trap|drill|grime|boom bap|suomirap|r&b|rnb)/i
    },
    {
        genre: 'pop',
        pattern: /\b(pop|iskelmä|schlager|disco|soul|funk|reggae|reggaeton|latin|k-pop|j-pop|folk|country|singer-songwriter)/i
    }
];

function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && next === '\n') i++;
            row.push(field);
            if (row.some((c) => c.trim() !== '')) rows.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
    }

    if (rows.length < 2) return [];
    const headers = rows[0].map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());

    return rows.slice(1).map((cols) => {
        const obj = {};
        headers.forEach((h, idx) => (obj[h] = (cols[idx] ?? '').trim()));
        return obj;
    });
}

function parseFilenameTags(filename) {
    const parts = path.basename(filename, '.csv').toLowerCase().split(/[-_\s]+/);
    return {
        region: parts.find((p) => VALID_REGIONS.has(p)) || null,
        genre: parts.find((p) => VALID_GENRES.has(p)) || null,
        decade: parts.find((p) => VALID_DECADES.has(p)) || null
    };
}

function detectRegion(row, filenameRegion) {
    if (filenameRegion) return { region: filenameRegion, fallback: false };

    const isrc = (row['isrc'] || '').trim().toUpperCase();
    const genres = row['genres'] || '';

    if (isrc.startsWith('FI') || FINNISH_GENRE_HINT.test(genres)) {
        return { region: 'finnish', fallback: false };
    }
    if (isrc.length >= 2) {
        return { region: 'international', fallback: false };
    }
    return { region: 'international', fallback: true };
}

function detectGenre(row, filenameGenre) {
    if (filenameGenre) return { genre: filenameGenre, fallback: false };

    const genres = (row['genres'] || '').trim();
    if (genres) {
        for (const rule of GENRE_RULES) {
            if (rule.pattern.test(genres)) {
                return { genre: rule.genre, fallback: false };
            }
        }
    }
    return { genre: 'other', fallback: true };
}

function extractReleaseYear(releaseDate = '') {
    const match = String(releaseDate).match(/^(\d{4})/);
    if (!match) return null;
    const year = Number(match[1]);
    return year >= 1900 && year <= 2100 ? year : null;
}

function extractIsrcYear(isrc = '') {
    const clean = isrc.trim().toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(clean)) return null;
    const yy = Number(clean.slice(5, 7));
    const currentYY = new Date().getFullYear() % 100;
    return yy > currentYY ? 1900 + yy : 2000 + yy;
}

function resolveYear(row) {
    const releaseYear = extractReleaseYear(row['release date'] || row['album release date'] || '');
    const isrcYear = extractIsrcYear(row['isrc'] || '');

    if (releaseYear && isrcYear && isrcYear < releaseYear) {
        return { year: isrcYear, fixedFromIsrc: true };
    }
    return { year: releaseYear || isrcYear || null, fixedFromIsrc: false };
}

function yearToDecade(year) {
    if (!year) return null;
    if (year < 1980) return 'pre80s';
    if (year < 1990) return '80s';
    if (year < 2000) return '90s';
    if (year < 2010) return '2000s';
    if (year < 2020) return '2010s';
    return '2020s';
}

function cleanTitle(title = '') {
    return title
        .replace(/\s*\(.*?(remaster|version|edit|feat\.|ft\.|mix|anniversary|deluxe).*?\)/gi, '')
        .replace(/\s*-\s*(\d{4}\s*)?(remaster(ed)?|radio edit|single version|album version|soundtrack version).*$/gi, '')
        .trim();
}

function norm(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9äöå]/g, '');
}

function inc(obj, key) {
    obj[key] = (obj[key] || 0) + 1;
}

function main() {
    if (!fs.existsSync(PLAYLISTS_DIR)) {
        fs.mkdirSync(PLAYLISTS_DIR, { recursive: true });
        console.log('Created playlists/ folder. Add your Exportify CSVs and run again.');
        return;
    }

    const files = fs.readdirSync(PLAYLISTS_DIR).filter((f) => f.endsWith('.csv'));
    if (!files.length) {
        console.log('No .csv files found in playlists/.');
        return;
    }

    const songsMap = new Map(); // normalized key -> { q, r, g, d, y }
    const stats = {
        totalRows: 0,
        added: 0,
        duplicates: 0,
        filteredOut: 0,
        fallbackRegion: 0,
        fallbackGenre: 0,
        remasterFixed: 0,
        byRegion: {},
        byGenre: {},
        byDecade: {}
    };

    for (const file of files) {
        const fileTags = parseFilenameTags(file);
        const rows = parseCSV(fs.readFileSync(path.join(PLAYLISTS_DIR, file), 'utf8'));
        const tagLabel = [fileTags.region, fileTags.genre, fileTags.decade].filter(Boolean).join(', ') || 'auto-detect';
        console.log(`Reading ${file} (${rows.length} rows) -> [${tagLabel}]`);

        for (const row of rows) {
            stats.totalRows++;
            const rawTitle = row['track name'] || row['song'] || '';
            const rawArtist = row['artist name(s)'] || row['artist name'] || row['artist'] || '';
            if (!rawTitle || !rawArtist) continue;

            if (BANNED_WORDS.test(rawTitle)) {
                stats.filteredOut++;
                continue;
            }

            const primaryArtist = rawArtist.split(/[,;]/)[0].trim();
            const title = cleanTitle(rawTitle);
            const key = `${norm(primaryArtist)}::${norm(title)}`;

            if (songsMap.has(key)) {
                stats.duplicates++;
                continue;
            }

            const { region, fallback: regionFallback } = detectRegion(row, fileTags.region);
            const { genre, fallback: genreFallback } = detectGenre(row, fileTags.genre);
            const { year, fixedFromIsrc } = resolveYear(row);
            const decade = fileTags.decade || yearToDecade(year);

            if (regionFallback) stats.fallbackRegion++;
            if (genreFallback) stats.fallbackGenre++;
            if (fixedFromIsrc) stats.remasterFixed++;

            const entry = {
                q: `${primaryArtist} ${title}`,
                r: region,
                g: genre
            };
            if (decade) entry.d = decade;
            if (year) entry.y = year;

            songsMap.set(key, entry);
            stats.added++;
            inc(stats.byRegion, region);
            inc(stats.byGenre, genre);
            inc(stats.byDecade, decade || 'unknown');
        }
    }

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(Array.from(songsMap.values())));

    console.log('\n--- Build Summary ---');
    console.log(`Total CSV rows scanned : ${stats.totalRows}`);
    console.log(`Unique songs written   : ${stats.added}`);
    console.log(`Duplicates skipped     : ${stats.duplicates}`);
    console.log(`Live/remix skipped     : ${stats.filteredOut}`);
    console.log(`Remaster years fixed   : ${stats.remasterFixed}`);
    console.log(`Fallback -> intl       : ${stats.fallbackRegion}`);
    console.log(`Fallback -> other      : ${stats.fallbackGenre}`);
    console.log('By region :', stats.byRegion);
    console.log('By genre  :', stats.byGenre);
    console.log('By decade :', stats.byDecade);
}

main();