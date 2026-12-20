const pool = require('../config/database');
const { generateEmbedding } = require('../services/embeddingService');

const toPgVector = (arr) => (Array.isArray(arr) ? `[${arr.join(',')}]` : null);

const SEARCH_COLUMNS = `
  m.id, m.sender_id, m.receiver_id, m.message, m.created_at,
  s.name AS sender_name, r.name AS receiver_name`;

class Message {
  static async create({ sender_id, receiver_id, message }) {
    // null when the embedding service is down; the backfill script fills it in later.
    const embedding = await generateEmbedding(message);
    const { rows } = await pool.query(
      `INSERT INTO messages (sender_id, receiver_id, message, embedding)
       VALUES ($1, $2, $3, $4)
       RETURNING id, sender_id, receiver_id, message, created_at`,
      [sender_id, receiver_id, message, toPgVector(embedding)]
    );
    return rows[0];
  }

  // The newest `limit` messages, oldest first for display.
  static async getConversation(userId1, userId2, limit = 50) {
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT m.id, m.sender_id, m.receiver_id, m.message, m.created_at, s.name AS sender_name
         FROM messages m
         JOIN users s ON m.sender_id = s.id
         WHERE LEAST(m.sender_id, m.receiver_id) = LEAST($1::int, $2::int)
           AND GREATEST(m.sender_id, m.receiver_id) = GREATEST($1::int, $2::int)
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT $3
       ) newest
       ORDER BY created_at, id`,
      [userId1, userId2, limit]
    );
    return rows;
  }

  // One row per person this user has talked to, with their latest message.
  static async getRecentChats(userId) {
    const { rows } = await pool.query(
      `SELECT latest.*, u.name AS other_user_name FROM (
         SELECT DISTINCT ON (other_user_id) *
         FROM (
           SELECT id, sender_id, receiver_id, message, created_at,
                  CASE WHEN sender_id = $1 THEN receiver_id ELSE sender_id END AS other_user_id
           FROM messages WHERE sender_id = $1 OR receiver_id = $1
         ) mine
         ORDER BY other_user_id, created_at DESC, id DESC
       ) latest
       JOIN users u ON u.id = latest.other_user_id
       ORDER BY latest.created_at DESC, latest.id DESC`,
      [userId]
    );
    return rows;
  }

  // Search by meaning, or by words when the embedding service can't be reached.
  static async semanticSearch(userId, searchQuery, limit = 10) {
    const embedding = await generateEmbedding(searchQuery);
    if (!embedding) return Message.keywordSearch(userId, searchQuery, limit);

    const { rows } = await pool.query(
      `SELECT ${SEARCH_COLUMNS}, 1 - (m.embedding <=> $1) AS similarity_score
       FROM messages m
       JOIN users s ON m.sender_id = s.id
       JOIN users r ON m.receiver_id = r.id
       WHERE (m.sender_id = $2 OR m.receiver_id = $2) AND m.embedding IS NOT NULL
       ORDER BY m.embedding <=> $1
       LIMIT $3`,
      [toPgVector(embedding), userId, limit]
    );
    return rows;
  }

  static async keywordSearch(userId, searchQuery, limit) {
    const { rows } = await pool.query(
      `SELECT ${SEARCH_COLUMNS}, NULL AS similarity_score
       FROM messages m
       JOIN users s ON m.sender_id = s.id
       JOIN users r ON m.receiver_id = r.id
       WHERE (m.sender_id = $2 OR m.receiver_id = $2)
         AND to_tsvector('english', m.message) @@ plainto_tsquery('english', $1)
       ORDER BY m.created_at DESC
       LIMIT $3`,
      [searchQuery, userId, limit]
    );
    return rows;
  }
}

module.exports = Message;
