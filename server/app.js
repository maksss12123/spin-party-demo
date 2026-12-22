import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { createDatabase } from "./db.js";
import {
  createSessionToken,
  hashToken,
  makePassword,
  newId,
  normalizePhoto,
  verifyPassword
} from "./security.js";

const SPIN_DURATION_MS = 3500;
const CHOICE_DURATION_MS = 5000;
const RESULT_DURATION_MS = 2000;
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const ROOM_CAPACITY = 12;
const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const STATIC_FILES = new Set(["/index.html", "/app.js", "/styles.css", "/online.css", "/multiplayer-config.js"]);

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function jsonResponse(res, status, value, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(value));
}

function publicUser(db, userId) {
  const user = db.prepare(`
    SELECT id, username, display_name AS displayName, about, main_photo_id AS mainPhotoId
    FROM users WHERE id = ?
  `).get(userId);
  if (!user) return null;
  return user;
}

function fullProfile(db, userId) {
  const user = publicUser(db, userId);
  if (!user) return null;
  const photos = db.prepare(`
    SELECT id, width, height, mime, created_at AS createdAt
    FROM photos WHERE user_id = ? ORDER BY created_at, id
  `).all(userId).map((photo) => ({ ...photo, isMain: photo.id === user.mainPhotoId }));
  return { ...user, photos };
}

function latestRound(db, roomCode) {
  return db.prepare("SELECT * FROM rounds WHERE room_code = ? ORDER BY created_at DESC LIMIT 1").get(roomCode) ?? null;
}

function chronologicalMessages(db, roomCode) {
  return db.prepare(`
    SELECT m.id, m.user_id AS userId, u.display_name AS displayName, u.main_photo_id AS mainPhotoId,
      m.text, m.created_at AS createdAt
    FROM room_messages m JOIN users u ON u.id = m.user_id
    WHERE m.room_code = ? ORDER BY m.id DESC LIMIT 50
  `).all(roomCode).reverse();
}

function createRoomState(db, roomCode, userId, connectionsByUser) {
  const room = db.prepare("SELECT code, rotation FROM rooms WHERE code = ?").get(roomCode);
  if (!room) return null;
  const members = db.prepare(`
    SELECT u.id, u.username, u.display_name AS displayName, u.about,
      u.main_photo_id AS mainPhotoId, m.seat_index AS seatIndex, m.joined_at AS joinedAt
    FROM room_members m JOIN users u ON u.id = m.user_id
    WHERE m.room_code = ? ORDER BY m.seat_index
  `).all(roomCode).map((member) => ({
    ...member,
    isOnline: (connectionsByUser.get(member.id)?.size ?? 0) > 0
  }));
  const round = latestRound(db, roomCode);
  let pair = null;
  let choices = null;
  let myChoice = null;
  if (round) {
    const first = publicUser(db, round.first_user_id);
    const second = publicUser(db, round.second_user_id);
    pair = [first, second];
    if (round.phase === "result") {
      choices = {
        [round.first_user_id]: round.first_choice,
        [round.second_user_id]: round.second_choice
      };
    }
    if (userId === round.first_user_id) myChoice = round.first_choice;
    if (userId === round.second_user_id) myChoice = round.second_choice;
  }
  return {
    code: room.code,
    capacity: ROOM_CAPACITY,
    roundNumber: db.prepare("SELECT COUNT(*) AS count FROM rounds WHERE room_code = ?").get(roomCode).count,
    rotation: room.rotation,
    members,
    messages: chronologicalMessages(db, roomCode),
    round: round ? {
      id: round.id,
      phase: round.phase,
      pair,
      pairIds: [round.first_user_id, round.second_user_id],
      spinStartedAt: round.spin_started_at,
      spinEndsAt: round.spin_ends_at,
      choiceDeadline: round.choice_deadline,
      resultEndsAt: round.result_ends_at,
      rotationFrom: round.rotation_from,
      rotationTo: round.rotation_to,
      choices,
      myChoice
    } : null,
    serverNow: Date.now()
  };
}

function createRoomCode(db) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const bytes = randomBytes(6);
    const code = Array.from(bytes, (byte) => ROOM_CODE_CHARS[byte % ROOM_CODE_CHARS.length]).join("");
    if (!db.prepare("SELECT 1 FROM rooms WHERE code = ?").get(code)) return code;
  }
  throw new HttpError(503, "ROOM_CODE_UNAVAILABLE", "Не удалось создать код комнаты. Попробуйте ещё раз.");
}

function parseJsonBody(req, maxBytes = 3_500_000) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on("end", () => {
      if (tooLarge) return reject(new HttpError(413, "BODY_TOO_LARGE", "Запрос слишком большой."));
      if (chunks.length === 0) return resolveBody({});
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "INVALID_JSON", "Не удалось прочитать данные запроса."));
      }
    });
    req.on("error", reject);
  });
}

