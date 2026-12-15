const launch = document.querySelector('#launch');
const picker = document.querySelector('#file');
const message = document.querySelector('#message');
const chooser = document.querySelector('#chooser');
const retry = document.querySelector('#retry');
const query = new URLSearchParams(location.search);
const displayMode = matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
const standalone = navigator.standalone === true || displayMode.matches;
const android = navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent);
const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installing = query.has('install') && !standalone && !query.has('files');
const offerInstall = window.isSecureContext && !standalone && !appleMobile &&
  (installing || (android && !location.search));
const manage = query.has('files') || installing;
const hint = document.getElementById('device-hint');
const installButton = document.getElementById('install');
const selectPack = document.getElementById('select-pack');
const browserOption = document.getElementById('browser-option');
let promptEvent;
let installAccepted = false;
let offlineReady;

// A fast local import can finish before the initial shell cache. In particular,
// WebKit can cancel a worker that is still installing when we leave this page.
async function waitForShell() {
  if (!offlineReady || navigator.serviceWorker.controller) return;
  LoadingScreen.set('Подготовка к игре без сети…');
  let timeout;
  try {
    // Keep online play available even if a browser blocks service workers.
    await Promise.race([offlineReady, new Promise(resolve => { timeout = setTimeout(resolve, 20000); })]);
  } finally {
    clearTimeout(timeout);
  }
}

// Chrome can send this one-shot event while the shell is still starting.
window.addEventListener('beforeinstallprompt', event => {
  if (!offerInstall || installAccepted) return;
  event.preventDefault();
  promptEvent = event;
  if (message.textContent && !installButton.hidden) {
    message.textContent = 'Chrome готов к установке. Нажмите кнопку ещё раз.';
  }
});

// On Android the install dialog closes before Chrome has received a WebAPK.
// Only the app declared by this manifest can confirm the installation.
async function installedOnAndroid() {
  if (!android || !navigator.getInstalledRelatedApps) return false;
  try {
    const apps = await navigator.getInstalledRelatedApps();
    const manifest = new URL('manifest.webmanifest', location.href);
    return apps.some(app => app.platform === 'webapp' && app.url === manifest.href);
  } catch {
    return false;
  }
}

function showInstalled() {
  installAccepted = true;
  promptEvent = null;
  installButton.hidden = true;
  message.textContent = '';
  hint.textContent = 'Warcraft III установлен. Откройте игру из списка приложений.';
}

async function checkInstallation() {
  if (installAccepted) return;
  installAccepted = true;
  promptEvent = null;
  installButton.hidden = true;
  message.textContent = '';
  if (!android) {
    hint.textContent = 'Когда значок появится на главном экране, откройте Warcraft III.';
    return;
  }
  if (navigator.getInstalledRelatedApps) {
    hint.textContent = 'Проверяем, появился ли Warcraft III в списке приложений…';
    for (const delay of [1000, 2000, 4000, 8000, 10000, 15000, 20000]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (await installedOnAndroid()) return showInstalled();
    }
  }
  hint.textContent = 'Проверьте список приложений. Если появился только ярлык с меткой Chrome, смените сеть и повторите установку.';
  installButton.textContent = 'Повторить установку';
  installButton.hidden = false;
  installButton.onclick = () => location.reload();
}

function showInstaller(existing) {
  selectPack.hidden = true;
  browserOption.hidden = installButton.hidden = false;
  hint.hidden = false;
  if (existing) {
    hint.textContent = 'Игра уже сохранена. После установки откройте её со значка на главном экране.';
    browserOption.querySelector('a').href = gameURL(existing);
  } else {
    hint.textContent = 'После установки откройте игру со значка и выберите ZIP из «Загрузок».';
  }
  chooser.classList.add('android-setup');
  choose();
  installedOnAndroid().then(found => { if (found) showInstalled(); });
  window.addEventListener('appinstalled', checkInstallation);
  displayMode.addEventListener('change', event => {
    if (event.matches) location.reload();
  });
}

