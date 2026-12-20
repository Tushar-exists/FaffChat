// Runs the real server against a real Postgres with pgvector (PGlite, in memory).
// Only the embedding service is replaced, by a tiny one that knows a few topics.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { io: connect } = require('socket.io-client');

const TOPICS = [['party', 'partying', 'snacks', 'saturday'], ['homework', 'maths', 'exam'], ['football', 'match', 'goal']];
let embeddingsUp = true;
const fakeEmbedding = async (text) => {
  if (!embeddingsUp) return null;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const vector = new Array(384).fill(0.01);
  TOPICS.forEach((topic, i) => (vector[i] += words.filter((w) => topic.includes(w)).length));
  return vector;
};

const swap = (file, exports) => {
  const id = require.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

let db, server, io, base;
const sockets = [];

before(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  db = await PGlite.create({ extensions: { vector } });
  await db.exec(fs.readFileSync(path.join(__dirname, '..', 'init.sql'), 'utf8'));

  swap('../config/database', { query: (sql, params) => db.query(sql, params), end: async () => {} });
  swap('../services/embeddingService', { generateEmbedding: fakeEmbedding });
  ({ server, io } = require('../server'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  sockets.forEach((s) => s.disconnect());
  await io.close();
  await db.close();
});

async function call(method, url, { token, body } = {}) {
  const response = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const join = async (name) => {
  const { status, data } = await call('POST', '/api/users', {
    body: { name, email: `${name}@example.test`, password: 'secret-123' },
  });
  assert.equal(status, 201);
  return { ...data.user, token: data.token };
};
const say = (from, to, message) =>
  call('POST', '/api/messages', { token: from.token, body: { receiverId: to.id, message } });

const next = (socket, event) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within 3 s`)), 3000);
    socket.once(event, (data) => (clearTimeout(timer), resolve(data)));
  });
async function goOnline(user) {
  const socket = connect(base, { forceNew: true });
  sockets.push(socket);
  socket.on('connect', () => socket.emit('authenticate', user.token));
  socket.hello = await next(socket, 'authenticated');
  return socket;
}

test('accounts: sign up, log in, and the ways they fail', async () => {
  const asha = await join('asha');
  assert.equal((await call('GET', '/api/me', { token: asha.token })).data.user.name, 'asha');

  const login = (email, password) => call('POST', '/api/login', { body: { email, password } });
  assert.equal((await login('ASHA@example.test', 'secret-123')).status, 200);
  assert.equal((await login('asha@example.test', 'wrong')).status, 401);
  assert.equal((await login('nobody@example.test', 'secret-123')).status, 401);
  assert.equal((await login({ $ne: 1 }, 'x')).status, 400);

  const again = await call('POST', '/api/users', { body: { name: 'x', email: 'Asha@example.test', password: 'secret-123' } });
  assert.equal(again.status, 400);
  assert.equal((await call('GET', '/api/users')).status, 401);
  assert.equal((await call('GET', '/api/users', { token: 'forged' })).status, 401);

  const people = (await call('GET', '/api/users', { token: asha.token })).data;
  assert.ok(people.every((p) => !('email' in p) && !('password_hash' in p)), 'the list must not leak emails');
});

test('a conversation shows the newest messages, in order', async () => {
  const [a, b] = [await join('bina'), await join('chetan')];
  for (let i = 1; i <= 60; i += 1) await say(i % 2 ? a : b, i % 2 ? b : a, `message ${i}`);

  const { data } = await call('GET', `/api/conversation/${b.id}`, { token: a.token });
  assert.equal(data.length, 50);
  assert.equal(data[0].message, 'message 11');
  assert.equal(data.at(-1).message, 'message 60');
});

test('recent chats: one row per person, latest first', async () => {
  const [me, x, y] = [await join('dev'), await join('esha'), await join('farid')];
  await say(me, x, 'first');
  await say(y, me, 'second');
  await say(x, me, 'third');
  const { status, data } = await call('GET', '/api/messages/chats', { token: me.token });
  assert.equal(status, 200);
  assert.deepEqual(data.map((c) => [c.other_user_name, c.message]), [['esha', 'third'], ['farid', 'second']]);
});

test('search finds meaning, and only in your own messages', async () => {
  const [me, friend, stranger] = [await join('gita'), await join('hari'), await join('ila')];
  await say(friend, me, 'Saturday at mine, bring snacks');
  await say(friend, me, 'The maths exam is on Monday');
  await say(stranger, friend, 'Secret party for gita');

  const { data } = await call('GET', '/api/semantic-search?q=where+are+we+partying', { token: me.token });
  assert.equal(data[0].message, 'Saturday at mine, bring snacks');
  assert.ok(data[0].similarity_score > 0.9);
  assert.ok(!data.some((m) => m.message.includes('Secret')));
  assert.equal((await call('GET', '/api/semantic-search', { token: me.token })).status, 400);
});

test('when the embedding service is down, sending works and search matches words', async () => {
  const [me, friend] = [await join('jaya'), await join('kabir')];
  embeddingsUp = false;
  try {
    assert.equal((await say(friend, me, 'Bring snacks tomorrow')).status, 201);
    const { data } = await call('GET', '/api/semantic-search?q=snack', { token: me.token });
    assert.deepEqual(data.map((m) => [m.message, m.similarity_score]), [['Bring snacks tomorrow', null]]);
  } finally {
    embeddingsUp = true;
  }
});

test('bad messages are refused', async () => {
  const [me, friend] = [await join('lata'), await join('manu')];
  assert.equal((await say(me, friend, '   ')).status, 400);
  assert.equal((await say(me, friend, 'x'.repeat(4001))).status, 400);
  assert.equal((await say(me, { id: 999999 }, 'hello')).status, 404);
  assert.equal((await say(me, { id: 'abc' }, 'hello')).status, 400);
});

test('live: messages, typing and online status reach every open tab', async () => {
  const [a, b] = [await join('nila'), await join('omar')];
  const tabA = await goOnline(a);

  const online = next(tabA, 'user_online');
  const tab1 = await goOnline(b);
  assert.deepEqual(await online, { userId: b.id });
  assert.ok(tab1.hello.online.includes(a.id), 'a new arrival learns who is already here');

  const tab2 = await goOnline(b);
  const both = Promise.all([next(tab1, 'new_message'), next(tab2, 'new_message')]);
  await say(a, b, 'hi omar');
  assert.deepEqual((await both).map((m) => m.message), ['hi omar', 'hi omar']);

  const typing = next(tab1, 'user_typing');
  tabA.emit('typing', { userId: b.id });
  assert.deepEqual(await typing, { userId: a.id });

  let wentOffline = false;
  tabA.on('user_offline', () => (wentOffline = true));
  tab1.disconnect();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(wentOffline, false, 'one closed tab is not offline');
  const offline = next(tabA, 'user_offline');
  tab2.disconnect();
  assert.deepEqual(await offline, { userId: b.id });
});

test('a forged socket login is turned away', async () => {
  const socket = connect(base, { forceNew: true });
  sockets.push(socket);
  socket.on('connect', () => socket.emit('authenticate', 'forged'));
  assert.ok((await next(socket, 'auth_error')).message);
});

test('production refuses to start without a secret', () => {
  const { validateAndNormalizeEnv } = require('../utils/validateEnv');
  assert.throws(() => validateAndNormalizeEnv({ NODE_ENV: 'production' }), /JWT_SECRET/);
});
