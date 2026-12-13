export function norm(str = "") {
    return String(str)
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/[^a-z0-9äöå]/g, "");
}

export function isTitleMatch(guess, track) {
    const gTitle = norm(guess?.title);
    const tTitle = norm(track?.title);
    if (!gTitle || !tTitle) return false;
    return gTitle === tTitle;
}

export function isArtistMatch(guess, track) {
    const gArtist = norm(guess?.artist);
    const tArtist = norm(track?.artist);
    if (!gArtist || !tArtist) return false;
    return gArtist.includes(tArtist) || tArtist.includes(gArtist);
}

export function isExactMatch(guess, track) {
    if (!guess?.title || !track) return false;
    if (guess.trackId === track.trackId) return true;
    return isTitleMatch(guess, track) && isArtistMatch(guess, track);
}

export function isGuessCorrect(guess, track, { isChoiceMode = false, matchRule = "exact" } = {}) {
    if (!guess || !track) return false;
    if (guess.choiceId === "correct") return true;
    if (guess.trackId === track.trackId) return true;
    if (isChoiceMode) return isExactMatch(guess, track);
    if (matchRule === "song") return isTitleMatch(guess, track);
    if (matchRule === "artist") return isArtistMatch(guess, track);
    return isExactMatch(guess, track);
}
