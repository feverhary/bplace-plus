// Bplace+ : page de mise à jour automatique.
// Elle télécharge la dernière version depuis GitHub, écrit les fichiers dans le dossier de l'extension
// (choisi une seule fois), puis recharge l'extension ; le service de fond recharge ensuite les onglets bplace.

const REPO = 'feverhary/bplace-plus';
const ZIP = `https://github.com/${REPO}/archive/refs/heads/main.zip`;
// même archive, servie directement (autorisée dans le manifest pour l'extension)
const ZIP_DIRECT = `https://codeload.github.com/${REPO}/zip/refs/heads/main`;
const RAW_MANIFEST = `https://raw.githubusercontent.com/${REPO}/main/manifest.json`;

const CURRENT = chrome.runtime.getManifest().version;
const NAME = chrome.runtime.getManifest().name;

// le dossier ne peut être écrit que là où le navigateur sait le faire (Chrome, Opera, Edge…)
const CAN_WRITE = typeof window.showDirectoryPicker === 'function';


/* ---------- textes ---------- */

const FR = {
  title: 'Mise à jour de Bplace+',
  versions: (a, b) => `Version ${a} → ${b}`,
  installed: (a) => `Version installée : ${a}`,
  checking: 'Recherche de la dernière version…',
  upToDate: 'Bplace+ est déjà à jour.',
  ready: (v) => `La version ${v} est disponible. Bplace+ va la télécharger, remplacer les fichiers et recharger bplace.`,
  firstTime: 'La première fois, choisis le dossier de Bplace+ sur ton ordinateur : celui qui contient manifest.json (le dossier chargé dans la page des extensions).',
  go: 'Mettre à jour',
  goFirst: 'Choisir le dossier et mettre à jour',
  change: 'Changer de dossier',
  zip: 'Télécharger le zip',
  zipLink: 'Télécharger le zip à la place',
  downloading: 'Téléchargement de la nouvelle version…',
  writing: (n, t) => `Remplacement des fichiers… ${n} / ${t}`,
  reloading: 'C\'est fait. Rechargement de l\'extension et de bplace…',
  notFolder: 'Ce dossier ne contient pas Bplace+. Choisis le dossier où se trouve son fichier manifest.json.',
  gitFolder: 'Ce dossier est un dépôt Git : la mise à jour automatique ne l\'écrase pas, pour ne pas toucher à ton travail. Fais un « pull » à la place.',
  otherCopy: (v) => `Ce dossier contient la version ${v}, alors que le navigateur utilise la ${CURRENT} : ce n'est pas le dossier chargé dans la page des extensions.`,
  denied: 'Le navigateur n\'a pas donné l\'accès au dossier. Réessaie et choisis « Autoriser ».',
  netError: 'Impossible de joindre GitHub. Vérifie ta connexion et réessaie.',
  writeError: (m) => `Erreur pendant l'écriture des fichiers : ${m}`,
  manual: 'Ton navigateur ne permet pas la mise à jour automatique. Fais-la à la main :',
  steps: ['Télécharge le zip', 'Décompresse-le et remplace les fichiers de ton dossier Bplace+', 'Clique sur « Recharger » dans la page des extensions, puis recharge bplace'],
};

const EN = {
  title: 'Bplace+ update',
  versions: (a, b) => `Version ${a} → ${b}`,
  installed: (a) => `Installed version: ${a}`,
  checking: 'Looking for the latest version…',
  upToDate: 'Bplace+ is already up to date.',
  ready: (v) => `Version ${v} is available. Bplace+ will download it, replace the files and reload bplace.`,
  firstTime: 'The first time, pick the Bplace+ folder on your computer: the one that holds manifest.json (the folder loaded on the extensions page).',
  go: 'Update now',
  goFirst: 'Pick the folder and update',
  change: 'Change folder',
  zip: 'Download the zip',
  zipLink: 'Download the zip instead',
  downloading: 'Downloading the new version…',
  writing: (n, t) => `Replacing files… ${n} / ${t}`,
  reloading: 'Done. Reloading the extension and bplace…',
  notFolder: 'This folder does not hold Bplace+. Pick the folder that holds its manifest.json file.',
  gitFolder: 'This folder is a Git repository: the automatic update does not overwrite it, so your work stays safe. Do a "pull" instead.',
  otherCopy: (v) => `This folder holds version ${v}, but the browser runs ${CURRENT}: it is not the folder loaded on the extensions page.`,
  denied: 'The browser did not give access to the folder. Try again and choose "Allow".',
  netError: 'Could not reach GitHub. Check your connection and try again.',
  writeError: (m) => `Error while writing the files: ${m}`,
  manual: 'Your browser cannot update automatically. Do it by hand:',
  steps: ['Download the zip', 'Unzip it and replace the files in your Bplace+ folder', 'Click "Reload" on the extensions page, then reload bplace'],
};

