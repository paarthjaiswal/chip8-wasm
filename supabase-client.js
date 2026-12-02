import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config.js';

const LOCAL_SCORES_KEY = 'chip8_wasm_high_scores_v1';
const PLAYER_NAME_KEY = 'chip8_wasm_player_name_v1';
const MAX_PLAYER_NAME_LEN = 24;

export function isSupabaseConfigured() {
  return (
    typeof SUPABASE_URL === 'string' &&
    SUPABASE_URL.trim().startsWith('http') &&
    typeof SUPABASE_ANON_KEY === 'string' &&
    SUPABASE_ANON_KEY.trim().length > 20
  );
}

export function sanitizePlayerName(name) {
  const trimmed = String(name || '').trim().slice(0, MAX_PLAYER_NAME_LEN);
  return trimmed || 'Anonymous';
}

export function getPlayerName() {
  try {
    return sanitizePlayerName(localStorage.getItem(PLAYER_NAME_KEY));
  } catch {
    return 'Anonymous';
  }
}

export function setPlayerName(name) {
  const clean = sanitizePlayerName(name);
  try {
    localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch {
    // Ignore storage quota/availability errors
  }
  return clean;
}

function readLocalStore() {
  try {
    const raw = localStorage.getItem(LOCAL_SCORES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalStore(store) {
  try {
    localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota/availability errors
  }
}

function getLocalEntries(gameId, limit = 5) {
  const store = readLocalStore();
  const list = Array.isArray(store[gameId]) ? store[gameId] : [];
  return [...list]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function saveLocalEntry(entry) {
  const store = readLocalStore();
  const list = Array.isArray(store[entry.game_id]) ? store[entry.game_id] : [];
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  store[entry.game_id] = list.slice(0, 20);
  writeLocalStore(store);
}

function getHeaders() {
  return {
    apikey: SUPABASE_ANON_KEY.trim(),
    Authorization: `Bearer ${SUPABASE_ANON_KEY.trim()}`,
    'Content-Type': 'application/json',
  };
}

function getEndpoint() {
  return `${SUPABASE_URL.trim().replace(/\/+$/, '')}/rest/v1/high_scores`;
}

/**
 * Fetches the top scores for `gameId` from Supabase, falling back to localStorage
 * when credentials are unconfigured or the network is offline.
 */
export async function fetchLeaderboard(gameId, limit = 5) {
  const localEntries = getLocalEntries(gameId, limit);
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      source: 'local',
      topScore: localEntries[0]?.score ?? 0,
      entries: localEntries,
    };
  }

  try {
    const url = `${getEndpoint()}?select=id,game_id,player_name,score,mode,created_at&game_id=eq.${encodeURIComponent(gameId)}&order=score.desc,created_at.asc&limit=${limit}`;
    const res = await fetch(url, { headers: getHeaders() });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const entries = await res.json();
    const normalized = Array.isArray(entries) ? entries : [];
    const remoteTop = normalized[0]?.score ?? 0;
    const localTop = localEntries[0]?.score ?? 0;
    return {
      configured: true,
      source: 'supabase',
      topScore: Math.max(remoteTop, localTop),
      entries: normalized,
    };
  } catch (err) {
    return {
      configured: true,
      source: 'local',
      topScore: localEntries[0]?.score ?? 0,
      entries: localEntries,
      error: err.message,
    };
  }
}

/**
 * Submits a score to Supabase (when configured) and updates the local fallback cache.
 */
export async function submitHighScore({ gameId, playerName, score, mode = '1p' }) {
  const numericScore = Math.max(0, Math.floor(Number(score) || 0));
  const cleanName = sanitizePlayerName(playerName);
  const entry = {
    game_id: gameId,
    player_name: cleanName,
    score: numericScore,
    mode,
    created_at: new Date().toISOString(),
  };

  saveLocalEntry(entry);

  if (!isSupabaseConfigured()) {
    return {
      ok: true,
      source: 'local',
      entry,
    };
  }

  try {
    const res = await fetch(getEndpoint(), {
      method: 'POST',
      headers: {
        ...getHeaders(),
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        game_id: entry.game_id,
        player_name: entry.player_name,
        score: entry.score,
        mode: entry.mode,
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text}`);
    }
    const rows = await res.json();
    return {
      ok: true,
      source: 'supabase',
      entry: Array.isArray(rows) && rows[0] ? rows[0] : entry,
    };
  } catch (err) {
    return {
      ok: false,
      source: 'local',
      entry,
      error: err.message,
    };
  }
}
