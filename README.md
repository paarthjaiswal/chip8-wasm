<!-- PORTFOLIO:META:START
{
  "order": 99,
  "title": "CHIP-8 WASM Arcade",
  "subtitle": "Rust Emulator & WebAssembly Arcade",
  "timeframe": "Dec 2026",
  "span": "1x1",
  "previewType": "iframe",
  "skills": [
    "Rust",
    "WebAssembly",
    "Systems Programming",
    "Vanilla JavaScript",
    "Web Audio & Canvas"
  ],
  "techStack": [
    "Rust",
    "WebAssembly (wasm-pack)",
    "JavaScript (ES Modules)",
    "HTML5 Canvas & Web Audio",
    "Supabase PostgREST"
  ],
  "description": [
    {
      "label": "Why I Built It",
      "text": "Explore virtual machine architecture and zero-copy Rust-to-WASM memory sharing through a browser-playable CHIP-8 arcade."
    },
    {
      "label": "What I Learned",
      "bullets": [
        "Decoupling a pure Rust CPU/RAM core from wasm-bindgen bindings and 60 Hz browser timing.",
        "Building flicker-proof Pong and Space Invaders vision bots directly over a 64x32 display buffer."
      ]
    }
  ],
  "impactMetric": "Zero-copy WASM framebuffer at 60 Hz",
  "roleFit": "Systems / Full-Stack Engineer",
  "architectureFlow": [
    "Rust CPU Core",
    "wasm-bindgen Bridge",
    "Zero-Copy Display + AI",
    "Canvas / Web Audio / Supabase"
  ],
  "benchmarks": [
    { "label": "Memory & Display", "value": "4 KB RAM, 64x32 Framebuffer" },
    { "label": "Core Runtime", "value": "Pure Rust -> WebAssembly (wasm-pack)" },
    { "label": "Timing & Speed", "value": "60 Hz Timers, 300 to 1500 Hz CPU" }
  ],
  "schemaSnippet": "pub struct Chip8 {\n    ram: [u8; RAM_SIZE],\n    display: [u8; SCREEN_WIDTH * SCREEN_HEIGHT],\n    pc: u16,\n    v: [u8; 16],\n    i: u16,\n    stack: [u16; 16],\n    delay_timer: u8,\n    sound_timer: u8,\n}"
}
PORTFOLIO:META:END -->

# CHIP-8 WASM Arcade

> Pure Rust CHIP-8 virtual machine compiled to WebAssembly with a mobile-first arcade UI, display-vision AI, and Supabase leaderboards.

## Overview

A browser-playable CHIP-8 emulator built around a hardware-accurate Rust Fetch-Decode-Execute core compiled to WebAssembly via `wasm-pack`. The frontend runs on zero-dependency HTML5, CSS3, and ES Modules with multi-touch mobile controls, live score extraction, and autonomous AI gameplay.

- **Clean Core Boundary:** Keeps `cpu.rs` and `font.rs` 100% pure Rust while isolating JS interop in `lib.rs`.
- **Zero-Copy Framebuffer:** Reads pixels directly from WASM linear memory without per-frame array copies.
- **Vision-Driven AI:** Drives `PongAI` and `SinglePlayerAI` solely from the live 64×32 pixel buffer with instant user takeover.

## Key Features

- **Pure Rust CHIP-8 Core:** Implements all standard opcodes (`00E0`–`FX65`), 4 KB RAM, 16-level stack, 60 Hz timers, and built-in hex fontset in [cpu.rs](emulator/src/cpu.rs).
- **ROM Library & Drag-and-Drop:** Bundles 9 game and test ROMs in `roms/` plus `+ Add ROM`, drag-and-drop upload, and `localStorage` persistence under **My ROMs**.
- **Single-Player AI with Instant Takeover:** Defaults to **AI Play** for Space Invaders, Brix, Breakout, and 1P Pong, handing control to the user on the first keypress or touch.
- **Multiplayer & Trajectory-Predicting Pong AI:** Auto-detects multiplayer ROMs (`Pong`) to enable **2P Local** split-screen touch zones (with 180° P2 flip) and **vs AI** (`Easy` / `Medium` / `Hard`).
- **Mobile-First Multi-Touch & Audio:** Tracks touches by `pointerId`, adapts across desktop, portrait (`100dvh`), and landscape docks, and drives a 440 Hz Web Audio square-wave buzzer.
- **Live Score HUD & Leaderboards:** Extracts game-specific scores in [game-profiles.js](game-profiles.js) and syncs high scores via Supabase PostgREST or `localStorage` fallback.

## Tech Stack & Architecture

- **Emulator Core:** Rust (`edition = "2021"`), `wasm-bindgen`, `wasm-pack`
- **Frontend:** Vanilla HTML5 Canvas (`image-rendering: pixelated`), CSS3, ES Modules, Web Audio API
- **Persistence:** Supabase PostgREST (`fetch`) with `localStorage` fallback for offline scores and custom ROMs

```mermaid
flowchart LR
    A[ROM Bytes .ch8] --> B[Rust Chip8 Core]
    B --> C[wasm-bindgen Bridge]
    C --> D[Zero-Copy Uint8Array Views]
    D --> E[Canvas + Score HUD + AI Vision]
    E --> F[Supabase / localStorage]
```

- **State & Memory Bridge:** `Chip8Emulator` in [lib.rs](emulator/src/lib.rs) exposes `display_ptr()`, `ram_ptr()`, and `get_v()` so [main.js](main.js) and [game-profiles.js](game-profiles.js) inspect state without copying memory.
- **Deterministic 60 Hz Loop:** [main.js](main.js) uses `performance.now()` delta accumulation (`1000 / 60` ms) to keep timers at 60 Hz regardless of monitor refresh rate while scaling CPU speed (`5`–`25` cycles/frame).
- **Keyboard & Drawer Controls:** `Space` / `P` toggles pause, `Esc` toggles the Settings & Leaderboard drawer, and `1-4 / Q-R / A-F / Z-V` (plus Arrow keys) map to the hex keypad.

## Run Locally

- **Prerequisites:** Rust toolchain (`wasm32-unknown-unknown` target), `wasm-pack`, Node.js

| Config Key | File | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | `supabase-config.js` | Optional Supabase project URL for global high scores |
| `SUPABASE_ANON_KEY` | `supabase-config.js` | Optional public anon key; falls back to `localStorage` if empty |

```bash
git clone <your-repo-url>
cd chip8-wasm

# Build the Rust -> WebAssembly package
cd emulator && wasm-pack build --target web && cd ..

# Serve over HTTP (required for ES modules, .wasm, and ROM fetch)
npx serve .
```
