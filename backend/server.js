require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const path = require('path');
const { Server } = require('socket.io');
const { initSocket } = require('./socket');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const messageRoutes = require('./routes/messages');
const groupRoutes = require('./routes/groups');
const statusRoutes = require('./routes/status');
const uploadRoutes = require('./routes/upload');
const callRoutes = require('./routes/calls');

const app = express();
const server = http.createServer(app);

const staticOrigins = [
  process.env.FRONTEND_URL,
  'https://hexachat1.netlify.app',
  'http://localhost:5500',
  'http://127.0.0.1:5500'
].filter(Boolean);

function corsOrigin(origin, callback) {
  if (!origin) return callback(null, true);
  if (staticOrigins.includes(origin)) return callback(null, true);
  if (/\.netlify\.app$/.test(origin)) return callback(null, true);
  if (/\.railway\.app$/.test(origin)) return callback(null, true);
  callback(null, true);
}

const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ['GET', 'POST', 'PUT', 'DELETE'], credentials: true }
});

app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: '30mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (req, res) => {
  res.json({
    app: 'HexaChat API',
    status: 'running',
    version: '1.0.0',
    endpoints: {
      health: '/api/health',
      auth: '/api/auth/signup | /api/auth/login | /api/auth/verify-otp',
      docs: 'Frontend: https://hexachat1.netlify.app'
    }
  });
});

app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'HexaChat', time: new Date().toISOString() }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/status', statusRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/calls', callRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found', path: req.path });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

initSocket(io);

const PORT = process.env.PORT || 3002;
server.listen(PORT, 'localhost', () => {
  console.log(`HexaChat server running on port ${PORT}`);
}).on('error', (err) => {
  console.error('Server error:', err.message);
  process.exit(1);
});

module.exports = { app, io };
