const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const aiService = require('./aiService');
const { dbAsync } = require('../db/database');

const BASE_AUTH_DIR = path.join(__dirname, '../../auth_info_baileys');

class MultiUserWhatsAppManager {
  constructor() {
    this.userSockets = new Map(); // userId -> { sock, connectionState, qrCodeData, userJid, userName, logs: [] }
    this.io = null;
  }

  setSocketIO(io) {
    this.io = io;
  }

  async getUserConfig(userId) {
    try {
      const row = await dbAsync.get('SELECT * FROM user_configs WHERE userId = ?', [userId]);
      if (row) {
        return {
          awayMode: !!row.awayMode,
          awayMessage: row.awayMessage,
          greetingMode: !!row.greetingMode,
          greetingKeywords: (row.greetingKeywords || '').split(',').map(k => k.trim()),
          greetingResponse: row.greetingResponse,
          aiMode: !!row.aiMode,
          aiPersonaPrompt: row.aiPersonaPrompt,
          geminiApiKey: row.geminiApiKey || '',
          replyGroups: !!row.replyGroups
        };
      }
    } catch (err) {
      console.error(`Error loading DB config for user ${userId}:`, err.message);
    }

    return {
      awayMode: false,
      awayMessage: 'Jaipal is currently not available right now. Please leave a message!',
      greetingMode: false,
      greetingKeywords: ['hi', 'hello', 'hey', 'hii', 'hiii', 'good morning'],
      greetingResponse: 'Hello {name}',
      aiMode: true,
      aiPersonaPrompt: "You are Jaipal's personal AI Assistant on WhatsApp. CRITICAL RULE: Reply in the exact same language and dialect as the sender (English, Romanized Telugu 'ela unnav', Hinglish). Keep reply short (1-2 sentences).",
      geminiApiKey: '',
      replyGroups: false
    };
  }

  async saveUserConfig(userId, newConfig) {
    try {
      const current = await this.getUserConfig(userId);
      const merged = { ...current, ...newConfig };

      const keywordsStr = Array.isArray(merged.greetingKeywords)
        ? merged.greetingKeywords.join(',')
        : (merged.greetingKeywords || '');

      await dbAsync.run(
        `INSERT INTO user_configs (userId, awayMode, awayMessage, greetingMode, greetingKeywords, greetingResponse, aiMode, aiPersonaPrompt, geminiApiKey, replyGroups)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(userId) DO UPDATE SET
         awayMode=excluded.awayMode,
         awayMessage=excluded.awayMessage,
         greetingMode=excluded.greetingMode,
         greetingKeywords=excluded.greetingKeywords,
         greetingResponse=excluded.greetingResponse,
         aiMode=excluded.aiMode,
         aiPersonaPrompt=excluded.aiPersonaPrompt,
         geminiApiKey=excluded.geminiApiKey,
         replyGroups=excluded.replyGroups`,
        [
          userId,
          merged.awayMode ? 1 : 0,
          merged.awayMessage,
          merged.greetingMode ? 1 : 0,
          keywordsStr,
          merged.greetingResponse,
          merged.aiMode ? 1 : 0,
          merged.aiPersonaPrompt,
          merged.geminiApiKey,
          merged.replyGroups ? 1 : 0
        ]
      );

      // Notify user's socket room
      if (this.io) {
        this.io.to(`user_${userId}`).emit('config_updated', merged);
      }
      return true;
    } catch (err) {
      console.error(`Error saving DB config for user ${userId}:`, err.message);
      return false;
    }
  }

  getUserSession(userId) {
    if (!this.userSockets.has(userId)) {
      this.userSockets.set(userId, {
        sock: null,
        connectionState: 'disconnected',
        qrCodeData: null,
        userJid: null,
        userName: null,
        logs: []
      });
    }
    return this.userSockets.get(userId);
  }

  addLog(userId, logItem) {
    const session = this.getUserSession(userId);
    const entry = {
      id: Date.now() + Math.random().toString(36).substring(2, 5),
      timestamp: new Date().toLocaleTimeString(),
      ...logItem
    };
    session.logs.unshift(entry);
    if (session.logs.length > 100) session.logs.pop();

    if (this.io) {
      this.io.to(`user_${userId}`).emit('new_log', entry);
    }
  }

