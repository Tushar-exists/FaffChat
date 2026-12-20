require('dotenv').config();

const http = require('http');
const path = require('path');

const express = require('express');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');

const { validateAndNormalizeEnv } = require('./utils/validateEnv');
const { logger, logConnectionChange, logError, getMetrics } = require('./utils/logger');
const pool = require('./config/database');
const { initDatabase } = require('./utils/dbInit');
const authRoutes = require('./routes/auth');
const messageRoutes = require('./routes/messages');
const User = require('./models/User');

validateAndNormalizeEnv();

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;
// The app serves its own pages, so other sites are only allowed if you name one.
const FRONTEND_URL = process.env.FRONTEND_URL || false;

const io = socketIo(server, {
  cors: {
    origin: FRONTEND_URL,
    methods: ["GET", "POST"]
  }
});

// --- Middleware Setup ---
app.set('io', io);
// Render and similar hosts sit behind one proxy; without this every visitor shares one rate limit.
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static files like CSS, JS, or images from the 'public' folder
app.use(express.static(path.join(__dirname, 'public')));

// --- API Rate Limiting ---
const limiter = (max) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please try again in a few minutes.' },
  });
app.use('/api/', limiter(600));
app.use('/api/login', limiter(20)); // slows down password guessing
app.post('/api/users', limiter(20));

// --- API Routes ---
app.use('/api', authRoutes);
app.use('/api', messageRoutes);

// --- Health and Metrics Routes ---
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'OK', db: 'connected' });
  } catch (error) {
    res.status(503).json({ status: 'UNAVAILABLE', db: 'unreachable' });
  }
});

app.get('/metrics', (req, res) => {
  res.json(getMetrics());
});

// --- Socket.IO Connection Handling ---
// Each person has one room holding all their open tabs and devices.
const roomOf = (userId) => `user:${userId}`;
const isOnline = (userId) => io.sockets.adapter.rooms.has(roomOf(userId));

io.on('connection', (socket) => {
  socket.on('authenticate', async (token) => {
    if (socket.userId) return;
    try {
      const { userId } = jwt.verify(String(token), process.env.JWT_SECRET);
      const user = await User.findById(userId);
      if (!user || !socket.connected) return socket.emit('auth_error', { message: 'User not found.' });

      const firstTab = !isOnline(user.id);
      socket.userId = user.id;
      socket.join(roomOf(user.id));
      logConnectionChange('connect', user.id);

      const online = [...new Set([...io.sockets.sockets.values()].map((s) => s.userId).filter(Boolean))];
      socket.emit('authenticated', { userId: user.id, userName: user.name, online });
      if (firstTab) socket.broadcast.emit('user_online', { userId: user.id });
    } catch {
      socket.emit('auth_error', { message: 'Authentication failed. Please log in again.' });
    }
  });

  const forward = (from, to) =>
    socket.on(from, (data) => {
      if (socket.userId && data?.userId) io.to(roomOf(data.userId)).emit(to, { userId: socket.userId });
    });
  forward('typing', 'user_typing');
  forward('stop_typing', 'user_stop_typing');

  socket.on('disconnect', () => {
    if (!socket.userId) return;
    logConnectionChange('disconnect', socket.userId);
    if (!isOnline(socket.userId)) io.emit('user_offline', { userId: socket.userId });
  });
});

// --- Catch-all for API routes that don't exist ---
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

// --- Catch-all for Frontend serving ---
// This MUST be after all API routes and before the final error handler.
// It serves the index.html for any non-API request.
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Final Error Handler ---
app.use((err, req, res, next) => {
  logError(err, { url: req.originalUrl, method: req.method });
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// --- Server Startup Logic ---
const startServer = async () => {
  try {
    logger.info('Initializing database...');
    await initDatabase(pool);

    server.listen(PORT, () => {
      logger.info(`🚀 Chat server running on port ${PORT}`);
      logger.info(`📊 Health check: http://localhost:${PORT}/health`);
      logger.info(`📈 Metrics: http://localhost:${PORT}/metrics`);
    });
  } catch (error) {
    logError(error, { context: 'Server Startup' });
    process.exit(1);
  }
};

const gracefulShutdown = (signal) => {
  logger.info(`${signal} received, shutting down gracefully.`);
  server.close(() => {
    logger.info('HTTP server closed.');
    pool.end(() => {
      logger.info('Database pool closed.');
      process.exit(0);
    });
  });
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

if (require.main === module) startServer();

module.exports = { app, server, io };
