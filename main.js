import init, { Chip8Emulator } from './emulator/pkg/emulator.js';
import { resolveGameProfile, createScoreState } from './game-profiles.js';
import { PongAI, SinglePlayerAI } from './ai-opponent.js';
import {
  fetchLeaderboard,
  submitHighScore,
  getPlayerName,
  setPlayerName,
  isSupabaseConfigured,
} from './supabase-client.js';

const SCREEN_WIDTH = 64;
const SCREEN_HEIGHT = 32;
const SCALE = 10;
const FRAME_INTERVAL = 1000 / 60;
const MAX_ROM_BYTES = 4096 - 512;
const CUSTOM_ROMS_STORAGE_KEY = 'chip8_wasm_custom_roms_v1';
const MAX_SAVED_CUSTOM_ROMS = 25;

const PALETTES = {
  'crt-green': { bg: '#07140b', fg: '#33ff66', accent: '#33ff66', accentSoft: 'rgba(51, 255, 102, 0.16)' },
  amber: { bg: '#160d04', fg: '#ffb000', accent: '#ffb000', accentSoft: 'rgba(255, 176, 0, 0.18)' },
  gameboy: { bg: '#0f380f', fg: '#9bbc0f', accent: '#9bbc0f', accentSoft: 'rgba(155, 188, 15, 0.18)' },
  mono: { bg: '#0c0c0e', fg: '#f2f4f8', accent: '#f2f4f8', accentSoft: 'rgba(242, 244, 248, 0.16)' },
};

const KEYPAD_LAYOUT = [
  { hex: 0x1, label: '1', qwerty: '1' },
  { hex: 0x2, label: '2', qwerty: '2' },
  { hex: 0x3, label: '3', qwerty: '3' },
  { hex: 0xC, label: 'C', qwerty: '4' },
  { hex: 0x4, label: '4', qwerty: 'Q' },
  { hex: 0x5, label: '5', qwerty: 'W' },
  { hex: 0x6, label: '6', qwerty: 'E' },
  { hex: 0xD, label: 'D', qwerty: 'R' },
  { hex: 0x7, label: '7', qwerty: 'A' },
  { hex: 0x8, label: '8', qwerty: 'S' },
  { hex: 0x9, label: '9', qwerty: 'D' },
  { hex: 0xE, label: 'E', qwerty: 'F' },
  { hex: 0xA, label: 'A', qwerty: 'Z' },
  { hex: 0x0, label: '0', qwerty: 'X' },
  { hex: 0xB, label: 'B', qwerty: 'C' },
  { hex: 0xF, label: 'F', qwerty: 'V' },
];

const HEX_KEY_MAP = Object.fromEntries(
  KEYPAD_LAYOUT.map(({ qwerty, hex }) => [qwerty.toLowerCase(), hex])
);

