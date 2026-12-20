export const BREAKPOINTS = [1, 2, 4, 8, 15, 30];
export const POINTS = [1000, 800, 600, 400, 200, 100];
export const RACE_DURATION_S = 30;

export const LOWPASS_FREQS = [250, 500, 900, 1600, 3500, null];
export const LOWPASS_LABELS = [
    "250 Hz",
    "500 Hz",
    "900 Hz",
    "1.6 kHz",
    "3.5 kHz",
    "Clear",
];
export const LOWPASS_CLIP_S = 8;

export const BLUFF_SPOT_POINTS = 500;
export const BLUFF_FOOL_POINTS = 250;
export const YEAR_EXACT_BONUS = 200;

export const MIN_YEAR = 1950;
export const MAX_YEAR = new Date().getFullYear();

export const DECADE_PRESETS = [
    { label: "60s", year: 1965 },
    { label: "70s", year: 1975 },
    { label: "80s", year: 1985 },
    { label: "90s", year: 1995 },
    { label: "00s", year: 2005 },
    { label: "10s", year: 2015 },
    { label: "20s", year: 2022 },
];

export const DEFAULT_SETTINGS = {
    totalRounds: 10,
    gameMode: "classic",
    choiceCount: 4,
    choicePlayStyle: "steps",
    reverseInput: "choices",
    raceInput: "search",
    bluffDuration: 15,
    yearDuration: 15,
    raceRule: "ranked",
    autoAdvance: false,
    autoReplayDelay: 5,
    turnBased: false,
    remoteAudio: false,
    matchRule: "exact",
    regions: ["finnish", "international"],
    genres: ["pop", "rock", "hiphop", "electronic", "metal", "other"],
    decades: ["pre80s", "80s", "90s", "2000s", "2010s", "2020s"],
};
