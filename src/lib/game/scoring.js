import {
    BREAKPOINTS,
    POINTS,
    LOWPASS_LABELS,
    BLUFF_SPOT_POINTS,
    BLUFF_FOOL_POINTS,
    YEAR_EXACT_BONUS,
} from "./constants.js";
import { isTitleMatch, isArtistMatch, isGuessCorrect } from "./matching.js";

export function loadPlayerStats(statsKey) {
    if (typeof localStorage === "undefined") return {};
    try {
        return JSON.parse(localStorage.getItem(statsKey) || "{}");
    } catch {
        return {};
    }
}

export function savePlayerStats(statsKey, stats) {
    if (typeof localStorage === "undefined") return;
    try {
        localStorage.setItem(statsKey, JSON.stringify(stats));
    } catch {
        // Ignore storage errors
    }
}

export function recordRoundStats({
    statsKey,
    players,
    roundGuesses,
    roundStart = 0,
    gameMode,
    isStepBasedMode,
    isRaceStyleMode,
    isTurnBased,
    activePlayerId,
}) {
    const stats = loadPlayerStats(statsKey);

    for (const p of players) {
        if (isTurnBased && activePlayerId && p.id !== activePlayerId) {
            continue;
        }
        const g = roundGuesses[p.id];
        const entry = stats[p.id] || {
            correct: 0,
            partial: 0,
            fooledTotal: 0,
            exactYears: 0,
            closestYearWins: 0,
            streak: 0,
            bestStreak: 0,
            bestSnippet: null,
            fastestRaceMs: null,
        };

        if (gameMode === "bluff") {
            const fooledCount = g?.bluffFooledNames?.length ?? 0;
            entry.fooledTotal = (entry.fooledTotal ?? 0) + fooledCount;
            if (g?.outcome === "correct") {
                entry.correct += 1;
                entry.streak += 1;
                entry.bestStreak = Math.max(entry.bestStreak, entry.streak);
            } else {
                entry.streak = 0;
            }
        } else if (gameMode === "yearGuess") {
            if (g?.yearDiff === 0) {
                entry.exactYears = (entry.exactYears ?? 0) + 1;
                entry.correct += 1;
            }
            if (g?.yearRank === 1 && (g?.pointsEarned ?? 0) > 0) {
                entry.closestYearWins = (entry.closestYearWins ?? 0) + 1;
                entry.streak += 1;
                entry.bestStreak = Math.max(entry.bestStreak, entry.streak);
            } else {
                entry.streak = 0;
            }
        } else if (g?.outcome === "correct") {
            entry.correct += 1;
            entry.streak += 1;
            entry.bestStreak = Math.max(entry.bestStreak, entry.streak);

            if (isStepBasedMode && typeof g.snippetIndex === "number") {
                if (
                    entry.bestSnippet === null ||
                    g.snippetIndex < entry.bestSnippet
                ) {
                    entry.bestSnippet = g.snippetIndex;
                }
            } else if (isRaceStyleMode && g.submittedAt && roundStart) {
                const elapsedMs = Math.max(200, g.submittedAt - roundStart);
                if (
                    entry.fastestRaceMs === null ||
                    elapsedMs < entry.fastestRaceMs
                ) {
                    entry.fastestRaceMs = elapsedMs;
                }
            }
        } else if (g?.outcome === "partial") {
            entry.partial += 1;
            entry.streak = 0;
        } else {
            entry.streak = 0;
        }

        stats[p.id] = entry;
    }

    savePlayerStats(statsKey, stats);
}

