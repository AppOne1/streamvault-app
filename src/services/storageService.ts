import { AppSettings, DownloadTask, Language, UserSession } from '../types';
import {
  AccountQuotaSnapshot,
  getAccountQuotaSnapshot,
  restoreAccountQuotaSnapshot
} from './quotaService';
import { fetchBackendApi, getApiUrl } from './platformDetector';

// In-memory Bearer session token (NEVER stored in localStorage)
let inMemoryAuthToken: string | null = null;

export function setAuthSessionToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function getAuthSessionToken(): string | null {
  return inMemoryAuthToken;
}

export function clearAuthSessionToken(): void {
  inMemoryAuthToken = null;
}

const STORAGE_KEYS = {
  TASKS: 'onedownload_tasks_v2',
  SETTINGS: 'onedownload_settings_v4',
  SESSION: 'onedownload_session_v2',
  OD_USER_SESSION: 'od_user_session',
  ACCOUNT_CURRENCY_LOCK: 'onedownload_account_currency_lock_v1'
};

const DB_NAME = 'OneDownloadOfflineDB';
const DB_VERSION = 2;
export const OFFLINE_MEDIA_STORE = 'offline_media';
const LEGACY_BLOB_STORE = 'media_blobs';
const IDB_SESSION_RECORD_KEY = '__od_user_session_record__';
const IDB_TASKS_BACKUP_KEY = '__od_tasks_backup_record__';

function readNativePersistentJson(key: string): string | null {
  try {
    const win = window as unknown as {
      OneDownloadNative?: { loadPersistentJson?: (k: string) => string };
    };
    if (win?.OneDownloadNative && typeof win.OneDownloadNative.loadPersistentJson === 'function') {
      const val = win.OneDownloadNative.loadPersistentJson(key);
      if (val && typeof val === 'string' && val.trim().length > 0) {
        return val;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeNativePersistentJson(key: string, value: string): void {
  try {
    const win = window as unknown as {
      OneDownloadNative?: { savePersistentJson?: (k: string, v: string) => boolean };
    };
    if (win?.OneDownloadNative && typeof win.OneDownloadNative.savePersistentJson === 'function') {
      win.OneDownloadNative.savePersistentJson(key, value);
    }
  } catch {
    // ignore
  }
}

export interface OfflineMediaRecord {
  id: string; // taskId or unique ID
  mediaBlob?: Blob; // optional raw binary Blob
  mimeType: string; // 'video/mp4' | 'audio/mpeg' | 'audio/mp4' etc.
  title: string;
  thumbnail: string;
  duration: number; // in seconds
  fileSize: number; // in bytes
  fileName: string;
  format: string; // 'mp4' | 'mp3' etc.
  quality: string;
  downloadedAt: number;
  platform: string;
  sourceUrl: string;
  directUrl?: string;
}

// IndexedDB Helper for persistent offline audio/video storage
function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_MEDIA_STORE)) {
        db.createObjectStore(OFFLINE_MEDIA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LEGACY_BLOB_STORE)) {
        db.createObjectStore(LEGACY_BLOB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Saves genuine media Blob and complete metadata to the offline_media ObjectStore
 */
export async function saveOfflineMedia(record: OfflineMediaRecord): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction([OFFLINE_MEDIA_STORE, LEGACY_BLOB_STORE], 'readwrite');
    const store = tx.objectStore(OFFLINE_MEDIA_STORE);
    store.put(record);

    // Also put in legacy store for backward compatibility
    const legacyStore = tx.objectStore(LEGACY_BLOB_STORE);
    legacyStore.put({ id: record.id, blob: record.mediaBlob, updatedAt: Date.now() });

    await new Promise((res, rej) => {
      tx.oncomplete = () => res(undefined);
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    console.error('Could not save media record to IndexedDB offline_media:', err);
  }
}

/**
 * Retrieves raw OfflineMediaRecord from offline_media store
 */
export async function getOfflineMedia(id: string): Promise<OfflineMediaRecord | null> {
  try {
    const db = await getDB();
    const tx = db.transaction(OFFLINE_MEDIA_STORE, 'readonly');
    const store = tx.objectStore(OFFLINE_MEDIA_STORE);
    const request = store.get(id);
    return new Promise((resolve) => {
      request.onsuccess = () => {
        resolve(request.result || null);
      };
      request.onerror = () => resolve(null);
    });
  } catch (err) {
    console.warn('Error reading from offline_media:', err);
    return null;
  }
}

/**
 * Retrieves all offline records from offline_media store
 */
export async function getAllOfflineMedia(): Promise<OfflineMediaRecord[]> {
  try {
    const db = await getDB();
    const tx = db.transaction(OFFLINE_MEDIA_STORE, 'readonly');
    const store = tx.objectStore(OFFLINE_MEDIA_STORE);
    const request = store.getAll();
    return new Promise((resolve) => {
      request.onsuccess = () => {
        resolve(request.result || []);
      };
      request.onerror = () => resolve([]);
    });
  } catch (err) {
    console.warn('Error fetching all offline media records:', err);
    return [];
  }
}

/**
 * Deletes record from offline_media
 */
export async function deleteOfflineMedia(id: string): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction([OFFLINE_MEDIA_STORE, LEGACY_BLOB_STORE], 'readwrite');
    tx.objectStore(OFFLINE_MEDIA_STORE).delete(id);
    tx.objectStore(LEGACY_BLOB_STORE).delete(id);
  } catch (err) {
    console.warn('Error deleting from offline_media:', err);
  }
}

/**
 * Clears all records from offline_media
 */
export async function clearAllOfflineMedia(): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction([OFFLINE_MEDIA_STORE, LEGACY_BLOB_STORE], 'readwrite');
    tx.objectStore(OFFLINE_MEDIA_STORE).clear();
    tx.objectStore(LEGACY_BLOB_STORE).clear();
  } catch (err) {
    console.warn('Error clearing offline_media:', err);
  }
}

