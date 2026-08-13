document.addEventListener('DOMContentLoaded', () => {
  // Determine backend URL (local vs Netlify/Remote)
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  let savedUrl = localStorage.getItem('whatsapp_backend_url');
  let backendUrl = savedUrl || (isLocal ? window.location.origin : 'http://localhost:3000');

  // Clean trailing slash if present
  backendUrl = backendUrl.replace(/\/+$/, '');

  let socket = null;

  function initSocket(url) {
    if (socket) {
      socket.disconnect();
    }
    console.log('Connecting to WhatsApp Backend Server:', url);
    socket = io(url, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10
    });

    socket.on('status_change', updateStatusUI);
    socket.on('config_updated', populateConfigUI);
    socket.on('new_log', addLogToFeed);

    socket.on('connect_error', (err) => {
      console.warn('Socket connection error to', url, err.message);
      statusBadge.className = 'badge status-disconnected';
      statusText.textContent = 'Backend Offline';
      qrInstruction.textContent = `Cannot connect to WhatsApp server at ${url}. Check server URL below or ensure local server is running.`;
    });
  }

  // UI Elements
  const statusBadge = document.getElementById('status-badge');
  const statusText = document.getElementById('status-text');
  const btnLogout = document.getElementById('btn-logout');

  const qrContainer = document.getElementById('qr-container');
  const qrImage = document.getElementById('qr-image');
  const qrSpinner = document.getElementById('qr-spinner');
  const qrInstruction = document.getElementById('qr-instruction');
  const connectedInfo = document.getElementById('connected-info');
  const userDisplayName = document.getElementById('user-display-name');
  const userDisplayJid = document.getElementById('user-display-jid');

  // Backend URL Connector Elements
  const inputBackendUrl = document.getElementById('input-backend-url');
  const btnSaveBackendUrl = document.getElementById('btn-save-backend-url');

  if (inputBackendUrl) inputBackendUrl.value = backendUrl;

  if (btnSaveBackendUrl) {
    btnSaveBackendUrl.addEventListener('click', () => {
      let newUrl = inputBackendUrl.value.trim();
      if (!newUrl) return;
      newUrl = newUrl.replace(/\/+$/, '');
      localStorage.setItem('whatsapp_backend_url', newUrl);
      backendUrl = newUrl;
      initSocket(backendUrl);
      fetchConfig();
      fetchLogs();
    });
  }

  // Controls Elements
  const toggleMaster = document.getElementById('toggle-master');
  const toggleAway = document.getElementById('toggle-away');
  const inputAwayMsg = document.getElementById('input-away-msg');

  const toggleGreeting = document.getElementById('toggle-greeting');
  const inputGreetingMsg = document.getElementById('input-greeting-msg');

  const toggleAi = document.getElementById('toggle-ai');
  const inputGeminiKey = document.getElementById('input-gemini-key');
  const inputPersonaPrompt = document.getElementById('input-persona-prompt');
  const toggleGroups = document.getElementById('toggle-groups');

  const btnSaveConfig = document.getElementById('btn-save-config');
  const saveStatus = document.getElementById('save-status');

  const logsFeed = document.getElementById('logs-feed');

  // Initialize socket connection
  initSocket(backendUrl);

  // Render Connection Status & QR Code
  function updateStatusUI(data) {
    const { state, qr, userName, userJid } = data;

    statusBadge.className = 'badge';

    if (state === 'connected') {
      statusBadge.classList.add('status-connected');
      statusText.textContent = 'WhatsApp Connected';
      btnLogout.style.display = 'inline-block';

      qrContainer.style.display = 'none';
      connectedInfo.style.display = 'flex';
      userDisplayName.textContent = userName || 'Jaipal';
      userDisplayJid.textContent = userJid || 'Connected';
    } else if (state === 'qr') {
      statusBadge.classList.add('status-qr');
      statusText.textContent = 'Scan QR Code';
      btnLogout.style.display = 'none';

      connectedInfo.style.display = 'none';
      qrContainer.style.display = 'flex';
      qrSpinner.style.display = 'none';
      qrImage.style.display = 'block';
      qrImage.src = qr;
      qrInstruction.textContent = 'Open WhatsApp on your phone > Linked Devices > Scan QR Code';
    } else if (state === 'connecting') {
      statusBadge.classList.add('status-connecting');
      statusText.textContent = 'Connecting...';
      btnLogout.style.display = 'none';

      connectedInfo.style.display = 'none';
      qrContainer.style.display = 'flex';
      qrImage.style.display = 'none';
      qrSpinner.style.display = 'block';
      qrInstruction.textContent = 'Connecting to WhatsApp servers...';
    } else {
      statusBadge.classList.add('status-disconnected');
      statusText.textContent = 'Disconnected';
      btnLogout.style.display = 'none';

      connectedInfo.style.display = 'none';
      qrContainer.style.display = 'flex';
      qrImage.style.display = 'none';
      qrSpinner.style.display = 'block';
      qrInstruction.textContent = 'Disconnected. Initializing engine...';
    }
  }

  // Load & Populate Configuration Settings
  function populateConfigUI(config) {
    if (!config) return;
    if (toggleMaster) toggleMaster.checked = config.masterEnabled !== false;
    toggleAway.checked = !!config.awayMode;
    inputAwayMsg.value = config.awayMessage || '';

    toggleGreeting.checked = !!config.greetingMode;
    inputGreetingMsg.value = config.greetingResponse || '';

    toggleAi.checked = !!config.aiMode;
    inputGeminiKey.value = config.geminiApiKey || '';
    inputPersonaPrompt.value = config.aiPersonaPrompt || '';

    toggleGroups.checked = !!config.replyGroups;
  }

  // Save Settings Function
  async function saveSettings() {
    const updatedConfig = {
      masterEnabled: toggleMaster ? toggleMaster.checked : true,
      awayMode: toggleAway.checked,
      awayMessage: inputAwayMsg.value.trim(),
      greetingMode: toggleGreeting.checked,
      greetingResponse: inputGreetingMsg.value.trim(),
      aiMode: toggleAi.checked,
      geminiApiKey: inputGeminiKey.value.trim(),
      aiPersonaPrompt: inputPersonaPrompt.value.trim(),
      replyGroups: toggleGroups.checked
    };

    try {
      const res = await fetch(`${backendUrl}/api/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedConfig)
      });
      const data = await res.json();
      if (data.success) {
        saveStatus.textContent = '✓ Saved successfully!';
        setTimeout(() => { saveStatus.textContent = ''; }, 2000);
      }
    } catch (err) {
      console.error('Error saving config:', err);
    }
  }

  btnSaveConfig.addEventListener('click', saveSettings);

  // Auto-save instantly when ANY toggle switch is flipped
  [toggleMaster, toggleAway, toggleGreeting, toggleAi, toggleGroups].forEach(el => {
    if (el) {
      el.addEventListener('change', saveSettings);
    }
  });

  const btnResetSession = document.getElementById('btn-reset-session');

  // Reset Session & Get New QR Code Handler
  async function resetSession() {
    if (confirm('Reset current session and generate a new QR code? You will need to scan it with WhatsApp.')) {
      try {
        qrContainer.style.display = 'flex';
        connectedInfo.style.display = 'none';
        qrImage.style.display = 'none';
        qrSpinner.style.display = 'block';
        qrInstruction.textContent = 'Generating new QR code... Please wait.';

        await fetch(`${backendUrl}/api/logout`, { method: 'POST' });
      } catch (err) {
        console.error('Reset session error:', err);
      }
    }
  }

  // Logout Handler
  btnLogout.addEventListener('click', resetSession);
  if (btnResetSession) btnResetSession.addEventListener('click', resetSession);

  // Live Log Feed Stream
  function addLogToFeed(log) {
    const emptyNotice = logsFeed.querySelector('.log-empty');
    if (emptyNotice) emptyNotice.remove();

    const item = document.createElement('div');
    item.className = 'log-item';

    if (log.type === 'incoming') {
      item.classList.add('log-incoming');
      item.innerHTML = `
        <div class="log-header">
          <span class="log-title">📥 Message Received</span>
          <span>${log.timestamp}</span>
        </div>
        <div class="log-body"><strong>${escapeHtml(log.sender)}:</strong> "${escapeHtml(log.text)}"</div>
      `;
    } else if (log.type === 'outgoing') {
      item.classList.add('log-outgoing');
      item.innerHTML = `
        <div class="log-header">
          <span class="log-title">🤖 Auto-Reply Sent</span>
          <span>${log.timestamp}</span>
        </div>
        <div class="log-body"><strong>To ${escapeHtml(log.recipient)}:</strong> "${escapeHtml(log.text)}"</div>
        ${log.source ? `<span class="source-tag">Rule: ${escapeHtml(log.source)}</span>` : ''}
      `;
    } else {
      item.classList.add('log-system');
      item.innerHTML = `
        <div class="log-header">
          <span class="log-title">⚙ System</span>
          <span>${log.timestamp}</span>
        </div>
        <div class="log-body">${escapeHtml(log.text)}</div>
      `;
    }

    logsFeed.insertBefore(item, logsFeed.firstChild);
  }

  function escapeHtml(text) {
    if (!text) return '';
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  function fetchConfig() {
    fetch(`${backendUrl}/api/config`)
      .then(res => res.json())
      .then(populateConfigUI)
      .catch(err => console.warn('Config fetch error:', err));
  }

  function fetchLogs() {
    fetch(`${backendUrl}/api/logs`)
      .then(res => res.json())
      .then(logs => {
        if (logs && logs.length > 0) {
          logsFeed.innerHTML = '';
          logs.reverse().forEach(addLogToFeed);
        }
      })
      .catch(err => console.warn('Logs fetch error:', err));
  }

  fetchConfig();
  fetchLogs();
});
