# FaffChat API

## Authentication Endpoints

### POST /api/users
Create a new user account.
```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "password": "password123"
}
```

### POST /api/login
Authenticate user and get JWT token.
```json
{
  "email": "john@example.com",
  "password": "password123"
}
```

### GET /api/me
Get current user information (requires auth).

### GET /api/users
Get everyone's id and name (requires auth).

## Message Endpoints

### POST /api/messages
Send a message (requires auth).
```json
{
  "receiverId": 2,
  "message": "Hello! How are you?"
}
```

### GET /api/messages/chats
One entry per person you have talked to, with the latest message (requires auth).

### GET /api/conversation/:userId?limit=50
The newest messages with one person, oldest first, up to 100 (requires auth).

## Semantic Search Endpoints

### GET /api/semantic-search?q=query&limit=10
Search your own messages by meaning (requires auth). If the embedding service is down it matches words instead, and `similarity_score` is `null`. Returns items shaped like:
```json
{
  "id": 123,
  "sender_id": 1,
  "receiver_id": 2,
  "sender_name": "Alice",
  "receiver_name": "Bob",
  "message": "Here are the homework answers...",
  "created_at": "2024-01-01T12:34:56.000Z",
  "similarity_score": 0.82
}
```

## Monitoring Endpoints

### GET /health
Application health check.

### GET /metrics
Application metrics and performance data.