const L = (navigator.language || '').toLowerCase().startsWith('fr') ? FR : EN;


/* ---------- page ---------- */

const $ = (id) => document.getElementById(id);

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').className = `status ${kind}`;
}

function setProgress(part) {
  $('bar').hidden = part == null;
  $('fill').style.width = `${Math.round((part || 0) * 100)}%`;
}

function showManual() {
  const ol = $('steps');
  ol.textContent = '';
  for (const s of L.steps) {
    const li = document.createElement('li');
    li.textContent = s;
    ol.appendChild(li);
  }
  ol.hidden = false;
  $('zip').hidden = false;
}


/* ---------- petit stockage (le dossier choisi est gardé ici) ---------- */

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bplus-update', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function kvGet(key) {
  const db = await openDb();
  return new Promise((resolve) => {
    const req = db.transaction('kv').objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

async function kvSet(key, value) {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}


/* ---------- GitHub ---------- */

// vrai si la version a est plus récente que b
function isNewer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

// dernière version publiée (seulement son numéro ; les fichiers viennent de l'archive au moment de la mise à jour)
async function loadRemote() {
  const manifest = await getJson(RAW_MANIFEST);
  return { version: manifest.version, name: manifest.name };
}


/* ---------- lecture de l'archive zip de GitHub ---------- */

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// renvoie [{ path, data }] ; le premier dossier de l'archive (bplace-plus-main/) est retiré
async function unzip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // fin du répertoire central : cherchée depuis la fin du fichier
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('zip');

  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const files = [];

  for (let n = 0; n < count; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('zip');
    const method = view.getUint16(pos + 10, true);
    const size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    // dossiers et fichiers cachés (.gitignore…) laissés de côté
    const path = name.split('/').slice(1).join('/');
    if (!path || name.endsWith('/') || path.split('/').some((part) => part.startsWith('.'))) continue;

    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + size);
    if (method === 0) files.push({ path, data: raw.slice() });
    else if (method === 8) files.push({ path, data: await inflate(raw) });
    else throw new Error('zip');
  }
  return files;
}


/* ---------- dossier de l'extension ---------- */

// renvoie un message d'erreur si le dossier ne convient pas, sinon null
async function checkFolder(dir) {
  let manifest;
  try {
    const file = await (await dir.getFileHandle('manifest.json')).getFile();
    manifest = JSON.parse(await file.text());
  } catch (e) {
    return L.notFolder;
  }
  if (manifest.name !== NAME) return L.notFolder;

  // dépôt Git (dossier de développement) : on n'y touche pas
  try {
    await dir.getDirectoryHandle('.git');
    return L.gitFolder;
  } catch (e) { /* pas de .git : très bien */ }

  if (manifest.version !== CURRENT) return L.otherCopy(manifest.version);
  return null;
}

async function pickFolder() {
  const dir = await window.showDirectoryPicker({ id: 'bplus-folder', mode: 'readwrite', startIn: 'documents' });
  const problem = await checkFolder(dir);
  if (problem) throw new Error(problem);
  await kvSet('dir', dir);
  return dir;
}

async function hasWriteAccess(dir) {
  const opts = { mode: 'readwrite' };
  if ((await dir.queryPermission(opts)) === 'granted') return true;
  return (await dir.requestPermission(opts)) === 'granted';
}

