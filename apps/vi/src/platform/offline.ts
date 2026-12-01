// Offline support (I-30 Track B). Captures made with no network wait in an outbox on the phone (IndexedDB) and are sent
// as soon as the phone is back online; the answer then arrives like any other. Each capture has a client ID, so a retry
// after a dropped connection never creates a second message or request (the server answers a repeat with the first result).
// The field pack (verified SOPs, machine card, past fixes, approval route) is cached per worker for offline look-up.
import { getStoredToken } from './api';

export type OutboxKind = 'media' | 'voice' | 'text';
export type OutboxStatus = 'queued' | 'sending' | 'failed';

export interface OutboxItem {
  id: string; // client capture ID
  persona: string;
  session_id: string;
  kind: OutboxKind;
  media_kind?: 'photo' | 'video' | 'sound' | 'document';
  blob?: Blob;
  filename?: string;
  mime?: string;
  message: string;
  captured_at: string;
  geo?: { site_id: string; lat: number; lon: number; gps_source: string } | null;
  status: OutboxStatus;
  tries: number;
  last_error?: string;
  preview_url?: string; // object URL for the chat card (not stored)
}

const DB_NAME = 'vi-offline';
const DB_VERSION = 1;
const SIM_KEY = 'vi_sim_offline';
const bus = new EventTarget();

const STORES = ['outbox', 'fieldpack'];
let dbPromise: Promise<IDBDatabase> | null = null;
function rawOpen(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('fieldpack')) db.createObjectStore('fieldpack', { keyPath: 'persona' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab or a newer build wants to upgrade: let it, and reopen next time.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      // A database created elsewhere without our stores: upgrade it once to add them.
      if (STORES.some((n) => !db.objectStoreNames.contains(n))) {
        const next = Math.max(db.version + 1, DB_VERSION);
        db.close();
        rawOpen(next).then(resolve, reject);
        return;
      }
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}
/** One shared connection per page (many open connections can block an upgrade). */
function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) dbPromise = rawOpen().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r ? (r as IDBRequest<T>).result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/* ── online state: real network, or the presenter's "Simulate offline" switch ── */
export function simulatedOffline(): boolean {
  return localStorage.getItem(SIM_KEY) === '1';
}
export function setSimulatedOffline(on: boolean): void {
  if (on) localStorage.setItem(SIM_KEY, '1');
  else localStorage.removeItem(SIM_KEY);
  bus.dispatchEvent(new Event('change'));
  if (!on) void flushOutbox();
}
export function isOffline(): boolean {
  return simulatedOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false);
}
/** Network-looking failures (as opposed to the server answering with an error). */
export function looksLikeNetworkError(err: unknown): boolean {
  const m = String((err as any)?.message || err || '');
  return err instanceof TypeError || /Failed to fetch|NetworkError|Load failed|network/i.test(m);
}

export function onOfflineChange(fn: () => void): () => void {
  bus.addEventListener('change', fn);
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    bus.removeEventListener('change', fn);
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
}