export function buildEndHighlights({
    statsKey,
    players,
    totalRounds,
    gameMode,
    isStepBasedMode,
    isRaceStyleMode,
}) {
    const stats = loadPlayerStats(statsKey);
    const badges = {};

    let fastestPlayerId = null;
    let fastestValue = Infinity;
    let fastestLabel = "";

    let masterBlufferId = null;
    let topFooled = 0;

    let exactYearPlayerId = null;
    let topExactYears = 0;

    let closestYearPlayerId = null;
    let topClosestWins = 0;

    let streakPlayerId = null;
    let topStreak = 2;

    let sharpPlayerId = null;
    let topCorrect = 1;

    let closePlayerId = null;
    let topPartial = 0;

    for (const p of players) {
        const s = stats[p.id];
        if (!s) continue;

        if (gameMode === "bluff" && (s.fooledTotal ?? 0) > topFooled) {
            topFooled = s.fooledTotal;
            masterBlufferId = p.id;
        }

        if (gameMode === "yearGuess") {
            if ((s.exactYears ?? 0) > topExactYears) {
                topExactYears = s.exactYears;
                exactYearPlayerId = p.id;
            }
            if ((s.closestYearWins ?? 0) > topClosestWins) {
                topClosestWins = s.closestYearWins;
                closestYearPlayerId = p.id;
            }
        }

        if (
            isStepBasedMode &&
            s.bestSnippet !== null &&
            s.bestSnippet < fastestValue
        ) {
            fastestValue = s.bestSnippet;
            fastestPlayerId = p.id;
            if (gameMode === "lowpass") {
                fastestLabel = `Solved at ${LOWPASS_LABELS[s.bestSnippet]}`;
            } else {
                fastestLabel = `${BREAKPOINTS[s.bestSnippet]}s Clip Wonder`;
            }
        } else if (
            isRaceStyleMode &&
            s.fastestRaceMs !== null &&
            s.fastestRaceMs < fastestValue
        ) {
            fastestValue = s.fastestRaceMs;
            fastestPlayerId = p.id;
            fastestLabel =
                gameMode === "reverse"
                    ? `Fastest Reverse: ${(s.fastestRaceMs / 1000).toFixed(1)}s`
                    : `Fastest: ${(s.fastestRaceMs / 1000).toFixed(1)}s`;
        }

        if (s.bestStreak > topStreak) {
            topStreak = s.bestStreak;
            streakPlayerId = p.id;
        }

        if (s.correct > topCorrect) {
            topCorrect = s.correct;
            sharpPlayerId = p.id;
        }

        if (s.partial > topPartial) {
            topPartial = s.partial;
            closePlayerId = p.id;
        }
    }

    if (masterBlufferId && topFooled > 0) {
        badges[masterBlufferId] = `Fooled ${topFooled} ${topFooled === 1 ? "Player" : "Players"}`;
    }
    if (exactYearPlayerId && topExactYears > 0) {
        badges[exactYearPlayerId] =
            topExactYears === 1
                ? "Exact Year Hit"
                : `${topExactYears}x Exact Year`;
    }
    if (
        closestYearPlayerId &&
        topClosestWins > 0 &&
        !badges[closestYearPlayerId]
    ) {
        badges[closestYearPlayerId] =
            topClosestWins === 1
                ? "Closest Year"
                : `Closest ${topClosestWins}x`;
    }
    if (fastestPlayerId && fastestLabel && !badges[fastestPlayerId]) {
        badges[fastestPlayerId] = fastestLabel;
    }
    if (streakPlayerId && !badges[streakPlayerId]) {
        badges[streakPlayerId] = `${topStreak}x Streak`;
    }
    if (sharpPlayerId && !badges[sharpPlayerId]) {
        badges[sharpPlayerId] = `${topCorrect}/${totalRounds} Exact`;
    }
    if (closePlayerId && !badges[closePlayerId]) {
        badges[closePlayerId] = `Close Call (${topPartial})`;
    }

    for (const p of players) {
        const s = stats[p.id];
        if (!badges[p.id] && s?.correct > 0) {
            badges[p.id] = `${s.correct}/${totalRounds} Exact`;
        }
    }

    return { badges };
}

