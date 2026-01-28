// Service worker pour l'extension

// Écouter les messages des content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'TOKEN_SENT') {
    const token = message.token;

    // Mettre à jour le badge
    chrome.storage.local.get(['tokenCount'], (result) => {
      const count = (result.tokenCount || 0) + 1;
      chrome.storage.local.set({ tokenCount: count });
      chrome.action.setBadgeText({ text: count.toString() });
      chrome.action.setBadgeBackgroundColor({ color: '#00ff88' });
    });

    // Notification Chrome native
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icon128.png',
      title: '💰 ACHAT SIMULÉ!',
      message: `${token?.tokenSymbol || 'Token'} - 0.1 SOL investi`,
      priority: 2
    });
  }

  if (message.type === 'STATUS_CHANGE') {
    chrome.action.setBadgeBackgroundColor({
      color: message.isRunning ? '#00ff88' : '#ff4466'
    });
  }
});

// Initialiser le badge
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ tokenCount: 0 });
  chrome.action.setBadgeText({ text: '' });
});
