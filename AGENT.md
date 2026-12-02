# AGENT.md — CHIP-8 Rust + WebAssembly Emulator (Phase 2: Mobile, Multiplayer, AI & Supabase)

## 1. Project Overview & Phase 2 Goals

The core CHIP-8 emulator (`emulator/src/cpu.rs`, `font.rs`, `lib.rs`) and desktop web frontend (`index.html`, `styles.css`, `main.js`) are already built and working.

**Phase 2 Objective:** Upgrade the web application into a **mobile-first, multi-mode arcade experience** with:
1. **Phone-Friendly UI/UX:** Responsive handheld layout for mobile screens (portrait & landscape) with zero accidental zooming/scrolling and true multi-touch controls.
2. **Play Modes:**
   - **Single Player:** Ergonomic game-aware touch controls (D-Pad + Action buttons or full 4×4 hex keypad).
   - **2-Player Local Multiplayer (Same Screen):** Split P1 and P2 touch zones so two people can play Pong (or other 2P games) comfortably on one phone/tablet or PC.
   - **Player vs. AI (Computer Opponent):** Built-in AI opponent that plays as Player 2 in real time by analyzing the live 64×32 display buffer.
3. **Live Score Tracker:** On-screen HUD showing the current score and session best—even for ROMs like **Space Invaders** that do not display a live score during gameplay.
4. **Supabase High-Score Leaderboard:** Persist and fetch the highest score for each game in a Supabase PostgreSQL database.

---

## 2. Architectural Rules (Strictly Enforce)

1. **Keep the Rust Core Pure:** `cpu.rs` and `font.rs` must remain 100% pure Rust with zero `wasm-bindgen` or browser dependencies.
2. **Minimal WASM Additions Only:** If RAM or register reads are needed for score tracking, expose only lightweight read-only getters in `cpu.rs` and `lib.rs` (e.g., `get_v(idx: usize) -> u8`, `ram_ptr() -> *const u8`, `ram_len() -> usize`).
3. **Vanilla Web Frontend:** Keep plain HTML5, CSS3, and ES Modules (`main.js` + optional helper modules like `game-profiles.js`, `ai-opponent.js`, `supabase-client.js`). Do **not** introduce React, Vite, or Webpack.
4. **Rebuild Command:** After any `.rs` edit, run:
   ```bash
   cd emulator && wasm-pack build --target web
   ```

---

## 3. Feature A: Mobile-Friendly UI/UX

### Layout & Viewport
- Add `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">` to `index.html`.
- Use CSS `touch-action: none; user-select: none; -webkit-user-select: none;` on the canvas and all touch control buttons so rapid tapping never triggers browser zoom, text selection, or pull-to-refresh.
- **Phone Portrait Layout (`max-width: 768px`):**
  - Top bar: Compact ROM selector, Play Mode toggle (`1P` / `2P` / `vs AI`), Score HUD, and a **Settings Drawer** button (hides Speed slider, Palette picker, Mute, Reset, and Upload inside a slide-over drawer so the screen and controls fit in `100dvh` without scrolling).
  - Center: Full-width `2:1` crisp pixelated `<canvas>`.
  - Bottom: Large, thumb-friendly touch controller.
- **Phone Landscape Layout:** Canvas centered with touch controls docked on the left and right sides (handheld console style).

### Multi-Touch Input Engine
- Track active touches by `event.pointerId` (using a `Map<number, number>` mapping `pointerId -> chip8Key`) rather than a single global boolean.
- This guarantees two fingers (or two players in 2P mode) can hold different buttons simultaneously without interfering with each other.
- Release keys cleanly on `pointerup`, `pointercancel`, and `window.blur`.

---

## 4. Feature B: Play Modes (Single Player, 2P Local, vs. AI)

Add a **Mode Selector** (`Single Player` | `2P Local` | `vs. AI`) in the main UI.

### 1. Single Player Mode
- **Smart Control Layout:** Provide a toggle between:
  - **Arcade Pad (Default on Mobile):** Maps the active game's keys to large Left/Right/Up/Down + Action buttons (e.g., Space Invaders: `◀ (4)`, `▶ (6)`, `FIRE (5)`; Tetris: `◀ (5)`, `▶ (6)`, `ROT (4)`, `DROP (7)`).
  - **Full 4×4 Hex Keypad:** Always accessible via a quick toggle for unknown/uploaded ROMs.

### 2. 2-Player Local Multiplayer (Same Screen)
- Designed for 2-player games like **Pong** (`P1: 1/4`, `P2: C/D`).
- **Desktop:** P1 uses `1` / `Q` (or `W` / `S` alias), P2 uses `↑` / `↓` (or `4` / `R`).
- **Phone / Tablet (Tabletop Split-Screen):**
  - Split the touch controls into two clearly color-coded zones: **P1 Zone** (bottom/left) and **P2 Zone** (top/right, with an optional "Flip P2 Controls 180°" toggle for face-to-face tabletop play).
  - Large `UP` and `DOWN` paddles for each player with independent multi-touch tracking.

