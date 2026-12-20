<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.svg">
    <img src="assets/readme/hero-light.svg" alt="FaffChat: real-time chat you can search by meaning" width="100%">
  </picture>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-16181d?style=flat-square" alt="Node.js">
  <img src="https://img.shields.io/badge/Socket.IO-16181d?style=flat-square" alt="Socket.IO">
  <img src="https://img.shields.io/badge/PostgreSQL-16181d?style=flat-square" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/pgvector-16181d?style=flat-square" alt="pgvector">
</p>

<p align="center">Ask “where are we partying?” and find “Saturday at mine, bring snacks”. No shared words needed.</p>

<p align="center"><a href="docs/API.md"><b>API</b></a></p>

## How search works

```mermaid
flowchart LR
  A[New message] --> B[MiniLM embedding<br>384 numbers]
  B --> C[(Postgres + pgvector)]
  D[Search query] --> E[MiniLM embedding]
  E --> C
  C --> F[Closest messages first]
```

| | |
|---|---|
| **Search** | Cosine similarity over an HNSW index |
| **Chat** | Live delivery, typing indicators, online status |
| **Accounts** | JWT sessions, bcrypt-hashed passwords, rate limits |
| **Operations** | `/health`, `/metrics`, structured logs, a backfill script for old messages |

<details>
<summary><b>Run it locally</b></summary>

<br>

Needs Node 22+ and Docker. Copy `.env.example` to `.env` first. The tables are created when the server starts. Without a Hugging Face token, search matches words instead of meaning.

```bash
git clone https://github.com/Tushar-exists/FaffChat.git
cd FaffChat
npm install

docker run -d --name faffchat-db -e POSTGRES_DB=chat_app -e POSTGRES_PASSWORD=password -p 5432:5432 pgvector/pgvector:pg16

npm run dev      # http://localhost:3000
npm test         # needs no database, keys or Docker
```

</details>

---

<p align="center"><sub>Built by <a href="https://github.com/Tushar-exists">Tushar Kumar Bhushan</a> · MIT licence</sub></p>
