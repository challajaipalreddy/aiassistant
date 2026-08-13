require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');
const jwt = require('jsonwebtoken');

const authController = require('./controllers/authController');
const { authenticateToken, JWT_SECRET } = require('./middleware/auth');
const whatsappManager = require('./services/whatsappService');
const { dbAsync } = require('./db/database');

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

// Pass Socket.IO to WhatsApp Manager
whatsappManager.setSocketIO(io);

// Public Auth Endpoints
app.post('/api/auth/register', (req, res) => authController.register(req, res));
app.post('/api/auth/login', (req, res) => authController.login(req, res));
app.get('/api/auth/profile', authenticateToken, (req, res) => authController.getProfile(req, res));

// Protected User Endpoints
app.get('/api/user/status', authenticateToken, (req, res) => {
  const session = whatsappManager.getUserSession(req.user.id);
  res.json({
    state: session.connectionState,
    qr: session.qrCodeData,
    userJid: session.userJid,
    userName: session.userName
  });
});

app.get('/api/user/config', authenticateToken, async (req, res) => {
  const config = await whatsappManager.getUserConfig(req.user.id);
  res.json(config);
});

app.post('/api/user/config', authenticateToken, async (req, res) => {
  const success = await whatsappManager.saveUserConfig(req.user.id, req.body);
  if (success) {
    const updated = await whatsappManager.getUserConfig(req.user.id);
    res.json({ success: true, config: updated });
  } else {
    res.status(500).json({ success: false, message: 'Failed to update user configuration.' });
  }
});

app.get('/api/user/logs', authenticateToken, (req, res) => {
  const session = whatsappManager.getUserSession(req.user.id);
  res.json(session.logs);
});

app.post('/api/user/start', authenticateToken, (req, res) => {
  whatsappManager.startUserWhatsApp(req.user.id);
  res.json({ success: true, message: 'WhatsApp engine started for user.' });
});

app.post('/api/user/logout', authenticateToken, async (req, res) => {
  await whatsappManager.logoutUser(req.user.id);
  res.json({ success: true, message: 'WhatsApp session logged out. Scanning QR code will be required.' });
});

app.post('/api/user/restart', authenticateToken, async (req, res) => {
  await whatsappManager.restartUserWhatsApp(req.user.id);
  res.json({ success: true, message: 'Restarted session and generated fresh QR code.' });
});

// Socket.IO Room Setup per Logged In User
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('Authentication token required'));
  }
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return next(new Error('Invalid token'));
    socket.userId = decoded.id;
    socket.userName = decoded.name;
    next();
  });
});

io.on('connection', async (socket) => {
  const userId = socket.userId;
  const roomName = `user_${userId}`;
  socket.join(roomName);

  console.log(`Socket client connected: User #${userId} (${socket.userName})`);

  // Ensure WhatsApp socket engine is started for user
  const session = whatsappManager.getUserSession(userId);
  if (session.connectionState === 'disconnected' && !session.sock) {
    whatsappManager.startUserWhatsApp(userId);
  }

  // Send current state to user's client
  socket.emit('status_change', {
    state: session.connectionState,
    qr: session.qrCodeData,
    userJid: session.userJid,
    userName: session.userName
  });

  const config = await whatsappManager.getUserConfig(userId);
  socket.emit('config_updated', config);

  session.logs.forEach(log => {
    socket.emit('new_log', log);
  });

  socket.on('disconnect', () => {
    console.log(`Socket client disconnected: User #${userId}`);
  });
});

// Start SaaS Server
server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`🚀 Multi-Tenant WhatsApp AI SaaS Server is running!`);
  console.log(`🌐 Open Web Platform: http://localhost:${PORT}`);
  console.log(`====================================================`);
});
