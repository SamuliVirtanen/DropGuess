# DropGuess

A real-time multiplayer party music trivia PWA built with Svelte 5, Vite, and Firebase.

## Game Modes

- **Classic (`1s–30s`):** Listen to progressively longer clips (`1s`, `2s`, `4s`, `8s`, `15s`, `30s`)—guess earlier for more points.
- **Speed Race (`30s Sprint`):** Full 30-second track where players race to answer via **Search / Type** or **Multiple Choice** (`4–22` options), using either **Order of Finish** or **First Wins** scoring.
- **Multiple Choice (`Party Easy`):** Pick from `4–22` song buttons (in steps of 2), playable either in `1s–30s` steps or as a full `30s` sprint.
- **Music Bluff (`Fibbage`):** Submit a fake song to fool friends, then vote to spot the real track (`+500p` for spotting, `+250p` per player fooled).
- **Reverse Audio (`Backwards`):** Full 30-second clip played backwards, with **Multiple Choice** (`4–22` options) or **Search / Type** input.
- **Club Bathroom (`Low-Pass`):** Audio starts muffled through a low-pass filter (`250 Hz` → `Clear`) and clears up each step.
- **Release Year (`Year Guess`):** Guess when the song was originally released—closest guess scores most, with a bonus for hitting the exact year.

## Features

- **Instant Room Multiplayer:** Host creates a 4-letter room code with a shareable invite link and scannable QR code; players join directly from their phones with live status updates, streaks, and end-of-game highlights.
- **Flexible Rules:**
  - **Play Style:** **Everyone** guesses together, or **Turn-Based** (1 active player per song, rotating each turn).
  - **Audio Output:** Play on **Host Only** speakers or synced across **All Devices**.
  - **Round Flow:** **Manual** host control or **Auto-Play** progression.
  - **Matching Rules:** Choose **Exact**, **Song**, or **Artist** matching for search-based modes.
- **Song Pool Filtering:** Filter the catalog by **Region** (`Finnish`, `International`), **Genre** (`Pop`, `Rock`, `Hip-Hop`, `Electronic`, `Metal`, `Other`), and **Decade** (`70s & Older`, `80s`, `90s`, `2000s`, `2010s`, `2020s`).
- **Bilingual & Mobile-First PWA:** Built-in English and Finnish (`EN` / `FI`) localization, haptic feedback, wake lock, and installable PWA support.

## Expanding the Song Catalog

DropGuess loads its song pool from `public/songs.json`, generated offline from Exportify CSV exports:

1. Export any Spotify playlists as `.csv` using [Exportify](https://exportify.net/) and drop them into the `playlists/` folder.
2. Run the catalog builder:
   ```bash
   node scripts/buildsongs.mjs
   ```
   - Automatically detects **region** (via ISRC country code + Spotify genres), maps **genres** (falling back to `other`), and extracts original **release years & decades** (using ISRC recording years to fix remaster/compilation dates).
   - Optionally include tags in the filename (e.g., `finnish-rock-90s.csv`) to override auto-detection for that file.
   - Deduplicates tracks across all CSVs and filters out live, remix, acoustic, and karaoke versions.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file in the project root with your Firebase configuration:
   ```env
   VITE_FIREBASE_API_KEY=your_api_key
   VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
   VITE_FIREBASE_DATABASE_URL=https://your_project-default-rtdb.firebasedatabase.app
   VITE_FIREBASE_PROJECT_ID=your_project_id
   VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
   VITE_FIREBASE_APP_ID=your_app_id
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Build for production:
   ```bash
   npm run build
   ```

## Tech Stack

- **Frontend:** Svelte 5, Vite, `vite-plugin-pwa`, `lucide-svelte`, `qrcode`, `canvas-confetti`
- **Realtime Sync:** Firebase Realtime Database
- **Audio & Search:** iTunes Search API