export async function saveMediaBlobToIDB(id: string, blob: Blob): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
    const store = tx.objectStore(LEGACY_BLOB_STORE);
    store.put({ id, blob, updatedAt: Date.now() });
  } catch (err) {
    console.warn('Could not cache blob to IndexedDB:', err);
  }
}

export async function getMediaBlobFromIDB(id: string): Promise<Blob | null> {
  // First try offline_media store
  const record = await getOfflineMedia(id);
  if (record && record.mediaBlob) {
    return record.mediaBlob;
  }

  // Fallback to legacy blob store
  try {
    const db = await getDB();
    const tx = db.transaction(LEGACY_BLOB_STORE, 'readonly');
    const store = tx.objectStore(LEGACY_BLOB_STORE);
    const request = store.get(id);
    return new Promise((resolve) => {
      request.onsuccess = () => {
        if (request.result && request.result.blob) {
          resolve(request.result.blob);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlobFromIDB(id: string): Promise<void> {
  return deleteOfflineMedia(id);
}

export async function clearAllIDBBlobs(): Promise<void> {
  return clearAllOfflineMedia();
}

function normalizeStoredThumbnail(thumb?: string, videoId?: string): string {
  if (videoId && /^[\w-]{11}$/.test(videoId)) {
    return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  if (!thumb) return '';
  if (thumb.includes('/api/media/thumbnail')) {
    try {
      const qIndex = thumb.indexOf('?');
      if (qIndex !== -1) {
        const params = new URLSearchParams(thumb.slice(qIndex + 1));
        const yt = params.get('yt');
        if (yt) return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
        const ig = params.get('ig');
        if (ig) {
          return `https://wsrv.nl/?url=${encodeURIComponent(
            `https://www.instagram.com/p/${ig}/media/?size=l`
          )}&w=480&output=jpg`;
        }
        const innerUrl = params.get('url');
        if (innerUrl) {
          if (innerUrl.includes('i.ytimg.com') || innerUrl.includes('aparat.com')) {
            return innerUrl;
          }
          return `https://wsrv.nl/?url=${encodeURIComponent(innerUrl)}&w=480&output=jpg`;
        }
      }
    } catch {
      // ignore
    }
  }
  return thumb;
}

// LocalStorage + Native File Bridge helpers for tasks & metadata
export function loadTasksFromStorage(): DownloadTask[] {
  try {
    let raw = localStorage.getItem(STORAGE_KEYS.TASKS);
    if (!raw || raw === '[]') {
      const nativeRaw = readNativePersistentJson(STORAGE_KEYS.TASKS);
      if (nativeRaw && nativeRaw !== '[]') {
        raw = nativeRaw;
        try {
          localStorage.setItem(STORAGE_KEYS.TASKS, nativeRaw);
        } catch {
          // ignore
        }
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t: DownloadTask) => {
      const cleanThumb = normalizeStoredThumbnail(t.thumbnail, t.videoId);
      if (t.status === 'downloading' || t.status === 'queued' || (t.status as string) === 'merging') {
        return {
          ...t,
          thumbnail: cleanThumb,
          status: 'paused',
          speedBytesPerSec: 0,
          speedFormatted: 'آماده ادامه دانلود'
        };
      }
      return {
        ...t,
        thumbnail: cleanThumb
      };
    });
  } catch (err) {
    console.error('Failed to load tasks from localStorage:', err);
    return [];
  }
}

/**
 * Requests Persistent Storage (`navigator.storage.persist()`) on app startup
 * so the operating system / browser does not evict IndexedDB video Blobs during cache cleanup.
 */
export async function ensurePersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      const alreadyPersisted = navigator.storage.persisted
        ? await navigator.storage.persisted()
        : false;
      if (alreadyPersisted) return true;
      return await navigator.storage.persist();
    }
  } catch (err) {
    console.warn('Persistent storage request notice:', err);
  }
  return false;
}

/**
 * Hydrates completed downloads from the dedicated IndexedDB `offline_media` ObjectStore
 * on app startup. Ensures that after closing and reopening the app:
 * 1. Every completed download has its binary `mediaBlob` and `blobUrl` ready for 100% offline playback.
 * 2. Even if localStorage was cleared, any video saved in IndexedDB is restored with full metadata.
 */
export async function hydrateTasksFromIndexedDB(
  existingTasks: DownloadTask[],
  strictAccountScope = false
): Promise<DownloadTask[]> {
  try {
    const records = await getAllOfflineMedia();
    if (!records || records.length === 0) return existingTasks;

    const recordMap = new Map<string, OfflineMediaRecord>();
    for (const rec of records) {
      if (rec && rec.id) {
        recordMap.set(rec.id, rec);
      }
    }

    const formatSize = (bytes: number) => {
      if (!bytes || bytes <= 0) return '0 B';
      const mb = bytes / (1024 * 1024);
      return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
    };

    // IMPORTANT OOM PREVENTION:
    // Do NOT attach `rec.mediaBlob` or call `URL.createObjectURL(rec.mediaBlob)` for every video on startup!
    // Keeping 300MB+ of video Blobs pinned in React state causes Android WebView OutOfMemoryError.
    // BuiltInMediaPlayer, saveFileToDisk, and shareDownloadedMediaFile load `getOfflineMedia(task.id)` on-demand.
    const updatedTasks = existingTasks.map((task) => {
      const rec = recordMap.get(task.id);
      if (rec) {
        recordMap.delete(task.id);
        return {
          ...task,
          status: 'completed' as const,
          title: task.title || rec.title,
          thumbnail: normalizeStoredThumbnail(task.thumbnail || rec.thumbnail, task.videoId),
          fileName: task.fileName || rec.fileName,
          totalBytes: rec.fileSize || task.totalBytes,
          downloadedBytes: rec.fileSize || task.downloadedBytes,
          totalSizeFormatted: formatSize(rec.fileSize || task.totalBytes),
          downloadedSizeFormatted: formatSize(rec.fileSize || task.downloadedBytes),
          completedAt: task.completedAt || rec.downloadedAt,
          mediaBlob: undefined,
          blobUrl: undefined
        };
      }
      return task;
    });

    // When hydrating a specific logged-in account, NEVER pull orphaned IDB blobs or global backups
    // belonging to a different user's account into this account's task list!
    if (strictAccountScope) {
      return updatedTasks;
    }

    // Also restore any IndexedDB backup task list if localStorage was cleared (guest mode only)
    try {
      const db = await getDB();
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readonly');
      const store = tx.objectStore(LEGACY_BLOB_STORE);
      const req = store.get(IDB_TASKS_BACKUP_KEY);
      const backupList = await new Promise<DownloadTask[]>((resolve) => {
        req.onsuccess = () => resolve(Array.isArray(req.result?.tasks) ? req.result.tasks : []);
        req.onerror = () => resolve([]);
      });
      if (backupList.length > 0) {
        const currentIds = new Set(updatedTasks.map((t) => t.id));
        for (const bt of backupList) {
          if (bt && bt.id && !currentIds.has(bt.id)) {
            updatedTasks.push({
              ...bt,
              thumbnail: normalizeStoredThumbnail(bt.thumbnail, bt.videoId),
              mediaBlob: undefined,
              blobUrl: undefined
            });
            currentIds.add(bt.id);
          }
        }
      }
    } catch {
      // ignore
    }

    // Also restore any IndexedDB records that were not in localStorage
    const restoredFromIdb: DownloadTask[] = [];
    recordMap.forEach((rec) => {
      const isAudio =
        (rec.mimeType || '').includes('audio') ||
        rec.format === 'mp3' ||
        rec.format === 'm4a';
      const sizeStr = formatSize(rec.fileSize);
      restoredFromIdb.push({
        id: rec.id,
        mediaId: rec.id,
        originalUrl: rec.sourceUrl || '',
        title: rec.title || rec.fileName || 'Downloaded Media',
        platform: (rec.platform as any) || 'youtube',
        thumbnail: normalizeStoredThumbnail(rec.thumbnail),
        durationFormatted: '01:00',
        durationSeconds: rec.duration || 60,
        format: {
          id: `${rec.id}-fmt`,
          type: isAudio ? 'audio' : 'video',
          format: (rec.format as any) || (isAudio ? 'mp3' : 'mp4'),
          qualityLabel: rec.quality || (isAudio ? '320kbps' : '720p HD'),
          vCodec: isAudio ? undefined : 'H.264',
          aCodec: 'AAC',
          estimatedSizeBytes: rec.fileSize || 0,
          estimatedSizeFormatted: sizeStr
        },
        status: 'completed',
        progressPercent: 100,
        downloadedBytes: rec.fileSize || 0,
        totalBytes: rec.fileSize || 0,
        downloadedSizeFormatted: sizeStr,
        totalSizeFormatted: sizeStr,
        speedBytesPerSec: 0,
        speedFormatted: 'پایان یافت',
        elapsedSeconds: 0,
        etaSeconds: 0,
        createdAt: rec.downloadedAt || Date.now(),
        completedAt: rec.downloadedAt || Date.now(),
        fileName: rec.fileName || `${rec.title || 'video'}.${isAudio ? 'mp3' : 'mp4'}`,
        directUrl: rec.directUrl,
        mediaBlob: undefined,
        blobUrl: undefined
      });
    });

    const combined = [...updatedTasks, ...restoredFromIdb];
    if (combined.length > existingTasks.length) {
      saveTasksToStorage(combined);
    }
    return combined;
  } catch (err) {
    console.warn('Hydrate tasks from IndexedDB notice:', err);
    return existingTasks;
  }
}

export function saveTasksToStorage(tasks: DownloadTask[]): void {
  // Strip in-memory blob URLs and blobs before saving JSON
  const sanitized = tasks.map((t) => ({
    ...t,
    blobUrl: undefined,
    mediaBlob: undefined
  }));
  const serialized = JSON.stringify(sanitized);

  try {
    localStorage.setItem(STORAGE_KEYS.TASKS, serialized);
  } catch (err) {
    console.error('Failed to save tasks to localStorage:', err);
  }

  // Always mirror tasks into Android Native Permanent File Storage
  writeNativePersistentJson(STORAGE_KEYS.TASKS, serialized);

  // Also mirror tasks into IndexedDB backup store
  getDB()
    .then((db) => {
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(LEGACY_BLOB_STORE);
      store.put({
        id: IDB_TASKS_BACKUP_KEY,
        tasks: sanitized,
        updatedAt: Date.now()
      });
    })
    .catch(() => {});
}

/**
 * Clears ONLY the active working tasks list on logout/account switch while keeping every
 * account's vault snapshot and IndexedDB offline media Blobs 100% intact!
 */
export function clearActiveTasksList(): void {
  try {
    localStorage.setItem(STORAGE_KEYS.TASKS, '[]');
  } catch {
    // ignore
  }
  writeNativePersistentJson(STORAGE_KEYS.TASKS, '[]');
  getDB()
    .then((db) => {
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(LEGACY_BLOB_STORE);
      store.delete(IDB_TASKS_BACKUP_KEY);
    })
    .catch(() => {});
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'fa', // Default to Persian (FA) on first installation for Persian markets (CafeBazaar & Myket)
  theme: 'dark',
  autoPlayAfterDownload: false,
  autoSaveToDevice: false, // Keep downloaded files in internal IndexedDB vault; user saves to device optionally via button
  autoSniffClipboard: true, // Smart clipboard auto-sniffer controlled from Settings
  downloadPathHint: 'Downloads/OneDownload',
  chunkConcurrency: 4
};

export function loadSettingsFromStorage(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettingsToStorage(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    localStorage.setItem('onedownload_auto_sniff_enabled_v1', String(settings.autoSniffClipboard));
  } catch (err) {
    console.error('Failed to save settings:', err);
  }
}

export const GUEST_DEFAULT_NAMES = [
  'کاربر وان دانلود',
  'کاربر مهمان (وان دانلود)',
  'زائر (وان داونلود)',
  'مستخدم وان داونلود',
  'Guest User (OneDownload)',
  'OneDownload User'
];

export function isDefaultGuestName(name?: string): boolean {
  if (!name || !name.trim()) return true;
  return GUEST_DEFAULT_NAMES.includes(name.trim());
}

export function getLocalizedGuestName(language: Language): string {
  if (language === 'ar') return 'زائر (وان داونلود)';
  if (language === 'en') return 'Guest User (OneDownload)';
  return 'کاربر مهمان (وان دانلود)';
}

export const DEFAULT_SESSION: UserSession = {
  isLoggedIn: false,
  user: {
    id: 'guest-onedownload',
    name: 'کاربر مهمان (وان دانلود)',
    email: '',
    avatarUrl: '',
    plan: 'Free',
    quotaUsedMb: 0,
    quotaMaxMb: 1024
  }
};

export function loadSessionFromStorage(): UserSession {
  try {
    let raw =
      localStorage.getItem(STORAGE_KEYS.OD_USER_SESSION) ||
      localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!raw) {
      raw =
        readNativePersistentJson(STORAGE_KEYS.OD_USER_SESSION) ||
        readNativePersistentJson(STORAGE_KEYS.SESSION);
    }
    const currentSettings = loadSettingsFromStorage();
    const localizedDefaultName = getLocalizedGuestName(currentSettings.language);
    if (!raw) {
      return {
        ...DEFAULT_SESSION,
        user: { ...DEFAULT_SESSION.user, name: localizedDefaultName }
      };
    }
    const parsed: UserSession = JSON.parse(raw);
    if (!parsed.user || parsed.user.id === 'user-vip-appone') {
      const resetSession = {
        ...DEFAULT_SESSION,
        user: { ...DEFAULT_SESSION.user, name: localizedDefaultName }
      };
      saveSessionToStorage(resetSession);
      return resetSession;
    }
    if (isDefaultGuestName(parsed.user.name)) {
      parsed.user.name = localizedDefaultName;
    }
    // Ensure od_user_session and session key stay synchronized
    if (parsed.isLoggedIn) {
      const ser = JSON.stringify(parsed);
      localStorage.setItem(STORAGE_KEYS.OD_USER_SESSION, ser);
      localStorage.setItem(STORAGE_KEYS.SESSION, ser);
      writeNativePersistentJson(STORAGE_KEYS.OD_USER_SESSION, ser);
      writeNativePersistentJson(STORAGE_KEYS.SESSION, ser);
    }
    return parsed;
  } catch {
    return DEFAULT_SESSION;
  }
}

export function saveSessionToStorage(session: UserSession): void {
  const serialized = JSON.stringify(session);
  try {
    localStorage.setItem(STORAGE_KEYS.SESSION, serialized);
    if (session.isLoggedIn) {
      localStorage.setItem(STORAGE_KEYS.OD_USER_SESSION, serialized);
    } else {
      localStorage.removeItem(STORAGE_KEYS.OD_USER_SESSION);
    }
  } catch (err) {
    console.error('Failed to save session:', err);
  }

  writeNativePersistentJson(STORAGE_KEYS.SESSION, serialized);
  if (session.isLoggedIn) {
    writeNativePersistentJson(STORAGE_KEYS.OD_USER_SESSION, serialized);
  } else {
    writeNativePersistentJson(STORAGE_KEYS.OD_USER_SESSION, '');
  }

  // Mirror session state into IndexedDB for persistent storage across Android WebView / browser restarts
  getDB()
    .then((db) => {
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(LEGACY_BLOB_STORE);
      if (session.isLoggedIn) {
        store.put({
          id: IDB_SESSION_RECORD_KEY,
          sessionData: session,
          updatedAt: Date.now()
        });
      } else {
        store.delete(IDB_SESSION_RECORD_KEY);
      }
    })
    .catch(() => {});
}

export async function loadSessionFromIDB(): Promise<UserSession | null> {
  try {
    const db = await getDB();
    const tx = db.transaction(LEGACY_BLOB_STORE, 'readonly');
    const store = tx.objectStore(LEGACY_BLOB_STORE);
    const request = store.get(IDB_SESSION_RECORD_KEY);
    return new Promise((resolve) => {
      request.onsuccess = () => {
        const res = request.result;
        if (res && res.sessionData && res.sessionData.isLoggedIn) {
          resolve(res.sessionData as UserSession);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

const ACCOUNT_VAULT_STORAGE_KEY = 'onedownload_account_vault_v1';

export interface AccountVaultEntry {
  identifier: string;
  user: UserSession['user'];
  tasks: DownloadTask[];
  quotaSnapshot?: AccountQuotaSnapshot;
  updatedAt: number;
}

export function normalizeAccountKey(identifier?: string): string {
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let str = (identifier || '').trim().toLowerCase();
  for (let i = 0; i < 10; i++) {
    str = str.replace(new RegExp(persianDigits[i], 'g'), String(i));
    str = str.replace(new RegExp(arabicDigits[i], 'g'), String(i));
  }
  if (str.includes('@')) {
    return str.replace(/\s+/g, '');
  }
  const digitsOnly = str.replace(/[\s\-()]/g, '');
  if (/^(\+98|0098|98)?0?9\d{9}$/.test(digitsOnly)) {
    const core = digitsOnly.replace(/^(\+98|0098|98|0)/, '');
    return '0' + core;
  }
  if (/^00\d{7,15}$/.test(digitsOnly)) {
    return '+' + digitsOnly.slice(2);
  }
  if (/^\+?\d{7,15}$/.test(digitsOnly)) {
    return digitsOnly;
  }
  return str;
}

export function isValidEmailOrPhoneAccount(raw?: string): boolean {
  const key = normalizeAccountKey(raw);
  if (!key || key.length < 5 || key.length > 120) return false;
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(key);
  const isPhone = /^\+?\d{7,15}$/.test(key);
  return isEmail || isPhone;
}

/**
 * Portable deterministic local password verifier salted with the normalized email/phone
 * (device-independent so it works seamlessly offline and across devices).
 * Note: Server authentication uses full crypto.scryptSync + random salt.
 */
export function computePortableLocalPasswordHash(plain: string, identifier: string): string {
  const key = normalizeAccountKey(identifier);
  const salted = `OD_PORTABLE_V3::${key}::${plain}`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `odv3_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function mergeVaultEntries(
  existingEntry: AccountVaultEntry | null | undefined,
  incomingEntry: AccountVaultEntry
): AccountVaultEntry {
  if (!existingEntry) return incomingEntry;

  const mergedTaskMap = new Map<string, DownloadTask>();
  for (const t of existingEntry.tasks || []) {
    if (t && t.id) mergedTaskMap.set(t.id, t);
  }
  for (const t of incomingEntry.tasks || []) {
    if (t && t.id) {
      const prev = mergedTaskMap.get(t.id);
      mergedTaskMap.set(t.id, {
        ...(prev || {}),
        ...t,
        isStarred: Boolean(t.isStarred || prev?.isStarred),
        isVaulted: Boolean(t.isVaulted || prev?.isVaulted),
        blobUrl: undefined,
        mediaBlob: undefined
      });
    }
  }

  const prevQ = existingEntry.quotaSnapshot;
  const nextQ = incomingEntry.quotaSnapshot;
  let mergedQuota: AccountQuotaSnapshot | undefined = nextQ || prevQ;
  if (prevQ && nextQ) {
    const inviteMap = new Map<string, any>();
    for (const inv of prevQ.referralState?.invitedUsers || []) {
      if (inv && inv.id) inviteMap.set(inv.id, inv);
    }
    for (const inv of nextQ.referralState?.invitedUsers || []) {
      if (inv && inv.id) inviteMap.set(inv.id, inv);
    }
    const mergedInvites = Array.from(inviteMap.values());
    const prevExpiry = Number(prevQ.vipState?.vipExpiry) || 0;
    const nextExpiry = Number(nextQ.vipState?.vipExpiry) || 0;
    const finalExpiry = Math.max(prevExpiry, nextExpiry);

    mergedQuota = {
      coins: Math.max(Number(prevQ.coins) || 0, Number(nextQ.coins) || 0),
      dailyQuota:
        nextQ.dailyQuota && prevQ.dailyQuota && nextQ.dailyQuota.dateKey === prevQ.dailyQuota.dateKey
          ? {
              dateKey: nextQ.dailyQuota.dateKey,
              usedCount: Math.max(
                Number(prevQ.dailyQuota.usedCount) || 0,
                Number(nextQ.dailyQuota.usedCount) || 0
              ),
              bonusDownloads: Math.max(
                Number(prevQ.dailyQuota.bonusDownloads) || 0,
                Number(nextQ.dailyQuota.bonusDownloads) || 0
              ),
              updatedAt: Date.now()
            }
          : nextQ.dailyQuota || prevQ.dailyQuota,
      rewardLog:
        nextQ.rewardLog && prevQ.rewardLog && nextQ.rewardLog.dateKey === prevQ.rewardLog.dateKey
          ? {
              dateKey: nextQ.rewardLog.dateKey,
              checkedInToday: Boolean(
                prevQ.rewardLog.checkedInToday || nextQ.rewardLog.checkedInToday
              ),
              watchedAdsToday: Math.max(
                Number(prevQ.rewardLog.watchedAdsToday) || 0,
                Number(nextQ.rewardLog.watchedAdsToday) || 0
              ),
              sharedToday: Boolean(prevQ.rewardLog.sharedToday || nextQ.rewardLog.sharedToday)
            }
          : nextQ.rewardLog || prevQ.rewardLog,
      referralState: {
        myReferralCode:
          nextQ.referralState?.myReferralCode || prevQ.referralState?.myReferralCode || '',
        appliedReferralCode:
          nextQ.referralState?.appliedReferralCode || prevQ.referralState?.appliedReferralCode,
        invitedUsers: mergedInvites,
        vipUnlockedByReferral: mergedInvites.length >= 3
      },
      vipState: {
        vipActive: finalExpiry > Date.now(),
        vipExpiry: finalExpiry,
        vipPlan:
          nextExpiry >= prevExpiry
            ? nextQ.vipState?.vipPlan || '1'
            : prevQ.vipState?.vipPlan || '1',
        planName: nextQ.vipState?.planName || prevQ.vipState?.planName || ''
      }
    };
  }

  return {
    identifier: incomingEntry.identifier || existingEntry.identifier,
    user: {
      ...existingEntry.user,
      ...incomingEntry.user,
      name:
        incomingEntry.user?.name && !isDefaultGuestName(incomingEntry.user.name)
          ? incomingEntry.user.name
          : existingEntry.user?.name || incomingEntry.user?.name || '',
      email: incomingEntry.user?.email || existingEntry.user?.email || '',
      phone: incomingEntry.user?.phone || existingEntry.user?.phone,
      avatarUrl: incomingEntry.user?.avatarUrl || existingEntry.user?.avatarUrl || '',
      passwordHash: incomingEntry.user?.passwordHash || existingEntry.user?.passwordHash
    },
    tasks: Array.from(mergedTaskMap.values()),
    quotaSnapshot: mergedQuota,
    updatedAt: Math.max(existingEntry.updatedAt || 0, incomingEntry.updatedAt || Date.now())
  };
}

export function saveAccountVaultSnapshot(session: UserSession, tasks?: DownloadTask[]): void {
  if (!session?.isLoggedIn || !session.user) return;

  // Strictly key accounts ONLY by normalized email or phone — NEVER by generic display name!
  const candidateKeys = Array.from(
    new Set(
      [
        normalizeAccountKey(session.user.email),
        normalizeAccountKey(session.user.phone)
      ].filter((k) => Boolean(k) && isValidEmailOrPhoneAccount(k) && k !== 'guest@appone.ir')
    )
  );
  if (candidateKeys.length === 0) return;
  const primaryKey = candidateKeys[0];

  const currentTasks = (tasks !== undefined ? tasks : loadTasksFromStorage()).map((t) => ({
    ...t,
    blobUrl: undefined,
    mediaBlob: undefined
  }));

  const quotaSnapshot = getAccountQuotaSnapshot(primaryKey);

  let vaultMap: Record<string, AccountVaultEntry> = {};
  try {
    const rawVault =
      localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY) ||
      readNativePersistentJson(ACCOUNT_VAULT_STORAGE_KEY);
    if (rawVault) {
      vaultMap = JSON.parse(rawVault);
    }
  } catch {
    vaultMap = {};
  }

  let existingEntry: AccountVaultEntry | undefined;
  for (const k of candidateKeys) {
    if (vaultMap[k]) {
      existingEntry = mergeVaultEntries(existingEntry, vaultMap[k]);
    }
  }

  const entry: AccountVaultEntry = {
    identifier: primaryKey,
    user: {
      ...(existingEntry?.user || {}),
      ...session.user,
      passwordHash: session.user.passwordHash || existingEntry?.user?.passwordHash
    },
    tasks: currentTasks,
    quotaSnapshot,
    updatedAt: Date.now()
  };

  for (const k of candidateKeys) {
    vaultMap[k] = { ...entry, identifier: k };
  }

  // 1. Save to localStorage
  const serializedMap = JSON.stringify(vaultMap);
  try {
    localStorage.setItem(ACCOUNT_VAULT_STORAGE_KEY, serializedMap);
  } catch (err) {
    console.warn('localStorage vault save notice:', err);
  }

  // 2. Save to Android Native Internal File Storage
  writeNativePersistentJson(ACCOUNT_VAULT_STORAGE_KEY, serializedMap);
  for (const k of candidateKeys) {
    writeNativePersistentJson(`account_vault_${k}`, JSON.stringify(entry));
  }

  // 3. Save to IndexedDB
  getDB()
    .then((db) => {
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
      const store = tx.objectStore(LEGACY_BLOB_STORE);
      for (const k of candidateKeys) {
        store.put({
          id: `account_vault::${k}`,
          vaultEntry: { ...entry, identifier: k },
          updatedAt: Date.now()
        });
      }
    })
    .catch(() => {});

  // 4. Save to Cloud Account Vault (/api/account/sync) when authenticated with Bearer token
  const authToken = getAuthSessionToken();
  if (authToken) {
    const { passwordHash: _stripPw, ...safeUser } = entry.user;
    fetchBackendApi('/api/account/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({
        identifier: primaryKey,
        vaultEntry: {
          ...entry,
          user: safeUser
        }
      })
    }).catch(() => {});
  }
}

export async function restoreAccountVaultSnapshot(
  identifier: string,
  options?: { replaceQuota?: boolean; skipCloud?: boolean }
): Promise<AccountVaultEntry | null> {
  const key = normalizeAccountKey(identifier);
  if (!key || !isValidEmailOrPhoneAccount(key)) return null;

  let mergedEntry: AccountVaultEntry | null = null;

  // 1. Check localStorage & Android Native File Storage map strictly by email/phone key
  try {
    const rawVault =
      localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY) ||
      readNativePersistentJson(ACCOUNT_VAULT_STORAGE_KEY);
    if (rawVault) {
      const vaultMap: Record<string, AccountVaultEntry> = JSON.parse(rawVault);
      if (vaultMap[key]) {
        mergedEntry = mergeVaultEntries(mergedEntry, vaultMap[key]);
      } else {
        const match = Object.values(vaultMap).find(
          (v) =>
            normalizeAccountKey(v.identifier) === key ||
            normalizeAccountKey(v.user?.email) === key ||
            normalizeAccountKey(v.user?.phone) === key
        );
        if (match) mergedEntry = mergeVaultEntries(mergedEntry, match);
      }
    }
  } catch {
    // ignore
  }

  // 2. Check dedicated Android Native per-account file
  try {
    const nativeDirect = readNativePersistentJson(`account_vault_${key}`);
    if (nativeDirect) {
      const parsed = JSON.parse(nativeDirect) as AccountVaultEntry;
      if (parsed && parsed.user) {
        mergedEntry = mergeVaultEntries(mergedEntry, parsed);
      }
    }
  } catch {
    // ignore
  }

  // 3. Check IndexedDB
  try {
    const db = await getDB();
    const tx = db.transaction(LEGACY_BLOB_STORE, 'readonly');
    const store = tx.objectStore(LEGACY_BLOB_STORE);
    const request = store.get(`account_vault::${key}`);
    const idbEntry = await new Promise<AccountVaultEntry | null>((resolve) => {
      request.onsuccess = () => {
        const res = request.result;
        resolve(res?.vaultEntry ? (res.vaultEntry as AccountVaultEntry) : null);
      };
      request.onerror = () => resolve(null);
    });
    if (idbEntry) {
      mergedEntry = mergeVaultEntries(mergedEntry, idbEntry);
    }
  } catch {
    // ignore
  }

  // 4. Check Cloud Account Vault (/api/account/restore) using authenticated Bearer token
  const authToken = getAuthSessionToken();
  if (!options?.skipCloud && authToken) {
    try {
      const res = await fetchBackendApi(
        `/api/account/restore?identifier=${encodeURIComponent(key)}`,
        {
          headers: {
            Authorization: `Bearer ${authToken}`
          }
        }
      );
      if (res.ok) {
        const data = await res.json();
        const remoteVault = data?.vault || data?.vaultEntry;
        if (data && (data.ok || data.success) && remoteVault) {
          mergedEntry = mergeVaultEntries(mergedEntry, remoteVault as AccountVaultEntry);
        }
      }
    } catch {
      // ignore offline errors
    }
  }

  if (mergedEntry?.quotaSnapshot) {
    restoreAccountQuotaSnapshot(mergedEntry.quotaSnapshot, key, Boolean(options?.replaceQuota));
  }

  return mergedEntry;
}

export interface ServerAuthResult {
  ok: boolean;
  offlineFallback?: boolean;
  code?: string;
  error?: string;
  token?: string;
  vault?: AccountVaultEntry | null;
}

export async function registerAccountWithServer(params: {
  identifier: string;
  password: string;
  name?: string;
  country?: string;
  referralCode?: string;
  hardwareId?: string;
}): Promise<ServerAuthResult> {
  try {
    const res = await fetchBackendApi('/api/account/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && (data.ok || data.success)) {
      if (data.token) setAuthSessionToken(data.token);
      return {
        ok: true,
        token: data.token,
        vault: (data.vault || data.vaultEntry || null) as AccountVaultEntry | null
      };
    }
    return {
      ok: false,
      code: data.code || `HTTP_${res.status}`,
      error: data.error
    };
  } catch {
    return { ok: false, offlineFallback: true };
  }
}

export async function loginAccountWithServer(params: {
  identifier: string;
  password: string;
  legacyDigest?: string;
}): Promise<ServerAuthResult> {
  try {
    const res = await fetchBackendApi('/api/account/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && (data.ok || data.success)) {
      if (data.token) setAuthSessionToken(data.token);
      return {
        ok: true,
        token: data.token,
        vault: (data.vault || data.vaultEntry || null) as AccountVaultEntry | null
      };
    }
    return {
      ok: false,
      code: data.code || `HTTP_${res.status}`,
      error: data.error
    };
  } catch {
    return { ok: false, offlineFallback: true };
  }
}

export async function changePasswordWithServer(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<ServerAuthResult> {
  const authToken = getAuthSessionToken();
  if (!authToken) {
    return { ok: false, offlineFallback: true };
  }
  try {
    const res = await fetchBackendApi('/api/account/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && (data.ok || data.success)) {
      return { ok: true };
    }
    return { ok: false, error: data.error };
  } catch {
    return { ok: false, offlineFallback: true };
  }
}

export async function resetPasswordWithServer(params: {
  identifier: string;
  newPassword: string;
}): Promise<ServerAuthResult> {
  try {
    const res = await fetchBackendApi('/api/account/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && (data.ok || data.success)) {
      if (data.token) setAuthSessionToken(data.token);
      return {
        ok: true,
        token: data.token,
        vault: (data.vault || data.vaultEntry || null) as AccountVaultEntry | null
      };
    }
    return { ok: false, code: data.code, error: data.error };
  } catch {
    return { ok: false, offlineFallback: true };
  }
}

/**
 * Logout while 100% preserving all downloaded videos, audios, and account vault data for that account,
 * while clearing active working tasks and session so logging in with a DIFFERENT phone/email starts clean!
 */
export async function resetUserSessionAndClearAllData(
  language: Language,
  currentTasks?: DownloadTask[]
): Promise<UserSession> {
  try {
    const currentSession = loadSessionFromStorage();
    if (currentSession.isLoggedIn) {
      saveAccountVaultSnapshot(currentSession, currentTasks);
    }
  } catch {
    // ignore
  }

  clearAuthSessionToken();
  clearActiveTasksList();

  const freshGuestSession: UserSession = {
    isLoggedIn: false,
    user: {
      id: `guest-${Date.now().toString(36)}`,
      name: getLocalizedGuestName(language),
      email: '',
      passwordHash: undefined,
      avatarUrl: '',
      country: 'IR',
      plan: 'Free',
      quotaUsedMb: 0,
      quotaMaxMb: 1024
    }
  };

  try {
    localStorage.removeItem(STORAGE_KEYS.OD_USER_SESSION);
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(freshGuestSession));
    writeNativePersistentJson(STORAGE_KEYS.OD_USER_SESSION, '');
    writeNativePersistentJson(STORAGE_KEYS.SESSION, JSON.stringify(freshGuestSession));
    // Delete only the active session marker in IDB, NEVER delete offline_media videos/audios!
    getDB()
      .then((db) => {
        const tx = db.transaction(LEGACY_BLOB_STORE, 'readwrite');
        const store = tx.objectStore(LEGACY_BLOB_STORE);
        store.delete(IDB_SESSION_RECORD_KEY);
      })
      .catch(() => {});
  } catch {
    // ignore storage errors
  }

  return freshGuestSession;
}

export function getLockedAccountCurrency(): 'toman' | 'usdt' | null {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.ACCOUNT_CURRENCY_LOCK);
    if (val === 'toman' || val === 'usdt') return val;
    return null;
  } catch {
    return null;
  }
}

export function setLockedAccountCurrency(mode: 'toman' | 'usdt' | null): void {
  try {
    if (!mode) {
      localStorage.removeItem(STORAGE_KEYS.ACCOUNT_CURRENCY_LOCK);
    } else {
      localStorage.setItem(STORAGE_KEYS.ACCOUNT_CURRENCY_LOCK, mode);
    }
  } catch {
    // ignore
  }
}

