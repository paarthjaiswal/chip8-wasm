const WIDTH = 64;
const HEIGHT = 32;
const KEY_P2_UP = 0xC;
const KEY_P2_DOWN = 0xD;

const DIFFICULTY = {
  easy:   { deadzone: 2.5, reactionFrames: 8, predict: false, errorPx: 4.0, edgeShot: 0 },
  medium: { deadzone: 1.2, reactionFrames: 3, predict: true,  errorPx: 2.0, edgeShot: 0 },
  hard:   { deadzone: 0.6, reactionFrames: 0, predict: true,  errorPx: 0.0, edgeShot: 1.5 },
};

export class PongAI {
  constructor(difficulty = 'hard') {
    this.setDifficulty(difficulty);
    this.reset();
  }

  setDifficulty(level) {
    this.cfg = DIFFICULTY[level] ?? DIFFICULTY.hard;
  }

  reset() {
    this.paddleX = 61;
    this.paddleY = 16;
    this.p1PaddleY = 16;
    this.trail = []; // Last few distinct { x, y } ball positions
    this.staticAge = new Uint16Array(WIDTH * HEIGHT);
    this.frameCount = 0;
    this.cachedTargetY = 16;
    this.shotOffset = 0;
  }

  // Call once per 60 Hz frame AFTER emu.tick() loop
  update(display, emu) {
    this.frameCount++;

    // 1. Track static pixels so center nets / HUD dots are ignored
    for (let i = 0; i < display.length; i++) {
      this.staticAge[i] = display[i] ? Math.min(this.staticAge[i] + 1, 1000) : 0;
    }

    // 2. Detect paddles (keeps last known Y during XOR flicker frames)
    const p2 = this.findPaddle(display, 58, 63);
    if (p2) {
      this.paddleX = p2.x;
      this.paddleY = p2.y;
    }
    const p1 = this.findPaddle(display, 0, 5);
    if (p1) this.p1PaddleY = p1.y;

    // 3. Detect 1x1 moving ball
    const ball = this.findBall(display);
    if (ball) {
      this.recordBall(ball);
    }

    // 4. Compute target Y (throttled only on easy/medium)
    if (this.cfg.reactionFrames === 0 || this.frameCount % (this.cfg.reactionFrames + 1) === 0) {
      this.cachedTargetY = this.computeTargetY();
    }

    // 5. Drive P2 keys continuously
    const diff = this.cachedTargetY - this.paddleY;
    const pressUp = diff < -this.cfg.deadzone;
    const pressDown = diff > this.cfg.deadzone;

    emu.set_key(KEY_P2_UP, pressUp);
    emu.set_key(KEY_P2_DOWN, pressDown);

    return { pressUp, pressDown };
  }

  findPaddle(display, xMin, xMax) {
    let bestCol = -1;
    let bestRun = 0;
    let bestStart = 0;

    for (let x = xMin; x <= xMax; x++) {
      let run = 0;
      for (let y = 0; y < HEIGHT; y++) {
        if (display[y * WIDTH + x] === 1) {
          run++;
          if (run > bestRun) {
            bestRun = run;
            bestCol = x;
            bestStart = y - run + 1;
          }
        } else {
          run = 0;
        }
      }
    }

    // Paddles in CHIP-8 Pong are 4-6 px tall
    if (bestRun < 3) return null;
    return { x: bestCol, y: bestStart + (bestRun - 1) / 2 };
  }

