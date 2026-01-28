// Popup script

const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const warningDiv = document.getElementById('warning');
const knownCount = document.getElementById('known-count');
const sentCount = document.getElementById('sent-count');
const errorCount = document.getElementById('error-count');
const btnStart = document.getElementById('btn-start');
const btnStop = document.getElementById('btn-stop');
const btnReset = document.getElementById('btn-reset');

let currentTab = null;

// Vérifier si on est sur la bonne page
async function checkTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;

  if (!tab.url || !tab.url.includes('stalk.fun/print-scan')) {
    warningDiv.style.display = 'block';
    btnStart.disabled = true;
    btnStop.disabled = true;
    btnStart.style.opacity = '0.5';
    return false;
  }

  warningDiv.style.display = 'none';
  btnStart.disabled = false;
  btnStop.disabled = false;
  btnStart.style.opacity = '1';
  return true;
}

// Mettre à jour l'interface
function updateUI(isRunning, stats) {
  if (isRunning) {
    statusDot.classList.add('active');
    statusText.textContent = 'Surveillance active';
    btnStart.style.display = 'none';
    btnStop.style.display = 'block';
  } else {
    statusDot.classList.remove('active');
    statusText.textContent = 'Inactif';
    btnStart.style.display = 'block';
    btnStop.style.display = 'none';
  }

  if (stats) {
    knownCount.textContent = stats.known || 0;
    sentCount.textContent = stats.sent || 0;
    errorCount.textContent = stats.errors || 0;
  }
}

// Obtenir le statut actuel
async function getStatus() {
  if (!currentTab) return;

  try {
    const response = await chrome.tabs.sendMessage(currentTab.id, { action: 'GET_STATUS' });
    if (response) {
      updateUI(response.isRunning, response.stats);
    }
  } catch (error) {
    // Content script pas encore chargé, réessayer dans 500ms
    console.log('En attente du content script...');
    setTimeout(getStatus, 500);
  }
}

// Envoyer une commande au content script
async function sendCommand(action) {
  if (!currentTab) return;

  try {
    await chrome.tabs.sendMessage(currentTab.id, { action });
    setTimeout(getStatus, 100);
  } catch (error) {
    console.error('Erreur:', error);
  }
}

// Event listeners
btnStart.addEventListener('click', () => sendCommand('START'));
btnStop.addEventListener('click', () => sendCommand('STOP'));
btnReset.addEventListener('click', () => sendCommand('RESET'));

// Écouter les mises à jour du content script
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'STATS_UPDATE') {
    updateUI(message.stats.isRunning, message.stats);
  }
  if (message.type === 'STATUS_CHANGE') {
    getStatus();
  }
});

// Initialisation
checkTab().then(isValid => {
  if (isValid) {
    // Attendre un peu que le content script soit chargé
    setTimeout(getStatus, 300);
  }
});

// Rafraîchir périodiquement
setInterval(() => {
  if (currentTab) {
    getStatus();
  }
}, 2000);
