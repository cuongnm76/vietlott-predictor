// Keep v1 intact. A partially completed copy can resume after an interruption.
export function migrateStorage(store) {
  return (async () => {
    const marker = 'vp:v2:migrated';
    if (await store.getItem(marker) === '1') return;
    const keys = await store.getAllKeys();
    for (const key of keys) {
      if (!key.startsWith('vp:') || key.startsWith('vp:v2:')) continue;
      const target = 'vp:v2:' + key.slice(3);
      if (await store.getItem(target) !== null) continue;
      const raw = await store.getItem(key);
      if (raw === null) throw new Error('Không đọc được dữ liệu cũ');
      await store.setItem(target, raw);
      if (await store.getItem(target) !== raw) throw new Error('Không xác minh được bản sao');
    }
    await store.setItem(marker, '1');
  })();
}
