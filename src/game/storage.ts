import {
  BusModConfig,
  DEFAULT_CUSTOMIZATION,
  DEFAULT_SAVE_DATA,
  DEFAULT_SETTINGS,
  SaveData,
} from './types';

const SAVE_KEY = 'ridestar_save_v1';
const DB_NAME = 'ridestar_mods_db';
const DB_VERSION = 1;
const MOD_STORE = 'bus_mods';
const META_KEY = 'ridestar_mod_configs_v1';

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE_DATA);
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      money: typeof parsed.money === 'number' && Number.isFinite(parsed.money) ? parsed.money : DEFAULT_SAVE_DATA.money,
      totalFaresEarned: typeof parsed.totalFaresEarned === 'number' ? parsed.totalFaresEarned : 0,
      totalFinesPaid: typeof parsed.totalFinesPaid === 'number' ? parsed.totalFinesPaid : 0,
      passengersServed: typeof parsed.passengersServed === 'number' ? parsed.passengersServed : 0,
      distanceKm: typeof parsed.distanceKm === 'number' ? parsed.distanceKm : 0,
      completedStops: Array.isArray(parsed.completedStops) ? parsed.completedStops : [],
      busFuel: typeof parsed.busFuel === 'number' ? Math.max(0, Math.min(100, parsed.busFuel)) : 88,
      busHealth: typeof parsed.busHealth === 'number' ? Math.max(10, Math.min(100, parsed.busHealth)) : 100,
      customization: {
        ...DEFAULT_CUSTOMIZATION,
        ...(parsed.customization ?? {}),
      },
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
      violations: Array.isArray(parsed.violations) ? parsed.violations.slice(0, 60) : [],
    };
  } catch {
    return structuredClone(DEFAULT_SAVE_DATA);
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    const trimmed: SaveData = {
      ...data,
      violations: data.violations.slice(0, 60),
    };
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(trimmed));
  } catch {
    // Storage quota or restricted context
  }
}

export function clearSaveData(): SaveData {
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
  return structuredClone(DEFAULT_SAVE_DATA);
}

// ---------- Mod Metadata in localStorage ----------
export function loadModConfigs(): BusModConfig[] {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistModConfigs(configs: BusModConfig[]): void {
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(configs));
  } catch {
    // ignore
  }
}

// ---------- Mod Binary Payloads in IndexedDB ----------
function openModDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MOD_STORE)) {
        db.createObjectStore(MOD_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open mod database.'));
  });
}

export async function saveModBinary(modId: string, data: ArrayBuffer): Promise<void> {
  const db = await openModDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MOD_STORE, 'readwrite');
    const store = tx.objectStore(MOD_STORE);
    const req = store.put(data, modId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to store mod file.'));
    tx.oncomplete = () => db.close();
  });
}

export async function loadModBinary(modId: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openModDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MOD_STORE, 'readonly');
      const store = tx.objectStore(MOD_STORE);
      const req = store.get(modId);
      req.onsuccess = () => {
        const res = req.result;
        if (res instanceof ArrayBuffer) resolve(res);
        else resolve(null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load mod file.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function deleteModBinary(modId: string): Promise<void> {
  try {
    const db = await openModDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MOD_STORE, 'readwrite');
      const store = tx.objectStore(MOD_STORE);
      const req = store.delete(modId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to delete mod file.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    // ignore
  }
}

/**
 * Validates an uploaded GLB/GLTF file safely before parsing.
 * Never executes any embedded script content.
 */
export async function validateModelFile(file: File): Promise<{
  ok: boolean;
  format: 'glb' | 'gltf';
  buffer?: ArrayBuffer;
  error?: string;
}> {
  const name = file.name.toLowerCase();
  const isGlb = name.endsWith('.glb');
  const isGltf = name.endsWith('.gltf');
  if (!isGlb && !isGltf) {
    return {
      ok: false,
      format: 'glb',
      error: 'Unsupported format. Please select a .glb or .gltf 3D model file.',
    };
  }
  const maxBytes = 40 * 1024 * 1024; // 40 MB safety cap
  if (file.size === 0) {
    return { ok: false, format: isGlb ? 'glb' : 'gltf', error: 'The selected file is empty.' };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      format: isGlb ? 'glb' : 'gltf',
      error: 'Model file exceeds the 40 MB browser storage limit.',
    };
  }

  const buffer = await file.arrayBuffer();
  if (isGlb) {
    if (buffer.byteLength < 12) {
      return { ok: false, format: 'glb', error: 'Invalid GLB binary header.' };
    }
    const magic = new DataView(buffer).getUint32(0, true);
    if (magic !== 0x46546c67) {
      return { ok: false, format: 'glb', error: 'File does not contain a valid glTF binary (GLB) signature.' };
    }
  } else {
    try {
      const text = new TextDecoder('utf-8').decode(buffer);
      // Reject any dangerous script tags or javascript URIs inside JSON metadata
      if (/<script|javascript:/i.test(text)) {
        return {
          ok: false,
          format: 'gltf',
          error: 'Rejected unsafe GLTF content containing script directives.',
        };
      }
      const parsed = JSON.parse(text) as { asset?: { version?: string } };
      if (!parsed || typeof parsed !== 'object' || !parsed.asset) {
        return { ok: false, format: 'gltf', error: 'Invalid GLTF JSON: missing asset header.' };
      }
    } catch {
      return { ok: false, format: 'gltf', error: 'Failed to parse GLTF JSON structure.' };
    }
  }

  return { ok: true, format: isGlb ? 'glb' : 'gltf', buffer };
}
