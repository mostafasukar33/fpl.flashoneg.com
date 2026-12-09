/** IndexedDB صغير: كاش الـ API للـ offline + التوكن (عشان الـ service worker يوصله) */
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('fpl', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('cache');
      open.result.createObjectStore('kv');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbp;
}

export async function idbGet<T>(store: 'cache' | 'kv', key: string): Promise<T | undefined> {
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const r = d.transaction(store).objectStore(store).get(key);
      r.onsuccess = () => resolve(r.result as T);
      r.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

export async function idbSet(store: 'cache' | 'kv', key: string, value: unknown): Promise<void> {
  try {
    const d = await db();
    await new Promise<void>((resolve) => {
      const tx = d.transaction(store, 'readwrite');
      if (value === undefined) tx.objectStore(store).delete(key);
      else tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* الكاش اختياري */
  }
}
