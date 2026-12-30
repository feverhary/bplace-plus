// Pont entre l'extension et le script de la page : envoie les fichiers sons demandés.
window.addEventListener('message', async (e) => {
  if (e.source !== window || !e.data || e.data.bplus !== 'getSounds' || !Array.isArray(e.data.names)) return;
  const files = {};
  await Promise.all(e.data.names.map(async (n) => {
    if (!/^[A-Za-z]+$/.test(n)) return;
    try {
      const r = await fetch(chrome.runtime.getURL(`sounds/${n}.wav`));
      if (r.ok) files[n] = await r.arrayBuffer();
    } catch (err) {}
  }));
  window.postMessage({ bplus: 'sounds', files }, location.origin);
});
// contours des pays pour le passeport
window.addEventListener('message', async (e) => {
  if (e.source !== window || !e.data || e.data.bplus !== 'getGeo') return;
  let text = null;
  try { const r = await fetch(chrome.runtime.getURL('data/countries.json')); if (r.ok) text = await r.text(); } catch (err) {}
  window.postMessage({ bplus: 'geo', text }, location.origin);
});
// mise à jour : ouvre la page de mise à jour de l'extension dans un nouvel onglet
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.bplus !== 'openUpdater') return;
  try { chrome.runtime.sendMessage({ type: 'bplusOpenUpdater' }); } catch (err) {}
});
// après une mise à jour lancée depuis bplace : dès que l'extension a été rechargée, ce script devient orphelin ;
// l'onglet se recharge alors pour prendre la nouvelle version (marque 'bplus:updating' posée au clic sur « Mettre à jour »)
const updWatch = setInterval(() => {
  let alive = false;
  try { alive = !!(chrome.runtime && chrome.runtime.id); } catch (err) {}
  if (alive) return;
  clearInterval(updWatch);
  let at = 0;
  try { at = JSON.parse(localStorage.getItem('bplus:updating') || '{}').at || 0; } catch (err) {}
  if (Date.now() - at < 10 * 60 * 1000) location.reload();
}, 1000);
// '2' : ce pont sait ouvrir la page de mise à jour
document.documentElement.dataset.bplusBridge = '2';
