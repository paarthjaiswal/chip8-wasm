# AGENT.md — CHIP-8 Rust + WebAssembly Emulator

## 1. Project Overview & Goal
This project is a **CHIP-8 emulator** written in **pure Rust**, compiled to **WebAssembly (WASM)** via `wasm-pack`, and run in a **vanilla HTML/CSS/JavaScript** web interface (no frontend frameworks or bundlers).

**Objective:** Take the emulator from its current working core to a **complete, polished, playable browser application** where a user can:
1. Pick from bundled ROMs in `./roms/` **or** upload/drag-and-drop any local `.ch8` ROM file.
2. Play full CHIP-8 games smoothly in the browser with accurate 60 Hz timing, Web Audio sound, responsive keyboard + on-screen keypad controls, and crisp pixel rendering.

---

## 2. Current Repository State
```text
chip8-wasm/
├── emulator/
│   ├── src/
│   │   ├── cpu.rs        # Pure Rust Chip8 struct & full Fetch-Decode-Execute engine
│   │   ├── font.rs       # 80-byte built-in hex fontset (0x0 - 0xF)
│   │   └── lib.rs        # wasm-bindgen wrapper (Chip8Emulator)
│   └── Cargo.toml
├── roms/
│   └── 2-ibm-logo.ch8    # Bundled test/game ROMs
├── index.html            # Basic shell
└── main.js               # Basic WASM bootstrap & canvas loop
```

### What Is Already Implemented
- **Pure Rust Core (`emulator/src/cpu.rs` & `font.rs`):**
  - 4 KB RAM (`0x000..0xFFF`), 64×32 pixel buffer (`display`), 16 registers (`V0`–`VF`), 16-level call stack (`stack`, `sp`), `pc` starting at `0x200`, Index register `I`, 60 Hz `delay_timer` & `sound_timer`, 16-key `keypad`, and an LCG PRNG.
  - All standard CHIP-8 opcodes (`00E0`, `00EE`, `1NNN`–`DXYN`, `EX9E`/`EXA1`, `FX07`–`FX65`) implemented in `tick()`.
  - `load_rom(&mut self, data: &[u8])` resets all hardware state cleanly while preserving `FONTSET` in `0x000..0x050`.
  - Zero-copy display access via `display_ptr() -> *const u8` and `display_len() -> usize`.
- **WASM Bridge (`emulator/src/lib.rs`):**
  - Exposes `Chip8Emulator` with `new()`, `load_rom(Uint8Array)`, `tick()`, `tick_timers()`, `set_key(key, pressed)`, `is_beeping()`, `display_ptr()`, and `display_len()`.

---

## 3. Architectural Rules (Strictly Enforce)
1. **Keep the Core Pure:** Do **not** add `wasm-bindgen`, `web-sys`, or browser dependencies to `cpu.rs` or `font.rs`. All JS interop belongs strictly in `lib.rs`.
2. **Vanilla Web Frontend:** Use plain HTML5, CSS3, and ES Modules (`main.js`). Do **not** introduce React, Vite, Webpack, or Tailwind build pipelines.
3. **Zero-Copy Display Rendering:** Read pixels directly from WASM linear memory using `new Uint8Array(wasm.memory.buffer, emu.display_ptr(), emu.display_len())`. Do not copy arrays across the WASM boundary per frame.
4. **Build Command:** Whenever any `.rs` file is modified, rebuild with:
   ```bash
   cd emulator && wasm-pack build --target web
   ```

---

## 4. Required Features to Implement

### A. ROM Selection & Local File Upload
- **Bundled ROM Picker:** A `<select>` dropdown listing ROMs available in `./roms/` (with graceful error handling if a ROM file is not present).
- **Local ROM Upload:**
  - A file input (`<input type="file" accept=".ch8,.rom,.bin">`) allowing users to load any CHIP-8 ROM from their computer via `file.arrayBuffer()` → `new Uint8Array(buf)` → `emu.load_rom(bytes)`.
  - **Drag-and-Drop support** directly onto the emulator viewport/canvas with a visual drop highlight.