/* ── outbox ── */
function newId(): string {
  return (crypto as any).randomUUID ? crypto.randomUUID() : `cap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueue(item: Omit<OutboxItem, 'id' | 'persona' | 'status' | 'tries' | 'captured_at'>): Promise<OutboxItem> {
  const full: OutboxItem = {
    ...item,
    id: newId(),
    persona: getStoredToken() || '',
    status: 'queued',
    tries: 0,
    captured_at: new Date().toISOString(),
  };
  await tx('outbox', 'readwrite', (s) => s.put(full));
  bus.dispatchEvent(new Event('change'));
  return full;
}

export async function listOutbox(persona = getStoredToken() || ''): Promise<OutboxItem[]> {
  const all = ((await tx<OutboxItem[]>('outbox', 'readonly', (s) => s.getAll() as IDBRequest<OutboxItem[]>)) || []).filter(
    (x) => x.persona === persona,
  );
  return all.sort((a, b) => a.captured_at.localeCompare(b.captured_at));
}

async function put(item: OutboxItem): Promise<void> {
  const { preview_url: _p, ...rest } = item;
  await tx('outbox', 'readwrite', (s) => s.put(rest));
  bus.dispatchEvent(new Event('change'));
}
async function remove(id: string): Promise<void> {
  await tx('outbox', 'readwrite', (s) => s.delete(id));
  bus.dispatchEvent(new Event('change'));
}

/** Clear everything this phone holds for a persona (sign-out / persona switch keeps other personas separate). */
export async function clearPersona(persona: string): Promise<void> {
  for (const it of await listOutbox(persona)) await remove(it.id);
  await tx('fieldpack', 'readwrite', (s) => s.delete(persona));
}

function headers(persona: string): Record<string, string> {
  return persona ? { 'X-Vi-Persona': persona } : {};
}

async function sendOne(it: OutboxItem): Promise<any> {
  const common = { client_capture_id: it.id, captured_at: it.captured_at, offline: 'true', session_id: it.session_id };
  if (it.kind === 'text') {
    const res = await fetch('/api/interact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers(it.persona) },
      body: JSON.stringify({ ...common, offline: true, message: it.message }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    return res.json();
  }
  const fd = new FormData();
  Object.entries(common).forEach(([k, v]) => fd.append(k, v));
  if (it.kind === 'voice') {
    fd.append('audio', it.blob as Blob, it.filename || 'voice.webm');
    const res = await fetch('/api/interact/voice', { method: 'POST', headers: headers(it.persona), body: fd });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    return res.json();
  }
  fd.append('file', new File([it.blob as Blob], it.filename || 'capture.bin', { type: it.mime || (it.blob as Blob).type }));
  fd.append('message', it.message);
  if (it.geo) {
    fd.append('site_id', it.geo.site_id);
    fd.append('lat', String(it.geo.lat));
    fd.append('lon', String(it.geo.lon));
    fd.append('gps_source', it.geo.gps_source);
  }
  const res = await fetch('/api/interact/media', { method: 'POST', headers: headers(it.persona), body: fd });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

export interface Delivered {
  item: OutboxItem;
  result: any;
}
type DeliveredFn = (d: Delivered) => void | Promise<void>;
const delivered = new Set<DeliveredFn>();
export function onDelivered(fn: DeliveredFn): () => void {
  delivered.add(fn);
  return () => delivered.delete(fn);
}

let flushing = false;
/** Send everything waiting for the current persona, oldest first. Stops at the first network failure. */
export async function flushOutbox(): Promise<number> {
  if (flushing || isOffline()) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const it of await listOutbox()) {
      if (isOffline()) break;
      it.status = 'sending';
      it.tries += 1;
      await put(it);
      try {
        const result = await sendOne(it);
        await remove(it.id);
        sent += 1;
        for (const fn of delivered) await fn({ item: it, result });
      } catch (err) {
        const net = looksLikeNetworkError(err);
        it.status = net ? 'queued' : 'failed';
        it.last_error = String((err as any)?.message || err).slice(0, 200);
        await put(it);
        if (net) break; // still no network: try again later
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}

export async function retryFailed(id: string): Promise<void> {
  const it = (await listOutbox()).find((x) => x.id === id);
  if (!it) return;
  it.status = 'queued';
  await put(it);
  void flushOutbox();
}
export async function discard(id: string): Promise<void> {
  await remove(id);
}

let started = false;
/** Flush when the network returns, when the app comes back to the foreground, and every 15 s while items wait. */
export function startOutboxSync(): void {
  if (started) return;
  started = true;
  const kick = () => void flushOutbox();
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kick();
  });
  window.setInterval(kick, 15000);
  kick();
}

/* ── field pack ── */
export interface FieldPack {
  persona: string;
  version: string;
  built_at: string;
  demo_title?: string;
  sops: { sop_id: string; title: string; version?: string; primary: boolean; lines: { line_id: string; n: number; kind: string; text: string }[] }[];
  machine: { asset_id: string; name: string; site?: string; zone?: string; oem?: string; model?: string; criticality?: string; last_service?: string; components: { id: string; name: string }[] } | null;
  past_fixes: { card_id: string; symptom: string; root_cause: string; fix: string; outcome?: string; date?: string }[];
  approval_route: { approver?: string; next?: string; request_type?: string };
  offline_rule: string;
  saved_at?: string;
}

export async function getFieldPack(persona = getStoredToken() || ''): Promise<FieldPack | undefined> {
  return tx<FieldPack>('fieldpack', 'readonly', (s) => s.get(persona) as IDBRequest<FieldPack>);
}

/** Download the worker's field pack when online (kept if unchanged); returns what is cached either way. */
export async function refreshFieldPack(): Promise<FieldPack | undefined> {
  const persona = getStoredToken() || '';
  if (!persona) return undefined;
  const cached = await getFieldPack(persona);
  if (isOffline()) return cached;
  try {
    const res = await fetch('/api/fieldpack', { headers: headers(persona) });
    if (!res.ok) return cached;
    const pack = (await res.json()) as FieldPack;
    if (!cached || cached.version !== pack.version) {
      await tx('fieldpack', 'readwrite', (s) => s.put({ ...pack, persona, saved_at: new Date().toISOString() }));
      bus.dispatchEvent(new Event('change'));
    }
    try {
      await (navigator.storage as any)?.persist?.(); // ask the browser not to evict the pack
    } catch {
      /* optional */
    }
    return (await getFieldPack(persona)) || pack;
  } catch {
    return cached;
  }
}

export async function storageSummary(): Promise<{ usedMb: number; quotaMb: number } | null> {
  try {
    const est = await navigator.storage.estimate();
    return { usedMb: Math.round(((est.usage || 0) / 1048576) * 10) / 10, quotaMb: Math.round((est.quota || 0) / 1048576) };
  } catch {
    return null;
  }
}
