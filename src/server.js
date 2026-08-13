require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const whatsappService = require('./services/whatsappService');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Pass Socket.IO to WhatsApp Service
whatsappService.setSocketIO(io);

// REST API Endpoints
app.get('/api/status', (req, res) => {
  res.json({
    state: whatsappService.connectionState,
    qr: whatsappService.qrCodeData,
    userJid: whatsappService.userJid,
    userName: whatsappService.userName
  });
});

app.get('/api/config', (req, res) => {
  res.json(whatsappService.config);
});

app.post('/api/config', (req, res) => {
  const success = whatsappService.saveConfig(req.body);
  if (success) {
    res.json({ success: true, config: whatsappService.config });
  } else {
    res.status(500).json({ success: false, message: 'Failed to update configuration' });
  }
});

app.get('/api/logs', (req, res) => {
  res.json(whatsappService.logs);
});

app.post('/api/logout', async (req, res) => {
  await whatsappService.logout();
  res.json({ success: true, message: 'Logged out successfully. Scanning QR code will be required.' });
});

// Socket.IO Handlers
io.on('connection', (socket) => {
  console.log('Web Dashboard client connected:', socket.id);

  // Send initial state to newly connected web client
  socket.emit('status_change', {
    state: whatsappService.connectionState,
    qr: whatsappService.qrCodeData,
    userJid: whatsappService.userJid,
    userName: whatsappService.userName
  });

  socket.emit('config_updated', whatsappService.config);

  whatsappService.logs.forEach(log => {
    socket.emit('new_log', log);
  });

  socket.on('disconnect', () => {
    console.log('Web Dashboard client disconnected:', socket.id);
  });
});

// Start Express Server
server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`🚀 Jaipal WhatsApp AI Assistant Server is running!`);
  console.log(`🌐 Open Dashboard: http://localhost:${PORT}`);
  console.log(`====================================================`);

  // Start WhatsApp Baileys engine
  whatsappService.startWhatsApp();
});