export function scoreBluffRound({ players, votes, options }) {
    const updatedPlayers = {};
    const updatedGuesses = {};

    for (const p of players) {
        const votedOptionId = votes[p.id]?.optionId ?? null;
        const spottedReal = votedOptionId === "real";
        const spotPoints = spottedReal ? BLUFF_SPOT_POINTS : 0;

        const myBluffId = `bluff_${p.id}`;
        const fooledNames = players
            .filter(
                (other) =>
                    other.id !== p.id &&
                    votes[other.id]?.optionId === myBluffId,
            )
            .map((other) => other.name);

        const foolPoints = fooledNames.length * BLUFF_FOOL_POINTS;
        const earned = spotPoints + foolPoints;

        let outcome = "timeout";
        if (spottedReal) {
            outcome = "correct";
        } else if (foolPoints > 0) {
            outcome = "partial";
        } else if (votedOptionId) {
            outcome = "wrong";
        }

        const votedOpt = options.find((o) => o.id === votedOptionId);
        const nextStreak = outcome === "correct" ? (p.streak ?? 0) + 1 : 0;

        updatedPlayers[p.id] = { score: p.score + earned, streak: nextStreak };
        updatedGuesses[p.id] = {
            status: outcome,
            outcome,
            pointsEarned: earned,
            bluffSpotPoints: spotPoints,
            bluffFooledNames: fooledNames,
            votedOptionId,
            votedTitle: votedOpt?.title ?? null,
            votedAuthorName: votedOpt?.authorName ?? null,
        };
    }

    return { updatedPlayers, updatedGuesses };
}

export function scoreYearGuessRound({
    players,
    guesses,
    actualYear,
    isTurnBased,
    activePlayerId,
}) {
    const updatedPlayers = {};
    const updatedGuesses = {};

    if (isTurnBased && activePlayerId) {
        for (const p of players) {
            if (p.id !== activePlayerId) {
                updatedPlayers[p.id] = {
                    score: p.score,
                    streak: p.streak ?? 0,
                };
                continue;
            }

            const g = guesses[p.id];
            if (
                g?.status === "locked" &&
                typeof g?.year === "number" &&
                Number.isFinite(g.year)
            ) {
                const guessedYear = Math.trunc(g.year);
                const diff = Math.abs(guessedYear - actualYear);
                let earned = 0;
                if (diff === 0) earned = 1000;
                else if (diff === 1) earned = 800;
                else if (diff === 2) earned = 650;
                else if (diff <= 5) earned = 450;
                else if (diff <= 10) earned = 250;

                const outcome =
                    diff === 0 ? "correct" : earned > 0 ? "partial" : "wrong";
                const nextStreak = earned > 0 ? (p.streak ?? 0) + 1 : 0;

                updatedPlayers[p.id] = {
                    score: p.score + earned,
                    streak: nextStreak,
                };
                updatedGuesses[p.id] = {
                    status: outcome,
                    outcome,
                    pointsEarned: earned,
                    year: guessedYear,
                    yearDiff: diff,
                    yearRank: 1,
                };
            } else if (g?.status === "skipped") {
                updatedPlayers[p.id] = { score: p.score, streak: 0 };
                updatedGuesses[p.id] = {
                    status: "skipped",
                    outcome: "skipped",
                    pointsEarned: 0,
                };
            } else {
                updatedPlayers[p.id] = { score: p.score, streak: 0 };
                updatedGuesses[p.id] = {
                    status: "timeout",
                    outcome: "timeout",
                    pointsEarned: 0,
                };
            }
        }
        return { updatedPlayers, updatedGuesses };
    }

    const validEntries = players
        .map((p) => {
            const g = guesses[p.id];
            if (
                g?.status === "locked" &&
                typeof g?.year === "number" &&
                Number.isFinite(g.year)
            ) {
                return {
                    playerId: p.id,
                    guessedYear: Math.trunc(g.year),
                    diff: Math.abs(Math.trunc(g.year) - actualYear),
                };
            }
            return null;
        })
        .filter(Boolean)
        .sort((a, b) => a.diff - b.diff);

    const RANK_POINTS = [800, 625, 450, 275, 150];
    const scoredByPlayer = {};
    let currentRank = 1;

    for (let i = 0; i < validEntries.length; i++) {
        const entry = validEntries[i];
        if (i > 0 && entry.diff > validEntries[i - 1].diff) {
            currentRank = i + 1;
        }
        const rankIdx = Math.min(currentRank - 1, RANK_POINTS.length - 1);
        const basePoints = RANK_POINTS[rankIdx];
        const exactBonus = entry.diff === 0 ? YEAR_EXACT_BONUS : 0;
        scoredByPlayer[entry.playerId] = {
            rank: currentRank,
            diff: entry.diff,
            guessedYear: entry.guessedYear,
            earned: basePoints + exactBonus,
        };
    }

    for (const p of players) {
        const g = guesses[p.id];
        const result = scoredByPlayer[p.id];

        if (result) {
            const outcome =
                result.diff === 0 || result.rank === 1 ? "correct" : "partial";
            const nextStreak =
                outcome === "correct" ? (p.streak ?? 0) + 1 : 0;
            updatedPlayers[p.id] = {
                score: p.score + result.earned,
                streak: nextStreak,
            };
            updatedGuesses[p.id] = {
                status: outcome,
                outcome,
                pointsEarned: result.earned,
                year: result.guessedYear,
                yearDiff: result.diff,
                yearRank: result.rank,
            };
        } else if (g?.status === "skipped") {
            updatedPlayers[p.id] = { score: p.score, streak: 0 };
            updatedGuesses[p.id] = {
                status: "skipped",
                outcome: "skipped",
                pointsEarned: 0,
            };
        } else {
            updatedPlayers[p.id] = { score: p.score, streak: 0 };
            updatedGuesses[p.id] = {
                status: "timeout",
                outcome: "timeout",
                pointsEarned: 0,
            };
        }
    }

    return { updatedPlayers, updatedGuesses };
}