  updateState(userId, state, extra = {}) {
    const session = this.getUserSession(userId);
    session.connectionState = state;
    if (extra.qr) session.qrCodeData = extra.qr;
    if (state === 'connected') session.qrCodeData = null;

    if (this.io) {
      this.io.to(`user_${userId}`).emit('status_change', {
        state: session.connectionState,
        qr: session.qrCodeData,
        userJid: session.userJid,
        userName: session.userName,
        ...extra
      });
    }
  }

  async startUserWhatsApp(userId) {
    const session = this.getUserSession(userId);
    this.updateState(userId, 'connecting');

    const userAuthDir = path.join(BASE_AUTH_DIR, `user_${userId}`);
    if (!fs.existsSync(userAuthDir)) {
      fs.mkdirSync(userAuthDir, { recursive: true });
    }

    try {
      const { state, saveCreds } = await useMultiFileAuthState(userAuthDir);
      const { version } = await fetchLatestBaileysVersion();

      session.sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['WhatsApp AI SaaS', 'Chrome', '2.0.0']
      });

      session.sock.ev.on('creds.update', saveCreds);

      session.sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr);
            this.updateState(userId, 'qr', { qr: qrDataUrl });
            console.log(`User ${userId}: New WhatsApp QR code generated.`);
          } catch (err) {
            console.error(`User ${userId}: QR Error`, err);
          }
        }

        if (connection === 'close') {
          const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
          const reason = lastDisconnect?.error?.output?.payload?.message || 'Disconnected';
          console.log(`User ${userId} connection closed: ${reason}. Reconnecting: ${shouldReconnect}`);
          this.updateState(userId, 'disconnected', { reason });

          if (shouldReconnect) {
            setTimeout(() => this.startUserWhatsApp(userId), 3000);
          } else {
            console.log(`User ${userId} logged out. Resetting session.`);
            if (fs.existsSync(userAuthDir)) {
              fs.rmSync(userAuthDir, { recursive: true, force: true });
            }
            setTimeout(() => this.startUserWhatsApp(userId), 3000);
          }
        } else if (connection === 'open') {
          session.userJid = session.sock.user?.id || 'WhatsApp User';
          session.userName = session.sock.user?.name || `User #${userId}`;
          console.log(`User ${userId} WhatsApp connected as: ${session.userName} (${session.userJid})`);
          this.updateState(userId, 'connected');
          this.addLog(userId, {
            type: 'system',
            text: `WhatsApp connected successfully as ${session.userName}`
          });
        }
      });

      session.sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
          await this.handleIncomingMessage(userId, msg);
        }
      });

    } catch (err) {
      console.error(`User ${userId} Baileys error:`, err);
      this.updateState(userId, 'disconnected', { error: err.message });
      setTimeout(() => this.startUserWhatsApp(userId), 5000);
    }
  }

  async handleIncomingMessage(userId, msg) {
    if (!msg.message || msg.key.fromMe) return;

    const fromJid = msg.key.remoteJid || '';

    // Ignore newsletters and broadcasts
    if (fromJid.endsWith('@newsletter') || fromJid.endsWith('@broadcast') || fromJid === 'status@broadcast') return;

    const config = await this.getUserConfig(userId);

    const isGroup = fromJid.endsWith('@g.us');
    if (isGroup && !config.replyGroups) return;

    const messageContent = 
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      msg.message.imageMessage?.caption ||
      msg.message.videoMessage?.caption ||
      '';

    if (!messageContent.trim()) return;

    const pushName = msg.pushName || fromJid.split('@')[0] || 'Contact';
    const cleanText = messageContent.trim();
    const lowerText = cleanText.toLowerCase();

    let senderDisplayName = '';
    if (msg.pushName && typeof msg.pushName === 'string' && msg.pushName.trim() && !/^\d+$/.test(msg.pushName.trim())) {
      senderDisplayName = msg.pushName.trim();
    }

    console.log(`[User ${userId} Message] From ${pushName} (${fromJid}): "${cleanText}"`);
    this.addLog(userId, {
      type: 'incoming',
      sender: pushName,
      jid: fromJid,
      text: cleanText
    });

    let autoReplyText = null;
    let replySource = '';

    // Rule 1: Greeting Keywords
    const isGreeting = config.greetingKeywords && config.greetingKeywords.some(keyword => {
      const kw = keyword.toLowerCase().trim();
      return lowerText === kw || lowerText.startsWith(kw + ' ') || lowerText.startsWith(kw + '!') || lowerText.startsWith(kw + ',');
    });

    if (config.greetingMode && isGreeting) {
      let template = (config.greetingResponse && config.greetingResponse.trim()) || "Hello {name}";
      if (senderDisplayName) {
        autoReplyText = template.includes('{name}')
          ? template.replace(/\{name\}/g, senderDisplayName)
          : `Hello ${senderDisplayName}`;
      } else {
        autoReplyText = template.replace(/\{name\}/g, '').replace(/\s+/g, ' ').trim();
        if (!autoReplyText) autoReplyText = "Hello";
      }
      replySource = 'Greeting Response';
    } 
    // Rule 2: Gemini AI Auto-Reply
    else if (config.aiMode) {
      if (!config.geminiApiKey || !config.geminiApiKey.trim()) {
        this.addLog(userId, {
          type: 'system',
          text: '⚠️ AI reply skipped: No Gemini API Key configured for this account.'
        });
      } else {
        try {
          const aiReply = await aiService.generateReply(cleanText, senderDisplayName || pushName, config);
          if (aiReply) {
            autoReplyText = aiReply;
            replySource = 'Gemini AI Assistant';
          } else {
            this.addLog(userId, {
              type: 'system',
              text: '⚠️ Gemini AI failed to generate a reply. Check your API key or server console logs.'
            });
          }
        } catch (aiErr) {
          console.error(`User ${userId} AI error:`, aiErr.message);
          this.addLog(userId, {
            type: 'system',
            text: `⚠️ Gemini AI error: ${aiErr.message}`
          });
        }
      }
    }

    // Rule 3: Away Mode fallback
    if (!autoReplyText && config.awayMode) {
      let awayTemplate = config.awayMessage || "Jaipal is currently not available right now. Please leave a message!";
      if (senderDisplayName && awayTemplate.includes('{name}')) {
        autoReplyText = awayTemplate.replace(/\{name\}/g, senderDisplayName);
      } else {
        autoReplyText = awayTemplate.replace(/\{name\}/g, '').replace(/\s+/g, ' ').replace(/Hello !/g, 'Hello!').trim();
      }
      replySource = 'Away Mode Notice';
    }

    // Send Auto-Reply back
    if (autoReplyText) {
      try {
        await new Promise(r => setTimeout(r, 1000));
        const session = this.getUserSession(userId);
        if (session.sock) {
          await session.sock.sendMessage(fromJid, { text: autoReplyText }, { quoted: msg });
          console.log(`[User ${userId} Auto-Reply (${replySource})] To ${pushName}: "${autoReplyText}"`);

          this.addLog(userId, {
            type: 'outgoing',
            recipient: pushName,
            jid: fromJid,
            text: autoReplyText,
            source: replySource
          });
        }
      } catch (sendErr) {
        console.error(`User ${userId} send error:`, sendErr.message);
      }
    }
  }

  async logoutUser(userId) {
    const session = this.getUserSession(userId);
    try {
      if (session.sock) {
        await session.sock.logout();
      }
    } catch (err) {
      console.error(`User ${userId} logout error:`, err.message);
    }
    const userAuthDir = path.join(BASE_AUTH_DIR, `user_${userId}`);
    if (fs.existsSync(userAuthDir)) {
      fs.rmSync(userAuthDir, { recursive: true, force: true });
    }
    this.updateState(userId, 'disconnected');
    setTimeout(() => this.startUserWhatsApp(userId), 2000);
  }

  async restartUserWhatsApp(userId) {
    const session = this.getUserSession(userId);
    try {
      if (session.sock) {
        session.sock.ev.removeAllListeners();
        session.sock.end(new Error('Manual QR Refresh'));
      }
    } catch (e) {}
    session.sock = null;
    const userAuthDir = path.join(BASE_AUTH_DIR, `user_${userId}`);
    if (fs.existsSync(userAuthDir)) {
      fs.rmSync(userAuthDir, { recursive: true, force: true });
    }
    this.updateState(userId, 'disconnected');
    setTimeout(() => this.startUserWhatsApp(userId), 1000);
  }
}

module.exports = new MultiUserWhatsAppManager();
