<script>
  import { scale, fade } from "svelte/transition";
  import {
    Disc3,
    LogOut,
    Copy,
    Check,
    Users,
    Play,
    Plus,
    SlidersHorizontal,
    Crown,
    RotateCcw,
    X,
    Sparkles,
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
  } from "./lib/roomService.js";
  import {
    ROUND_OPTIONS,
    REGION_OPTIONS,
    GENRE_OPTIONS,
    FALLBACK_CATALOG,
    loadSongCatalog,
    filterSongs,
  } from "./lib/songCatalog.js";
  import { stopAudio } from "./lib/audioPlayer.js";
  import {
    getInviteRoomFromUrl,
    saveActiveSession,
    loadActiveSession,
    clearActiveSession,
  } from "./lib/sessionStorage.js";
  import { enableWakeLock, disableWakeLock } from "./lib/wakeAndAudio.js";
  import HostGame from "./lib/HostGame.svelte";
  import PlayerGame from "./lib/PlayerGame.svelte";
  import QrCode from "./lib/QrCode.svelte";

  function portal(node) {
    if (typeof document !== "undefined") {
      document.body.appendChild(node);
    }
    return {
      destroy() {
        if (node.parentNode) {
          node.parentNode.removeChild(node);
        }
      },
    };
  }

  const myId =
    localStorage.getItem("dg_id") ||
    (() => {
      const id = "u_" + Math.random().toString(36).slice(2, 9);
      localStorage.setItem("dg_id", id);
      return id;
    })();

  const DEFAULT_SETTINGS = {
    totalRounds: 10,
    gameMode: "classic",
    raceRule: "ranked",
    autoAdvance: false,
    matchRule: "exact",
    regions: ["finnish", "international"],
    genres: ["pop", "rock", "hiphop", "electronic", "metal"],
  };
  const setAutoAdvance = (enabled) => applySetting({ autoAdvance: enabled });
  const setMatchRule = (rule) => applySetting({ matchRule: rule });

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

  // Keep screen awake while in a room (and retry on first tap if browser required a gesture)
  $effect(() => {
    if (!roomCode) {
      disableWakeLock();
      return;
    }

    enableWakeLock();
    const reassertWakeLock = () => enableWakeLock();
    window.addEventListener("pointerdown", reassertWakeLock, { passive: true });
    window.addEventListener("keydown", reassertWakeLock, { passive: true });

    return () => {
      window.removeEventListener("pointerdown", reassertWakeLock);
      window.removeEventListener("keydown", reassertWakeLock);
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

  let settings = $derived(
    roomData?.meta?.settings ?? {
      totalRounds: 10,
      gameMode: "classic",
      raceRule: "ranked",
      regions: ["finnish", "international"],
      genres: ["pop", "rock", "hiphop", "electronic", "metal"],
    },
  );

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
          errorMsg = "Host closed the room.";
        }
        return;
      }

      if (role === "player" && (!data.players || !data.players[myId])) {
        clearLocalSession();
        errorMsg = "You were removed from the room.";
        return;
      }

      roomData = data;
    });

    return () => unsubscribe();
  });

  // Only reacts to roomCode and role changes (not keystrokes in playerNameInput)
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
    } catch (err) {
      errorMsg = "Could not create room.";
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
      errorMsg = "Enter a 4-letter room code.";
      return;
    }
    if (!cleanName) {
      errorMsg = "Enter your name.";
      return;
    }

    isLoading = true;
    try {
      const joinedCode = await joinRoom(cleanCode, myId, cleanName);
      localStorage.setItem("dg_player_name", cleanName);
      hostNameInput = cleanName;
      role = "player";
      roomCode = joinedCode;
    } catch (err) {
      errorMsg = err.message || "Could not join room.";
    } finally {
      isLoading = false;
    }
  }

  async function handleHostJoinAsPlayer(e) {
    e.preventDefault();
    const cleanName = hostNameInput.trim();
    if (!cleanName) return;
    await joinRoom(roomCode, myId, cleanName);
    localStorage.setItem("dg_player_name", cleanName);
    playerNameInput = cleanName;
    saveActiveSession({
      roomCode,
      role,
      myId,
      playerName: cleanName,
    });
    hostNameInput = "";
  }

  async function handleKickPlayer(targetId) {
    if (role !== "host" || !roomCode || targetId === myId) return;
    await kickPlayer(roomCode, targetId).catch(() => {});
  }

  async function applySetting(partial) {
    const merged = { ...settings, ...partial };
    saveSettingsLocally(merged);
    await updateRoomSettings(roomCode, partial);
  }

  const setRoundCount = (count) => applySetting({ totalRounds: count });
  const setGameMode = (mode) => applySetting({ gameMode: mode });
  const setRaceRule = (rule) => applySetting({ raceRule: rule });

  async function toggleFilter(key, id) {
    const current = settings[key] ?? [];
    const exists = current.includes(id);
    if (exists && current.length === 1) return;

    const next = exists
      ? current.filter((item) => item !== id)
      : [...current, id];
    await applySetting({ [key]: next });
  }

  async function handleStartGame() {
    if (!roomCode) return;
    await startGame(roomCode);
  }

  async function handlePlayAgain() {
    stopAudio();
    localStorage.removeItem(`dg_stats_${roomCode}`);
    await resetToLobby(roomCode, roomData?.players ?? {});
  }

  function copyCode() {
    navigator.clipboard?.writeText(roomCode);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  function clearLocalSession() {
    stopAudio();
    disableWakeLock();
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

<main class="container">
  <header class="top-header">
    <div class="brand">
      <div class="brand-icon">
        <Disc3 size={22} />
      </div>
      <h1>Drop<span>Guess</span></h1>
    </div>
    {#if roomCode}
      <button class="leave-pill" onclick={() => (showLeaveConfirm = true)}>
        <LogOut size={14} />
        <span>{roomCode}</span>
      </button>
    {/if}
  </header>

  {#if !roomCode}
    <section class="card" in:fade={{ duration: 150 }}>
      <h2>Join Room</h2>
      <form onsubmit={handleJoinRoom}>
        <input
          type="text"
          placeholder="ROOM CODE"
          maxlength="4"
          bind:value={joinCodeInput}
          class="code-input"
        />
        <input
          type="text"
          placeholder="Your name"
          maxlength="16"
          bind:this={playerNameEl}
          bind:value={playerNameInput}
        />
        <button type="submit" class="btn primary" disabled={isLoading}>
          {isLoading ? "Joining..." : "Join"}
        </button>
      </form>

      {#if errorMsg}
        <p class="error">{errorMsg}</p>
      {/if}

      <div class="divider"><span>or</span></div>

      <button
        class="btn secondary"
        onclick={handleHostRoom}
        disabled={isLoading}
      >
        <Plus size={18} />
        <span>Create Room (Host)</span>
      </button>
    </section>
  {:else if !roomData}
    <section class="card loader-card" in:fade={{ duration: 120 }}>
      <div class="spinner">
        <Disc3 size={34} />
      </div>
      <p class="loader-text">
        Connecting to room <strong>{roomCode}</strong>...
      </p>
    </section>
  {:else if gameStatus === "lobby"}
    <section class="card" in:fade={{ duration: 150 }}>
      <div class="room-banner">
        <span class="label">ROOM CODE</span>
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
        <span class="hint">{copied ? "Copied" : "Tap code or scan QR"}</span>
        <QrCode {roomCode} size={136} />
      </div>

      <div class="players-section">
        <div class="section-title">
          <Users size={14} />
          <h3>Players ({connectedPlayers.length})</h3>
        </div>
        {#if connectedPlayers.length === 0}
          <p class="empty">Waiting for players...</p>
        {:else}
          <ul class="player-list">
            {#each connectedPlayers as player (player.id)}
              <li
                class="player-chip"
                class:is-me={player.id === myId}
                transition:scale={{ duration: 180 }}
              >
                <span class="dot"></span>
                <span>{player.name}</span>
                {#if player.id === myId}
                  <span class="you-tag">You</span>
                {:else if role === "host"}
                  <button
                    type="button"
                    class="kick-btn"
                    onclick={() => handleKickPlayer(player.id)}
                    aria-label={`Remove ${player.name}`}
                    title="Remove player"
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
        <div class="settings-box">
          <div class="section-title">
            <SlidersHorizontal size={14} />
            <h3>Game Settings</h3>
          </div>

          <div class="setting-group">
            <span class="setting-label">Game Mode</span>
            <div class="chip-row two-col">
              <button
                type="button"
                class="chip"
                class:selected={(settings.gameMode ?? "classic") === "classic"}
                onclick={() => setGameMode("classic")}
              >
                Classic (1s–30s)
              </button>
              <button
                type="button"
                class="chip"
                class:selected={settings.gameMode === "race"}
                onclick={() => setGameMode("race")}
              >
                Speed Race (30s)
              </button>
            </div>
          </div>

          <div class="setting-group">
            <span class="setting-label">Auto-Play</span>
            <div class="chip-row two-col">
              <button
                type="button"
                class="chip"
                class:selected={!settings.autoAdvance}
                onclick={() => setAutoAdvance(false)}
              >
                Manual
              </button>
              <button
                type="button"
                class="chip"
                class:selected={Boolean(settings.autoAdvance)}
                onclick={() => setAutoAdvance(true)}
              >
                Auto
              </button>
            </div>
          </div>

          <div class="setting-group">
            <span class="setting-label">Match Rule</span>
            <div class="chip-row three-col">
              <button
                type="button"
                class="chip"
                class:selected={(settings.matchRule ?? "exact") === "exact"}
                onclick={() => setMatchRule("exact")}
              >
                Exact
              </button>
              <button
                type="button"
                class="chip"
                class:selected={settings.matchRule === "song"}
                onclick={() => setMatchRule("song")}
              >
                Song
              </button>
              <button
                type="button"
                class="chip"
                class:selected={settings.matchRule === "artist"}
                onclick={() => setMatchRule("artist")}
              >
                Artist
              </button>
            </div>
          </div>

          {#if settings.gameMode === "race"}
            <div class="setting-group">
              <span class="setting-label">Speed Race Rule</span>
              <div class="chip-row two-col">
                <button
                  type="button"
                  class="chip"
                  class:selected={(settings.raceRule ?? "ranked") === "ranked"}
                  onclick={() => setRaceRule("ranked")}
                >
                  Order of Finish
                </button>
                <button
                  type="button"
                  class="chip"
                  class:selected={settings.raceRule === "first"}
                  onclick={() => setRaceRule("first")}
                >
                  First Wins
                </button>
              </div>
            </div>
          {/if}

          <div class="setting-group">
            <span class="setting-label">Songs</span>
            <div class="chip-row rounds">
              {#each ROUND_OPTIONS as count}
                <button
                  type="button"
                  class="chip"
                  class:selected={settings.totalRounds === count}
                  onclick={() => setRoundCount(count)}
                >
                  {count}
                </button>
              {/each}
            </div>
          </div>

          <div class="setting-group">
            <span class="setting-label">Region</span>
            <div class="chip-row">
              {#each REGION_OPTIONS as opt}
                <button
                  type="button"
                  class="chip"
                  class:selected={settings.regions?.includes(opt.id)}
                  onclick={() => toggleFilter("regions", opt.id)}
                >
                  {opt.label}
                </button>
              {/each}
            </div>
          </div>

          <div class="setting-group">
            <span class="setting-label">Genres</span>
            <div class="chip-row">
              {#each GENRE_OPTIONS as opt}
                <button
                  type="button"
                  class="chip"
                  class:selected={settings.genres?.includes(opt.id)}
                  onclick={() => toggleFilter("genres", opt.id)}
                >
                  {opt.label}
                </button>
              {/each}
            </div>
          </div>

          <p class="pool-note">{matchingSongCount} songs in current pool</p>
        </div>

        {#if !isHostPlaying}
          <form class="host-join" onsubmit={handleHostJoinAsPlayer}>
            <input
              type="text"
              placeholder="Play as host (name)"
              maxlength="16"
              bind:value={hostNameInput}
            />
            <button type="submit" class="btn secondary join-inline">
              Join
            </button>
          </form>
        {/if}

        <button
          class="btn primary"
          onclick={handleStartGame}
          disabled={connectedPlayers.length === 0}
        >
          <Play size={18} fill="currentColor" />
          <span>Start Game</span>
        </button>
      {:else}
        <p class="waiting-msg">Waiting for host to start...</p>
      {/if}
    </section>
  {:else if gameStatus === "playing"}
    {#if role === "host"}
      <div class="host-play-stack">
        <HostGame {roomCode} {roomData} />
        {#if isHostPlaying && roomData?.currentRound?.phase !== "revealing"}
          <PlayerGame {roomCode} {roomData} {myId} showProgress={false} />
        {/if}
      </div>
    {:else}
      <PlayerGame {roomCode} {roomData} {myId} />
    {/if}
  {:else if gameStatus === "finished"}
    <section class="card" in:fade={{ duration: 180 }}>
      <div class="finish-header">
        <h2>Final Results</h2>
        <p class="muted">{settings.totalRounds} rounds played</p>
      </div>

      <div class="final-list">
        {#each rankedPlayers as p, i (p.id)}
          {@const badgeLabel = finalBadges[p.id]}
          <div class="final-row rank-{i + 1}" class:is-me={p.id === myId}>
            <div class="final-left">
              <span class="final-name">
                <span class="final-rank">
                  {#if i === 0}
                    <Crown size={16} />
                  {:else}
                    #{i + 1}
                  {/if}
                </span>
                {p.name}
              </span>
              {#if badgeLabel}
                <span class="highlight-badge">
                  <Sparkles size={11} />
                  <span>{badgeLabel}</span>
                </span>
              {/if}
            </div>
            <strong class="final-pts">{p.score} pts</strong>
          </div>
        {/each}
      </div>

      {#if role === "host"}
        <button class="btn primary" onclick={handlePlayAgain}>
          <RotateCcw size={16} />
          <span>Back to Lobby</span>
        </button>
      {:else}
        <p class="waiting-msg">Waiting for host...</p>
      {/if}
    </section>
  {/if}

  {#if showLeaveConfirm}
    <div class="modal-backdrop" use:portal transition:fade={{ duration: 120 }}>
      <div class="modal" transition:scale={{ duration: 150, start: 0.96 }}>
        <h3>{role === "host" ? "Close Room?" : "Leave Room?"}</h3>
        <p>
          {role === "host"
            ? "Closing the room will remove all players."
            : "Are you sure you want to leave?"}
        </p>
        <div class="modal-actions">
          <button
            class="btn secondary"
            onclick={() => (showLeaveConfirm = false)}
          >
            Cancel
          </button>
          <button class="btn danger" onclick={confirmLeaveRoom}>
            {role === "host" ? "Close Room" : "Leave"}
          </button>
        </div>
      </div>
    </div>
  {/if}
</main>

<style>
  .container {
    width: 100%;
    max-width: 460px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }

  .top-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1.25rem;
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
    background: var(--surface);
    color: #f87171;
    border: 1px solid rgba(239, 68, 68, 0.25);
    padding: 0.45rem 0.85rem;
    border-radius: 999px;
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    transition: background-color 0.15s ease;
  }

  .leave-pill:hover {
    background: rgba(239, 68, 68, 0.12);
  }

  h2,
  h3 {
    margin: 0;
    font-weight: 700;
  }

  h2 {
    font-size: 1.15rem;
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--muted);
  }

  .section-title h3 {
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .host-join {
    flex-direction: row;
    gap: 0.5rem;
  }

  .host-join input {
    flex: 1;
    min-width: 0;
  }

  .join-inline {
    width: auto;
    padding: 0 1.25rem;
  }

  .host-play-stack {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .code-input {
    text-transform: uppercase;
    letter-spacing: 0.3em;
    font-weight: 800;
    text-align: center;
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

  .room-banner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding-bottom: 1.1rem;
    border-bottom: 1px solid var(--border);
  }

  .label {
    font-size: 0.72rem;
    letter-spacing: 0.15em;
    color: var(--muted);
    font-weight: 600;
  }

  .code-display {
    background: rgba(7, 11, 20, 0.7);
    color: var(--accent);
    border: 1px solid rgba(56, 189, 248, 0.4);
    box-shadow: 0 0 24px -6px var(--accent-glow);
    border-radius: 14px;
    padding: 0.65rem 1.4rem;
    font-size: 2rem;
    font-weight: 800;
    letter-spacing: 0.22em;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    transition:
      transform 0.12s ease,
      border-color 0.15s ease;
  }

  .code-display:active {
    transform: scale(0.97);
  }

  .copy-icon {
    display: flex;
    opacity: 0.75;
    letter-spacing: 0;
  }

  .hint {
    font-size: 0.78rem;
    color: var(--muted);
  }

  .players-section {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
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
    background: var(--surface-2);
    border: 1px solid var(--border);
    padding: 0.45rem 0.75rem 0.45rem 0.85rem;
    border-radius: 999px;
    font-size: 0.9rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--success);
  }

  .player-chip.is-me {
    border-color: rgba(56, 189, 248, 0.45);
    background: rgba(56, 189, 248, 0.12);
  }

  .you-tag {
    font-size: 0.68rem;
    color: var(--accent);
    font-weight: 700;
  }

  .kick-btn {
    border: none;
    background: rgba(239, 68, 68, 0.14);
    color: #f87171;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    margin-left: 0.1rem;
  }

  .kick-btn:hover {
    background: rgba(239, 68, 68, 0.28);
  }

  .settings-box {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
    text-align: left;
  }

  .setting-group {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .setting-label {
    font-size: 0.78rem;
    color: var(--muted);
    font-weight: 600;
  }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .chip-row.rounds {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
  }

  .chip-row.two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .chip {
    padding: 0.45rem 0.75rem;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: rgba(7, 11, 20, 0.65);
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .chip.selected {
    background: rgba(56, 189, 248, 0.16);
    border-color: rgba(56, 189, 248, 0.5);
    color: var(--accent);
  }

  .pool-note {
    margin: 0;
    font-size: 0.78rem;
    color: var(--muted);
    text-align: right;
  }

  .finish-header {
    text-align: center;
  }

  .finish-header .muted {
    margin: 0.25rem 0 0;
    color: var(--muted);
    font-size: 0.88rem;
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
    gap: 0.75rem;
    background: rgba(7, 11, 20, 0.65);
    border: 1px solid var(--border);
    padding: 0.8rem 1rem;
    border-radius: 12px;
    font-size: 0.95rem;
  }

  .final-left {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .highlight-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    align-self: flex-start;
    margin-left: 1.85rem;
    padding: 0.16rem 0.55rem;
    border-radius: 999px;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.28);
    color: var(--accent);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .final-row.rank-1 {
    border-color: rgba(250, 204, 21, 0.4);
    background: rgba(250, 204, 21, 0.08);
  }

  .final-row.rank-1 .final-rank {
    color: #facc15;
  }

  .final-row.is-me {
    border-color: rgba(56, 189, 248, 0.45);
  }

  .final-name {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-weight: 600;
  }

  .final-rank {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    color: var(--muted);
    font-size: 0.84rem;
    font-weight: 700;
  }

  .final-pts {
    color: var(--accent);
    flex-shrink: 0;
  }

  .waiting-msg,
  .empty {
    color: var(--muted);
    font-size: 0.9rem;
    margin: 0;
    text-align: center;
  }

  .error {
    color: #f87171;
    margin: 0;
    font-size: 0.88rem;
    text-align: center;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    background: rgba(4, 7, 14, 0.8);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    z-index: 9999;
    overflow-y: auto;
  }

  .modal {
    background: var(--surface-solid);
    border: 1px solid var(--border-top);
    border-radius: var(--radius);
    padding: 1.5rem;
    max-width: 340px;
    width: 100%;
    margin: auto;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    text-align: center;
    box-shadow: 0 24px 48px rgba(0, 0, 0, 0.6);
  }

  .modal p {
    margin: 0;
    color: var(--muted);
    font-size: 0.92rem;
  }

  .modal-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    margin-top: 0.5rem;
  }

  .loader-card {
    align-items: center;
    justify-content: center;
    padding: 3rem 1.5rem;
    gap: 1rem;
    text-align: center;
  }

  .spinner {
    color: var(--accent);
    display: flex;
    animation: spin 1.1s linear infinite;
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

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .chip-row.three-col {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
  }
</style>
