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
Get all users (requires auth).

## Message Endpoints

### POST /api/messages
Send a message (requires auth).
```json
{
  "receiverId": 2,
  "message": "Hello! How are you?"
}
```

### GET /api/messages?userId=1&limit=99
Get recent messages for a user (requires auth).

### GET /api/conversation/:userId?limit=50
Get conversation with specific user (requires auth).

## Semantic Search Endpoints

### GET /api/semantic-search?q=query&limit=10
Search messages semantically (requires auth). Returns items shaped like:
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
