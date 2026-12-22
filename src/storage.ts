export type Track = { id: string; name: string; video: boolean; url?: string };
export function load<T>(k: string, d: T): T {
  try { const v = localStorage.getItem('sawt:' + k); return v ? JSON.parse(v) : d; } catch { return d; }
}
export function save(k: string, v: unknown) { try { localStorage.setItem('sawt:' + k, JSON.stringify(v)); } catch { /* память недоступна */ } }
let db: Promise<IDBDatabase> | undefined;
function open() {
  return db ??= new Promise((ok, no) => {
    const r = indexedDB.open('sawt', 2);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('files')) r.result.createObjectStore('files');
      if (!r.result.objectStoreNames.contains('covers')) r.result.createObjectStore('covers');
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>, store = 'files') {
  const tx = (await open()).transaction(store, mode), r = f(tx.objectStore(store));
  return new Promise<T>((ok, no) => { tx.oncomplete = () => ok(r.result); tx.onabort = () => no(tx.error); });
}
export const getFile = (id: string) => run<Blob | undefined>('readonly', s => s.get(id));
export const delFile = (id: string) => run('readwrite', s => s.delete(id));
export const getCover = (id: string) => run<Blob | undefined>('readonly', s => s.get(id), 'covers');
export const putCover = (id: string, cover: Blob) => run('readwrite', s => s.put(cover, id), 'covers');
export const delCover = (id: string) => run('readwrite', s => s.delete(id), 'covers');
export async function delFiles(ids: string[]) {
  const database = await open();
  const tx = database.transaction(['files', 'covers'], 'readwrite');
  ids.forEach(id => {
    tx.objectStore('files').delete(id);
    tx.objectStore('covers').delete(id);
  });
  return new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onabort = () => no(tx.error);
    tx.onerror = () => no(tx.error);
  });
}
export async function putFile(id: string, f: Blob) {
  const e = await navigator.storage?.estimate?.();
  if (e?.quota && f.size > (e.quota - (e.usage ?? 0)) * 0.8) throw new Error('quota');
  await run('readwrite', s => s.put(f, id));
}