function safeText(value, field, maxLength) {
  if (typeof value !== "string") throw new HttpError(400, "INVALID_INPUT", `Поле «${field}» должно быть текстом.`);
  const text = value.trim();
  if (!text || text.length > maxLength || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) {
    throw new HttpError(400, "INVALID_INPUT", `Поле «${field}» должно содержать от 1 до ${maxLength} символов.`);
  }
  return text;
}

export function createApp({
  databasePath = process.env.DATABASE_PATH ?? "./data/spin-party.sqlite",
  allowedOrigins = process.env.ALLOWED_ORIGINS ?? "",
  trustProxy = process.env.TRUST_PROXY === "1"
} = {}) {
  const db = createDatabase(databasePath);
  const allowedOriginSet = new Set(allowedOrigins.split(",").map((origin) => origin.trim()).filter(Boolean));
  const connectionsByUser = new Map();
  const roomConnections = new Map();
  const timers = new Map();
  const rateLimits = new Map();
  const server = createServer();
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  let shuttingDown = false;

  function requestOrigin(req) {
    const forwardedProto = trustProxy ? req.headers["x-forwarded-proto"]?.split(",")[0]?.trim() : null;
    return `${forwardedProto || (req.socket.encrypted ? "https" : "http")}://${req.headers.host}`;
  }

  function originAllowed(origin, req) {
    if (!origin) return true;
    return origin === requestOrigin(req) || allowedOriginSet.has(origin);
  }

  function corsHeaders(origin) {
    if (!origin) return {};
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin"
    };
  }

  function sendError(res, error, origin) {
    const known = error instanceof HttpError;
    const status = known ? error.status : 500;
    const code = known ? error.code : "INTERNAL_ERROR";
    const message = known ? error.message : "На сервере произошла ошибка. Попробуйте ещё раз.";
    if (!known) console.error("Request failed:", error);
    jsonResponse(res, status, { error: { code, message } }, corsHeaders(code === "ORIGIN_DENIED" ? null : origin));
  }

  function applyRateLimit(key, limit = 12, windowMs = 60_000) {
    const now = Date.now();
    const entry = rateLimits.get(key);
    if (!entry || entry.expiresAt <= now) {
      rateLimits.set(key, { count: 1, expiresAt: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > limit) throw new HttpError(429, "RATE_LIMITED", "Слишком много запросов. Подождите немного и попробуйте снова.");
  }

  function clientAddress(req) {
    if (trustProxy && req.headers["x-forwarded-for"]) {
      const addresses = req.headers["x-forwarded-for"].split(",");
      return addresses[addresses.length - 1].trim();
    }
    return req.socket.remoteAddress ?? "unknown";
  }

  function getUser(req) {
    const authorization = req.headers.authorization ?? "";
    const match = /^Bearer ([A-Za-z0-9_-]{30,})$/.exec(authorization);
    if (!match) throw new HttpError(401, "UNAUTHORIZED", "Войдите в аккаунт, чтобы продолжить.");
    const row = db.prepare(`
      SELECT s.user_id AS userId, s.expires_at AS expiresAt
      FROM sessions s WHERE s.token_hash = ?
    `).get(hashToken(match[1]));
    if (!row || row.expiresAt <= Date.now()) {
      if (row) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(match[1]));
      throw new HttpError(401, "SESSION_EXPIRED", "Сессия завершилась. Войдите снова.");
    }
    return publicUser(db, row.userId);
  }

  function requireRoomMember(roomCode, userId) {
    const member = db.prepare("SELECT 1 FROM room_members WHERE room_code = ? AND user_id = ?").get(roomCode, userId);
    if (!member) throw new HttpError(403, "NOT_IN_ROOM", "Сначала присоединитесь к этой комнате.");
  }

  function sendSocket(ws, value) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value));
  }

  function sendToUser(userId, value) {
    for (const ws of connectionsByUser.get(userId) ?? []) sendSocket(ws, value);
  }

  function broadcastRoom(roomCode) {
    for (const ws of roomConnections.get(roomCode) ?? []) {
      sendSocket(ws, { type: "room.state", state: createRoomState(db, roomCode, ws.userId, connectionsByUser) });
    }
  }

  function activeRoomMembers(roomCode) {
    return db.prepare(`
      SELECT m.user_id AS userId, m.seat_index AS seatIndex
      FROM room_members m WHERE m.room_code = ?
    `).all(roomCode).filter((member) => (connectionsByUser.get(member.userId)?.size ?? 0) > 0);
  }

  function clearRoundTimer(roundId) {
    const timer = timers.get(roundId);
    if (timer) clearTimeout(timer);
    timers.delete(roundId);
  }

  function scheduleRound(round, at) {
    clearRoundTimer(round.id);
    const delay = Math.max(0, Math.min(at - Date.now(), 2_147_000_000));
    const timer = setTimeout(() => {
      timers.delete(round.id);
      void advanceRound(round.id);
    }, delay);
    timer.unref?.();
    timers.set(round.id, timer);
  }

  function finishRound(round, timedOut = false) {
    const now = Date.now();
    const phase = timedOut ? "timed_out" : "result";
    db.prepare(`
      UPDATE rounds SET phase = ?, result_ends_at = ? WHERE id = ?
    `).run(phase, now + RESULT_DURATION_MS, round.id);
    const updated = db.prepare("SELECT * FROM rounds WHERE id = ?").get(round.id);
    broadcastRoom(round.room_code);
    scheduleRound(updated, updated.result_ends_at);
  }

  function pickPair(members, previousRound) {
    let available = [...members];
    if (available.length > 2 && previousRound) {
      const previousPair = new Set([previousRound.first_user_id, previousRound.second_user_id]);
      const alternatives = available.filter((member) => !previousPair.has(member.userId));
      if (alternatives.length >= 2) available = alternatives;
    }
    for (let i = available.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    return available.slice(0, 2);
  }

  function startRound(roomCode) {
    const members = activeRoomMembers(roomCode);
    if (members.length < 2) return null;
    const previous = latestRound(db, roomCode);
    const [first, second] = pickPair(members, previous);
    const room = db.prepare("SELECT rotation FROM rooms WHERE code = ?").get(roomCode);
    const rotationFrom = room?.rotation ?? 0;
    const rotationTo = rotationFrom + 360 * 4 + first.seatIndex * 30 + 360;
    const now = Date.now();
    const round = {
      id: newId(),
      roomCode,
      firstId: first.userId,
      secondId: second.userId,
      spinStartedAt: now,
      spinEndsAt: now + SPIN_DURATION_MS,
      rotationFrom,
      rotationTo
    };
    db.prepare(`
      INSERT INTO rounds (
        id, room_code, first_user_id, second_user_id, phase, spin_started_at, spin_ends_at,
        rotation_from, rotation_to, created_at
      ) VALUES (?, ?, ?, ?, 'spinning', ?, ?, ?, ?, ?)
    `).run(round.id, round.roomCode, round.firstId, round.secondId, round.spinStartedAt,
      round.spinEndsAt, round.rotationFrom, round.rotationTo, now);
    db.prepare("UPDATE rooms SET rotation = ? WHERE code = ?").run(rotationTo, roomCode);
    const created = db.prepare("SELECT * FROM rounds WHERE id = ?").get(round.id);
    broadcastRoom(roomCode);
    scheduleRound(created, created.spin_ends_at);
    return created;
  }

  async function advanceRound(roundId) {
    const round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(roundId);
    if (!round) return;
    const now = Date.now();
    if (round.phase === "spinning") {
      if (now < round.spin_ends_at) return scheduleRound(round, round.spin_ends_at);
      db.prepare(`
        UPDATE rounds SET phase = 'choosing', choice_deadline = ? WHERE id = ?
      `).run(now + CHOICE_DURATION_MS, round.id);
      const updated = db.prepare("SELECT * FROM rounds WHERE id = ?").get(round.id);
      broadcastRoom(round.room_code);
      scheduleRound(updated, updated.choice_deadline);
      return;
    }
    if (round.phase === "choosing") {
      if (now < round.choice_deadline) return scheduleRound(round, round.choice_deadline);
      finishRound(round, true);
      return;
    }
    if (round.phase === "result" || round.phase === "timed_out") {
      if (now < round.result_ends_at) return scheduleRound(round, round.result_ends_at);
      startRound(round.room_code);
    }
  }

  function ensureRoomProgress(roomCode) {
    const round = latestRound(db, roomCode);
    if (!round) {
      startRound(roomCode);
      return;
    }
    if (round.phase === "spinning") scheduleRound(round, round.spin_ends_at);
    else if (round.phase === "choosing") scheduleRound(round, round.choice_deadline);
    else if (round.result_ends_at > Date.now()) scheduleRound(round, round.result_ends_at);
    else startRound(roomCode);
  }

  async function createLoginSession(userId) {
    const token = createSessionToken();
    const now = Date.now();
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(hashToken(token), userId, now + SESSION_DURATION_MS, now);
    return { token, user: fullProfile(db, userId) };
  }

  async function handleApi(req, res, url) {
    const origin = req.headers.origin;
    if (!originAllowed(origin, req)) throw new HttpError(403, "ORIGIN_DENIED", "Запрос с этого сайта не разрешён.");
    const headers = corsHeaders(origin);
    if (req.method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/health") {
      jsonResponse(res, 200, { status: "ok", multiplayer: true }, headers);
      return;
    }
    const publicPhotoMatch = /^\/api\/photos\/([a-f0-9]{32})$/.exec(url.pathname);
    if (req.method === "GET" && publicPhotoMatch) {
      const photo = db.prepare("SELECT mime, body FROM photos WHERE id = ?").get(publicPhotoMatch[1]);
      if (!photo) throw new HttpError(404, "PHOTO_NOT_FOUND", "Фото не найдено.");
      res.writeHead(200, {
        "Content-Type": photo.mime,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        ...headers
      });
      res.end(photo.body);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/register") {
      applyRateLimit(`register:${clientAddress(req)}`, 8, 15 * 60_000);
      const body = await parseJsonBody(req);
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      const displayName = safeText(body.displayName, "имя", 32);
      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        throw new HttpError(400, "INVALID_USERNAME", "Логин: от 3 до 20 символов, латинские буквы, цифры и _.");
      }
      if (typeof body.password !== "string" || body.password.length < 10 || body.password.length > 128) {
        throw new HttpError(400, "INVALID_PASSWORD", "Пароль должен содержать от 10 до 128 символов.");
      }
      if (db.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE").get(username)) {
        throw new HttpError(409, "USERNAME_TAKEN", "Этот логин уже занят.");
      }
      const password = await makePassword(body.password);
      const userId = newId();
      try {
        db.prepare(`
          INSERT INTO users (id, username, display_name, password_salt, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(userId, username, displayName, password.salt, password.hash, Date.now());
      } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
          throw new HttpError(409, "USERNAME_TAKEN", "Этот логин уже занят.");
        }
        throw error;
      }
      jsonResponse(res, 201, await createLoginSession(userId), headers);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      applyRateLimit(`login:${clientAddress(req)}`, 12, 15 * 60_000);
      const body = await parseJsonBody(req);
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      if (typeof body.password !== "string" || body.password.length > 128) {
        throw new HttpError(401, "LOGIN_FAILED", "Логин или пароль неверны.");
      }
      if (username) applyRateLimit(`login-user:${username}`, 12, 15 * 60_000);
      const row = db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username);
      const valid = row
        ? await verifyPassword(body.password, row.password_salt, row.password_hash)
        : await verifyPassword(body.password, "00".repeat(16), "00".repeat(64));
      if (!valid) throw new HttpError(401, "LOGIN_FAILED", "Логин или пароль неверны.");
      db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
      jsonResponse(res, 200, await createLoginSession(row.id), headers);
      return;
    }

    const user = getUser(req);
    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const token = req.headers.authorization.slice("Bearer ".length);
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
      for (const ws of connectionsByUser.get(user.id) ?? []) ws.close(1008, "Signed out");
      jsonResponse(res, 200, { ok: true }, headers);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/me") {
      jsonResponse(res, 200, { user: fullProfile(db, user.id) }, headers);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/me/room") {
      const membership = db.prepare("SELECT room_code AS code FROM room_members WHERE user_id = ?").get(user.id);
      jsonResponse(res, 200, {
        room: membership
          ? { code: membership.code, state: createRoomState(db, membership.code, user.id, connectionsByUser) }
          : null
      }, headers);
      return;
    }

    if (req.method === "PATCH" && url.pathname === "/api/me") {
      const body = await parseJsonBody(req);
      const displayName = safeText(body.displayName, "имя", 32);
      const about = typeof body.about === "string" ? body.about.trim() : "";
      if (about.length > 200) throw new HttpError(400, "INVALID_INPUT", "Описание профиля — не более 200 символов.");
      db.prepare("UPDATE users SET display_name = ?, about = ? WHERE id = ?").run(displayName, about, user.id);
      const profile = fullProfile(db, user.id);
      const membership = db.prepare("SELECT room_code AS roomCode FROM room_members WHERE user_id = ?").get(user.id);
      if (membership) broadcastRoom(membership.roomCode);
      sendToFriends(user.id, { type: "profile.updated", user: publicUser(db, user.id) });
      jsonResponse(res, 200, { user: profile }, headers);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/me/photos") {
      const count = db.prepare("SELECT COUNT(*) AS count FROM photos WHERE user_id = ?").get(user.id).count;
      if (count >= 6) throw new HttpError(409, "PHOTO_LIMIT", "В профиле может быть не больше 6 фотографий.");
      const body = await parseJsonBody(req);
      let photo;
      try {
        photo = await normalizePhoto(body.dataUrl);
      } catch (error) {
        if (error instanceof Error) throw new HttpError(400, "INVALID_PHOTO", error.message);
        throw error;
      }
      const photoId = newId();
      const insertPhoto = db.transaction(() => {
        const currentCount = db.prepare("SELECT COUNT(*) AS count FROM photos WHERE user_id = ?").get(user.id).count;
        if (currentCount >= 6) throw new HttpError(409, "PHOTO_LIMIT", "В профиле может быть не больше 6 фотографий.");
        db.prepare(`
          INSERT INTO photos (id, user_id, mime, body, width, height, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(photoId, user.id, photo.mime, photo.body, photo.width, photo.height, Date.now());
        db.prepare("UPDATE users SET main_photo_id = COALESCE(main_photo_id, ?) WHERE id = ?").run(photoId, user.id);
      });
      insertPhoto();
      const membership = db.prepare("SELECT room_code AS roomCode FROM room_members WHERE user_id = ?").get(user.id);
      if (membership) broadcastRoom(membership.roomCode);
      sendToFriends(user.id, { type: "profile.updated", user: publicUser(db, user.id) });
      jsonResponse(res, 201, { user: fullProfile(db, user.id) }, headers);
      return;
    }

    const photoMainMatch = /^\/api\/me\/photos\/([a-f0-9]{32})\/main$/.exec(url.pathname);
    if (req.method === "PUT" && photoMainMatch) {
      const photoId = photoMainMatch[1];
      if (!db.prepare("SELECT 1 FROM photos WHERE id = ? AND user_id = ?").get(photoId, user.id)) {
        throw new HttpError(404, "PHOTO_NOT_FOUND", "Фото не найдено.");
      }
      db.prepare("UPDATE users SET main_photo_id = ? WHERE id = ?").run(photoId, user.id);
      const membership = db.prepare("SELECT room_code AS roomCode FROM room_members WHERE user_id = ?").get(user.id);
      if (membership) broadcastRoom(membership.roomCode);
      sendToFriends(user.id, { type: "profile.updated", user: publicUser(db, user.id) });
      jsonResponse(res, 200, { user: fullProfile(db, user.id) }, headers);
      return;
    }

    const photoDeleteMatch = /^\/api\/me\/photos\/([a-f0-9]{32})$/.exec(url.pathname);
    if (req.method === "DELETE" && photoDeleteMatch) {
      const photoId = photoDeleteMatch[1];
      if (!db.prepare("SELECT 1 FROM photos WHERE id = ? AND user_id = ?").get(photoId, user.id)) {
        throw new HttpError(404, "PHOTO_NOT_FOUND", "Фото не найдено.");
      }
      const transaction = db.transaction(() => {
        db.prepare("DELETE FROM photos WHERE id = ? AND user_id = ?").run(photoId, user.id);
        const nextMain = db.prepare("SELECT id FROM photos WHERE user_id = ? ORDER BY created_at, id LIMIT 1").get(user.id)?.id ?? null;
        db.prepare("UPDATE users SET main_photo_id = ? WHERE id = ?").run(nextMain, user.id);
      });
      transaction();
      const membership = db.prepare("SELECT room_code AS roomCode FROM room_members WHERE user_id = ?").get(user.id);
      if (membership) broadcastRoom(membership.roomCode);
      sendToFriends(user.id, { type: "profile.updated", user: publicUser(db, user.id) });
      jsonResponse(res, 200, { user: fullProfile(db, user.id) }, headers);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/rooms") {
      if (db.prepare("SELECT 1 FROM room_members WHERE user_id = ?").get(user.id)) {
        throw new HttpError(409, "ALREADY_IN_ROOM", "Выйдите из текущей комнаты, прежде чем создавать новую.");
      }
      const roomCode = createRoomCode(db);
      const transaction = db.transaction(() => {
        db.prepare("INSERT INTO rooms (code, created_by, created_at) VALUES (?, ?, ?)").run(roomCode, user.id, Date.now());
        db.prepare("INSERT INTO room_members (room_code, user_id, seat_index, joined_at) VALUES (?, ?, 0, ?)")
          .run(roomCode, user.id, Date.now());
      });
      transaction();
      broadcastRoom(roomCode);
      jsonResponse(res, 201, { code: roomCode, state: createRoomState(db, roomCode, user.id, connectionsByUser) }, headers);
      return;
    }

    const roomMatch = /^\/api\/rooms\/([A-Z0-9]{6})(?:\/(join|leave|messages|choice|state))?$/.exec(url.pathname);
    if (roomMatch) {
      const roomCode = roomMatch[1];
      const action = roomMatch[2] ?? "state";
      if (action === "join" && req.method === "POST") {
        applyRateLimit(`join:${clientAddress(req)}`, 30, 60_000);
        const room = db.prepare("SELECT 1 FROM rooms WHERE code = ?").get(roomCode);
        if (!room) throw new HttpError(404, "ROOM_NOT_FOUND", "Комната с таким кодом не найдена.");
        const existing = db.prepare("SELECT room_code AS roomCode FROM room_members WHERE user_id = ?").get(user.id);
        if (existing && existing.roomCode !== roomCode) throw new HttpError(409, "ALREADY_IN_ROOM", "Сначала выйдите из текущей комнаты.");
        if (!existing) {
          const used = new Set(db.prepare("SELECT seat_index AS seatIndex FROM room_members WHERE room_code = ?").all(roomCode).map((item) => item.seatIndex));
          const seatIndex = Array.from({ length: ROOM_CAPACITY }, (_, index) => index).find((index) => !used.has(index));
          if (seatIndex === undefined) throw new HttpError(409, "ROOM_FULL", "В комнате уже заняты все 12 мест.");
          db.prepare("INSERT INTO room_members (room_code, user_id, seat_index, joined_at) VALUES (?, ?, ?, ?)")
            .run(roomCode, user.id, seatIndex, Date.now());
        }
        broadcastRoom(roomCode);
        ensureRoomProgress(roomCode);
        jsonResponse(res, 200, { state: createRoomState(db, roomCode, user.id, connectionsByUser) }, headers);
        return;
      }
      if (action === "leave" && req.method === "POST") {
        requireRoomMember(roomCode, user.id);
        const round = latestRound(db, roomCode);
        db.prepare("DELETE FROM room_members WHERE room_code = ? AND user_id = ?").run(roomCode, user.id);
        for (const ws of connectionsByUser.get(user.id) ?? []) {
          if (ws.roomCode === roomCode) {
            roomConnections.get(roomCode)?.delete(ws);
            ws.roomCode = null;
            sendSocket(ws, { type: "room.left", code: roomCode });
          }
        }
        if (round && (round.phase === "spinning" || round.phase === "choosing")
          && (round.first_user_id === user.id || round.second_user_id === user.id)) {
          finishRound(round, true);
        } else {
          broadcastRoom(roomCode);
        }
        jsonResponse(res, 200, { ok: true }, headers);
        return;
      }
      requireRoomMember(roomCode, user.id);
      if (action === "state" && req.method === "GET") {
        jsonResponse(res, 200, { state: createRoomState(db, roomCode, user.id, connectionsByUser) }, headers);
        return;
      }
      if (action === "messages" && req.method === "POST") {
        applyRateLimit(`chat:${user.id}`, 30, 10_000);
        const body = await parseJsonBody(req);
        const text = safeText(body.text, "сообщение", 500);
        const message = db.prepare(`
          INSERT INTO room_messages (room_code, user_id, text, created_at) VALUES (?, ?, ?, ?)
        `).run(roomCode, user.id, text, Date.now());
        broadcastRoom(roomCode);
        jsonResponse(res, 201, { id: Number(message.lastInsertRowid) }, headers);
        return;
      }
      if (action === "choice" && req.method === "POST") {
        const body = await parseJsonBody(req);
        if (!["yes", "no"].includes(body.choice)) throw new HttpError(400, "INVALID_CHOICE", "Выберите один из доступных вариантов.");
        let round = latestRound(db, roomCode);
        if (!round || round.phase !== "choosing") throw new HttpError(409, "CHOICE_CLOSED", "Окно ответа уже закрыто.");
        if (round.first_user_id !== user.id && round.second_user_id !== user.id) {
          throw new HttpError(403, "NOT_IN_PAIR", "Ответить может только участник выбранной пары.");
        }
        if (Date.now() >= round.choice_deadline) {
          finishRound(round, true);
          throw new HttpError(409, "CHOICE_EXPIRED", "Время для ответа закончилось.");
        }
        const isFirst = round.first_user_id === user.id;
        const existingChoice = isFirst ? round.first_choice : round.second_choice;
        if (existingChoice) throw new HttpError(409, "CHOICE_ALREADY_SENT", "Ваш ответ уже принят.");
        db.prepare(`UPDATE rounds SET ${isFirst ? "first_choice" : "second_choice"} = ? WHERE id = ?`)
          .run(body.choice, round.id);
        round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(round.id);
        if (round.first_choice && round.second_choice) finishRound(round, false);
        else broadcastRoom(roomCode);
        jsonResponse(res, 200, { accepted: true }, headers);
        return;
      }
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Этот метод не поддерживается для указанного адреса.");
    }

    if (req.method === "GET" && url.pathname === "/api/friends") {
      const friends = db.prepare(`
        SELECT u.id, u.username, u.display_name AS displayName, u.about, u.main_photo_id AS mainPhotoId
        FROM friends f JOIN users u ON u.id = f.friend_id
        WHERE f.user_id = ? ORDER BY u.display_name COLLATE NOCASE
      `).all(user.id);
      jsonResponse(res, 200, { friends }, headers);
      return;
    }

    const friendMatch = /^\/api\/friends\/([a-f0-9]{32})$/.exec(url.pathname);
    if (friendMatch && ["POST", "DELETE"].includes(req.method)) {
      const friendId = friendMatch[1];
      if (friendId === user.id || !db.prepare("SELECT 1 FROM users WHERE id = ?").get(friendId)) {
        throw new HttpError(404, "USER_NOT_FOUND", "Игрок не найден.");
      }
      if (req.method === "POST") {
        db.prepare("INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)")
          .run(user.id, friendId, Date.now());
      } else {
        db.prepare("DELETE FROM friends WHERE user_id = ? AND friend_id = ?").run(user.id, friendId);
      }
      const friends = db.prepare("SELECT friend_id AS id FROM friends WHERE user_id = ?").all(user.id);
      sendToUser(user.id, { type: "friends.updated", friends });
      jsonResponse(res, 200, { friends: friends.map((item) => item.id) }, headers);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/dms") {
      const recipients = db.prepare(`
        SELECT DISTINCT d.recipient_id AS id, u.username, u.display_name AS displayName,
          u.about, u.main_photo_id AS mainPhotoId,
          (SELECT text FROM dm_messages x WHERE
            (x.sender_id = d.sender_id AND x.recipient_id = d.recipient_id)
            OR (x.sender_id = d.recipient_id AND x.recipient_id = d.sender_id)
            ORDER BY x.id DESC LIMIT 1) AS lastMessage,
          (SELECT created_at FROM dm_messages x WHERE
            (x.sender_id = d.sender_id AND x.recipient_id = d.recipient_id)
            OR (x.sender_id = d.recipient_id AND x.recipient_id = d.sender_id)
            ORDER BY x.id DESC LIMIT 1) AS lastMessageAt
        FROM dm_messages d JOIN users u ON u.id = d.recipient_id
        WHERE d.sender_id = ? ORDER BY lastMessageAt DESC
      `).all(user.id);
      jsonResponse(res, 200, { conversations: recipients }, headers);
      return;
    }

    const dmMatch = /^\/api\/dms\/([a-f0-9]{32})(?:\/messages)?$/.exec(url.pathname);
    if (dmMatch) {
      const otherId = dmMatch[1];
      if (otherId === user.id || !publicUser(db, otherId)) throw new HttpError(404, "USER_NOT_FOUND", "Игрок не найден.");
      if (req.method === "GET" && !url.pathname.endsWith("/messages")) {
        const started = db.prepare("SELECT 1 FROM dm_messages WHERE sender_id = ? AND recipient_id = ? LIMIT 1")
          .get(user.id, otherId);
        if (!started) throw new HttpError(403, "CONVERSATION_NOT_STARTED", "Сначала отправьте этому игроку сообщение из профиля.");
        const messages = db.prepare(`
          SELECT id, sender_id AS senderId, recipient_id AS recipientId, text, created_at AS createdAt
          FROM dm_messages
          WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
          ORDER BY id
        `).all(user.id, otherId, otherId, user.id);
        jsonResponse(res, 200, { messages }, headers);
        return;
      }
      if (req.method === "POST" && url.pathname.endsWith("/messages")) {
        applyRateLimit(`dm:${user.id}`, 30, 10_000);
        const body = await parseJsonBody(req);
        const text = safeText(body.text, "сообщение", 500);
        const result = db.prepare(`
          INSERT INTO dm_messages (sender_id, recipient_id, text, created_at) VALUES (?, ?, ?, ?)
        `).run(user.id, otherId, text, Date.now());
        const message = {
          id: Number(result.lastInsertRowid),
          senderId: user.id,
          recipientId: otherId,
          text,
          createdAt: Date.now()
        };
        sendToUser(user.id, { type: "dm.message", message });
        sendToUser(otherId, { type: "dm.received", from: publicUser(db, user.id), message });
        jsonResponse(res, 201, { message }, headers);
        return;
      }
    }

    const profileMatch = /^\/api\/users\/([a-f0-9]{32})$/.exec(url.pathname);
    if (req.method === "GET" && profileMatch) {
      const profile = fullProfile(db, profileMatch[1]);
      if (!profile) throw new HttpError(404, "USER_NOT_FOUND", "Игрок не найден.");
      const isFriend = Boolean(db.prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?").get(user.id, profile.id));
      jsonResponse(res, 200, { user: profile, isFriend }, headers);
      return;
    }

    throw new HttpError(404, "NOT_FOUND", "Адрес не найден.");
  }

  function sendToFriends(userId, message) {
    const ids = db.prepare("SELECT friend_id AS id FROM friends WHERE user_id = ? UNION SELECT user_id AS id FROM friends WHERE friend_id = ?")
      .all(userId, userId);
    for (const item of ids) sendToUser(item.id, message);
  }

  async function serveStatic(req, res, pathname) {
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    if (!STATIC_FILES.has(requestedPath)) return false;
    const filePath = resolve(process.cwd(), `.${requestedPath}`);
    try {
      const body = await readFile(filePath);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8"
      };
      res.writeHead(200, {
        "Content-Type": types[extname(filePath)] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin"
      });
      res.end(body);
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  }

  server.on("request", async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const origin = req.headers.origin;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
      } else if (req.method === "GET" && await serveStatic(req, res, url.pathname)) {
        return;
      } else if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        throw new HttpError(404, "NOT_FOUND", "Адрес не найден.");
      } else {
        throw new HttpError(404, "NOT_FOUND", "Страница не найдена.");
      }
    } catch (error) {
      if (!res.headersSent) sendError(res, error, origin);
      else res.destroy();
    }
  });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/realtime" || !originAllowed(req.headers.origin, req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws) => {
    ws.userId = null;
    ws.roomCode = null;
    const authTimer = setTimeout(() => ws.close(1008, "Authenticate first"), 5000);
    authTimer.unref?.();

    ws.on("message", async (raw) => {
      let payload;
      try {
        payload = JSON.parse(raw.toString("utf8"));
      } catch {
        return sendSocket(ws, { type: "error", error: { code: "INVALID_JSON", message: "Некорректное сообщение." } });
      }
      if (!ws.userId) {
        if (payload.type !== "auth" || typeof payload.token !== "string") return ws.close(1008, "Authenticate first");
        const session = db.prepare("SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE token_hash = ?")
          .get(hashToken(payload.token));
        if (!session || session.expiresAt <= Date.now()) return ws.close(1008, "Invalid session");
        ws.userId = session.userId;
        clearTimeout(authTimer);
        if (!connectionsByUser.has(ws.userId)) connectionsByUser.set(ws.userId, new Set());
        connectionsByUser.get(ws.userId).add(ws);
        sendSocket(ws, { type: "auth.ok" });
        return;
      }
      if (payload.type === "room.subscribe") {
        if (typeof payload.code !== "string" || !/^[A-Z0-9]{6}$/.test(payload.code)) {
          return sendSocket(ws, { type: "error", error: { code: "INVALID_ROOM", message: "Код комнаты неверен." } });
        }
        const membership = db.prepare("SELECT 1 FROM room_members WHERE room_code = ? AND user_id = ?")
          .get(payload.code, ws.userId);
        if (!membership) return sendSocket(ws, { type: "error", error: { code: "NOT_IN_ROOM", message: "Вы не состоите в этой комнате." } });
        if (ws.roomCode) roomConnections.get(ws.roomCode)?.delete(ws);
        ws.roomCode = payload.code;
        if (!roomConnections.has(ws.roomCode)) roomConnections.set(ws.roomCode, new Set());
        roomConnections.get(ws.roomCode).add(ws);
        sendSocket(ws, { type: "room.state", state: createRoomState(db, ws.roomCode, ws.userId, connectionsByUser) });
        broadcastRoom(ws.roomCode);
        ensureRoomProgress(ws.roomCode);
        return;
      }
      if (payload.type === "room.unsubscribe") {
        const oldCode = ws.roomCode;
        if (oldCode) {
          roomConnections.get(oldCode)?.delete(ws);
          ws.roomCode = null;
          broadcastRoom(oldCode);
        }
        return;
      }
      if (payload.type === "ping") sendSocket(ws, { type: "pong", at: Date.now() });
    });

    ws.on("close", () => {
      clearTimeout(authTimer);
      if (ws.userId) {
        const userSockets = connectionsByUser.get(ws.userId);
        userSockets?.delete(ws);
        if (userSockets?.size === 0) connectionsByUser.delete(ws.userId);
      }
      if (ws.roomCode) {
        const roomCode = ws.roomCode;
        roomConnections.get(roomCode)?.delete(ws);
        if (!shuttingDown) {
          broadcastRoom(roomCode);
          ensureRoomProgress(roomCode);
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimits) {
      if (entry.expiresAt <= now) rateLimits.delete(key);
    }
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);
  heartbeat.unref?.();

  for (const { roomCode } of db.prepare("SELECT DISTINCT room_code AS roomCode FROM room_members").all()) {
    ensureRoomProgress(roomCode);
  }

  return {
    server,
    db,
    close() {
      shuttingDown = true;
      clearInterval(heartbeat);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      db.close();
    }
  };
}
