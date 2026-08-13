const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const aiService = require('./aiService');

const CONFIG_PATH = path.join(__dirname, '../../config.json');
const AUTH_DIR = path.join(__dirname, '../../auth_info_baileys');

class WhatsAppService {
  constructor() {
    this.sock = null;
    this.io = null;
    this.connectionState = 'disconnected'; // 'disconnected', 'connecting', 'qr', 'connected'
    this.qrCodeData = null;
    this.config = this.loadConfig();
    this.userJid = null;
    this.userName = null;
    this.logs = [];
  }

  loadConfig() {
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
        return JSON.parse(raw);
      }
    } catch (err) {
      console.error('Error loading config.json:', err.message);
    }
    return {
      awayMode: true,
      awayMessage: "Hello! Jaipal is currently not available right now. I am Jaipal's AI assistant. Please leave your message and he will get back to you soon!",
      greetingMode: true,
      greetingKeywords: ["hi", "hello", "hey", "hii", "hiii", "good morning", "good evening", "good afternoon", "namaste", "hlo", "hlw"],
      greetingResponse: "Hello! 👋 Thanks for reaching out to Jaipal. How can I help you today?",
      aiMode: true,
      aiPersonaPrompt: "You are Jaipal's personal AI Assistant on WhatsApp. Reply politely and concisely on Jaipal's behalf.",
      geminiApiKey: "",
      replyGroups: false,
      replyUnknownOnly: false
    };
  }

  saveConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    try {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(this.config, null, 2), 'utf-8');
      console.log('Configuration updated successfully.');
      if (this.io) {
        this.io.emit('config_updated', this.config);
      }
      return true;
    } catch (err) {
      console.error('Error saving config.json:', err.message);
      return false;
    }
  }

  setSocketIO(io) {
    this.io = io;
  }

  addLog(logItem) {
    const entry = {
      id: Date.now() + Math.random().toString(36).substring(2, 5),
      timestamp: new Date().toLocaleTimeString(),
      ...logItem
    };
    this.logs.unshift(entry);
    if (this.logs.length > 100) this.logs.pop(); // keep last 100 logs
    if (this.io) {
      this.io.emit('new_log', entry);
    }
  }

  updateState(state, extra = {}) {
    this.connectionState = state;
    if (extra.qr) this.qrCodeData = extra.qr;
    if (state === 'connected') this.qrCodeData = null;
    if (this.io) {
      this.io.emit('status_change', {
        state: this.connectionState,
        qr: this.qrCodeData,
        userJid: this.userJid,
        userName: this.userName,
        ...extra
      });
    }
  }

  async startWhatsApp() {
    this.updateState('connecting');

    try {
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      const { version } = await fetchLatestBaileysVersion();

      this.sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['Jaipal AI Bot', 'Chrome', '1.0.0']
      });

      this.sock.ev.on('creds.update', saveCreds);

      this.sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr);
            this.updateState('qr', { qr: qrDataUrl });
            console.log('New WhatsApp QR code generated. Scan via Web Dashboard or Terminal.');
          } catch (err) {
            console.error('Error generating QR data URL:', err);
          }
        }

        if (connection === 'close') {
          const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
          const reason = lastDisconnect?.error?.output?.payload?.message || 'Disconnected';
          console.log(`WhatsApp connection closed due to: ${reason}. Reconnecting: ${shouldReconnect}`);
          this.updateState('disconnected', { reason });

          if (shouldReconnect) {
            setTimeout(() => this.startWhatsApp(), 3000);
          } else {
            console.log('Session logged out. Clean auth folder to rescan.');
            if (fs.existsSync(AUTH_DIR)) {
              fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            }
            setTimeout(() => this.startWhatsApp(), 3000);
          }
        } else if (connection === 'open') {
          this.userJid = this.sock.user?.id || 'Jaipal WhatsApp';
          this.userName = this.sock.user?.name || 'Jaipal';
          console.log(`WhatsApp connected successfully as: ${this.userName} (${this.userJid})`);
          this.updateState('connected');
          this.addLog({
            type: 'system',
            text: `WhatsApp connected successfully as ${this.userName}`
          });
        }
      });

      this.sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
          await this.handleIncomingMessage(msg);
        }
      });

    } catch (err) {
      console.error('Fatal error starting WhatsApp Baileys socket:', err);
      this.updateState('disconnected', { error: err.message });
      setTimeout(() => this.startWhatsApp(), 5000);
    }
  }

  async handleIncomingMessage(msg) {
    // Check if master bot switch is disabled
    if (this.config.masterEnabled === false) {
      return;
    }

    // Ignore self-sent messages
    if (!msg.message || msg.key.fromMe) return;

    const fromJid = msg.key.remoteJid || '';
    
    // Ignore newsletters and broadcasts
    if (fromJid.endsWith('@newsletter') || fromJid.endsWith('@broadcast') || fromJid === 'status@broadcast') return;

    const isGroup = fromJid.endsWith('@g.us');

    // Skip groups if disabled in config
    if (isGroup && !this.config.replyGroups) return;

    // Extract text content from message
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

    // Extract sender name if available
    let senderDisplayName = '';
    if (msg.pushName && typeof msg.pushName === 'string' && msg.pushName.trim() && !/^\d+$/.test(msg.pushName.trim())) {
      senderDisplayName = msg.pushName.trim();
    }

    console.log(`[Incoming Message] From ${pushName} (${fromJid}): "${cleanText}"`);
    this.addLog({
      type: 'incoming',
      sender: pushName,
      jid: fromJid,
      text: cleanText
    });

    let autoReplyText = null;
    let replySource = '';

    // Rule 1: Check Greeting Keywords (hi, hello, hey, etc.)
    const isGreeting = this.config.greetingKeywords && this.config.greetingKeywords.some(keyword => {
      const kw = keyword.toLowerCase().trim();
      return lowerText === kw || lowerText.startsWith(kw + ' ') || lowerText.startsWith(kw + '!') || lowerText.startsWith(kw + ',');
    });

    if (this.config.greetingMode && isGreeting) {
      let template = (this.config.greetingResponse && this.config.greetingResponse.trim()) || "Hello {name}";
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
    // Rule 2: Try Gemini AI Auto-Reply if enabled
    else if (this.config.aiMode) {
      try {
        const aiReply = await aiService.generateReply(cleanText, senderDisplayName || pushName, this.config);
        if (aiReply) {
          autoReplyText = aiReply;
          replySource = 'Gemini AI Assistant';
        }
      } catch (aiErr) {
        console.error('Error generating AI reply:', aiErr.message);
      }
    }

    // Rule 3: Away Mode fallback if no greeting/AI reply generated
    if (!autoReplyText && this.config.awayMode) {
      let awayTemplate = this.config.awayMessage || "Hello! Jaipal is currently not available right now. Please leave your message!";
      if (senderDisplayName && awayTemplate.includes('{name}')) {
        autoReplyText = awayTemplate.replace(/\{name\}/g, senderDisplayName);
      } else {
        autoReplyText = awayTemplate.replace(/\{name\}/g, '').replace(/\s+/g, ' ').replace(/Hello !/g, 'Hello!').trim();
      }
      replySource = 'Away Mode Notice';
    }

    // Send Auto-Reply back on WhatsApp
    if (autoReplyText) {
      try {
        // Small delay to feel realistic & natural
        await new Promise(r => setTimeout(r, 1000));

        await this.sock.sendMessage(fromJid, { text: autoReplyText }, { quoted: msg });
        console.log(`[Auto-Reply Sent (${replySource})] To ${pushName}: "${autoReplyText}"`);

        this.addLog({
          type: 'outgoing',
          recipient: pushName,
          jid: fromJid,
          text: autoReplyText,
          source: replySource
        });
      } catch (sendErr) {
        console.error('Failed to send auto-reply message on WhatsApp:', sendErr.message);
      }
    }
  }

  async logout() {
    try {
      if (this.sock) {
        await this.sock.logout();
      }
    } catch (err) {
      console.error('Error logging out WhatsApp:', err.message);
    }
    if (fs.existsSync(AUTH_DIR)) {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    }
    this.updateState('disconnected');
    setTimeout(() => this.startWhatsApp(), 2000);
  }
}

module.exports = new WhatsAppService();