const PONG_2P_KEYS = {
  '1': 0x1,
  w: 0x1,
  q: 0x4,
  s: 0x4,
  arrowup: 0xC,
  '4': 0xC,
  arrowdown: 0xD,
  r: 0xD,
};

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readCustomRoms() {
  try {
    const raw = localStorage.getItem(CUSTOM_ROMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCustomRoms(list) {
  try {
    localStorage.setItem(CUSTOM_ROMS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

async function start() {
  const wasm = await init();
  const emu = new Chip8Emulator();
  const pongAi = new PongAI('medium');
  const singlePlayerAi = new SinglePlayerAI();

  // DOM References
  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');
  const romSelect = document.getElementById('rom-select');
  const customRomsGroup = document.getElementById('custom-roms-group');
  const addRomBtn = document.getElementById('add-rom-btn');
  const clearCustomRomsBtn = document.getElementById('clear-custom-roms-btn');
  const romFileInput = document.getElementById('rom-file');
  const romStatusEl = document.getElementById('rom-status');
  const romNameEl = document.getElementById('rom-name');
  const romSizeEl = document.getElementById('rom-size');
  const dropZone = document.getElementById('drop-zone');

  const modeSwitch = document.getElementById('mode-switch');
  const modeButtons = [...document.querySelectorAll('.mode-btn')];
  const gameTypeBadge = document.getElementById('game-type-badge');
  const pauseBtn = document.getElementById('pause-btn');
  const resetBtn = document.getElementById('reset-btn');
  const muteBtn = document.getElementById('mute-btn');
  const settingsBtn = document.getElementById('settings-btn');
  const closeDrawerBtn = document.getElementById('close-drawer-btn');
  const settingsDrawer = document.getElementById('settings-drawer');
  const drawerBackdrop = document.getElementById('drawer-backdrop');

  const speedSlider = document.getElementById('speed-slider');
  const speedValueEl = document.getElementById('speed-value');
  const hzValueEl = document.getElementById('hz-value');
  const paletteSelect = document.getElementById('palette-select');

  const hudScoreEl = document.getElementById('hud-score');
  const hudBestEl = document.getElementById('hud-best');
  const hudHighEl = document.getElementById('hud-high');
  const spAiControlsEl = document.getElementById('sp-ai-controls');
  const spAiOnBtn = document.getElementById('sp-ai-on-btn');
  const spAiOffBtn = document.getElementById('sp-ai-off-btn');
  const aiControlsEl = document.getElementById('ai-controls');
  const aiDifficultySelect = document.getElementById('ai-difficulty');
  const p2ControlsBar = document.getElementById('p2-controls-bar');
  const flipP2Btn = document.getElementById('flip-p2-btn');
  const padToggleBar = document.getElementById('pad-toggle-bar');
  const padLayoutBtn = document.getElementById('pad-layout-btn');

  const arcadeStage = document.getElementById('arcade-stage');
  const leftDock = document.getElementById('left-dock');
  const rightDock = document.getElementById('right-dock');
  const portraitDeck = document.getElementById('portrait-deck');

  const playerNameInput = document.getElementById('player-name-input');
  const saveScoreBtn = document.getElementById('save-score-btn');
  const refreshScoresBtn = document.getElementById('refresh-scores-btn');
  const scoreSubmitMsg = document.getElementById('score-submit-msg');
  const leaderboardList = document.getElementById('leaderboard-list');
  const dbSourceBadge = document.getElementById('db-source-badge');

  // Emulator & UI State
  let activeRomBytes = null;
  let activeRomName = '';
  let activeRomSource = '';
  let currentProfile = resolveGameProfile('Space Invaders', new Uint8Array());
  let scoreState = createScoreState();
  let currentScore = 0;
  let sessionBest = 0;
  let remoteHighScore = 0;
  let lastAutoSubmittedScore = 0;

  let playMode = '1p'; // '1p' | '2p' | 'ai'
  let spAiEnabled = true; // Single-player AI mode is ON by default
  let padLayout = 'arcade';
  let flipP2 = false;
  let isPaused = false;
  let isMuted = false;
  let cyclesPerFrame = Number(speedSlider.value) || 10;
  let currentPalette = PALETTES[paletteSelect.value] || PALETTES['crt-green'];

  // Multi-touch & Keyboard State
  const pointerKeys = new Map(); // pointerId -> hex
  const keyboardKeys = new Map(); // lowerKey -> hex
  const aiHeldKeys = new Set(); // hex keys driven by AI
  const keyButtonsMap = new Map(); // hex -> Set<HTMLButtonElement>

  // Web Audio
  let audioCtx = null;
  let gainNode = null;
  let isAudioPlaying = false;

  playerNameInput.value = getPlayerName();

  function renderCustomRomsMenu(selectedValue = null) {
    const saved = readCustomRoms();
    customRomsGroup.innerHTML = '';
    customRomsGroup.classList.toggle('hidden', saved.length === 0);

    for (const item of saved) {
      const opt = document.createElement('option');
      opt.value = `custom:${item.name}`;
      opt.textContent = item.name;
      customRomsGroup.appendChild(opt);
    }

    if (selectedValue) {
      romSelect.value = selectedValue;
    }
  }

  function saveCustomRom(name, bytes) {
    const saved = readCustomRoms().filter((r) => r.name !== name);
    saved.unshift({
      name,
      size: bytes.byteLength,
      base64: bytesToBase64(bytes),
    });
    writeCustomRoms(saved.slice(0, MAX_SAVED_CUSTOM_ROMS));
    renderCustomRomsMenu(`custom:${name}`);
  }

  function ensureAudio() {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      audioCtx = new Ctor();
      const osc = audioCtx.createOscillator();
      gainNode = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = 440;
      gainNode.gain.value = 0;
      osc.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      osc.start();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function setBuzzer(on) {
    if (!audioCtx || !gainNode || on === isAudioPlaying) return;
    isAudioPlaying = on;
    const now = audioCtx.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setTargetAtTime(on ? 0.08 : 0, now, 0.005);
  }

  function syncAudio() {
    const shouldBeep = !isMuted && !isPaused && activeRomBytes !== null && emu.is_beeping();
    setBuzzer(shouldBeep);
  }

  function getDisplayView() {
    return new Uint8Array(wasm.memory.buffer, emu.display_ptr(), emu.display_len());
  }

  function getRamView() {
    return new Uint8Array(wasm.memory.buffer, emu.ram_ptr(), emu.ram_len());
  }

  function applyPalette(key) {
    currentPalette = PALETTES[key] || PALETTES['crt-green'];
    document.documentElement.style.setProperty('--accent', currentPalette.accent);
    document.documentElement.style.setProperty('--accent-soft', currentPalette.accentSoft);
    renderDisplay();
  }

  function renderDisplay() {
    const displayView = getDisplayView();
    ctx.fillStyle = currentPalette.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = currentPalette.fg;
    for (let y = 0; y < SCREEN_HEIGHT; y++) {
      const rowOffset = y * SCREEN_WIDTH;
      for (let x = 0; x < SCREEN_WIDTH; x++) {
        if (displayView[rowOffset + x] !== 0) {
          ctx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
        }
      }
    }
  }

  function registerKeyButton(hex, btn) {
    if (!keyButtonsMap.has(hex)) {
      keyButtonsMap.set(hex, new Set());
    }
    keyButtonsMap.get(hex).add(btn);
  }

  function isHexPressed(hex) {
    for (const h of keyboardKeys.values()) {
      if (h === hex) return true;
    }
    for (const h of pointerKeys.values()) {
      if (h === hex) return true;
    }
    return aiHeldKeys.has(hex);
  }

  function syncAiHighlights(activeSet) {
    aiHeldKeys.clear();
    for (const hex of activeSet) {
      aiHeldKeys.add(hex);
    }
    for (const [hex, buttons] of keyButtonsMap.entries()) {
      const pressed = isHexPressed(hex);
      for (const btn of buttons) {
        btn.classList.toggle('active', pressed);
        btn.setAttribute('aria-pressed', String(pressed));
      }
    }
  }

  function syncHexKey(hex) {
    if (playMode === 'ai' && (hex === 0xC || hex === 0xD)) {
      return;
    }
    const pressed = isHexPressed(hex);
    emu.set_key(hex, pressed);
    const buttons = keyButtonsMap.get(hex);
    if (buttons) {
      for (const btn of buttons) {
        btn.classList.toggle('active', pressed);
        btn.setAttribute('aria-pressed', String(pressed));
      }
    }
  }

  function releaseAllKeys() {
    keyboardKeys.clear();
    pointerKeys.clear();
    aiHeldKeys.clear();
    pongAi.reset();
    singlePlayerAi.release(emu);
    singlePlayerAi.reset();
    for (let hex = 0; hex < 16; hex++) {
      emu.set_key(hex, false);
      const buttons = keyButtonsMap.get(hex);
      if (buttons) {
        for (const btn of buttons) {
          btn.classList.remove('active');
          btn.setAttribute('aria-pressed', 'false');
        }
      }
    }
  }

  function updateSpAiUi() {
    spAiOnBtn.classList.toggle('active', spAiEnabled);
    spAiOffBtn.classList.toggle('active', !spAiEnabled);
    spAiOnBtn.setAttribute('aria-pressed', String(spAiEnabled));
    spAiOffBtn.setAttribute('aria-pressed', String(!spAiEnabled));
  }

  function setSpAiEnabled(enabled) {
    spAiEnabled = enabled;
    if (!spAiEnabled) {
      singlePlayerAi.release(emu);
      syncAiHighlights(new Set());
    } else {
      singlePlayerAi.reset();
    }
    updateSpAiUi();
  }

  function handoverToUser() {
    if (playMode === '1p' && spAiEnabled) {
      setSpAiEnabled(false);
    }
  }

  function makeTouchButton({ label, subLabel = '', hex, className = 'touch-btn', disabled = false }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.dataset.hex = hex.toString(16).toUpperCase();
    btn.disabled = disabled;
    btn.setAttribute('aria-pressed', 'false');

    const mainSpan = document.createElement('span');
    mainSpan.textContent = label;
    btn.appendChild(mainSpan);

    if (subLabel) {
      const subSpan = document.createElement('span');
      subSpan.className = 'sub-key';
      subSpan.textContent = subLabel;
      btn.appendChild(subSpan);
    }

    if (!disabled) {
      registerKeyButton(hex, btn);

      const releasePointer = (e) => {
        if (pointerKeys.get(e.pointerId) === hex) {
          pointerKeys.delete(e.pointerId);
          syncHexKey(hex);
        }
      };

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        ensureAudio();
        handoverToUser();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event has no active pointerId
        }
        pointerKeys.set(e.pointerId, hex);
        syncHexKey(hex);
      });

      btn.addEventListener('pointerup', releasePointer);
      btn.addEventListener('pointercancel', releasePointer);
    } else {
      registerKeyButton(hex, btn);
    }

    return btn;
  }

  function buildHexKeypadElement() {
    const grid = document.createElement('div');
    grid.className = 'keypad-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '4x4 CHIP-8 keypad');

    for (const { hex, label, qwerty } of KEYPAD_LAYOUT) {
      grid.appendChild(
        makeTouchButton({
          label,
          subLabel: qwerty,
          hex,
          className: 'keypad-btn',
        })
      );
    }
    return grid;
  }

  function buildDpadElement(dpadCfg) {
    const hasUp = dpadCfg.up !== null && dpadCfg.up !== undefined;
    const hasDown = dpadCfg.down !== null && dpadCfg.down !== undefined;
    const hasLeft = dpadCfg.left !== null && dpadCfg.left !== undefined;
    const hasRight = dpadCfg.right !== null && dpadCfg.right !== undefined;

    if (!hasUp && !hasDown && (hasLeft || hasRight)) {
      const row = document.createElement('div');
      row.className = 'dpad-axis-row';
      if (hasLeft) {
        row.appendChild(makeTouchButton({ label: '◀', subLabel: dpadCfg.left.toString(16).toUpperCase(), hex: dpadCfg.left, className: 'arcade-btn arcade-btn-lg' }));
      }
      if (hasRight) {
        row.appendChild(makeTouchButton({ label: '▶', subLabel: dpadCfg.right.toString(16).toUpperCase(), hex: dpadCfg.right, className: 'arcade-btn arcade-btn-lg' }));
      }
      return row;
    }

    if ((hasUp || hasDown) && !hasLeft && !hasRight) {
      const col = document.createElement('div');
      col.className = 'dpad-axis-col';
      if (hasUp) {
        col.appendChild(makeTouchButton({ label: '▲', subLabel: dpadCfg.up.toString(16).toUpperCase(), hex: dpadCfg.up, className: 'arcade-btn arcade-btn-lg' }));
      }
      if (hasDown) {
        col.appendChild(makeTouchButton({ label: '▼', subLabel: dpadCfg.down.toString(16).toUpperCase(), hex: dpadCfg.down, className: 'arcade-btn arcade-btn-lg' }));
      }
      return col;
    }

    const cross = document.createElement('div');
    cross.className = 'dpad-cross';
    if (hasUp) cross.appendChild(makeTouchButton({ label: '▲', subLabel: dpadCfg.up.toString(16).toUpperCase(), hex: dpadCfg.up, className: 'arcade-btn dpad-up' }));
    if (hasLeft) cross.appendChild(makeTouchButton({ label: '◀', subLabel: dpadCfg.left.toString(16).toUpperCase(), hex: dpadCfg.left, className: 'arcade-btn dpad-left' }));
    const center = document.createElement('div');
    center.className = 'dpad-center';
    cross.appendChild(center);
    if (hasRight) cross.appendChild(makeTouchButton({ label: '▶', subLabel: dpadCfg.right.toString(16).toUpperCase(), hex: dpadCfg.right, className: 'arcade-btn dpad-right' }));
    if (hasDown) cross.appendChild(makeTouchButton({ label: '▼', subLabel: dpadCfg.down.toString(16).toUpperCase(), hex: dpadCfg.down, className: 'arcade-btn dpad-down' }));
    return cross;
  }

  function buildActionCluster(actions) {
    const cluster = document.createElement('div');
    cluster.className = 'action-cluster';
    for (const act of actions) {
      cluster.appendChild(
        makeTouchButton({
          label: act.label,
          subLabel: `${act.hex.toString(16).toUpperCase()} (${act.qwerty})`,
          hex: act.hex,
          className: 'arcade-btn action-btn',
        })
      );
    }
    return cluster;
  }

  function buildPlayerZone({ title, upHex, downHex, upSub, downSub, zoneClass, disabled = false, flipped = false }) {
    const zone = document.createElement('div');
    zone.className = `player-zone ${zoneClass}${flipped ? ' flipped' : ''}`;

    const header = document.createElement('div');
    header.className = 'zone-header';
    header.innerHTML = `<span>${title}</span><span>${disabled ? 'AI' : 'TOUCH'}</span>`;
    zone.appendChild(header);

    const pair = document.createElement('div');
    pair.className = 'paddle-pair';
    pair.appendChild(makeTouchButton({ label: 'UP', subLabel: upSub, hex: upHex, className: 'paddle-btn', disabled }));
    pair.appendChild(makeTouchButton({ label: 'DOWN', subLabel: downSub, hex: downHex, className: 'paddle-btn', disabled }));
    zone.appendChild(pair);

    return zone;
  }

  function updateModeBarVisibility() {
    const isMp = Boolean(currentProfile.supportsMultiplayer);
    modeSwitch.classList.toggle('hidden', !isMp);
    gameTypeBadge.classList.toggle('hidden', isMp);
    spAiControlsEl.classList.toggle('hidden', playMode !== '1p');
    aiControlsEl.classList.toggle('hidden', !(isMp && playMode === 'ai'));
    p2ControlsBar.classList.toggle('hidden', !(isMp && playMode === '2p'));
    padToggleBar.classList.toggle('hidden', playMode !== '1p');
  }

  function renderControllers() {
    keyButtonsMap.clear();
    leftDock.innerHTML = '';
    rightDock.innerHTML = '';
    portraitDeck.innerHTML = '';

    const isLandscapeMobile = window.matchMedia('(max-width: 960px) and (orientation: landscape)').matches;
    const isPortraitMobile = window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;

    updateModeBarVisibility();
    padLayoutBtn.textContent = padLayout === 'arcade' ? 'Hex Keypad' : 'Arcade Pad';

    if (currentProfile.supportsMultiplayer && (playMode === '2p' || playMode === 'ai')) {
      const mp = currentProfile.controls.multiplayer || {
        p1: { up: 0x1, down: 0x4 },
        p2: { up: 0xC, down: 0xD },
      };
      const isAi = playMode === 'ai';
      const p1Args = {
        title: 'PLAYER 1',
        upHex: mp.p1.up,
        downHex: mp.p1.down,
        upSub: '1 / W',
        downSub: 'Q / S',
        zoneClass: 'p1-zone',
      };
      const p2Args = {
        title: isAi ? 'P2 (CPU)' : 'PLAYER 2',
        upHex: mp.p2.up,
        downHex: mp.p2.down,
        upSub: isAi ? 'AI' : '↑ / 4',
        downSub: isAi ? 'AI' : '↓ / R',
        zoneClass: 'p2-zone',
        disabled: isAi,
        flipped: !isAi && flipP2,
      };

      if (isPortraitMobile) {
        const split = document.createElement('div');
        split.className = 'split-zones';
        split.appendChild(buildPlayerZone(p1Args));
        split.appendChild(buildPlayerZone(p2Args));
        portraitDeck.appendChild(split);
      } else {
        leftDock.appendChild(buildPlayerZone(p1Args));
        rightDock.appendChild(buildPlayerZone(p2Args));
      }
      return;
    }

    // 1P Mode
    if (padLayout === 'hex') {
      if (isLandscapeMobile) {
        leftDock.appendChild(buildDpadElement(currentProfile.controls.arcade.dpad));
        rightDock.appendChild(buildHexKeypadElement());
      } else if (isPortraitMobile) {
        portraitDeck.appendChild(buildHexKeypadElement());
      } else {
        rightDock.appendChild(buildHexKeypadElement());
      }
      return;
    }

    // 1P Arcade Pad
    const arcadeCfg = currentProfile.controls.arcade;
    const actions = arcadeCfg.actions || [];
    if (isLandscapeMobile) {
      leftDock.appendChild(buildDpadElement(arcadeCfg.dpad));
      if (actions.length > 0) {
        rightDock.appendChild(buildActionCluster(actions));
      } else {
        rightDock.appendChild(buildHexKeypadElement());
      }
    } else {
      const pad = document.createElement('div');
      pad.className = 'arcade-pad';
      pad.appendChild(buildDpadElement(arcadeCfg.dpad));
      if (actions.length > 0) {
        pad.appendChild(buildActionCluster(actions));
      }
      if (isPortraitMobile) {
        portraitDeck.appendChild(pad);
      } else {
        rightDock.appendChild(pad);
      }
    }
  }

  function updateScoreHud() {
    hudScoreEl.textContent = String(currentScore);
    hudBestEl.textContent = String(sessionBest);
    hudHighEl.textContent = String(Math.max(remoteHighScore, sessionBest));
  }

  async function refreshLeaderboard() {
    const result = await fetchLeaderboard(currentProfile.id, 5);
    remoteHighScore = result.topScore || 0;
    dbSourceBadge.textContent = result.source === 'supabase' ? 'Supabase' : 'Local';
    dbSourceBadge.classList.toggle('pill-online', result.source === 'supabase');

    leaderboardList.innerHTML = '';
    if (!result.entries.length) {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent = isSupabaseConfigured()
        ? 'No scores recorded yet for this game.'
        : 'Local leaderboard empty (Supabase keys optional in supabase-config.js).';
      leaderboardList.appendChild(li);
    } else {
      for (const entry of result.entries) {
        const li = document.createElement('li');
        const nameSpan = document.createElement('span');
        nameSpan.textContent = `${entry.player_name} (${entry.mode || '1p'})`;
        const valSpan = document.createElement('strong');
        valSpan.textContent = String(entry.score);
        li.append(nameSpan, valSpan);
        leaderboardList.appendChild(li);
      }
    }
    updateScoreHud();
  }

  async function handleScoreSubmission(scoreToSubmit, isAuto = false) {
    const cleanScore = Math.max(0, Math.floor(scoreToSubmit));
    if (cleanScore <= 0 && isAuto) return;
    if (isAuto && cleanScore <= lastAutoSubmittedScore) return;

    const playerName = setPlayerName(playerNameInput.value);
    playerNameInput.value = playerName;

    const res = await submitHighScore({
      gameId: currentProfile.id,
      playerName,
      score: cleanScore,
      mode: playMode,
    });

    if (res.ok) {
      lastAutoSubmittedScore = Math.max(lastAutoSubmittedScore, cleanScore);
      scoreSubmitMsg.classList.remove('is-error');
      scoreSubmitMsg.textContent =
        res.source === 'supabase'
          ? `Saved ${cleanScore} to Supabase!`
          : `Saved ${cleanScore} locally.`;
      await refreshLeaderboard();
    } else {
      scoreSubmitMsg.classList.add('is-error');
      scoreSubmitMsg.textContent = `Supabase error (${res.error}); saved locally.`;
      await refreshLeaderboard();
    }
  }

  function showRomSuccess(name, byteLength, source) {
    romStatusEl.classList.remove('is-error');
    romNameEl.textContent = `${currentProfile.name} (${source})`;
    romSizeEl.textContent = `${byteLength.toLocaleString()} / ${MAX_ROM_BYTES.toLocaleString()} B`;
  }

  function showRomError(message) {
    romStatusEl.classList.add('is-error');
    romNameEl.textContent = message;
    romSizeEl.textContent = activeRomBytes ? `Active: ${activeRomName}` : 'No ROM';
  }

  function setPlayMode(nextMode) {
    const targetMode = currentProfile.supportsMultiplayer ? nextMode : '1p';
    if (playMode === 'ai' && targetMode !== 'ai') {
      emu.set_key(0xC, false);
      emu.set_key(0xD, false);
    }
    if (playMode === '1p' && targetMode !== '1p') {
      singlePlayerAi.release(emu);
    }
    playMode = targetMode;
    for (const btn of modeButtons) {
      btn.classList.toggle('active', btn.dataset.mode === playMode);
    }
    arcadeStage.classList.remove('mode-1p', 'mode-2p', 'mode-ai');
    arcadeStage.classList.add(`mode-${playMode}`);
    pongAi.setDifficulty(aiDifficultySelect.value);
    releaseAllKeys();
    renderControllers();
    updateSpAiUi();
  }

  let lastTime = performance.now();
  let accumulator = 0;

  function loadRomBytes(bytes, name, source) {
    if (bytes.byteLength > MAX_ROM_BYTES) {
      showRomError(`Error: "${name}" is ${bytes.byteLength.toLocaleString()} bytes (max ${MAX_ROM_BYTES.toLocaleString()}).`);
      return false;
    }

    const romCopy = new Uint8Array(bytes);
    try {
      emu.load_rom(romCopy);
    } catch (err) {
      showRomError(`Error loading "${name}": ${String(err)}`);
      return false;
    }

    const isSameRom = activeRomName === name;
    activeRomBytes = romCopy;
    activeRomName = name;
    activeRomSource = source;
    currentProfile = resolveGameProfile(name, romCopy);
    scoreState = createScoreState();
    currentScore = 0;

    if (!isSameRom) {
      sessionBest = 0;
      remoteHighScore = 0;
      lastAutoSubmittedScore = 0;
      scoreSubmitMsg.textContent = '';
    }

    if (!currentProfile.supportsMultiplayer && playMode !== '1p') {
      setPlayMode('1p');
    } else {
      releaseAllKeys();
      renderControllers();
    }

    accumulator = 0;
    lastTime = performance.now();
    setBuzzer(false);
    showRomSuccess(name, romCopy.byteLength, source);
    updateScoreHud();
    updateSpAiUi();
    renderDisplay();

    if (!isSameRom) {
      refreshLeaderboard();
    }
    return true;
  }

  async function loadBundledRom(url) {
    const filename = url.split('/').pop() || url;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        showRomError(`Error loading "${filename}" (HTTP ${res.status}).`);
        return;
      }
      const buffer = await res.arrayBuffer();
      loadRomBytes(new Uint8Array(buffer), filename, 'Bundled');
    } catch (err) {
      showRomError(`Error fetching "${filename}": ${err.message}`);
    }
  }

  function loadCustomRomByName(name) {
    const found = readCustomRoms().find((r) => r.name === name);
    if (!found) {
      showRomError(`Saved ROM "${name}" not found.`);
      return;
    }
    loadRomBytes(base64ToBytes(found.base64), found.name, 'My ROMs');
  }

  async function loadRomFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    ensureAudio();

    let lastLoadedName = null;
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        if (bytes.byteLength > MAX_ROM_BYTES) {
          showRomError(`Error: "${file.name}" is ${bytes.byteLength.toLocaleString()} bytes (max ${MAX_ROM_BYTES.toLocaleString()}).`);
          continue;
        }
        saveCustomRom(file.name, bytes);
        if (loadRomBytes(bytes, file.name, 'My ROMs')) {
          lastLoadedName = file.name;
        }
      } catch (err) {
        showRomError(`Error reading "${file.name}": ${err.message}`);
      }
    }

    if (lastLoadedName) {
      romSelect.value = `custom:${lastLoadedName}`;
    }
  }

  function setPaused(paused) {
    isPaused = paused;
    accumulator = 0;
    lastTime = performance.now();
    pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    pauseBtn.classList.toggle('active-toggle', isPaused);
    if (isPaused) {
      setBuzzer(false);
      singlePlayerAi.release(emu);
      if (playMode === 'ai') {
        emu.set_key(0xC, false);
        emu.set_key(0xD, false);
      }
    } else {
      syncAudio();
    }
  }

  function openDrawer(open) {
    settingsDrawer.classList.toggle('hidden', !open);
    drawerBackdrop.classList.toggle('hidden', !open);
    settingsBtn.setAttribute('aria-expanded', String(open));
    if (!open && settingsDrawer.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  // Event Listeners
  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      ensureAudio();
      setPlayMode(btn.dataset.mode);
      btn.blur();
    });
  });

  spAiOnBtn.addEventListener('click', () => {
    ensureAudio();
    setSpAiEnabled(true);
    spAiOnBtn.blur();
  });

  spAiOffBtn.addEventListener('click', () => {
    ensureAudio();
    setSpAiEnabled(false);
    spAiOffBtn.blur();
  });

  padLayoutBtn.addEventListener('click', () => {
    padLayout = padLayout === 'arcade' ? 'hex' : 'arcade';
    renderControllers();
    padLayoutBtn.blur();
  });

  flipP2Btn.addEventListener('click', () => {
    flipP2 = !flipP2;
    flipP2Btn.setAttribute('aria-pressed', String(flipP2));
    flipP2Btn.classList.toggle('active-toggle', flipP2);
    renderControllers();
    flipP2Btn.blur();
  });

  aiDifficultySelect.addEventListener('change', () => {
    pongAi.setDifficulty(aiDifficultySelect.value);
    aiDifficultySelect.blur();
  });

  addRomBtn.addEventListener('click', () => {
    romFileInput.click();
    addRomBtn.blur();
  });

  clearCustomRomsBtn.addEventListener('click', () => {
    writeCustomRoms([]);
    renderCustomRomsMenu();
    clearCustomRomsBtn.blur();
  });

  settingsBtn.addEventListener('click', () => openDrawer(settingsDrawer.classList.contains('hidden')));
  closeDrawerBtn.addEventListener('click', () => openDrawer(false));
  drawerBackdrop.addEventListener('click', () => openDrawer(false));

  pauseBtn.addEventListener('click', () => {
    ensureAudio();
    setPaused(!isPaused);
    pauseBtn.blur();
  });

  resetBtn.addEventListener('click', () => {
    ensureAudio();
    if (sessionBest > remoteHighScore && sessionBest > lastAutoSubmittedScore) {
      handleScoreSubmission(sessionBest, true);
    }
    if (activeRomBytes) {
      loadRomBytes(activeRomBytes, activeRomName, activeRomSource);
    }
    resetBtn.blur();
  });

  muteBtn.addEventListener('click', () => {
    ensureAudio();
    isMuted = !isMuted;
    muteBtn.textContent = isMuted ? 'Unmute Audio' : 'Mute Audio';
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.classList.toggle('active-toggle', isMuted);
    syncAudio();
    muteBtn.blur();
  });

  speedSlider.addEventListener('input', () => {
    cyclesPerFrame = Number(speedSlider.value);
    speedValueEl.textContent = String(cyclesPerFrame);
    hzValueEl.textContent = String(cyclesPerFrame * 60);
  });
  speedSlider.addEventListener('change', () => speedSlider.blur());

  paletteSelect.addEventListener('change', () => {
    applyPalette(paletteSelect.value);
    paletteSelect.blur();
  });

  romSelect.addEventListener('change', () => {
    ensureAudio();
    const val = romSelect.value;
    if (val.startsWith('custom:')) {
      loadCustomRomByName(val.slice('custom:'.length));
    } else if (val) {
      loadBundledRom(val);
    }
    romSelect.blur();
  });

  romFileInput.addEventListener('change', () => {
    if (romFileInput.files?.length) {
      loadRomFiles(romFileInput.files);
      romFileInput.value = '';
    }
    romFileInput.blur();
  });

  playerNameInput.addEventListener('change', () => {
    playerNameInput.value = setPlayerName(playerNameInput.value);
  });

  saveScoreBtn.addEventListener('click', () => {
    const bestToSave = Math.max(currentScore, sessionBest);
    handleScoreSubmission(bestToSave, false);
  });

  refreshScoresBtn.addEventListener('click', () => refreshLeaderboard());

  // Desktop Keyboard Input
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      openDrawer(settingsDrawer.classList.contains('hidden'));
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const lowerKey = e.key.toLowerCase();
    if (e.code === 'Space' || lowerKey === 'p') {
      e.preventDefault();
      ensureAudio();
      setPaused(!isPaused);
      return;
    }

    let mapped;
    if (playMode === '2p') {
      mapped = PONG_2P_KEYS[lowerKey];
    } else if (playMode === 'ai') {
      if (PONG_2P_KEYS[lowerKey] === 0x1 || PONG_2P_KEYS[lowerKey] === 0x4) {
        mapped = PONG_2P_KEYS[lowerKey];
      } else {
        const candidate = HEX_KEY_MAP[lowerKey];
        if (candidate !== 0xC && candidate !== 0xD) {
          mapped = candidate;
        }
      }
    } else {
      const dpad = currentProfile.controls.arcade.dpad;
      if (lowerKey === 'arrowup' && dpad.up != null) mapped = dpad.up;
      else if (lowerKey === 'arrowdown' && dpad.down != null) mapped = dpad.down;
      else if (lowerKey === 'arrowleft' && dpad.left != null) mapped = dpad.left;
      else if (lowerKey === 'arrowright' && dpad.right != null) mapped = dpad.right;
      else mapped = HEX_KEY_MAP[lowerKey];
    }

    if (mapped !== undefined) {
      e.preventDefault();
      ensureAudio();
      handoverToUser();
      if (keyboardKeys.get(lowerKey) !== mapped) {
        keyboardKeys.set(lowerKey, mapped);
        syncHexKey(mapped);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const lowerKey = e.key.toLowerCase();
    if (keyboardKeys.has(lowerKey)) {
      const hex = keyboardKeys.get(lowerKey);
      keyboardKeys.delete(lowerKey);
      if (!(playMode === 'ai' && (hex === 0xC || hex === 0xD))) {
        syncHexKey(hex);
      }
    }
  });

  window.addEventListener('blur', releaseAllKeys);

  // Re-layout controller cleanly on orientation / viewport resize
  const mediaLandscape = window.matchMedia('(max-width: 960px) and (orientation: landscape)');
  const mediaPortrait = window.matchMedia('(max-width: 768px) and (orientation: portrait)');
  mediaLandscape.addEventListener('change', renderControllers);
  mediaPortrait.addEventListener('change', renderControllers);

  // Drag-and-Drop onto viewport
  let dragDepth = 0;
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (!dropZone.contains(e.target)) e.preventDefault();
  });

  dropZone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  dropZone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropZone.classList.remove('drag-over');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) {
      loadRomFiles(e.dataTransfer.files);
    }
  });

  // Boot
  renderCustomRomsMenu();
  applyPalette(paletteSelect.value);
  updateSpAiUi();
  await loadBundledRom(romSelect.value);

  function frameLoop(now) {
    const delta = Math.min(now - lastTime, FRAME_INTERVAL * 4);
    lastTime = now;

    if (!isPaused && activeRomBytes) {
      accumulator += delta;
      let ranStep = false;

      while (accumulator >= FRAME_INTERVAL) {
        for (let i = 0; i < cyclesPerFrame; i++) {
          emu.tick();
        }
        emu.tick_timers();

        const displayView = getDisplayView();
        if (playMode === '1p' && spAiEnabled) {
          const held = singlePlayerAi.update(displayView, emu, currentProfile.id);
          syncAiHighlights(held);
        } else if (playMode === 'ai') {
          const { pressUp, pressDown } = pongAi.update(displayView, emu);
          const nextAiKeys = new Set();
          if (pressUp) nextAiKeys.add(0xC);
          if (pressDown) nextAiKeys.add(0xD);
          syncAiHighlights(nextAiKeys);
        }

        const extracted = currentProfile.scoreExtractor(
          emu,
          displayView,
          getRamView(),
          scoreState
        );
        if (extracted !== currentScore) {
          currentScore = extracted;
          if (currentScore > sessionBest) {
            sessionBest = currentScore;
          }
          updateScoreHud();
        }
        if (scoreState.gameOver && sessionBest > remoteHighScore) {
          handleScoreSubmission(sessionBest, true);
          scoreState.gameOver = false;
        }

        accumulator -= FRAME_INTERVAL;
        ranStep = true;
      }

      if (ranStep) {
        syncAudio();
        renderDisplay();
      }
    }

    requestAnimationFrame(frameLoop);
  }

  requestAnimationFrame(frameLoop);
}

start();