- **ROM Status Display:** Show the currently loaded ROM name, byte size, and clear error messages if a ROM exceeds CHIP-8's 3,584-byte limit (`4096 - 512`).

### B. Accurate Timing & Emulation Loop (`main.js`)
- **Monitor-Independent 60 Hz Loop:** Use `performance.now()` delta accumulation (`FRAME_INTERVAL = 1000 / 60`) inside `requestAnimationFrame` so `emu.tick_timers()` runs at **exactly 60 Hz** even on 120 Hz / 144 Hz monitors.
- **Configurable CPU Speed:** Default to `10` CPU cycles per 60 Hz frame (`600 Hz`), with a UI slider allowing the user to adjust speed between `5` and `25` cycles/frame (`300 Hz` – `1500 Hz`) for faster/slower games.
- **Playback Controls:**
  - **Pause / Resume** button (and keyboard shortcut like `Space` or `P`).
  - **Reset** button that reloads the currently active ROM byte buffer from memory (works for both bundled and uploaded ROMs).

### C. Web Audio API Sound (`is_beeping()`)
- Implement a clean Web Audio API buzzer (`AudioContext` + `OscillatorNode` set to `'square'` wave at ~440 Hz + `GainNode` at low volume, e.g. `0.08`).
- Lazily initialize/resume `AudioContext` on the first user interaction (click, keydown, or ROM load) to comply with browser autoplay policies.
- Start/stop (or ramp gain) smoothly based on `emu.is_beeping()` each 60 Hz frame.
- Provide a **Mute / Unmute** toggle button.

### D. Keyboard & On-Screen Keypad Controls
- Map the standard 16-key COSMAC VIP hex keypad to the left side of a QWERTY keyboard:
  ```text
  CHIP-8 Keypad       QWERTY Keyboard
  1  2  3  C          1  2  3  4
  4  5  6  D          Q  W  E  R
  7  8  9  E          A  S  D  F
  A  0  B  F          Z  X  C  V
  ```
- Handle both `keydown` and `keyup` events cleanly (call `e.preventDefault()` only for mapped game keys when not focused on an input, and release all keys on `window.blur` so keys never get stuck).
- **Interactive On-Screen Keypad:** Render a compact 4×4 hex keypad in the UI showing both the CHIP-8 hex label (`0`–`F`) and the mapped QWERTY key. Highlight keys live when pressed, and support pointer/touch (`pointerdown` / `pointerup` / `pointerleave`) so games are playable with mouse or touch.

### E. Crisp Display & Retro UI (`index.html` / CSS)
- Render the 64×32 buffer onto an HTML5 `<canvas>` with `image-rendering: pixelated;` and crisp integer scaling (e.g., `640×320` or responsive container maintaining `2:1` aspect ratio).
- Add a **Color Palette** selector (e.g., *Classic CRT Green*, *Amber Terminal*, *Game Boy Olive*, *Monochrome White*).
- Clean, modern dark-mode layout that keeps the canvas, controls, ROM loader, and keypad visible without clutter.

---

## 5. Verification & Testing Checklist
Before considering the task complete, verify:
1. [ ] `cd emulator && wasm-pack build --target web` compiles with zero errors or warnings.
2. [ ] Serving the root folder (`npx serve .`) loads without console errors.
3. [ ] `2-ibm-logo.ch8` renders the IBM logo cleanly on the canvas.
4. [ ] Uploading a local `.ch8` file via the file picker **and** via drag-and-drop loads and runs immediately.
5. [ ] Pressing Reset restarts an uploaded ROM without needing to re-upload it.
6. [ ] Pressing Pause freezes both `tick()` and `tick_timers()` and silences audio.
7. [ ] Audio beeps cleanly when `sound_timer > 0` and respects the Mute toggle.
8. [ ] Both QWERTY keyboard and on-screen keypad buttons trigger `emu.set_key(key, true/false)` accurately.