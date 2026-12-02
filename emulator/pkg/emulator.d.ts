/* tslint:disable */
/* eslint-disable */

export class Chip8Emulator {
    free(): void;
    [Symbol.dispose](): void;
    display_len(): number;
    display_ptr(): number;
    get_v(index: number): number;
    is_beeping(): boolean;
    load_rom(data: Uint8Array | number[]): void;
    constructor();
    ram_len(): number;
    ram_ptr(): number;
    set_key(key: number, pressed: boolean): void;
    tick(): void;
    tick_timers(): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_chip8emulator_free: (a: number, b: number) => void;
    readonly chip8emulator_display_len: (a: number) => number;
    readonly chip8emulator_display_ptr: (a: number) => number;
    readonly chip8emulator_get_v: (a: number, b: number) => number;
    readonly chip8emulator_is_beeping: (a: number) => number;
    readonly chip8emulator_load_rom: (a: number, b: number, c: number) => [number, number];
    readonly chip8emulator_new: () => number;
    readonly chip8emulator_ram_len: (a: number) => number;
    readonly chip8emulator_ram_ptr: (a: number) => number;
    readonly chip8emulator_set_key: (a: number, b: number, c: number) => void;
    readonly chip8emulator_tick: (a: number) => void;
    readonly chip8emulator_tick_timers: (a: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