### 3. Player vs. AI Mode (Computer Opponent)
- Create a modular `ai-opponent.js` controller that runs once per 60 Hz frame when `mode === 'ai'`.
- **Pong AI Implementation (Display-Buffer Vision):**
  - Read the live 64×32 pixel buffer (`display` `Uint8Array`) directly—no ROM hacks required.
  - **Find P2 Paddle:** Scan the right paddle column(s) (`x = 60..63`) to compute the vertical center `paddleY` of lit pixels.
  - **Find Ball:** Scan the playfield (`x = 4..59`, `y = 1..31`) for the small ball pixel cluster to get `ballY` (and track velocity `ballVX` to know if the ball is moving toward P2).
  - **Drive Keys:** Call `emu.set_key(0xC, true/false)` (P2 Up) and `emu.set_key(0xD, true/false)` (P2 Down) to move `paddleY` toward `ballY` with a deadzone of `±1` pixel so it doesn't jitter.
- **AI Difficulty Selector (`Easy` | `Medium` | `Hard`):**
  - `Easy`: Updates every 4 frames, `±4px` aim error, only reacts when ball crosses `x > 36`.
  - `Medium`: Updates every 2 frames, `±2px` aim error, reacts when `x > 24`.
  - `Hard`: Updates every frame, `±0.5px` aim error, tracks continuously.
- Disable P2 manual touch buttons while AI is active and show an **"AI Active"** badge.

---

## 5. Feature C: Game Profiles & Live Score Tracker

CHIP-8 ROMs do not share a universal score register. Implement a `game-profiles.js` registry that identifies the loaded ROM (by filename slug or simple hash) and defines:
- `id`: Stable database key (e.g., `"space-invaders"`, `"pong"`, `"tetris"`, `"brix"`).
- `name`: Display title.
- `supportsMultiplayer`: `boolean`.
- `controls`: Named button mappings for the Arcade Pad & 2P split view.
- `scoreExtractor(emu, display, state)`: Function returning the current numeric score.

### Rust Core Addition (for Score Inspection)
Add read-only inspection helpers to `emulator/src/cpu.rs` and expose them in `emulator/src/lib.rs`:
- `pub fn get_v(&self, index: usize) -> u8` (returns `0` if out of bounds).
- `pub fn ram_ptr(&self) -> *const u8` and `pub fn ram_len(&self) -> usize`.

### Score Extraction Strategy (Including Space Invaders)
- **Space Invaders:** Many Space Invaders CHIP-8 ROMs do not render a live score HUD. Track score cleanly in `game-profiles.js` by combining:
  - Detecting invader kills / wave clears (monitoring the invader sprite region in the display buffer or the ROM's remaining-invaders register/RAM byte) and awarding points per invader destroyed (e.g., `+10` pts per invader, `+100` wave bonus).
  - Resetting the tracked score to `0` on ROM load, Reset, or game-over screen detection.
- **Pong / Tetris / Brix / Other ROMs:** Read known score registers/BCD memory locations where available, or fall back to a clean **Survival / Session Score** tracker for unknown uploaded ROMs so every game has a working score HUD.
- Display **SCORE** and **BEST** live in the top HUD bar at all times.

---

## 6. Feature D: Supabase High-Score Database

Store and retrieve the highest score for each game in Supabase without adding a bundler.

### 1. Supabase Table Schema & RLS (Run in Supabase SQL Editor)
```sql
create table if not exists public.high_scores (
  id uuid default gen_random_uuid() primary key,
  game_id text not null,
  player_name text not null default 'Anonymous',
  score integer not null check (score >= 0),
  mode text not null default '1p',
  created_at timestamptz default now()
);

create index if not exists idx_high_scores_game_score
  on public.high_scores (game_id, score desc);

alter table public.high_scores enable row level security;

-- Allow anyone to read high scores
create policy "Public read high scores"
  on public.high_scores for select
  using (true);

-- Allow anyone to insert a new score
create policy "Public insert high scores"
  on public.high_scores for insert
  with check (score >= 0 and char_length(player_name) <= 24);
```

### 2. Frontend Integration (`supabase-client.js`)
- Use direct `fetch()` calls against the Supabase PostgREST endpoint (`${SUPABASE_URL}/rest/v1/high_scores`) with `apikey` and `Authorization: Bearer ${SUPABASE_ANON_KEY}` headers (zero external dependencies, works offline-gracefully).
- Store `SUPABASE_URL` and `SUPABASE_ANON_KEY` in a dedicated `supabase-config.js` file (with clear placeholder instructions and a fallback to `localStorage` if keys are not yet configured so the app never breaks).
- **Features:**
  - On ROM load, fetch the top high score (and optional top-5 leaderboard) for `game_id` from Supabase and display it as **HIGH SCORE** in the HUD.
  - Allow the user to set a **Player Name** (saved in `localStorage`).
  - Provide a **"Save High Score"** button (and automatic prompt/submission when a new high score is achieved on game over or reset) that inserts into `high_scores` and refreshes the HUD.

---

## 7. Verification & Testing Checklist

1. [ ] `cd emulator && wasm-pack build --target web` compiles cleanly with zero warnings/errors.
2. [ ] Opening the app in Chrome DevTools mobile emulation (e.g., iPhone 14 / Pixel 7, both portrait & landscape) fits cleanly in the viewport with no horizontal overflow or accidental zoom on rapid taps.
3. [ ] In **2P Local** mode, two simultaneous touch inputs (P1 + P2) work independently without cancelling each other.
4. [ ] In **vs. AI** mode on Pong, the AI tracks the ball and moves the P2 paddle smoothly across `Easy`, `Medium`, and `Hard` difficulties.
5. [ ] Playing **Space Invaders** displays a live updating **SCORE** in the HUD.
6. [ ] Submitting a high score writes to Supabase `high_scores` (when configured) and falls back cleanly to `localStorage` if Supabase credentials are not set.