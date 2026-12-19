-- Independent Al Daffah clone seed, synced with data/storefronts/al-dafah/profile.json.
-- Images are internet reference images; prices and inventory are not confirmed.
UPDATE products SET hidden=1 WHERE id NOT IN ('dafah-white-dishdasha','dafah-black-thobe','dafah-white-bisht','dafah-black-bisht','dafah-ghutra-agal','dafah-sandals') AND id LIKE 'dafah-%';
INSERT INTO settings (key,value,updated_at) VALUES ('content','REPLACE_CONTENT_JSON',datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now');
