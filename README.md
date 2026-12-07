# DropGuess

A real-time multiplayer party music trivia game built with Svelte, Vite, and Firebase.

## Features

- **Classic Mode:** Listen to progressively longer clips (`1s`, `2s`, `4s`, `8s`, `15s`, `30s`)—guess earlier for more points.
- **Speed Race Mode:** Full 30-second tracks where players race to answer first (`First Wins`) or earn ranked points (`Order of Finish`).
- **Room-Based Multiplayer:** Host creates a 4-letter room code; players join instantly from their phones with live status updates and scoreboards.
- **Customizable Rules:** Filter by region (Finnish / International) and genre, toggle Auto-Play, and choose between Exact, Song, or Artist matching.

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

## Tech Stack

- **Frontend:** Svelte & Vite
- **Realtime Sync:** Firebase Realtime Database
- **Audio & Search:** iTunes Search API