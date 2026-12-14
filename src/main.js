import { mount } from "svelte";
import { registerSW } from "virtual:pwa-register";
import "./app.css";
import App from "./App.svelte";

const UPDATE_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const VISIBILITY_COOLDOWN_MS = 60 * 1000; // avoid spamming checks on rapid app switching

let lastUpdateCheck = Date.now();

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const checkForUpdate = () => {
      const now = Date.now();
      if (now - lastUpdateCheck < VISIBILITY_COOLDOWN_MS) return;
      lastUpdateCheck = now;
      registration.update().catch(() => { });
    };

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    });

    setInterval(() => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    }, UPDATE_INTERVAL_MS);
  },
});

const app = mount(App, {
  target: document.getElementById("app"),
});

export default app;