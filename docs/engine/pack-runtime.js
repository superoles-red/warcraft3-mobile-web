// The original ruRU campaign table translates one map filename. Keep the
// localized title and prefer an exact match if another install supplies one.
function resolveCampaignFile(requested) {
  if (requested !== 'campaign/frozenthrone/nightelfx08финал.w3x') return requested;
  const canonical = 'campaign/frozenthrone/nightelfx08finale.w3x';
  const archive = Module.WC3_ARCHIVE;
  const has = archive
    ? name => archive.entries.has('gamedata/' + name)
    : name => Module.WC3_FILE_INDEX?.has(name);
  return !has(requested) && has(canonical) ? canonical : requested;
}

// The C file API is synchronous. Chrome bypasses service workers for synchronous
// page XHR. Read short-lived blob: slices of the selected ZIP on this code path.
const rawPrefix = Uint8Array.of(0, 255, 0, 254);
function readSlice(file, start, length) {
  // Chromium's synchronous text XHR honors a stored text file's BOM even with
  // x-user-defined. A binary prefix keeps byte offsets and localized text intact.
  const blob = new Blob([rawPrefix, file.slice(start, start + length)], {type:'application/octet-stream'});
  const url = URL.createObjectURL(blob);
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.overrideMimeType('text/plain; charset=x-user-defined');
    xhr.send();
    const text = xhr.responseText;
    if (xhr.status !== 200 || text.length !== length + rawPrefix.length) throw Error('Неполная запись ZIP.');
    const bytes = new Uint8Array(length);
    for (let i=0; i<length; i++) bytes[i] = text.charCodeAt(i + rawPrefix.length) & 255;
    return bytes;
  } finally { URL.revokeObjectURL(url); }
}

// The ZIP writer uses the same UTF-8 names in both headers. Read header
// and payload together, while accepting archives with extra local fields.
function readPackedEntry(file, entry, startup) {
  const length = entry.headerSize + entry.packed;
  const inMemory = startup && entry.offset + length <= startup.byteLength;
  if (!inMemory && entry.start !== undefined) return readSlice(file, entry.start, entry.packed);
  const record = inMemory
    ? startup.subarray(entry.offset, entry.offset + length)
    : readSlice(file, entry.offset, length);
  const header = new DataView(record.buffer, record.byteOffset, record.byteLength);
  if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(8, true) !== entry.method) {
    throw Error('Повреждён заголовок ZIP.');
  }
  const size = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  entry.start = entry.offset + size;
  if (size !== entry.headerSize) return readSlice(file, entry.start, entry.packed);
  // Stored entries can remain in MEMFS. Detach them from the startup buffer.
  return inMemory && !entry.method ? record.slice(size) : record.subarray(size);
}

async function mountLocalArchive(id) {
  const row = await packStore('readonly', store => store.get('active'));
  if (!row || row.id !== id) throw Error('Выберите игровой ZIP ещё раз.');
  const file = await installedArchive(row);
  const entries = await directory(file);
  Module.WC3_ARCHIVE = {file, entries};
  const meta = JSON.parse(await (await payload(file, entries.get('warcraft3-pack.json'))).text());
  let startup = null;
  if (Number.isSafeInteger(meta.startupBytes) && meta.startupBytes > 0 &&
      meta.startupBytes <= Math.min(file.size, 16 * 1024 * 1024)) {
    LoadingScreen.set('Загрузка ресурсов игры…');
    startup = new Uint8Array(await file.slice(0, meta.startupBytes).arrayBuffer());
    Module.releaseStartup = () => { startup = null; };
  }
  let decodeAudio = null;
  if (meta.audioFormat === 'w3ao1') {
    const audio = await import('./audio-runtime.mjs');
    decodeAudio = await audio.prepareGameAudio();
  }
  Module.WC3_READ_LOCAL = (diskPath, rel) => {
    let entry = entries.get('gamedata/' + rel);
    let base64 = false;
    if (!entry && rel.endsWith('.blp')) entry = entries.get('gamedata/' + rel.slice(0,-4) + '.dds');
    if (!entry) {
      entry = entries.get('gamedata/' + rel + '.b64');
      base64 = true;
    }
    if (!entry) return 0;
    let bytes = readPackedEntry(file, entry, startup);
    if (entry.method === 8) bytes = fflate.inflateSync(bytes, {out:new Uint8Array(entry.size)});
    if (bytes.length !== entry.size) throw Error('Размер ресурса не совпал с каталогом ZIP.');
    if (base64) bytes = Uint8Array.from(atob(new TextDecoder().decode(bytes)), c => c.charCodeAt(0));
    if (decodeAudio && /\.(wav|mp3)$/i.test(rel)) bytes = decodeAudio(bytes);
    const fs = Module.FS;
    fs.mkdirTree(diskPath.slice(0, diskPath.lastIndexOf('/')));
    // The game owns this fresh array. MEMFS can retain it without temporarily
    // duplicating a whole decoded ambience track on mobile.
    fs.writeFile(diskPath, bytes, {canOwn:true});
    window.__packReads = (window.__packReads || 0) + 1;
    return bytes.length;
  };
  const catalog = await payload(file, entries.get('gamedata/maps.index.txt'));
  Module.WC3_MAPS = await catalog.text();
}