async function writeFile(root, path, blob) {
  const parts = path.split('/');
  let dir = root;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
  const handle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const out = await handle.createWritable();
  await out.write(blob);
  await out.close();
}


/* ---------- mise à jour ---------- */

let remote = null;
let busy = false;

async function runUpdate(forcePick) {
  if (busy || !remote) return;
  busy = true;
  $('go').disabled = true;

  try {
    // 1. accès au dossier : à faire tout de suite, pendant le clic (le navigateur l'exige)
    let dir = forcePick ? null : await kvGet('dir');
    if (dir) {
      if (!(await hasWriteAccess(dir))) throw new Error(L.denied);
      const problem = await checkFolder(dir);
      if (problem) throw new Error(problem);
    } else {
      dir = await pickFolder();
    }

    // 2. téléchargement de l'archive complète d'abord : rien n'est écrit si elle est incomplète
    setStatus(L.downloading);
    setProgress(0.15);
    const r = await fetch(ZIP_DIRECT, { cache: 'no-store' });
    if (!r.ok) throw new Error(L.netError);
    const files = await unzip(await r.arrayBuffer());
    const manifestFile = files.find((f) => f.path === 'manifest.json');
    if (!manifestFile) throw new Error(L.notFolder);
    const newVersion = JSON.parse(new TextDecoder().decode(manifestFile.data)).version;
    setProgress(0.5);

    // 3. écriture ; manifest.json en dernier, pour qu'une mise à jour coupée se refasse au prochain essai
    files.sort((a, b) => (a.path === 'manifest.json') - (b.path === 'manifest.json'));
    let written = 0;
    for (const file of files) {
      try {
        await writeFile(dir, file.path, new Blob([file.data]));
      } catch (e) {
        throw new Error(L.writeError(e.message || String(e)));
      }
      written++;
      setStatus(L.writing(written, files.length));
      setProgress(0.5 + (written / files.length) * 0.5);
    }
    remote.version = newVersion;

    // 4. rechargement : l'extension relit ses fichiers, puis le service de fond recharge bplace
    // (les onglets bplace se rechargent d'eux-mêmes dès que l'extension a redémarré)
    setStatus(L.reloading, 'ok');
    const tabId = Number(new URLSearchParams(location.search).get('tab'));
    if (tabId) { try { await chrome.tabs.update(tabId, { active: true }); } catch (e) { /* onglet fermé */ } }
    setTimeout(() => chrome.runtime.reload(), 400);
  } catch (e) {
    if (e && e.name === 'AbortError') setStatus(L.ready(remote.version));
    else setStatus(e && e.message ? e.message : String(e), 'err');
    setProgress(null);
    busy = false;
    $('go').disabled = false;
  }
}


/* ---------- démarrage ---------- */

async function start() {
  document.title = `Bplace+ · ${L.title}`;
  $('title').textContent = L.title;
  $('versions').textContent = L.installed(CURRENT);
  $('zip').href = ZIP;
  $('zipLink').href = ZIP;
  $('zipText').textContent = L.zip;
  $('zipLink').textContent = L.zipLink;
  $('change').textContent = L.change;
  setStatus(L.checking);

  try {
    remote = await loadRemote();
  } catch (e) {
    setStatus(L.netError, 'err');
    $('zip').hidden = false;
    return;
  }

  if (!isNewer(remote.version, CURRENT)) {
    setStatus(L.upToDate, 'ok');
    return;
  }

  $('versions').textContent = L.versions(CURRENT, remote.version);

  if (!CAN_WRITE) {
    setStatus(L.manual);
    showManual();
    return;
  }

  const known = await kvGet('dir');
  setStatus(known ? L.ready(remote.version) : `${L.ready(remote.version)} ${L.firstTime}`);
  $('goText').textContent = known ? L.go : L.goFirst;
  $('go').hidden = false;
  $('zipLink').hidden = false;
  $('change').hidden = !known;

  $('go').onclick = () => runUpdate(false);
  $('change').onclick = () => runUpdate(true);
}

start();