  findBall(display) {
    const prev = this.trail[this.trail.length - 1];
    let best = null;
    let bestDist = Infinity;

    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 5; x <= 57; x++) {
        const idx = y * WIDTH + x;
        if (display[idx] !== 1) continue;
        if (this.staticAge[idx] > 12) continue; // Ignore static net/score pixels

        // Must have zero lit 8-way neighbors (eliminates font digits)
        if (!this.isIsolated(display, x, y)) continue;

        const dist = prev ? Math.hypot(x - prev.x, y - prev.y) : 0;
        if (dist < bestDist) {
          bestDist = dist;
          best = { x, y };
        }
      }
    }
    return best;
  }

  isIsolated(display, cx, cy) {
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= HEIGHT) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= WIDTH) continue;
        if (display[ny * WIDTH + nx] === 1) return false;
      }
    }
    return true;
  }

  recordBall(ball) {
    const prev = this.trail[this.trail.length - 1];
    if (prev && prev.x === ball.x && prev.y === ball.y) return; // Ball didn't move this frame

    if (prev) {
      const dx = ball.x - prev.x;
      const dy = ball.y - prev.y;

      // Reset trail on respawn teleport or horizontal/vertical bounce
      const teleported = Math.abs(dx) > 6 || Math.abs(dy) > 6;
      const prevStep = this.trail.length >= 2
        ? {
            dx: prev.x - this.trail[this.trail.length - 2].x,
            dy: prev.y - this.trail[this.trail.length - 2].y,
          }
        : null;

      const bouncedX = prevStep && prevStep.dx !== 0 && Math.sign(dx) !== Math.sign(prevStep.dx);
      const bouncedY = prevStep && prevStep.dy !== 0 && dy !== 0 && Math.sign(dy) !== Math.sign(prevStep.dy);

      if (teleported || bouncedX || bouncedY) {
        this.trail = [prev];
        // Pick a fresh edge-shot bias whenever ball starts coming toward AI
        if (dx > 0) {
          this.shotOffset = this.p1PaddleY < 16 ? -this.cfg.edgeShot : this.cfg.edgeShot;
        }
      }
    }

    this.trail.push(ball);
    if (this.trail.length > 5) this.trail.shift();
  }

  computeTargetY() {
    if (this.trail.length === 0) return 16;
    const newest = this.trail[this.trail.length - 1];

    if (!this.cfg.predict || this.trail.length < 2) {
      return newest.y;
    }

    const oldest = this.trail[0];
    const vx = newest.x - oldest.x;
    const vy = newest.y - oldest.y;

    // Ball moving away from AI -> return to center immediately
    if (vx <= 0) return 16;

    // Project straight to P2 paddle column and fold wall bounces (y in [0, 31])
    const steps = (this.paddleX - newest.x) / vx;
    let rawY = newest.y + vy * steps;

    const maxY = HEIGHT - 1; // 31
    const period = maxY * 2; // 62
    rawY = ((rawY % period) + period) % period;
    const interceptY = rawY <= maxY ? rawY : period - rawY;

    // Optional deterministic imperfection on Easy/Medium, sharp edge aim on Hard
    const noise = this.cfg.errorPx > 0
      ? Math.sin(this.frameCount * 0.13) * this.cfg.errorPx
      : 0;

    return Math.max(2, Math.min(29, interceptY + this.shotOffset + noise));
  }
}

/**
 * Single-player AI controller (Autoplay / Demo mode with instant user takeover).
 * Plays Space Invaders, Brix, Breakout, and 1P Pong by analyzing the 64x32 display buffer.
 */
export class SinglePlayerAI {
  constructor() {
    this.reset();
  }

  reset() {
    this.frameCount = 0;
    this.heldKeys = new Set();
    this.lastCannonX = 31;
    this.lastPaddleX = 31;
    this.pongP1 = new PongAI('hard');
  }

  setHeldKeys(emu, desiredKeys) {
    for (const oldKey of this.heldKeys) {
      if (!desiredKeys.has(oldKey)) {
        emu.set_key(oldKey, false);
      }
    }
    for (const newKey of desiredKeys) {
      if (!this.heldKeys.has(newKey)) {
        emu.set_key(newKey, true);
      }
    }
    this.heldKeys = desiredKeys;
    return this.heldKeys;
  }

  release(emu) {
    for (const key of this.heldKeys) {
      emu.set_key(key, false);
    }
    this.heldKeys.clear();
  }

  update(display, emu, gameId) {
    this.frameCount++;
    const desired = new Set();

    if (gameId === 'space-invaders') {
      this.playSpaceInvaders(display, desired);
    } else if (gameId === 'brix' || gameId === 'breakout') {
      this.playPaddleBrick(display, desired);
    } else if (gameId === 'pong') {
      this.playPongP1(display, desired);
    }

    return this.setHeldKeys(emu, desired);
  }

