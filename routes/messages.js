const express = require('express');
const Message = require('../models/Message');
const User = require('../models/User');
const authMiddleware = require('../middleware/auth');
const { logError, logMessageSent, logSearchQuery } = require('../utils/logger');

const router = express.Router();
const MAX_MESSAGE_LENGTH = 4000;

router.use(['/messages', '/conversation', '/semantic-search'], authMiddleware);

const toId = (value) => (/^\d{1,9}$/.test(String(value)) ? Number(value) : null);
const toLimit = (value, fallback) => Math.min(Math.max(parseInt(value, 10) || fallback, 1), 100);

const handle = (context, message, work) => async (req, res) => {
  try {
    await work(req, res);
  } catch (error) {
    logError(error, { context, userId: req.user.id });
    res.status(500).json({ error: message });
  }
};

router.post('/messages', handle('POST /messages', 'The message could not be sent.', async (req, res) => {
  const receiverId = toId(req.body.receiverId);
  const text = typeof req.body.message === 'string' ? req.body.message.trim() : '';

  if (!receiverId || !text) return res.status(400).json({ error: 'receiverId and message are required.' });
  if (text.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.` });
  }
  if (!(await User.findById(receiverId))) return res.status(404).json({ error: 'That person does not exist.' });

  const message = await Message.create({ sender_id: req.user.id, receiver_id: receiverId, message: text });
  logMessageSent(req.user.id, receiverId, text.length);
  req.app.get('io')?.to(`user:${receiverId}`).emit('new_message', message);
  res.status(201).json(message);
}));

router.get('/messages/chats', handle('GET /messages/chats', 'Failed to load recent chats.', async (req, res) => {
  res.json(await Message.getRecentChats(req.user.id));
}));

const conversation = handle('GET conversation', 'Failed to load the conversation.', async (req, res) => {
  const otherUserId = toId(req.params.otherUserId ?? req.query.otherUserId);
  if (!otherUserId) return res.status(400).json({ error: 'A valid otherUserId is required.' });
  res.json(await Message.getConversation(req.user.id, otherUserId, toLimit(req.query.limit, 50)));
});
router.get('/messages/conversation', conversation);
router.get('/conversation/:otherUserId', conversation);

const search = handle('GET search', 'Search failed.', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query) return res.status(400).json({ error: 'A search query `q` is required.' });

  const started = Date.now();
  const results = await Message.semanticSearch(req.user.id, query, toLimit(req.query.limit, 10));
  logSearchQuery(req.user.id, results.length, Date.now() - started);
  res.json(results);
});
router.get('/messages/search', search);
router.get('/semantic-search', search);

module.exports = router;
