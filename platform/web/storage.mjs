const database = "sobo-local";
const store = "slots";

async function access(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      tx.onabort = () => reject(tx.error ?? new Error("Save aborted"));
      const request = operation(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

// Write one complete snapshot per slot, including the SOBOCPP1 replay string.
export function saveLocal(snapshot, slot = "autosave") {
  const data = structuredClone(snapshot);
  return access("readwrite", s => s.put({version: 1, data}, slot));
}

export async function loadLocal(slot = "autosave") {
  const record = await access("readonly", s => s.get(slot));
  if (!record) return null;
  if (record.version !== 1) throw new Error("Unsupported save version");
  return record.data;
}
