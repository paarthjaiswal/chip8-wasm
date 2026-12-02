const SCREEN_WIDTH = 64;
const SCREEN_HEIGHT = 32;

// 4x5 built-in hex font bitmasks (0-9) for reading HUD digits from the display buffer
const DIGIT_PATTERNS = [
  [0xf, 0x9, 0x9, 0x9, 0xf], // 0
  [0x2, 0x6, 0x2, 0x2, 0x7], // 1
  [0xf, 0x1, 0xf, 0x8, 0xf], // 2
  [0xf, 0x1, 0xf, 0x1, 0xf], // 3
  [0x9, 0x9, 0xf, 0x1, 0x1], // 4
  [0xf, 0x8, 0xf, 0x1, 0xf], // 5
  [0xf, 0x8, 0xf, 0x9, 0xf], // 6
  [0xf, 0x1, 0x2, 0x4, 0x4], // 7
  [0xf, 0x9, 0xf, 0x9, 0xf], // 8
  [0xf, 0x9, 0xf, 0x1, 0xf], // 9
];

function readFontDigit(display, startX, startY) {
  if (startX < 0 || startX + 3 >= SCREEN_WIDTH || startY < 0 || startY + 4 >= SCREEN_HEIGHT) {
    return null;
  }
  const rows = [];
  for (let dy = 0; dy < 5; dy++) {
    let nibble = 0;
    const base = (startY + dy) * SCREEN_WIDTH + startX;
    for (let dx = 0; dx < 4; dx++) {
      nibble = (nibble << 1) | (display[base + dx] ? 1 : 0);
    }
    rows.push(nibble);
  }
  for (let digit = 0; digit < DIGIT_PATTERNS.length; digit++) {
    const pat = DIGIT_PATTERNS[digit];
    if (
      rows[0] === pat[0] &&
      rows[1] === pat[1] &&
      rows[2] === pat[2] &&
      rows[3] === pat[3] &&
      rows[4] === pat[4]
    ) {
      return digit;
    }
  }
  return null;
}

function countPopBits(mask) {
  let count = 0;
  let m = mask & 0x0f;
  while (m) {
    count += m & 1;
    m >>= 1;
  }
  return count;
}

