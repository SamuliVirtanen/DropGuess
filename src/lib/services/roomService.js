// src/lib/services/roomService.js
import {
    ref,
    set,
    update,
    get,
    remove,
    onValue,
    onDisconnect,
    query,
    orderByChild,
    endAt,
    limitToFirst
} from 'firebase/database';
import { db } from './firebase.js';

function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
}

export async function cleanupOldRooms() {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const oldRoomsQuery = query(
        ref(db, 'rooms'),
        orderByChild('meta/createdAt'),
        endAt(cutoff),
        limitToFirst(10)
    );

    const snap = await get(oldRoomsQuery);
    if (!snap.exists()) return;

    const deletions = {};
    snap.forEach((child) => {
        deletions[`rooms/${child.key}`] = null;
    });

    await update(ref(db), deletions);
}

export async function createRoom(hostId, initialSettings = {}) {
    cleanupOldRooms().catch(() => { });

    let roomCode;
    let exists = true;

    while (exists) {
        roomCode = generateRoomCode();
        const snap = await get(ref(db, `rooms/${roomCode}/meta`));
        exists = snap.exists();
    }

    const roomRef = ref(db, `rooms/${roomCode}`);

    await set(roomRef, {
        meta: {
            hostId,
            status: 'lobby',
            createdAt: Date.now(),
            settings: {
                totalRounds: 10,
                gameMode: 'classic',
                choiceCount: 4,
                choicePlayStyle: 'steps', // 'steps' | 'full30'
                reverseInput: 'choices',  // 'choices' | 'search'
                raceInput: 'search',      // 'search' | 'choices'
                bluffDuration: 15,
                yearDuration: 15,
                raceRule: 'ranked',
                autoAdvance: false,
                autoReplayDelay: 5,
                turnBased: false,
                remoteAudio: false,
                matchRule: 'exact', // 'exact' | 'song' | 'artist'
                regions: ['finnish', 'international'],
                genres: ['pop', 'rock', 'hiphop', 'electronic', 'metal', 'other'],
                decades: ['pre80s', '80s', '90s', '2000s', '2010s', '2020s'],
                ...initialSettings,
                breakpoints: { 0: 1, 1: 2, 2: 4, 3: 8, 4: 15, 5: 30 }
            }
        },
        players: {},
        currentRound: null,
        guesses: {},
        votes: {}
    });

    return roomCode;
}

export async function updateRoomSettings(roomCode, partialSettings) {
    await update(ref(db, `rooms/${roomCode}/meta/settings`), partialSettings);
}

export async function joinRoom(roomCode, playerId, playerName) {
    const code = roomCode.toUpperCase().trim();
    const roomSnap = await get(ref(db, `rooms/${code}/meta`));

    if (!roomSnap.exists()) {
        throw new Error('Room not found!');
    }

    const playerRef = ref(db, `rooms/${code}/players/${playerId}`);

    await set(playerRef, {
        name: playerName.trim(),
        score: 0,
        streak: 0,
        connected: true
    });

    onDisconnect(ref(db, `rooms/${code}/players/${playerId}/connected`)).set(false);

    return code;
}

export async function reconnectToRoom(roomCode, playerId, role = null) {
    const code = roomCode.toUpperCase().trim();
    const roomSnap = await get(ref(db, `rooms/${code}/meta`));

    if (!roomSnap.exists()) {
        return false;
    }

    const playerSnap = await get(ref(db, `rooms/${code}/players/${playerId}`));
    if (playerSnap.exists()) {
        const connectedRef = ref(db, `rooms/${code}/players/${playerId}/connected`);
        await set(connectedRef, true);
        onDisconnect(connectedRef).set(false);
        return true;
    }

    if (role === 'player') {
        return false;
    }

    return true;
}

export async function leaveRoomDb(roomCode, playerId) {
    if (!roomCode || !playerId) return;
    const playerRef = ref(db, `rooms/${roomCode}/players/${playerId}/connected`);
    await set(playerRef, false);
}

export async function kickPlayer(roomCode, playerId) {
    if (!roomCode || !playerId) return;
    await update(ref(db, `rooms/${roomCode}`), {
        [`players/${playerId}`]: null,
        [`guesses/${playerId}`]: null,
        [`votes/${playerId}`]: null
    });
}

export async function deleteRoom(roomCode) {
    if (!roomCode) return;
    await remove(ref(db, `rooms/${roomCode}`));
}

