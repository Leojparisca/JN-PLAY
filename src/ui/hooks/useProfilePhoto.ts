import { useEffect, useState } from 'react';
import { DEFAULT_DB_NAME, getJnPlayDb } from '../../infrastructure/idb/db';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';

interface CachedEntry {
  url: string;
}

const memoryUrlCache = new Map<string, CachedEntry>();
const failedPaths = new Set<string>();
const inFlightDownloads = new Map<string, Promise<string | undefined>>();
const listeners = new Set<() => void>();

export function retryFailedProfilePhotos(): void {
  if (failedPaths.size) {
    failedPaths.clear();
    notifyListeners();
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

async function readBlobFromIdb(path: string, dbName = DEFAULT_DB_NAME): Promise<Blob | undefined> {
  try {
    const db = await getJnPlayDb(dbName);
    const entry = await db.get('profile_photo_blobs', path);
    return entry?.blob;
  } catch {
    return undefined;
  }
}

async function writeBlobToIdb(path: string, blob: Blob, dbName = DEFAULT_DB_NAME): Promise<void> {
  try {
    const db = await getJnPlayDb(dbName);
    await db.put('profile_photo_blobs', {
      path,
      blob,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // IndexedDB opcional si no está disponible o alcanza cuota
  }
}

async function deleteBlobFromIdb(path: string, dbName = DEFAULT_DB_NAME): Promise<void> {
  try {
    const db = await getJnPlayDb(dbName);
    await db.delete('profile_photo_blobs', path);
  } catch {
    // Ignorar errores al limpiar caché persistente
  }
}

export async function seedProfilePhotoCache(
  path: string,
  blob: Blob,
  dbName = DEFAULT_DB_NAME,
): Promise<string> {
  const prev = memoryUrlCache.get(path);
  if (prev && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(prev.url);
  }
  failedPaths.delete(path);
  const url = URL.createObjectURL(blob);
  memoryUrlCache.set(path, { url });
  await writeBlobToIdb(path, blob, dbName);
  notifyListeners();
  return url;
}

export async function invalidateProfilePhotoCache(
  path?: string | null,
  dbName = DEFAULT_DB_NAME,
): Promise<void> {
  if (path) {
    const prev = memoryUrlCache.get(path);
    if (prev && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(prev.url);
    }
    memoryUrlCache.delete(path);
    failedPaths.delete(path);
    inFlightDownloads.delete(path);
    await deleteBlobFromIdb(path, dbName);
  } else {
    for (const entry of memoryUrlCache.values()) {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(entry.url);
      }
    }
    memoryUrlCache.clear();
    failedPaths.clear();
    inFlightDownloads.clear();
  }
  notifyListeners();
}

async function resolveProfilePhotoUrl(
  path: string,
  gateway?: RemoteBackendGateway | null,
  online = true,
  dbName = DEFAULT_DB_NAME,
): Promise<string | undefined> {
  const cached = memoryUrlCache.get(path);
  if (cached) return cached.url;

  const existingPromise = inFlightDownloads.get(path);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    try {
      // 1. Intentar primero desde caché persistente IndexedDB (funciona offline)
      const storedBlob = await readBlobFromIdb(path, dbName);
      if (storedBlob) {
        const existingMem = memoryUrlCache.get(path);
        if (existingMem) return existingMem.url;
        const url = URL.createObjectURL(storedBlob);
        memoryUrlCache.set(path, { url });
        notifyListeners();
        return url;
      }

      // 2. Si no está en caché local, descargar del bucket privado si hay conexión
      if (!online || !gateway?.downloadProfilePhoto || failedPaths.has(path)) {
        return undefined;
      }
      const blob = await gateway.downloadProfilePhoto(path);
      const existingMem = memoryUrlCache.get(path);
      if (existingMem) return existingMem.url;
      const url = URL.createObjectURL(blob);
      memoryUrlCache.set(path, { url });
      await writeBlobToIdb(path, blob, dbName);
      notifyListeners();
      return url;
    } catch {
      failedPaths.add(path);
      return undefined;
    } finally {
      inFlightDownloads.delete(path);
    }
  })();

  inFlightDownloads.set(path, task);
  return task;
}

export function useProfilePhoto(
  path?: string | null,
  gateway?: RemoteBackendGateway | null,
  online = true,
): string | undefined {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (online) retryFailedProfilePhotos();
  }, [online, gateway]);

  useEffect(() => {
    const onChange = () => setTick((t) => t + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  useEffect(() => {
    if (!path) return;
    if (!memoryUrlCache.has(path)) {
      void resolveProfilePhotoUrl(path, gateway, online);
    }
  }, [path, gateway, online, tick]);

  if (!path) return undefined;
  return memoryUrlCache.get(path)?.url;
}