function slugify(name) {
  return String(name || 'custom-rom')
    .replace(/\.(ch8|rom|bin)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom-rom';
}

function hashBytes(bytes) {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function isSpaceInvadersGameplay(display) {
  // David Winter's Space Invaders title box draws a 60-px horizontal bar on y=19
  let row19Count = 0;
  const row19Start = 19 * SCREEN_WIDTH;
  for (let x = 0; x < SCREEN_WIDTH; x++) {
    if (display[row19Start + x]) row19Count++;
  }
  if (row19Count >= 40) return false;

  // Player cannon sits on rows 28..31 (between 10 and 24 pixels across)
  let cannonPixels = 0;
  for (let y = 28; y < 32; y++) {
    const base = y * SCREEN_WIDTH;
    for (let x = 0; x < SCREEN_WIDTH; x++) {
      if (display[base + x]) cannonPixels++;
    }
  }
  return cannonPixels >= 8 && cannonPixels <= 30;
}

export function createScoreState() {
  return {
    score: 0,
    activeFrames: 0,
    gameOver: false,
    // Space Invaders tracking
    inGameplay: false,
    prevAliveMask: null,
    // Breakout tracking
    initialBrickPixels: null,
    prevBrickPixels: null,
  };
}

const PROFILES = [
  {
    id: 'space-invaders',
    name: 'Space Invaders',
    match: (slug) => slug.includes('space') && slug.includes('invader'),
    supportsMultiplayer: false,
    controls: {
      arcade: {
        dpad: { up: null, down: null, left: 0x4, right: 0x6 },
        actions: [{ label: 'FIRE / START', hex: 0x5, qwerty: 'W' }],
      },
      multiplayer: null,
    },
    scoreExtractor(emu, display, _ram, state) {
      const playing = isSpaceInvadersGameplay(display);
      const mask = emu.get_v(0xE) & 0x0f;

      if (!playing) {
        if (state.inGameplay) {
          state.inGameplay = false;
          state.prevAliveMask = null;
          if (state.score > 0) {
            state.gameOver = true;
          }
        }
        return state.score;
      }

      if (!state.inGameplay) {
        // Fresh game started after splash screen
        state.inGameplay = true;
        state.gameOver = false;
        state.score = 0;
        state.prevAliveMask = mask;
        return 0;
      }

      const prevCount = state.prevAliveMask === null ? countPopBits(mask) : countPopBits(state.prevAliveMask);
      const currCount = countPopBits(mask);

      if (currCount < prevCount) {
        const kills = prevCount - currCount;
        state.score += kills * 10;
        if (currCount === 0) {
          state.score += 100; // Wave clear bonus
        }
      }
      state.prevAliveMask = mask;
      return state.score;
    },
  },
  {
    id: 'pong',
    name: 'Pong',
    match: (slug) => slug.includes('pong'),
    supportsMultiplayer: true,
    controls: {
      arcade: {
        dpad: { up: 0x1, down: 0x4, left: null, right: null },
        actions: [],
      },
      multiplayer: {
        p1: { up: 0x1, down: 0x4, label: 'P1' },
        p2: { up: 0xC, down: 0xD, label: 'P2' },
      },
    },
    scoreExtractor(_emu, display, _ram, state) {
      // Pong draws P1 score digit at (20, 0) and P2 score digit at (40, 0).
      // Keep previous score if a digit is momentarily erased during XOR redraw.
      const d1 = readFontDigit(display, 20, 0);
      const d2 = readFontDigit(display, 40, 0);
      const p1Score = d1 !== null ? d1 : state.score;
      const p2Score = d2 !== null ? d2 : 0;

      if (p1Score >= 11 || p2Score >= 11) {
        state.gameOver = true;
      } else {
        state.gameOver = false;
      }
      state.score = p1Score;
      return state.score;
    },
  },
  {
    id: 'brix',
    name: 'Brix',
    match: (slug) => slug.includes('brix'),
    supportsMultiplayer: false,
    controls: {
      arcade: {
        dpad: { up: null, down: null, left: 0x4, right: 0x6 },
        actions: [],
      },
      multiplayer: null,
    },
    scoreExtractor(emu, display, _ram, state) {
      // Brix renders 2-digit score in top-right (55,0) & (60,0) and stores it in V5
      const tens = readFontDigit(display, 55, 0);
      const ones = readFontDigit(display, 60, 0);
      const displayScore = tens !== null && ones !== null ? tens * 10 + ones : null;
      const vScore = emu.get_v(5);
      const score = displayScore !== null ? Math.max(displayScore, vScore) : vScore;

      const lives = emu.get_v(0xE);
      if (state.score > 0 && lives === 0) {
        state.gameOver = true;
      }
      state.score = score;
      return state.score;
    },
  },
  {
    id: 'breakout',
    name: 'Breakout',
    match: (slug) => slug.includes('breakout'),
    supportsMultiplayer: false,
    controls: {
      arcade: {
        dpad: { up: null, down: null, left: 0x4, right: 0x6 },
        actions: [],
      },
      multiplayer: null,
    },
    scoreExtractor(_emu, display, _ram, state) {
      // Breakout places brick rows at y=3..14; score tracks cleared brick pixels
      let brickPixels = 0;
      for (let y = 3; y <= 14; y++) {
        const base = y * SCREEN_WIDTH;
        for (let x = 0; x < SCREEN_WIDTH; x++) {
          if (display[base + x]) brickPixels++;
        }
      }
      if (state.initialBrickPixels === null && brickPixels >= 200) {
        state.initialBrickPixels = brickPixels;
        state.prevBrickPixels = brickPixels;
      }
      if (state.initialBrickPixels !== null) {
        // Ignore single-frame ball pass-through jitter by only taking cleared >= 4px chunks
        const cleared = Math.max(0, state.initialBrickPixels - brickPixels);
        const estimatedBricks = Math.floor(cleared / 4);
        state.score = Math.max(state.score, estimatedBricks * 5);
        state.prevBrickPixels = brickPixels;
      }
      return state.score;
    },
  },
  {
    id: 'keypad-test',
    name: 'Keypad Test',
    match: (slug) => slug.includes('keypad'),
    supportsMultiplayer: false,
    controls: {
      arcade: {
        dpad: { up: 0x2, down: 0x8, left: 0x4, right: 0x6 },
        actions: [
          { label: 'KEY 1', hex: 0x1, qwerty: '1' },
          { label: 'KEY 5', hex: 0x5, qwerty: 'W' },
        ],
      },
      multiplayer: null,
    },
    scoreExtractor(_emu, _display, _ram, state) {
      state.activeFrames += 1;
      state.score = Math.floor(state.activeFrames / 60);
      return state.score;
    },
  },
];

export function resolveGameProfile(romName, romBytes) {
  const slug = slugify(romName);
  const matched = PROFILES.find((p) => p.match(slug));
  if (matched) return matched;

  const isKnownTest =
    slug.includes('ibm') ||
    slug.includes('corax') ||
    slug.includes('flags') ||
    slug.includes('quirks');

  const supportsMultiplayer =
    !isKnownTest &&
    (slug.includes('pong') ||
      slug.includes('2p') ||
      slug.includes('multiplayer') ||
      slug.includes('tennis') ||
      slug.includes('hockey'));

  const id = isKnownTest ? slug : `${slug}-${hashBytes(romBytes || new Uint8Array())}`;
  const cleanTitle = String(romName || 'Custom ROM').replace(/\.(ch8|rom|bin)$/i, '');

  return {
    id,
    name: cleanTitle,
    supportsMultiplayer,
    controls: {
      arcade: {
        dpad: supportsMultiplayer
          ? { up: 0x1, down: 0x4, left: null, right: null }
          : { up: 0x2, down: 0x8, left: 0x4, right: 0x6 },
        actions: supportsMultiplayer
          ? []
          : [
              { label: 'ACT A', hex: 0x5, qwerty: 'W' },
              { label: 'ACT B', hex: 0xA, qwerty: 'Z' },
            ],
      },
      multiplayer: supportsMultiplayer
        ? {
            p1: { up: 0x1, down: 0x4, label: 'P1' },
            p2: { up: 0xC, down: 0xD, label: 'P2' },
          }
        : null,
    },
    scoreExtractor(_emu, display, _ram, state) {
      // Session survival score (5 pts/sec while display has active graphics)
      let hasPixels = false;
      for (let i = 0; i < display.length; i++) {
        if (display[i]) {
          hasPixels = true;
          break;
        }
      }
      if (hasPixels) {
        state.activeFrames += 1;
        state.score = Math.floor(state.activeFrames / 60) * 5;
      }
      return state.score;
    },
  };
}
