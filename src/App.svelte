<script>
  import { scale, fade, fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import {
    Disc3,
    LogOut,
    Copy,
    Check,
    Users,
    Play,
    Plus,
    Crown,
    RotateCcw,
    X,
    Sparkles,
    AlertCircle,
  } from "lucide-svelte";
  import {
    createRoom,
    joinRoom,
    subscribeToRoom,
    startGame,
    reconnectToRoom,
    leaveRoomDb,
    kickPlayer,
    deleteRoom,
    updateRoomSettings,
    resetToLobby,
  } from "./lib/services/roomService.js";
  import {
    FALLBACK_CATALOG,
    loadSongCatalog,
    filterSongs,
  } from "./lib/game/songCatalog.js";
  import { stopAudio } from "./lib/services/audioPlayer.js";
  import {
    getInviteRoomFromUrl,
    saveActiveSession,
    loadActiveSession,
    clearActiveSession,
  } from "./lib/services/sessionStorage.js";
  import {
    enableWakeLock,
    disableWakeLock,
  } from "./lib/services/wakeAndAudio.js";
  import {
    hapticTap,
    hapticSelect,
    hapticConfirm,
    hapticWarning,
    hapticError,
  } from "./lib/services/haptics.js";
  import HostGame from "./lib/screens/HostGame.svelte";
  import PlayerGame from "./lib/screens/PlayerGame.svelte";
  import HostSettings from "./lib/screens/HostSettings.svelte";
  import QrCode from "./lib/ui/QrCode.svelte";
  import ConfirmModal from "./lib/ui/ConfirmModal.svelte";
  import { DEFAULT_SETTINGS } from "./lib/game/constants.js";
  import { getLang, toggleLang, t } from "./lib/i18n/i18n.svelte.js";

  const myId =
    localStorage.getItem("dg_id") ||
    (() => {
      const id = "u_" + Math.random().toString(36).slice(2, 9);
      localStorage.setItem("dg_id", id);
      return id;
    })();

  function loadSavedSettings() {
    try {
      const raw = localStorage.getItem("dg_host_settings");
      return raw
        ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
        : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  function saveSettingsLocally(nextSettings) {
    try {
      localStorage.setItem("dg_host_settings", JSON.stringify(nextSettings));
    } catch {
      // Ignore storage errors
    }
  }

  // Check for ?room=XXXX invite link first, otherwise restore active session
  const inviteRoomCode = getInviteRoomFromUrl();
  const existingSession = loadActiveSession();
  const hasDifferentInvite =
    Boolean(inviteRoomCode) && existingSession?.roomCode !== inviteRoomCode;

  if (hasDifferentInvite) {
    clearActiveSession();
    localStorage.removeItem("dg_room");
    localStorage.removeItem("dg_role");
  }

  const initialSession = hasDifferentInvite ? null : existingSession;
  const savedPlayerName =
    initialSession?.playerName || localStorage.getItem("dg_player_name") || "";

  let role = $state(
    initialSession?.role ||
      (!hasDifferentInvite ? localStorage.getItem("dg_role") : null) ||
      null,
  );
  let roomCode = $state(
    initialSession?.roomCode ||
      (!hasDifferentInvite ? localStorage.getItem("dg_room") : "") ||
      "",
  );
  let roomData = $state(null);
  let catalog = $state(FALLBACK_CATALOG);

  let joinCodeInput = $state(inviteRoomCode || "");
  let playerNameInput = $state(savedPlayerName);
  let hostNameInput = $state(savedPlayerName);
  let playerNameEl = $state(null);
  let errorMsg = $state("");
  let isLoading = $state(false);
  let copied = $state(false);
  let showLeaveConfirm = $state(false);
  let startNotice = $state("");
  let startNoticeTimer;

  // Remember typed player/host name without auto-joining
  $effect(() => {
    const trimmed = playerNameInput.trim();
    if (trimmed) {
      try {
        localStorage.setItem("dg_player_name", trimmed);
      } catch {
        // Ignore storage errors
      }
    }
  });

  $effect(() => {
    const trimmed = hostNameInput.trim();
    if (trimmed) {
      try {
        localStorage.setItem("dg_player_name", trimmed);
      } catch {
        // Ignore storage errors
      }
    }
  });

  $effect(() => {
    loadSongCatalog().then((loaded) => {
      catalog = loaded;
    });
  });

  // Focus the name input automatically when arriving via a QR code / invite link
  $effect(() => {
    if (!roomCode && inviteRoomCode && playerNameEl) {
      playerNameEl.focus();
    }
  });

  // Keep screen awake while in a room
  $effect(() => {
    if (!roomCode) {
      disableWakeLock();
      return;
    }

    enableWakeLock();
    const onFirstGesture = () => {
      enableWakeLock();
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
    window.addEventListener("pointerdown", onFirstGesture, { passive: true });
    window.addEventListener("keydown", onFirstGesture, { passive: true });

    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
      disableWakeLock();
    };
  });

  let players = $derived(
    roomData?.players
      ? Object.entries(roomData.players).map(([id, data]) => ({ id, ...data }))
      : [],
  );

  let connectedPlayers = $derived(players.filter((p) => p.connected));
  let rankedPlayers = $derived([...players].sort((a, b) => b.score - a.score));
  let gameStatus = $derived(roomData?.meta?.status ?? "lobby");
  let finalBadges = $derived(roomData?.meta?.highlights?.badges ?? {});
  let isHostPlaying = $derived(
    role === "host" && Boolean(roomData?.players?.[myId]),
  );
  let showFixedStartBar = $derived(
    Boolean(roomCode && roomData && gameStatus === "lobby" && role === "host"),
  );

  let settings = $derived(roomData?.meta?.settings ?? DEFAULT_SETTINGS);
  let matchingSongCount = $derived(filterSongs(settings, catalog).length);

  $effect(() => {
    if (!roomCode) {
      roomData = null;
      return;
    }

    const unsubscribe = subscribeToRoom(roomCode, (data) => {
      if (data === null) {
        const wasPlayer = role === "player";
        clearLocalSession();
        if (wasPlayer) {
          errorMsg = t("error.hostClosed");
        }
        return;
      }

      if (role === "player" && (!data.players || !data.players[myId])) {
        clearLocalSession();
        errorMsg = t("error.removed");
        return;
      }

      roomData = data;
    });

    return () => unsubscribe();
  });

  $effect(() => {
    if (roomCode && role) {
      localStorage.setItem("dg_room", roomCode);
      localStorage.setItem("dg_role", role);
      saveActiveSession({
        roomCode,
        role,
        myId,
        playerName: localStorage.getItem("dg_player_name") || "",
      });

      reconnectToRoom(roomCode, myId, role).then((exists) => {
        if (!exists) clearLocalSession();
      });
    } else {
      localStorage.removeItem("dg_room");
      localStorage.removeItem("dg_role");
      clearActiveSession();
    }
  });

  async function handleHostRoom() {
    errorMsg = "";
    isLoading = true;
    try {
      const code = await createRoom(myId, loadSavedSettings());
      role = "host";
      roomCode = code;
      hapticConfirm();
    } catch (err) {
      errorMsg = t("error.createFailed");
      hapticError();
      console.error(err);
    } finally {
      isLoading = false;
    }
  }

  async function handleJoinRoom(e) {
    e.preventDefault();
    errorMsg = "";

    const cleanCode = joinCodeInput.trim().toUpperCase();
    const cleanName = playerNameInput.trim();

    if (cleanCode.length !== 4) {
      errorMsg = t("error.invalidCode");
      hapticError();
      return;
    }
    if (!cleanName) {
      errorMsg = t("error.enterName");
      hapticError();
      return;
    }
    isLoading = true;
    try {
      const joinedCode = await joinRoom(cleanCode, myId, cleanName);
      localStorage.setItem("dg_player_name", cleanName);
      hostNameInput = cleanName;
      role = "player";
      roomCode = joinedCode;
      hapticConfirm();
    } catch (err) {
      errorMsg =
        err?.message === "Room not found!"
          ? t("error.roomNotFound")
          : t("error.joinFailed");
      hapticError();
    } finally {
      isLoading = false;
    }
  }

  async function handleHostJoinAsPlayer(e) {
    e.preventDefault();
    const cleanName = hostNameInput.trim();
    if (!cleanName) {
      hapticError();
      return;
    }
    await joinRoom(roomCode, myId, cleanName);
    localStorage.setItem("dg_player_name", cleanName);
    playerNameInput = cleanName;
    saveActiveSession({
      roomCode,
      role,
      myId,
      playerName: cleanName,
    });
    hapticConfirm();
  }

  async function handleKickPlayer(targetId) {
    if (role !== "host" || !roomCode || targetId === myId) return;
    hapticWarning();
    await kickPlayer(roomCode, targetId).catch(() => {});
  }

  async function applySetting(partial) {
    const merged = { ...settings, ...partial };
    saveSettingsLocally(merged);
    await updateRoomSettings(roomCode, partial);
  }

  async function handleStartGame() {
    if (!roomCode) return;

    if (connectedPlayers.length === 0) {
      hapticError();
      startNotice = t("lobby.needPlayers");
      clearTimeout(startNoticeTimer);
      startNoticeTimer = setTimeout(() => {
        startNotice = "";
      }, 2600);
      return;
    }

    startNotice = "";
    hapticConfirm();
    await startGame(roomCode);
  }

  async function handlePlayAgain() {
    hapticSelect();
    stopAudio();
    localStorage.removeItem(`dg_stats_${roomCode}`);
    await resetToLobby(roomCode, roomData?.players ?? {});
  }

  function copyCode() {
    navigator.clipboard?.writeText(roomCode);
    hapticConfirm();
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  function clearLocalSession() {
    stopAudio();
    disableWakeLock();
    clearTimeout(startNoticeTimer);
    startNotice = "";
    if (roomCode) {
      localStorage.removeItem(`dg_track_${roomCode}`);
      localStorage.removeItem(`dg_stats_${roomCode}`);
    }
    localStorage.removeItem("dg_room");
    localStorage.removeItem("dg_role");
    clearActiveSession();
    role = null;
    roomCode = "";
    roomData = null;
    showLeaveConfirm = false;
  }

  async function confirmLeaveRoom() {
    hapticWarning();
    const currentCode = roomCode;
    const currentRole = role;
    clearLocalSession();
    errorMsg = "";

    if (currentCode) {
      if (currentRole === "host") {
        await deleteRoom(currentCode).catch(() => {});
      } else {
        await leaveRoomDb(currentCode, myId).catch(() => {});
      }
    }
  }
</script>

<main class="container" class:has-fixed-bar={showFixedStartBar}>
  <header class="top-header">
    <div class="brand">
      <div class="brand-icon">
        <Disc3 size={22} />
      </div>
      <h1>Drop<span>Guess</span></h1>
    </div>

    <div class="header-actions">
      <button
        type="button"
        class="lang-btn"
        onclick={() => {
          hapticTap();
          toggleLang();
        }}
        aria-label={t("app.switchLang")}
      >
        {getLang().toUpperCase()}
      </button>

      {#if roomCode}
        <button
          class="leave-pill"
          onclick={() => {
            hapticTap();
            showLeaveConfirm = true;
          }}
        >
          <LogOut size={14} />
          <span>{t("app.leave")}</span>
        </button>
      {/if}
    </div>
  </header>

  {#if !roomCode}
    <section class="card" in:fly={{ y: 8, duration: 180, easing: cubicOut }}>
      <h2>{t("lobby.joinGame")}</h2>
      <form onsubmit={handleJoinRoom}>
        <input
          type="text"
          placeholder={t("lobby.roomCode")}
          maxlength="4"
          autocapitalize="characters"
          autocomplete="off"
          spellcheck="false"
          bind:value={joinCodeInput}
          class="code-input"
        />
        <input
          type="text"
          placeholder={t("lobby.yourName")}
          maxlength="16"
          bind:this={playerNameEl}
          bind:value={playerNameInput}
        />
        <button type="submit" class="btn primary" disabled={isLoading}>
          {isLoading ? "..." : t("lobby.joinGame")}
        </button>
      </form>

      {#if errorMsg}
        <p class="error">{errorMsg}</p>
      {/if}

      <div class="divider"><span>{t("lobby.or")}</span></div>

      <button
        class="btn secondary"
        onclick={handleHostRoom}
        disabled={isLoading}
      >
        <Plus size={18} />
        <span>{t("lobby.hostGame")}</span>
      </button>
    </section>
  {:else if !roomData}
    <section class="card loader-card" in:fade={{ duration: 120 }}>
      <div class="spinner">
        <Disc3 size={34} />
      </div>
      <p class="loader-text">
        {t("lobby.connecting")} <strong>{roomCode}</strong>...
      </p>
    </section>
  {:else if gameStatus === "lobby"}
    <section class="card" in:fly={{ y: 8, duration: 180, easing: cubicOut }}>
      <div class="room-banner">
        <span class="label">{t("lobby.roomCode").toUpperCase()}</span>
        <button class="code-display" onclick={copyCode}>
          <span>{roomCode}</span>
          <span class="copy-icon">
            {#if copied}
              <Check size={18} />
            {:else}
              <Copy size={18} />
            {/if}
          </span>
        </button>
        <span class="hint">
          {copied ? t("lobby.copied") : t("lobby.tapOrScan")}
        </span>
        <QrCode {roomCode} size={136} />
      </div>

      <div
        class="players-section"
        class:has-players={connectedPlayers.length > 0}
      >
        <div class="players-header">
          <div class="section-title">
            <Users size={15} />
            <h3>{t("lobby.players")}</h3>
          </div>
          <span class="player-count-pill">
            {connectedPlayers.length}
          </span>
        </div>

        {#if connectedPlayers.length === 0}
          <p class="empty">{t("lobby.waitingPlayers")}</p>
        {:else}
          <ul class="player-list">
            {#each connectedPlayers as player (player.id)}
              <li
                class="player-chip"
                class:is-me={player.id === myId}
                transition:scale={{
                  duration: 160,
                  start: 0.9,
                  easing: cubicOut,
                }}
              >
                <span class="dot"></span>
                <span class="player-name">{player.name}</span>
                {#if player.id === myId}
                  <span class="you-tag">{t("game.you")}</span>
                {:else if role === "host"}
                  <button
                    type="button"
                    class="kick-btn"
                    onclick={() => handleKickPlayer(player.id)}
                    aria-label={`${t("lobby.removePlayer")}: ${player.name}`}
                    title={t("lobby.removePlayer")}
                  >
                    <X size={13} />
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      {#if role === "host"}
        <HostSettings
          {settings}
          {matchingSongCount}
          onApplySetting={applySetting}
        />

        {#if !isHostPlaying}
          <form class="host-join" onsubmit={handleHostJoinAsPlayer}>
            <input
              type="text"
              placeholder={t("lobby.yourName")}
              maxlength="16"
              bind:value={hostNameInput}
            />
            <button type="submit" class="btn secondary join-inline">
              {t("lobby.playAsPlayer")}
            </button>
          </form>
        {/if}
      {:else}
        <p class="waiting-msg">{t("lobby.waitingHost")}</p>
      {/if}
    </section>
  {:else if gameStatus === "playing"}
    {#if role === "host"}
      <div class="host-play-stack">
        <HostGame {roomCode} {roomData} {myId} />
        {#if isHostPlaying && roomData?.currentRound?.phase !== "revealing"}
          <PlayerGame {roomCode} {roomData} {myId} showProgress={false} />
        {/if}
      </div>
    {:else}
      <PlayerGame {roomCode} {roomData} {myId} />
    {/if}
  {:else if gameStatus === "finished"}
    <section class="card" in:fly={{ y: 12, duration: 200, easing: cubicOut }}>
      <div class="finish-header">
        <h2>{t("finish.title")}</h2>
        <p class="muted">
          {t("finish.roundsPlayed", { count: settings.totalRounds })}
        </p>
      </div>

      <div class="final-list">
        {#each rankedPlayers as p, i (p.id)}
          {@const badgeLabel = finalBadges[p.id]}
          {@const isMe = p.id === myId}
          <div class="final-row rank-{i + 1}" class:is-me={isMe}>
            <div class="final-left">
              <span class="final-name">
                <span class="final-rank">
                  {#if i === 0}
                    <Crown size={16} />
                  {:else}
                    #{i + 1}
                  {/if}
                </span>
                <span class="final-player-text">{p.name}</span>
                {#if isMe}
                  <span class="you-tag">{t("game.you")}</span>
                {/if}
              </span>
              {#if badgeLabel}
                <span class="highlight-badge">
                  <Sparkles size={11} />
                  <span>{badgeLabel}</span>
                </span>
              {/if}
            </div>
            <strong class="final-pts">{p.score} {t("finish.pts")}</strong>
          </div>
        {/each}
      </div>

      {#if role === "host"}
        <button class="btn primary" onclick={handlePlayAgain}>
          <RotateCcw size={16} />
          <span>{t("finish.backToLobby")}</span>
        </button>
      {:else}
        <p class="waiting-msg">{t("lobby.waitingHost")}</p>
      {/if}
    </section>
  {/if}

  {#if showFixedStartBar}
    <div class="fixed-start-bar">
      <div class="fixed-start-inner">
        {#if startNotice}
          <div
            class="start-toast"
            role="alert"
            in:scale={{ duration: 150, start: 0.94, easing: cubicOut }}
            out:fade={{ duration: 140 }}
          >
            <AlertCircle size={16} />
            <span>{startNotice}</span>
          </div>
        {/if}

        <button
          type="button"
          class="btn primary"
          class:is-inactive={connectedPlayers.length === 0}
          aria-disabled={connectedPlayers.length === 0}
          onclick={handleStartGame}
        >
          <Play size={18} fill="currentColor" />
          <span>{t("lobby.startGame")}</span>
        </button>
      </div>
    </div>
  {/if}

  <ConfirmModal
    open={showLeaveConfirm}
    title={role === "host" ? `${t("app.closeRoom")}?` : `${t("app.leave")}?`}
    message={role === "host"
      ? t("app.closeRoomConfirm")
      : t("app.leaveConfirm")}
    cancelLabel={t("app.cancel")}
    confirmLabel={role === "host" ? t("app.closeRoom") : t("app.leave")}
    confirmVariant="danger"
    onCancel={() => {
      hapticTap();
      showLeaveConfirm = false;
    }}
    onConfirm={confirmLeaveRoom}
  />
</main>

<style>
  .container {
    width: 100%;
    max-width: 460px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }

  .container.has-fixed-bar {
    padding-bottom: 6.5rem;
  }

  .top-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1.25rem;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .lang-btn {
    padding: 0.38rem 0.65rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    font-size: 0.74rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .lang-btn:active {
    border-color: rgba(56, 189, 248, 0.5);
    color: var(--accent);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .brand-icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: linear-gradient(
      135deg,
      rgba(56, 189, 248, 0.2),
      rgba(129, 140, 248, 0.2)
    );
    border: 1px solid rgba(56, 189, 248, 0.35);
    color: var(--accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .top-header h1 {
    font-size: 1.55rem;
    font-weight: 800;
    margin: 0;
    letter-spacing: -0.5px;
  }

  .top-header h1 span {
    color: var(--accent);
  }

  .leave-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    padding: 0.42rem 0.82rem;
    border-radius: 999px;
    border: 1px solid rgba(239, 68, 68, 0.42);
    background: rgba(239, 68, 68, 0.14);
    color: #f87171;
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color 0.15s ease,
      border-color 0.15s ease,
      transform 0.1s ease;
  }

  .leave-pill:active,
  .leave-pill:hover {
    background: rgba(239, 68, 68, 0.24);
    border-color: rgba(239, 68, 68, 0.65);
  }

  .leave-pill:active {
    transform: scale(0.96);
  }

  h2 {
    margin: 0;
    font-size: 1.2rem;
    text-align: center;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .code-input {
    font-family: var(--font-display);
    text-align: center;
    text-transform: uppercase;
    font-size: 1.45rem !important;
    font-weight: 700;
    letter-spacing: 0.32em;
    text-indent: 0.32em;
    min-height: 52px;
    border-color: rgba(56, 189, 248, 0.28);
  }

  .code-input::placeholder {
    font-family: var(--font-sans);
    font-size: 0.92rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-indent: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
    opacity: 0.8;
  }

  .code-input:focus {
    border-color: rgba(56, 189, 248, 0.7);
    box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.14);
  }

  .divider {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    color: var(--muted);
    font-size: 0.8rem;
  }

  .divider::before,
  .divider::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .error {
    margin: 0;
    color: #f87171;
    font-size: 0.85rem;
    text-align: center;
    font-weight: 600;
  }

  .loader-card {
    align-items: center;
    justify-content: center;
    padding: 2.5rem 1.25rem;
    gap: 0.85rem;
  }

  .spinner {
    color: var(--accent);
    display: flex;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .loader-text {
    margin: 0;
    color: var(--muted);
    font-size: 0.92rem;
  }

  .loader-text strong {
    color: var(--text);
    letter-spacing: 0.08em;
  }

  .room-banner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    text-align: center;
  }

  .room-banner .label {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--muted);
  }

  .code-display {
    font-family: var(--font-display);
    display: inline-flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.5rem 1.15rem;
    border-radius: 14px;
    border: 1px solid rgba(56, 189, 248, 0.35);
    background: rgba(56, 189, 248, 0.1);
    color: var(--accent);
    font-size: 2rem;
    font-weight: 800;
    letter-spacing: 0.22em;
    cursor: pointer;
  }

  .copy-icon {
    display: inline-flex;
    opacity: 0.85;
  }

  .hint {
    font-size: 0.76rem;
    color: var(--muted);
    margin-bottom: 0.35rem;
  }

  .players-section {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border-radius: 14px;
    background: rgba(7, 11, 20, 0.58);
    border: 1px solid var(--border);
  }

  .players-section.has-players {
    border-color: rgba(56, 189, 248, 0.28);
    background: linear-gradient(
      180deg,
      rgba(56, 189, 248, 0.06),
      rgba(7, 11, 20, 0.58)
    );
  }

  .players-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--text);
  }

  .section-title h3 {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  .player-count-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    height: 22px;
    padding: 0 0.5rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.16);
    border: 1px solid rgba(56, 189, 248, 0.38);
    color: var(--accent);
    font-size: 0.76rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .empty {
    margin: 0;
    padding: 0.65rem 0.75rem;
    border-radius: 10px;
    border: 1px dashed rgba(148, 163, 184, 0.28);
    color: var(--muted);
    font-size: 0.85rem;
    text-align: center;
  }

  .waiting-msg {
    margin: 0;
    color: var(--muted);
    font-size: 0.88rem;
    text-align: center;
  }

  .player-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .player-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.48rem;
    padding: 0.48rem 0.82rem;
    border-radius: 999px;
    background: var(--surface-2);
    border: 1px solid rgba(148, 163, 184, 0.28);
    color: var(--text);
    font-size: 0.9rem;
    font-weight: 700;
  }

  .player-chip.is-me {
    border-color: rgba(56, 189, 248, 0.65);
    background: rgba(56, 189, 248, 0.16);
  }

  .player-name {
    line-height: 1.15;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4ade80;
    box-shadow: 0 0 8px rgba(74, 222, 128, 0.7);
    flex-shrink: 0;
  }

  .you-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.22);
    border: 1px solid rgba(56, 189, 248, 0.45);
    color: var(--accent);
    font-size: 0.65rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .kick-btn {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: none;
    background: rgba(148, 163, 184, 0.14);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    flex-shrink: 0;
  }

  .kick-btn:hover,
  .kick-btn:active {
    background: rgba(239, 68, 68, 0.2);
    color: #f87171;
  }

  .host-join {
    flex-direction: row;
    gap: 0.5rem;
  }

  .join-inline {
    width: auto;
    white-space: nowrap;
    padding: 0 1rem;
  }

  .host-play-stack {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .fixed-start-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 40;
    padding: 0.75rem 1rem max(0.85rem, env(safe-area-inset-bottom));
    pointer-events: none;
  }

  .fixed-start-inner {
    width: 100%;
    max-width: 320px;
    margin: 0 auto;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .fixed-start-inner .btn {
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.55);
  }

  .fixed-start-inner .btn.is-inactive {
    background: #1e293b;
    color: #94a3b8;
    border-color: rgba(148, 163, 184, 0.35);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.65);
  }

  .start-toast {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    padding: 0.55rem 0.85rem;
    border-radius: 12px;
    background: rgba(15, 23, 42, 0.96);
    border: 1px solid rgba(239, 68, 68, 0.5);
    color: #fca5a5;
    font-size: 0.82rem;
    font-weight: 700;
    text-align: center;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.6);
  }

  .finish-header {
    text-align: center;
  }

  .finish-header .muted {
    margin: 0.25rem 0 0;
    color: var(--muted);
    font-size: 0.86rem;
  }

  .final-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .final-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.6rem;
    padding: 0.75rem 0.95rem;
    border-radius: 12px;
    background: rgba(7, 11, 20, 0.65);
    border: 1px solid var(--border);
  }

  .final-row.rank-1 {
    border-color: rgba(250, 204, 21, 0.4);
    background: rgba(250, 204, 21, 0.08);
  }

  .final-row.rank-1 .final-rank {
    color: #facc15;
  }

  .final-row.is-me {
    border: 1.5px solid rgba(56, 189, 248, 0.75);
  }

  .final-left {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .final-name {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-weight: 700;
  }

  .final-rank {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    color: var(--muted);
    font-size: 0.84rem;
  }

  .highlight-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    align-self: flex-start;
    margin-left: 1.85rem;
    padding: 0.16rem 0.55rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.3);
    color: var(--accent);
    font-size: 0.72rem;
    font-weight: 700;
  }

  .final-pts {
    font-family: var(--font-display);
    color: var(--accent);
    font-size: 0.95rem;
    flex-shrink: 0;
  }
</style>
