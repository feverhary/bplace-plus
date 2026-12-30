// Bplace+ : service de fond, seulement pour ouvrir la page de mise à jour.
// Après la mise à jour, ce sont les onglets bplace eux-mêmes qui se rechargent (voir bridge.js).

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== 'bplusOpenUpdater') return;

  // la page de mise à jour s'ouvre à côté de l'onglet bplace qui l'a demandée
  const tab = sender.tab;
  const url = chrome.runtime.getURL(`update.html${tab ? `?tab=${tab.id}` : ''}`);
  chrome.tabs.create(tab ? { url, index: tab.index + 1, openerTabId: tab.id } : { url });
});
