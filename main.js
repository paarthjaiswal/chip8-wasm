import init, { Chip8Emulator } from './emulator/pkg/emulator.js';

const SCREEN_WIDTH = 64;
const SCREEN_HEIGHT = 32;
const SCALE = 10; // 64*10 = 640, 32*10 = 320
const FRAME_INTERVAL = 1000 / 60;
const MAX_ROM_BYTES = 4096 - 512; // 3,584 bytes

const PALETTES = {
  'crt-green': {
    bg: '#07140b',
    fg: '#33ff66',
    accent: '#33ff66',
    accentSoft: 'rgba(51, 255, 102, 0.16)',
  },
  amber: {
    bg: '#160d04',
    fg: '#ffb000',
    accent: '#ffb000',
    accentSoft: 'rgba(255, 176, 0, 0.18)',
  },
  gameboy: {
    bg: '#0f380f',
    fg: '#9bbc0f',
    accent: '#9bbc0f',
    accentSoft: 'rgba(155, 188, 15, 0.18)',
  },
  mono: {
    bg: '#0c0c0e',
    fg: '#f2f4f8',
    accent: '#f2f4f8',
    accentSoft: 'rgba(242, 244, 248, 0.16)',
  },
};

// Standard COSMAC VIP 4x4 hex keypad layout + QWERTY mapping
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

const KEY_MAP = Object.fromEntries(
  KEYPAD_LAYOUT.map(({ qwerty, hex }) => [qwerty.toLowerCase(), hex])
);

