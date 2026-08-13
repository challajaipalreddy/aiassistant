document.addEventListener('DOMContentLoaded', () => {
  let socket = null;

  // View Containers
  const viewAuth = document.getElementById('view-auth');
  const viewDashboard = document.getElementById('view-dashboard');

  // Header Elements
  const authButtons = document.getElementById('auth-buttons');
  const userControls = document.getElementById('user-controls');
  const accountName = document.getElementById('account-name');
  const btnLogoutAccount = document.getElementById('btn-logout-account');
  const btnShowLogin = document.getElementById('btn-show-login');
  const btnShowRegister = document.getElementById('btn-show-register');
  const heroBtnRegister = document.getElementById('hero-btn-register');

  // Auth Card & Tabs
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const formLogin = document.getElementById('form-login');
  const formRegister = document.getElementById('form-register');
  const loginError = document.getElementById('login-error');
  const regError = document.getElementById('reg-error');

  // Dashboard Status Elements
  const statusBadge = document.getElementById('status-badge');
  const statusText = document.getElementById('status-text');
  const qrContainer = document.getElementById('qr-container');
  const qrImage = document.getElementById('qr-image');
  const qrSpinner = document.getElementById('qr-spinner');
  const qrInstruction = document.getElementById('qr-instruction');
  const connectedInfo = document.getElementById('connected-info');
  const userDisplayName = document.getElementById('user-display-name');
  const userDisplayJid = document.getElementById('user-display-jid');
  const btnLogoutWa = document.getElementById('btn-logout-wa');
  const btnRefreshQr = document.getElementById('btn-refresh-qr');

  // Controls Elements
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

  // 1. Auth Tabs Handler
  tabLogin.addEventListener('click', () => showAuthTab('login'));
  tabRegister.addEventListener('click', () => showAuthTab('register'));
  btnShowLogin.addEventListener('click', () => { showAuthTab('login'); scrollToAuth(); });
  btnShowRegister.addEventListener('click', () => { showAuthTab('register'); scrollToAuth(); });
  heroBtnRegister.addEventListener('click', () => { showAuthTab('register'); scrollToAuth(); });

  function showAuthTab(tab) {
    if (tab === 'login') {
      tabLogin.classList.add('active');
      tabRegister.classList.remove('active');
      formLogin.style.display = 'flex';
      formRegister.style.display = 'none';
    } else {
      tabRegister.classList.add('active');
      tabLogin.classList.remove('active');
      formRegister.style.display = 'flex';
      formLogin.style.display = 'none';
    }
  }

  function scrollToAuth() {
    document.getElementById('auth-form-card').scrollIntoView({ behavior: 'smooth' });
  }

  // 2. Authentication Submit Handlers
  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();

      if (data.success) {
        localStorage.setItem('saas_jwt_token', data.token);
        localStorage.setItem('saas_user_info', JSON.stringify(data.user));
        initAuthenticatedUser(data.token, data.user);
      } else {
        loginError.textContent = data.message || 'Login failed';
      }
    } catch (err) {
      loginError.textContent = 'Server connection error.';
    }
  });

  formRegister.addEventListener('submit', async (e) => {
    e.preventDefault();
    regError.textContent = '';
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;
    const geminiApiKey = document.getElementById('reg-gemini-key').value;

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, geminiApiKey })
      });
      const data = await res.json();

      if (data.success) {
        localStorage.setItem('saas_jwt_token', data.token);
        localStorage.setItem('saas_user_info', JSON.stringify(data.user));
        initAuthenticatedUser(data.token, data.user);
      } else {
        regError.textContent = data.message || 'Registration failed';
      }
    } catch (err) {
      regError.textContent = 'Server connection error.';
    }
  });

  // 3. Logout User Account
  btnLogoutAccount.addEventListener('click', () => {
    localStorage.removeItem('saas_jwt_token');
    localStorage.removeItem('saas_user_info');
    if (socket) socket.disconnect();
    showLoggedOutView();
  });

  function showLoggedOutView() {
    viewAuth.style.display = 'grid';
    viewDashboard.style.display = 'none';
    authButtons.style.display = 'flex';
    userControls.style.display = 'none';
  }

  // 4. Initialize Authenticated Session
  function initAuthenticatedUser(token, user) {
    viewAuth.style.display = 'none';
    viewDashboard.style.display = 'grid';
    authButtons.style.display = 'none';
    userControls.style.display = 'flex';
    accountName.textContent = user.name || 'My Account';

    // Connect Socket.IO with User JWT Token
    if (socket) socket.disconnect();
    socket = io({
      auth: { token }
    });

    socket.on('status_change', updateStatusUI);
    socket.on('config_updated', populateConfigUI);
    socket.on('new_log', addLogToFeed);

    socket.on('connect_error', (err) => {
      console.warn('Socket connect error:', err.message);
    });

    // Fetch initial config & status via REST API
    fetchUserConfig(token);
    fetchUserStatus(token);
    fetchUserLogs(token);
  }

  // 5. REST API Helpers
  async function fetchUserConfig(token) {
    try {
      const res = await fetch('/api/user/config', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const config = await res.json();
        populateConfigUI(config);
      }
    } catch (err) { console.error('Config fetch error:', err); }
  }

  async function fetchUserStatus(token) {
    try {
      const res = await fetch('/api/user/status', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const status = await res.json();
        updateStatusUI(status);
      }
    } catch (err) { console.error('Status fetch error:', err); }
  }

  async function fetchUserLogs(token) {
    try {
      const res = await fetch('/api/user/logs', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const logs = await res.json();
        if (logs && logs.length > 0) {
          logsFeed.innerHTML = '';
          logs.reverse().forEach(addLogToFeed);
        }
      }
    } catch (err) { console.error('Logs fetch error:', err); }
  }

  // 6. UI Updates & Controls
  if (btnRefreshQr) {
    btnRefreshQr.addEventListener('click', async () => {
      const token = localStorage.getItem('saas_jwt_token');
      if (!token) return;
      btnRefreshQr.disabled = true;
      btnRefreshQr.textContent = '⏳ Regenerating...';
      try {
        await fetch('/api/user/restart', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      } catch (err) { console.error('Refresh QR error:', err); }
      setTimeout(() => {
        btnRefreshQr.disabled = false;
        btnRefreshQr.textContent = '🔄 Refresh New QR Code';
      }, 3000);
    });
  }

  function updateStatusUI(data) {
    const { state, qr, userName, userJid } = data;
    statusBadge.className = 'badge';

    if (state === 'connected') {
      statusBadge.classList.add('status-connected');
      statusText.textContent = 'WhatsApp Connected';
      qrContainer.style.display = 'none';
      connectedInfo.style.display = 'flex';
      userDisplayName.textContent = userName || 'Connected Account';
      userDisplayJid.textContent = userJid || 'Connected';
    } else {
      connectedInfo.style.display = 'none';
      qrContainer.style.display = 'flex';

      if (qr) {
        statusBadge.classList.add('status-qr');
        statusText.textContent = 'Scan QR Code';
        qrSpinner.style.display = 'none';
        qrImage.style.display = 'block';
        qrImage.src = qr;
        qrInstruction.textContent = 'Scan QR Code with WhatsApp on your phone (Linked Devices)';
      } else if (state === 'connecting') {
        statusBadge.classList.add('status-connecting');
        statusText.textContent = 'Connecting...';
        qrImage.style.display = 'none';
        qrSpinner.style.display = 'block';
        qrInstruction.textContent = 'Connecting to WhatsApp servers...';
      } else {
        statusBadge.classList.add('status-disconnected');
        statusText.textContent = 'Disconnected';
        qrImage.style.display = 'none';
        qrSpinner.style.display = 'block';
        qrInstruction.textContent = 'Initializing WhatsApp session...';
      }
    }
  }

  function populateConfigUI(config) {
    if (!config) return;
    toggleAway.checked = !!config.awayMode;
    inputAwayMsg.value = config.awayMessage || '';
    toggleGreeting.checked = !!config.greetingMode;
    inputGreetingMsg.value = config.greetingResponse || '';
    toggleAi.checked = !!config.aiMode;
    inputGeminiKey.value = config.geminiApiKey || '';
    inputPersonaPrompt.value = config.aiPersonaPrompt || '';
    toggleGroups.checked = !!config.replyGroups;
  }

  btnSaveConfig.addEventListener('click', async () => {
    const token = localStorage.getItem('saas_jwt_token');
    if (!token) return;

    const updatedConfig = {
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
      const res = await fetch('/api/user/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(updatedConfig)
      });
      const data = await res.json();
      if (data.success) {
        saveStatus.textContent = '✓ Saved successfully!';
        setTimeout(() => { saveStatus.textContent = ''; }, 3000);
      } else {
        saveStatus.textContent = '❌ Failed to save';
      }
    } catch (err) {
      saveStatus.textContent = '❌ Error saving';
    }
  });

  btnLogoutWa.addEventListener('click', async () => {
    const token = localStorage.getItem('saas_jwt_token');
    if (!token) return;

    if (confirm('Disconnect your WhatsApp session? You will need to scan QR code again.')) {
      try {
        await fetch('/api/user/logout', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      } catch (err) { console.error('Logout WhatsApp error:', err); }
    }
  });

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

  // 7. Session Verification on Page Load
  async function verifySessionOnLoad() {
    const savedToken = localStorage.getItem('saas_jwt_token');
    const savedUser = localStorage.getItem('saas_user_info');
    
    if (!savedToken) {
      showLoggedOutView();
      return;
    }

    try {
      const res = await fetch('/api/auth/profile', {
        headers: { 'Authorization': `Bearer ${savedToken}` }
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        localStorage.setItem('saas_user_info', JSON.stringify(data.user));
        initAuthenticatedUser(savedToken, data.user);
      } else {
        // Token expired or invalid
        localStorage.removeItem('saas_jwt_token');
        localStorage.removeItem('saas_user_info');
        showLoggedOutView();
      }
    } catch (err) {
      console.error('Session verify error:', err);
      if (savedUser) {
        try {
          initAuthenticatedUser(savedToken, JSON.parse(savedUser));
        } catch (e) {
          showLoggedOutView();
        }
      } else {
        showLoggedOutView();
      }
    }
  }

  verifySessionOnLoad();
});