export async function startGame(roomCode) {
    await update(ref(db, `rooms/${roomCode}/meta`), {
        status: 'playing',
        highlights: null
    });
}

export async function finishGame(roomCode, highlights = null) {
    await update(ref(db, `rooms/${roomCode}/meta`), {
        status: 'finished',
        highlights
    });
}

export async function resetToLobby(roomCode, playersMap = {}) {
    const updates = {
        'meta/status': 'lobby',
        'meta/highlights': null,
        currentRound: null,
        guesses: null,
        votes: null
    };

    for (const playerId of Object.keys(playersMap)) {
        updates[`players/${playerId}/score`] = 0;
        updates[`players/${playerId}/streak`] = 0;
    }

    await update(ref(db, `rooms/${roomCode}`), updates);
}

export async function startRound(roomCode, roundNumber, extraRoundData = {}) {
    const initialPhase = extraRoundData.phase ?? 'guessing';
    await update(ref(db, `rooms/${roomCode}`), {
        guesses: null,
        votes: null,
        currentRound: {
            roundNumber,
            snippetIndex: 0,
            phase: initialPhase,
            playTrigger: Date.now(),
            reveal: null,
            ...extraRoundData
        }
    });
}

export async function startBluffVoting(roomCode, bluffOptions) {
    await update(ref(db, `rooms/${roomCode}`), {
        'currentRound/phase': 'voting',
        'currentRound/bluffOptions': bluffOptions,
        votes: null
    });
}

export async function advanceSnippet(roomCode, nextIndex, preservedCorrectGuesses) {
    await update(ref(db, `rooms/${roomCode}`), {
        'currentRound/snippetIndex': nextIndex,
        'currentRound/playTrigger': Date.now(),
        guesses: preservedCorrectGuesses
    });
}

export async function triggerReplay(roomCode) {
    await update(ref(db, `rooms/${roomCode}`), {
        'currentRound/playTrigger': Date.now()
    });
}

export async function revealRound(roomCode, revealData, updatedPlayers, updatedGuesses = null) {
    const updates = {
        'currentRound/phase': 'revealing',
        'currentRound/reveal': revealData
    };

    for (const [playerId, data] of Object.entries(updatedPlayers)) {
        updates[`players/${playerId}/score`] = data.score;
        if (typeof data.streak === 'number') {
            updates[`players/${playerId}/streak`] = data.streak;
        }
    }

    if (updatedGuesses) {
        for (const [playerId, guessUpdate] of Object.entries(updatedGuesses)) {
            for (const [field, val] of Object.entries(guessUpdate)) {
                updates[`guesses/${playerId}/${field}`] = val;
            }
        }
    }

    await update(ref(db, `rooms/${roomCode}`), updates);
}

export async function submitGuess(roomCode, playerId, guessData) {
    const guessRef = ref(db, `rooms/${roomCode}/guesses/${playerId}`);
    await set(guessRef, {
        status: 'locked',
        snippetIndex: guessData.snippetIndex ?? 0,
        choiceId: guessData.choiceId ?? null,
        trackId: guessData.trackId ?? null,
        title: guessData.title ?? null,
        artist: guessData.artist ?? null,
        year: typeof guessData.year === 'number' ? guessData.year : null,
        submittedAt: Date.now()
    });
}

export async function clearGuess(roomCode, playerId) {
    if (!roomCode || !playerId) return;
    await remove(ref(db, `rooms/${roomCode}/guesses/${playerId}`));
}

export async function submitVote(roomCode, playerId, optionId) {
    await set(ref(db, `rooms/${roomCode}/votes/${playerId}`), {
        optionId,
        submittedAt: Date.now()
    });
}

export async function clearVote(roomCode, playerId) {
    if (!roomCode || !playerId) return;
    await remove(ref(db, `rooms/${roomCode}/votes/${playerId}`));
}

export async function submitSkip(roomCode, playerId, snippetIndex = 0) {
    await set(ref(db, `rooms/${roomCode}/guesses/${playerId}`), {
        status: 'skipped',
        snippetIndex,
        submittedAt: Date.now()
    });
}

export async function updateGuess(roomCode, playerId, partialData) {
    await update(ref(db, `rooms/${roomCode}/guesses/${playerId}`), partialData);
}

export function subscribeToRoom(roomCode, callback) {
    const roomRef = ref(db, `rooms/${roomCode}`);
    return onValue(roomRef, (snapshot) => {
        callback(snapshot.val());
    });
}