installButton.onclick = async () => {
  const fallback = 'В меню Chrome ⋮ выберите «Установить и создать ярлык» → «Установить». Если игра уже установлена, откройте её со значка.';
  if (!promptEvent) {
    message.textContent = fallback;
    return;
  }
  const prompt = promptEvent;
  promptEvent = null;
  installButton.disabled = true;
  try {
    const result = await prompt.prompt();
    const choice = (await prompt.userChoice) ?? result;
    if (choice?.outcome === 'accepted') checkInstallation();
    else if (!installAccepted && !promptEvent) message.textContent = fallback;
  } catch {
    if (!installAccepted) message.textContent = fallback;
  } finally {
    installButton.disabled = false;
  }
};

function gameURL(info) {
  const params = new URLSearchParams();
  if (info) params.set('pack', info.id);
  if (query.get('edition') === 'tft') params.set('edition','tft');
  const map = query.get('map') || info?.startMap;
  if (map) params.set('map',map);
  return 'engine/' + (params.size ? '?' + params : '');
}
function connect(info) {
  launch.href = gameURL(info);
  launch.hidden = false;
  if (!manage) return location.replace(launch.href);
  if (installing && info) {
    selectPack.hidden = true;
    launch.textContent = 'Играть';
  }
}
function choose(error) {
  LoadingScreen.hide();
  chooser.hidden=false;
  const icon = document.getElementById('app-icon');
  if (!icon.src) {
    icon.onload = () => { icon.hidden = false; };
    icon.src = document.querySelector('link[rel="icon"]').href;
  }
  if (android && standalone && !manage && launch.hidden && retry.hidden) {
    chooser.classList.add('android-setup');
    hint.hidden = false;
    hint.textContent = 'Выберите архив с игрой в «Загрузках». Распаковывать его не нужно.';
    selectPack.querySelector('label').textContent = 'Выбрать ZIP';
  }
  if (!standalone && appleMobile && window.isSecureContext) {
    hint.hidden = false;
    hint.textContent = 'В Safari нажмите «Поделиться» → «На экран Домой». Включите «Открыть как веб-приложение». Откройте игру со значка и выберите ZIP в «Файлах».';
  }
  message.textContent=error || '';
}
const gameStore=(mode,fn)=>packStore(mode,fn);
const read=key=>gameStore('readonly',s=>s.get(key));
function applyArt(blobs) {
  if (blobs && blobs['background.webp']) LoadingScreen.art(name=>blobs[name] && URL.createObjectURL(blobs[name]));
}
// A selected file may live in the phone's cloud-backed Files app. Copy it
// once into origin storage, with a bounded working set and visible progress.
async function saveSelectedZIP(file, id) {
  const step = 8 * 1024 * 1024;
  LoadingScreen.set('Установка Warcraft III', 0, file.size);
  if (!navigator.storage?.getDirectory || !globalThis.FileSystemFileHandle?.prototype.createWritable) {
    // Older WebKit releases cannot stream a file to OPFS on the main thread.
    // Avoid a single IndexedDB transaction containing the entire archive.
    const chunkKeys = [];
    try {
      for (let offset = 0; offset < file.size; offset += step) {
        const end = Math.min(file.size, offset + step);
        const key = 'manual/' + id + '/' + offset;
        // WebKit can lose access to a file-backed slice on navigation.
        const part = new Blob([await file.slice(offset, end).arrayBuffer()]);
        await gameStore('readwrite', store => store.put(part, key));
        chunkKeys.push(key);
        LoadingScreen.set('Установка Warcraft III', end, file.size);
      }
      await directory(await installedArchive({chunkKeys, bytes:file.size}));
      return {chunkKeys};
    } catch (error) {
      await discardManualChunks(chunkKeys);
      throw error;
    }
  }
  const root = await navigator.storage.getDirectory().catch(() => {
    throw Error('Для установки откройте обычную вкладку браузера с доступом к хранилищу.');
  });
  const localFile = 'warcraft3-' + id + '.zip';
  const handle = await root.getFileHandle(localFile, {create:true});
  let stream;
  try {
    stream = await handle.createWritable();
    for (let offset = 0; offset < file.size; offset += step) {
      const end = Math.min(file.size, offset + step);
      await stream.write(file.slice(offset, end));
      LoadingScreen.set('Установка Warcraft III', end, file.size);
    }
    await stream.close();
    stream = null;
    const saved = await handle.getFile();
    if (saved.size !== file.size) throw Error('Не удалось сохранить ZIP целиком.');
    await directory(saved);
    return {localFile};
  } catch (error) {
    if (stream) await stream.abort().catch(() => {});
    await root.removeEntry(localFile).catch(() => {});
    throw error;
  }
}