async function start() {
  const wasm = await init();
  const emu = new Chip8Emulator();

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');
  const romSelect = document.getElementById('rom-select');
  const romFileInput = document.getElementById('rom-file');
  const romStatusEl = document.getElementById('rom-status');
  const romNameEl = document.getElementById('rom-name');
  const romSizeEl = document.getElementById('rom-size');
  const dropZone = document.getElementById('drop-zone');
  const pauseBtn = document.getElementById('pause-btn');
  const resetBtn = document.getElementById('reset-btn');
  const muteBtn = document.getElementById('mute-btn');
  const speedSlider = document.getElementById('speed-slider');
  const speedValueEl = document.getElementById('speed-value');
  const hzValueEl = document.getElementById('hz-value');
  const paletteSelect = document.getElementById('palette-select');
  const keypadGrid = document.getElementById('keypad-grid');
  const runStateBadge = document.getElementById('run-state-badge');
  const audioStateBadge = document.getElementById('audio-state-badge');

  let activeRomBytes = null;
  let activeRomName = '';
  let activeRomSource = '';
  let isPaused = false;
  let isMuted = false;
  let cyclesPerFrame = Number(speedSlider.value) || 10;
  let currentPalette = PALETTES[paletteSelect.value] || PALETTES['crt-green'];

  // Track keyboard and pointer inputs independently per hex key
  const keyboardKeys = new Set();
  const pointerKeys = new Map(); // pointerId -> hex
  const keyButtonByHex = new Map();

  // Web Audio buzzer state
  let audioCtx = null;
  let gainNode = null;
  let isAudioPlaying = false;

  function updateAudioBadge() {
    if (isMuted) {
      audioStateBadge.textContent = 'Audio: Muted';
      audioStateBadge.classList.add('pill-muted');
    } else if (!audioCtx) {
      audioStateBadge.textContent = 'Audio: Ready';
      audioStateBadge.classList.remove('pill-muted');
    } else if (audioCtx.state === 'running') {
      audioStateBadge.textContent = 'Audio: Active';
      audioStateBadge.classList.remove('pill-muted');
    } else {
      audioStateBadge.textContent = 'Audio: Suspended';
      audioStateBadge.classList.remove('pill-muted');
    }
  }

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;
      audioCtx = new AudioContextCtor();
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
      audioCtx.resume().then(updateAudioBadge).catch(() => {});
    } else {
      updateAudioBadge();
    }
  }

  function setBuzzer(on) {
    if (!audioCtx || !gainNode) return;
    if (on === isAudioPlaying) return;
    isAudioPlaying = on;
    const now = audioCtx.currentTime;
    const targetGain = on ? 0.08 : 0;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setTargetAtTime(targetGain, now, 0.005);
  }

  function syncAudio() {
    const shouldBeep = !isMuted && !isPaused && activeRomBytes !== null && emu.is_beeping();
    setBuzzer(shouldBeep);
  }

  function applyPalette(paletteKey) {
    currentPalette = PALETTES[paletteKey] || PALETTES['crt-green'];
    document.documentElement.style.setProperty('--accent', currentPalette.accent);
    document.documentElement.style.setProperty('--accent-soft', currentPalette.accentSoft);
    renderDisplay();
  }

  function renderDisplay() {
    // Re-create zero-copy view each frame in case WASM linear memory grows
    const displayView = new Uint8Array(
      wasm.memory.buffer,
      emu.display_ptr(),
      emu.display_len()
    );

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

  function showRomSuccess(name, byteLength, source) {
    romStatusEl.classList.remove('is-error');
    romNameEl.textContent = `${name} (${source})`;
    romSizeEl.textContent = `${byteLength.toLocaleString()} / ${MAX_ROM_BYTES.toLocaleString()} bytes`;
  }

  function showRomError(message) {
    romStatusEl.classList.add('is-error');
    romNameEl.textContent = message;
    romSizeEl.textContent = activeRomBytes
      ? `Active: ${activeRomName} (${activeRomBytes.byteLength.toLocaleString()} bytes)`
      : 'No ROM loaded';
  }

  function isHexPressedByPointer(hex) {
    for (const activeHex of pointerKeys.values()) {
      if (activeHex === hex) return true;
    }
    return false;
  }

  function updateKeyState(hex) {
    const pressed = keyboardKeys.has(hex) || isHexPressedByPointer(hex);
    emu.set_key(hex, pressed);
    const btn = keyButtonByHex.get(hex);
    if (btn) {
      btn.classList.toggle('active', pressed);
      btn.setAttribute('aria-pressed', String(pressed));
    }
  }

  function releaseAllKeys() {
    keyboardKeys.clear();
    pointerKeys.clear();
    for (let hex = 0; hex < 16; hex++) {
      emu.set_key(hex, false);
      const btn = keyButtonByHex.get(hex);
      if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      }
    }
  }

  let lastTime = performance.now();
  let accumulator = 0;

  function loadRomBytes(bytes, name, source) {
    if (bytes.byteLength > MAX_ROM_BYTES) {
      showRomError(
        `Error: "${name}" is ${bytes.byteLength.toLocaleString()} bytes (max ${MAX_ROM_BYTES.toLocaleString()} bytes).`
      );
      return false;
    }

    const romCopy = new Uint8Array(bytes);
    try {
      emu.load_rom(romCopy);
    } catch (err) {
      showRomError(`Error loading "${name}": ${String(err)}`);
      return false;
    }

    activeRomBytes = romCopy;
    activeRomName = name;
    activeRomSource = source;
    accumulator = 0;
    lastTime = performance.now();
    releaseAllKeys();
    setBuzzer(false);
    showRomSuccess(name, romCopy.byteLength, source);
    renderDisplay();
    return true;
  }

  async function loadBundledRom(url) {
    const filename = url.split('/').pop() || url;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        showRomError(`Error: Could not load bundled ROM "${filename}" (HTTP ${res.status}).`);
        return;
      }
      const buffer = await res.arrayBuffer();
      loadRomBytes(new Uint8Array(buffer), filename, 'Bundled');
    } catch (err) {
      showRomError(`Error: Could not fetch "${filename}" (${err.message}).`);
    }
  }

  async function loadRomFromFile(file) {
    if (!file) return;
    ensureAudio();
    try {
      const buffer = await file.arrayBuffer();
      const loaded = loadRomBytes(new Uint8Array(buffer), file.name, 'Local');
      if (loaded) {
        romSelect.value = '__custom__';
      }
    } catch (err) {
      showRomError(`Error reading "${file.name}": ${err.message}`);
    }
  }

  function setPaused(paused) {
    isPaused = paused;
    accumulator = 0;
    lastTime = performance.now();
    pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
    pauseBtn.classList.toggle('active-toggle', isPaused);
    runStateBadge.textContent = isPaused ? 'Paused' : 'Running';
    runStateBadge.classList.toggle('pill-running', !isPaused);
    runStateBadge.classList.toggle('pill-paused', isPaused);
    if (isPaused) {
      setBuzzer(false);
    } else {
      syncAudio();
    }
  }

  function resetActiveRom() {
    ensureAudio();
    if (!activeRomBytes) return;
    loadRomBytes(activeRomBytes, activeRomName, activeRomSource);
  }

  // Build 4x4 on-screen keypad
  for (const { hex, label, qwerty } of KEYPAD_LAYOUT) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'keypad-btn';
    btn.dataset.hex = hex.toString(16).toUpperCase();
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = `<span class="hex-label">${label}</span><span class="qwerty-label">${qwerty}</span>`;

    const releasePointer = (e) => {
      if (pointerKeys.get(e.pointerId) === hex) {
        pointerKeys.delete(e.pointerId);
        updateKeyState(hex);
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      pointerKeys.set(e.pointerId, hex);
      updateKeyState(hex);
    });
    btn.addEventListener('pointerup', releasePointer);
    btn.addEventListener('pointerleave', releasePointer);
    btn.addEventListener('pointercancel', releasePointer);

    keypadGrid.appendChild(btn);
    keyButtonByHex.set(hex, btn);
  }

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }

    const lowerKey = e.key.toLowerCase();
    if (e.code === 'Space' || lowerKey === 'p') {
      e.preventDefault();
      ensureAudio();
      setPaused(!isPaused);
      return;
    }

    const mapped = KEY_MAP[lowerKey];
    if (mapped !== undefined) {
      e.preventDefault();
      ensureAudio();
      if (!keyboardKeys.has(mapped)) {
        keyboardKeys.add(mapped);
        updateKeyState(mapped);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const mapped = KEY_MAP[e.key.toLowerCase()];
    if (mapped !== undefined && keyboardKeys.has(mapped)) {
      keyboardKeys.delete(mapped);
      updateKeyState(mapped);
    }
  });

  window.addEventListener('blur', releaseAllKeys);

  // Drag-and-drop onto emulator viewport
  let dragDepth = 0;

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (!dropZone.contains(e.target)) {
      e.preventDefault();
    }
  });

  dropZone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropZone.classList.add('drag-over');
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  });

  dropZone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropZone.classList.remove('drag-over');
    }
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      loadRomFromFile(file);
    }
  });

  // UI controls
  romSelect.addEventListener('change', () => {
    ensureAudio();
    if (romSelect.value && romSelect.value !== '__custom__') {
      loadBundledRom(romSelect.value);
    }
    romSelect.blur();
  });

  romFileInput.addEventListener('change', () => {
    const file = romFileInput.files?.[0];
    if (file) {
      loadRomFromFile(file);
      romFileInput.value = '';
    }
    romFileInput.blur();
  });

  pauseBtn.addEventListener('click', () => {
    ensureAudio();
    setPaused(!isPaused);
    pauseBtn.blur();
  });

  resetBtn.addEventListener('click', () => {
    resetActiveRom();
    resetBtn.blur();
  });

  muteBtn.addEventListener('click', () => {
    ensureAudio();
    isMuted = !isMuted;
    muteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.classList.toggle('active-toggle', isMuted);
    updateAudioBadge();
    syncAudio();
    muteBtn.blur();
  });

  speedSlider.addEventListener('input', () => {
    cyclesPerFrame = Number(speedSlider.value);
    speedValueEl.textContent = String(cyclesPerFrame);
    hzValueEl.textContent = String(cyclesPerFrame * 60);
  });

  speedSlider.addEventListener('change', () => {
    speedSlider.blur();
  });

  paletteSelect.addEventListener('change', () => {
    applyPalette(paletteSelect.value);
    paletteSelect.blur();
  });

  // Initialize palette, default ROM, and start 60 Hz emulation loop
  applyPalette(paletteSelect.value);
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
