// "My workspace": the user's saved characteristics and result history, kept only in this browser
// (localStorage). Nothing is sent to a server. A backup file (JSON) moves it between browsers.
//
// Shape (version 1):
// { version: 1, characteristics: [Characteristic], history: [Entry] }
// Characteristic: { id, part, partName, name, unit, lsl, usl, customer, minIndex, created, updated }
// Entry: { id, tool, at (ISO time), charId|null, title, summary: {..numbers..}, inputs: {..to reload..} }

export const STORAGE_KEY = 'qmstools.workspace.v1';
export const MAX_HISTORY = 500;
export const VERSION = 1;

const empty = () => ({ version: VERSION, characteristics: [], history: [] });
const str = (v, max = 120) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const numOrNull = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function cleanCharacteristic(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {
    id: str(c.id, 40) || newId('c'),
    part: str(c.part, 60), partName: str(c.partName), name: str(c.name), unit: str(c.unit, 20),
    lsl: numOrNull(c.lsl), usl: numOrNull(c.usl), customer: str(c.customer), minIndex: numOrNull(c.minIndex),
    created: str(c.created, 30), updated: str(c.updated, 30),
  };
  if (!out.part && !out.name) return null;
  return out;
}

function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !e.tool) return null;
  const plain = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  return {
    id: str(e.id, 40) || newId('h'), tool: str(e.tool, 40), at: str(e.at, 30) || new Date().toISOString(),
    charId: e.charId ? str(e.charId, 40) : null, title: str(e.title, 160),
    summary: plain(e.summary), inputs: plain(e.inputs),
  };
}

// Validates any parsed object into a workspace; unknown or broken items are dropped.
export function normalize(data) {
  if (!data || typeof data !== 'object') return empty();
  const characteristics = (Array.isArray(data.characteristics) ? data.characteristics : []).map(cleanCharacteristic).filter(Boolean);
  const history = (Array.isArray(data.history) ? data.history : []).map(cleanEntry).filter(Boolean)
    .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MAX_HISTORY);
  return { version: VERSION, characteristics, history };
}

export function createWorkspace(storage = defaultStorage()) {
  let data = empty();
  let available = !!storage;
  try { const raw = storage && storage.getItem(STORAGE_KEY); if (raw) data = normalize(JSON.parse(raw)); } catch { /* blocked or damaged: start empty */ }

  function persist() {
    if (!storage) return false;
    try { storage.setItem(STORAGE_KEY, JSON.stringify(data)); available = true; return true; } catch { available = false; return false; }
  }

  return {
    get available() { return available; },
    get data() { return data; },
    characteristics: () => [...data.characteristics].sort((a, b) => `${a.part} ${a.name}`.localeCompare(`${b.part} ${b.name}`)),
    getCharacteristic: (id) => data.characteristics.find((c) => c.id === id) || null,

    saveCharacteristic(input) {
      const now = new Date().toISOString();
      const existing = input.id ? data.characteristics.find((c) => c.id === input.id) : null;
      const c = cleanCharacteristic({ ...existing, ...input, created: existing?.created || now, updated: now });
      if (!c) return { ok: false, error: 'Enter a part number or a characteristic name' };
      if (c.lsl !== null && c.usl !== null && c.usl <= c.lsl) return { ok: false, error: 'USL must be greater than LSL' };
      data.characteristics = existing ? data.characteristics.map((x) => (x.id === c.id ? c : x)) : [...data.characteristics, c];
      return { ok: persist(), characteristic: c };
    },

    removeCharacteristic(id, { withHistory = false } = {}) {
      data.characteristics = data.characteristics.filter((c) => c.id !== id);
      data.history = withHistory ? data.history.filter((e) => e.charId !== id) : data.history.map((e) => (e.charId === id ? { ...e, charId: null } : e));
      return persist();
    },

    addEntry(entry) {
      const e = cleanEntry({ ...entry, id: undefined, at: entry.at || new Date().toISOString() });
      if (!e) return { ok: false, error: 'Nothing to save' };
      data.history = [e, ...data.history].slice(0, MAX_HISTORY);
      return { ok: persist(), entry: e };
    },

    removeEntry(id) { data.history = data.history.filter((e) => e.id !== id); return persist(); },

    // Newest first. Filter by tool and/or characteristic.
    history({ tool = null, charId = null, limit = MAX_HISTORY } = {}) {
      return data.history.filter((e) => (!tool || e.tool === tool) && (!charId || e.charId === charId)).slice(0, limit);
    },

    exportBackup() {
      return JSON.stringify({ app: 'QMS Tools by Flow360', exported: new Date().toISOString(), ...data }, null, 2);
    },

    // mode 'merge' keeps current items and adds new ones (same id: the backup wins); 'replace' swaps everything.
    importBackup(text, { mode = 'merge' } = {}) {
      let parsed;
      try { parsed = JSON.parse(text); } catch { return { ok: false, error: 'This file is not a QMS Tools backup (it is not valid JSON)' }; }
      if (!parsed || (!Array.isArray(parsed.characteristics) && !Array.isArray(parsed.history))) return { ok: false, error: 'This file is not a QMS Tools backup' };
      const incoming = normalize(parsed);
      if (mode === 'replace') data = incoming;
      else {
        const byId = (list, add) => { const m = new Map(list.map((x) => [x.id, x])); add.forEach((x) => m.set(x.id, x)); return [...m.values()]; };
        data = normalize({ characteristics: byId(data.characteristics, incoming.characteristics), history: byId(data.history, incoming.history) });
      }
      return { ok: persist(), characteristics: incoming.characteristics.length, history: incoming.history.length };
    },

    clear() { data = empty(); return persist(); },
  };
}

// Short label for a characteristic, e.g. "P-1001 · Bore diameter (mm)".
export function label(c) {
  if (!c) return '';
  const main = [c.part, c.name].filter(Boolean).join(' · ');
  return c.unit ? `${main} (${c.unit})` : main;
}