async function discardManualChunks(keys) {
  if (!keys?.length || !keys[0].startsWith('manual/')) return;
  await gameStore('readwrite', store => {
    let request;
    for (const key of keys) request = store.delete(key);
    return request;
  }).catch(() => {});
}

async function removeLocalZIP(name) {
  if (!/^warcraft3-[a-f0-9]{32}\.zip$/.test(name)) return;
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(name);
}

async function install(file, id, source, name, chunkKeys) {
  LoadingScreen.set('Проверяем игровые файлы…');
  const {manifest, art} = await inspectPack(file);
  applyArt(art);
  const info = {id, name, source, bytes:file.size, startMap:manifest.startMap || null};
  const data = chunkKeys ? {chunkKeys} : await saveSelectedZIP(file, id);
  let obsoleteFile;
  try {
    await gameStore('readwrite', store => {
      const previous = store.get('active');
      previous.onsuccess = () => {
        obsoleteFile = previous.result?.localFile;
        const keep = new Set(data.chunkKeys || []);
        for (const key of previous.result?.chunkKeys || []) {
          if (!keep.has(key)) store.delete(key);
        }
      };
      store.put(art, 'presentation');
      store.put(info, 'info');
      return store.put({...info, ...data}, 'active');
    });
  } catch (error) {
    await removeLocalZIP(data.localFile).catch(() => {});
    await discardManualChunks(data.chunkKeys);
    throw error;
  }
  await removeLocalZIP(obsoleteFile).catch(() => {});
  if (art['icon-192.png']) activateInstalledManifest();
  navigator.storage?.persist?.().catch(() => {});
  await waitForShell();
  return info;
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let n=i;
  for(let j=0;j<8;j++) n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);
  return n>>>0;
});
async function validPart(bytes, part) {
  if (bytes.byteLength!==part.bytes) return false;
  if (crypto.subtle) {
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return [...hash].map(v=>v.toString(16).padStart(2,'0')).join('')===part.sha256;
  }
  // HTTP over a private Wi-Fi network has no SubtleCrypto in Chrome.
  let crc=0xffffffff;
  for(let i=0;i<bytes.length;i++) crc=crcTable[(crc^bytes[i])&255]^(crc>>>8);
  return ((crc^0xffffffff)>>>0)===part.crc32;
}
async function downloadPart(part,url,progress) {
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok) throw Error('Сервер вернул '+response.status+' при загрузке игровых файлов.');
  const reader=response.body.getReader();
  const bytes=new Uint8Array(part.bytes);
  let offset=0;
  while(true) {
    const {done,value}=await reader.read();
    if(done) break;
    if(offset+value.length>bytes.length) { await reader.cancel();throw Error('Размер полученного блока не совпал.'); }
    bytes.set(value,offset);offset+=value.length;progress(offset);
  }
  if(offset!==bytes.length || !await validPart(bytes,part)) throw Error('Нарушена целостность загрузки. Повторите попытку.');
  return new Blob([bytes]);
}
async function automatic(manifestPath) {
  const url=new URL(manifestPath,location.href);
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok) throw Error('Каталог полной версии временно недоступен.');
  const catalog=await response.json();
  if(catalog.format!==1 || !/^[0-9a-f]{64}$/.test(catalog.id) || !Array.isArray(catalog.chunks) ||
     !catalog.chunks.length || catalog.chunks.some(p=>!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>32*1024*1024||
       !/^[0-9a-f]{64}$/.test(p.sha256)||p.file!==p.sha256+'.bin') ||
     catalog.chunks.reduce((n,p)=>n+p.bytes,0)!==catalog.bytes) throw Error('Повреждён каталог загрузки.');
  const id='auto-'+catalog.id;
  const old=await read('info');
  if(old?.id===id) return old;
  await LoadingScreen.art(name=>new URL('presentation/'+name,url).href);
  const keys=[];
  let completed=0;
  let lastPaint=-Infinity;
  const report=(additional,force=false)=>{
    const now=performance.now(), bytes=completed+additional;
    if (!force && now-lastPaint<100 && bytes!==catalog.bytes) return;
    lastPaint=now; LoadingScreen.set('Загрузка Warcraft III',bytes,catalog.bytes);
  };
  report(0);
  for(const part of catalog.chunks) {
    const key='chunk/'+part.sha256;
    let blob=await read(key);
    if(blob?.size!==part.bytes) {
      blob=await downloadPart(part,new URL(part.file,url),report);
      await gameStore('readwrite',store=>store.put(blob,key));
    }
    // Retaining every freshly downloaded Blob exhausts Chromium's in-memory
    // Blob pool before the last part. Reopen the persisted files below.
    keys.push(key);completed+=part.bytes;report(0,true);
  }
  const archive = await installedArchive({chunkKeys:keys, bytes:catalog.bytes});
  return install(archive,id,'automatic',catalog.name,keys);
}
async function boot() {
  // Safari's instructions page can close as soon as the user adds the icon.
  // Install the worker in the actual home-screen storage context instead.
  if ('serviceWorker' in navigator && !(appleMobile && installing)) {
    offlineReady = navigator.serviceWorker.register('sw.js', {updateViaCache:'none'})
      .then(() => navigator.serviceWorker.ready).catch(() => null);
  }
  if (installing && offerInstall) return showInstaller(await read('info').catch(() => null));
  const [disk,existing,art]=await Promise.all([
    location.hostname.endsWith('.github.io') ? null :
      fetch('local-status.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null),
    read('info').catch(()=>null), read('presentation').catch(()=>null)
  ]);
  applyArt(art);
  if (art?.['icon-192.png']) activateInstalledManifest();
  if(manage) {
    if (query.has('recover')) return choose('Не удалось открыть сохранённую игру. Выберите игровой ZIP ещё раз.');
    if(existing||disk?.ready) connect(existing);
    if (installing && appleMobile && !existing && window.isSecureContext) {
      selectPack.hidden = true;
      browserOption.hidden = false;
    }
    return choose();
  }
  if(!existing && !disk?.distribution && !disk?.ready) return offerInstall ? showInstaller() : choose();
  if(existing?.source === 'manual' || (!disk?.distribution && existing)) {
    await waitForShell();
    return connect(existing);
  }
  if(!disk?.distribution) return connect(null);
  // Complete a new installation before starting the game. A prior package survives failure.
  try {
    const info=navigator.locks ? await navigator.locks.request('warcraft3-install',()=>automatic(disk.distribution))
      : await automatic(disk.distribution);
    connect(info);
  } catch(error) {
    if(existing) {launch.href=gameURL(existing);launch.hidden=false;}
    retry.hidden=false;
    choose(error.name==='QuotaExceededError'?'Недостаточно места в хранилище браузера.':error.message);
  }
}
retry.onclick=()=>location.reload();
picker.onchange=async()=>{
  const file=picker.files[0];if(!file)return;
  chooser.hidden=true;
  try {
    const id=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
    const save = () => install(file, id, 'manual', file.name);
    const info = navigator.locks ? await navigator.locks.request('warcraft3-install', save) : await save();
    if (installing) {
      connect(info);
      choose();
    } else {
      location.replace(gameURL(info));
    }
  } catch(error){choose(error.name==='QuotaExceededError'?'Недостаточно места в хранилище браузера.':error.message);}
  finally{picker.value='';}
};
boot().catch(error=>choose(error.message));