  playSpaceInvaders(display, desired) {
    // Check if splash screen horizontal bar is active on row 19
    let row19Count = 0;
    for (let x = 0; x < WIDTH; x++) {
      if (display[19 * WIDTH + x]) row19Count++;
    }
    if (row19Count >= 40) {
      if (this.frameCount % 24 < 4) {
        desired.add(0x5); // Start game
      }
      return;
    }

    // Find player cannon center X on rows 28..31
    let cannonSumX = 0;
    let cannonCount = 0;
    for (let y = 28; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (display[y * WIDTH + x]) {
          cannonSumX += x;
          cannonCount++;
        }
      }
    }
    if (cannonCount > 0) {
      this.lastCannonX = cannonSumX / cannonCount;
    }

    // Find invader pixels in y = 2..24 (requiring horizontal neighbor to ignore 1px shots)
    let bestTargetX = null;
    let bestScore = Infinity;
    for (let y = 24; y >= 2; y--) {
      const rowBase = y * WIDTH;
      let segStart = -1;
      for (let x = 0; x <= WIDTH; x++) {
        const lit = x < WIDTH && display[rowBase + x] === 1;
        if (lit && segStart === -1) {
          segStart = x;
        } else if (!lit && segStart !== -1) {
          const width = x - segStart;
          if (width >= 2) {
            const centerX = (segStart + x - 1) / 2;
            const dist = Math.abs(centerX - this.lastCannonX) - y * 0.6;
            if (dist < bestScore) {
              bestScore = dist;
              bestTargetX = centerX;
            }
          }
          segStart = -1;
        }
      }
    }

    if (bestTargetX !== null) {
      const dx = bestTargetX - this.lastCannonX;
      if (dx < -1.2) desired.add(0x4); // Move left
      else if (dx > 1.2) desired.add(0x6); // Move right

      if (Math.abs(dx) <= 4 && this.frameCount % 8 < 3) {
        desired.add(0x5); // Fire
      }
    } else if (this.frameCount % 16 < 3) {
      desired.add(0x5);
    }
  }

  playPaddleBrick(display, desired) {
    // Bottom paddle sits at y = 30..31
    let padSumX = 0;
    let padCount = 0;
    for (let y = 30; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (display[y * WIDTH + x]) {
          padSumX += x;
          padCount++;
        }
      }
    }
    if (padCount > 0) {
      this.lastPaddleX = padSumX / padCount;
    }

    // Scan y = 17..29 first (ball below brick rows), otherwise isolated pixels in y = 5..16
    let ballX = null;
    let lowestY = -1;
    for (let y = 29; y >= 5; y--) {
      for (let x = 1; x < WIDTH - 1; x++) {
        if (!display[y * WIDTH + x]) continue;
        if (y >= 17 || this.pongP1.isIsolated(display, x, y)) {
          if (y > lowestY) {
            lowestY = y;
            ballX = x;
          }
        }
      }
      if (ballX !== null) break;
    }

    if (ballX !== null) {
      const dx = ballX - this.lastPaddleX;
      if (dx < -1) desired.add(0x4); // Move left
      else if (dx > 1) desired.add(0x6); // Move right
    }
  }

  playPongP1(display, desired) {
    // Mirror PongAI logic for P1 paddle on left (x = 0..5, keys 0x1 / 0x4)
    for (let i = 0; i < display.length; i++) {
      this.pongP1.staticAge[i] = display[i] ? Math.min(this.pongP1.staticAge[i] + 1, 1000) : 0;
    }
    const p1 = this.pongP1.findPaddle(display, 0, 5);
    if (p1) {
      this.pongP1.p1PaddleY = p1.y;
    }
    const ball = this.pongP1.findBall(display);
    if (ball) {
      this.pongP1.recordBall(ball);
    }

    let targetY = 16;
    if (this.pongP1.trail.length >= 2) {
      const newest = this.pongP1.trail[this.pongP1.trail.length - 1];
      const oldest = this.pongP1.trail[0];
      const vx = newest.x - oldest.x;
      const vy = newest.y - oldest.y;
      if (vx < 0) {
        const p1X = p1 ? p1.x : 0;
        const steps = (p1X - newest.x) / vx;
        let rawY = newest.y + vy * steps;
        const maxY = HEIGHT - 1;
        const period = maxY * 2;
        rawY = ((rawY % period) + period) % period;
        targetY = Math.max(2, Math.min(29, rawY <= maxY ? rawY : period - rawY));
      }
    }

    const diff = targetY - this.pongP1.p1PaddleY;
    if (diff < -0.6) desired.add(0x1);
    else if (diff > 0.6) desired.add(0x4);
  }
}