export function scoreStandardRound({
    players,
    guesses,
    currentTrack,
    snippetIndex,
    isStepBasedMode,
    isChoiceMode,
    matchRule,
    isTurnBased,
    activePlayerId,
    firstWinnerId = null,
}) {
    const updatedPlayers = {};
    const updatedGuesses = {};

    for (const p of players) {
        if (isTurnBased && activePlayerId && p.id !== activePlayerId) {
            updatedPlayers[p.id] = { score: p.score, streak: p.streak ?? 0 };
            continue;
        }

        const g = guesses[p.id];
        let earned = 0;
        let outcome = "timeout";
        let partialType = null;

        if (firstWinnerId) {
            if (p.id === firstWinnerId) {
                earned = 1000;
                outcome = "correct";
            } else if (g?.status === "skipped") {
                outcome = "skipped";
            } else if (g?.title) {
                outcome = "wrong";
            }
        } else if (g?.status === "correct") {
            earned = g.pointsEarned ?? 0;
            outcome = "correct";
        } else if (g?.status === "skipped") {
            outcome = "skipped";
        } else if (isStepBasedMode && g?.status === "locked") {
            if (isGuessCorrect(g, currentTrack, { isChoiceMode, matchRule })) {
                earned = POINTS[snippetIndex];
                outcome = "correct";
            } else if (!isChoiceMode && matchRule === "exact") {
                if (isTitleMatch(g, currentTrack)) {
                    earned = Math.round(POINTS[snippetIndex] * 0.5);
                    outcome = "partial";
                    partialType = "song";
                } else if (isArtistMatch(g, currentTrack)) {
                    earned = Math.round(POINTS[snippetIndex] * 0.3);
                    outcome = "partial";
                    partialType = "artist";
                } else {
                    outcome = "wrong";
                }
            } else {
                outcome = "wrong";
            }
        } else if (g?.title) {
            outcome = "wrong";
        }

        const nextStreak = outcome === "correct" ? (p.streak ?? 0) + 1 : 0;

        updatedPlayers[p.id] = { score: p.score + earned, streak: nextStreak };
        updatedGuesses[p.id] = {
            status: outcome,
            outcome,
            pointsEarned: earned,
            partialType,
            snippetIndex: g?.snippetIndex ?? snippetIndex,
            submittedAt: g?.submittedAt ?? Date.now(),
        };
    }

    return { updatedPlayers, updatedGuesses };
}