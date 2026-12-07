// scripts/buildSongs.mjs
import fs from 'node:fs';
import path from 'node:path';

const PLAYLISTS_DIR = path.resolve('playlists');
const OUTPUT_FILE = path.resolve('public/songs.json');

const VALID_REGIONS = new Set(['finnish', 'international']);
const VALID_GENRES = new Set(['pop', 'rock', 'hiphop', 'electronic', 'metal']);
const BANNED_WORDS = /\b(live|acoustic|remix|karaoke|tribute|instrumental|sped up|slowed|demo|medley|unplugged|concert|tour|session|cover|8-bit|lullaby|re-recorded)\b/i;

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
        region: parts.find((p) => VALID_REGIONS.has(p)),
        genre: parts.find((p) => VALID_GENRES.has(p))
    };
}

function cleanTitle(title = '') {
    return title
        .replace(/\s*\(.*?(remaster|version|edit|feat\.|ft\.|mix).*?\)/gi, '')
        .replace(/\s*-\s*(remaster|radio edit|single version|album version).*$/gi, '')
        .trim();
}

function norm(str = '') {
    return str.toLowerCase().replace(/[^a-z0-9äöå]/g, '');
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

    const songsMap = new Map(); // normalized key -> { q, r, g }
    let duplicates = 0;
    let filteredOut = 0;

    for (const file of files) {
        const { region, genre } = parseFilenameTags(file);
        if (!region || !genre) {
            console.log(`Skipping "${file}" (name must include region + genre, e.g. finnish-pop.csv)`);
            continue;
        }

        const rows = parseCSV(fs.readFileSync(path.join(PLAYLISTS_DIR, file), 'utf8'));
        console.log(`Reading ${file} (${rows.length} rows) -> [${region}, ${genre}]`);

        for (const row of rows) {
            const rawTitle = row['track name'] || row['song'] || '';
            const rawArtist = row['artist name(s)'] || row['artist name'] || row['artist'] || '';
            if (!rawTitle || !rawArtist) continue;

            if (BANNED_WORDS.test(rawTitle)) {
                filteredOut++;
                continue;
            }

            const primaryArtist = rawArtist.split(/[,;&]/)[0].trim();
            const title = cleanTitle(rawTitle);
            const key = `${norm(primaryArtist)}::${norm(title)}`;

            if (songsMap.has(key)) {
                duplicates++;
                continue;
            }

            songsMap.set(key, {
                q: `${primaryArtist} ${title}`,
                r: region,
                g: genre
            });
        }
    }

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(Array.from(songsMap.values())));

    console.log(
        `\nDone! Built public/songs.json with ${songsMap.size} unique songs (${duplicates} duplicates skipped, ${filteredOut} live/remix skipped).`
    );
}

main();