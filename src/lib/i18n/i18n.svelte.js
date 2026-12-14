import en from "./en.js";
import fi from "./fi.js";

const DICTS = { en, fi };
const STORAGE_KEY = "dg_lang";

function detectInitialLang() {
    if (typeof window === "undefined") return "en";
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === "fi" || saved === "en") return saved;
        return navigator.language?.toLowerCase().startsWith("fi") ? "fi" : "en";
    } catch {
        return "en";
    }
}

let currentLang = $state(detectInitialLang());

export function getLang() {
    return currentLang;
}

export function setLang(lang) {
    if (lang !== "en" && lang !== "fi") return;
    currentLang = lang;
    try {
        localStorage.setItem(STORAGE_KEY, lang);
    } catch {
        // Ignore storage errors
    }
}

export function toggleLang() {
    setLang(currentLang === "fi" ? "en" : "fi");
}

export function t(key, params = null) {
    const dict = DICTS[currentLang] || en;
    let str = dict[key] ?? en[key] ?? key;
    if (params) {
        for (const [k, v] of Object.entries(params)) {
            str = str.replaceAll(`{${k}}`, String(v));
        }
    }
    return str;
}