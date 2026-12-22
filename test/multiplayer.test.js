import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import WebSocket from "ws";
import { normalizeDegrees, seatAngle } from "../round-geometry.js";
import { createApp } from "../server/app.js";
import { createSessionToken, hashToken, makePassword, newId } from "../server/security.js";

let app;
let baseUrl;
let tempDirectory;
let peers = [];

async function request(path, { token, method = "GET", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = response.headers.get("content-type")?.includes("application/json")
    ? await response.json()
    : null;
  return { response, payload };
}

async function createPeer(token, code) {
  const ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/realtime`);
  const queued = [];
  const waiters = [];
  ws.on("message", (raw) => {
    const data = JSON.parse(raw.toString());
    const index = waiters.findIndex((waiter) => waiter.predicate(data));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(data);
    } else {
      queued.push(data);
    }
  });
  const peer = {
    ws,
    clear() {
      queued.length = 0;
    },
    next(predicate, timeoutMs = 12_000) {
      const index = queued.findIndex(predicate);
      if (index >= 0) return Promise.resolve(queued.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = {
          predicate,
          resolve,
          timer: setTimeout(() => {
            const waiterIndex = waiters.indexOf(waiter);
            if (waiterIndex >= 0) waiters.splice(waiterIndex, 1);
            reject(new Error("Timed out waiting for WebSocket message."));
          }, timeoutMs)
        };
        waiters.push(waiter);
      });
    },
    async close() {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise((resolve) => {
        ws.once("close", resolve);
        ws.close();
        setTimeout(() => ws.terminate(), 500).unref();
      });
    }
  };
  peers.push(peer);
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "auth", token }));
  await peer.next((data) => data.type === "auth.ok");
  ws.send(JSON.stringify({ type: "room.subscribe", code }));
  await peer.next((data) => data.type === "room.state");
  return peer;
}

async function createAccount(username, displayName) {
  const { response, payload } = await request("/api/auth/register", {
    method: "POST",
    body: { username, displayName, password: "test-password-123" }
  });
  assert.equal(response.status, 201);
  return payload;
}

async function waitForRoomState(peer, predicate, timeout = 12_000) {
  const message = await peer.next((data) => data.type === "room.state" && predicate(data.state), timeout);
  return message.state;
}

before(async () => {
  tempDirectory = await mkdtemp(join(tmpdir(), "spin-party-test-"));
  app = createApp({ databasePath: join(tempDirectory, "test.sqlite") });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  await Promise.all(peers.map((peer) => peer.close()));
  await new Promise((resolve) => app.server.close(resolve));
  app.close();
  await rm(tempDirectory, { recursive: true, force: true });
});

test("two authenticated players synchronize chat, privacy, photos, friends, and server rounds", async () => {
  const first = await createAccount("player_one", "Игрок Один");
  const second = await createAccount("player_two", "Игрок Два");
  const firstToken = first.token;
  const secondToken = second.token;
  const image = await sharp({
    create: { width: 4, height: 2, channels: 3, background: "#ca789a" }
  }).png().toBuffer();
  const dataUrl = `data:image/png;base64,${image.toString("base64")}`;
  const invalidPhoto = await request("/api/me/photos", {
    token: firstToken, method: "POST", body: { dataUrl: "data:image/png;base64,AAAA" }
  });
  assert.equal(invalidPhoto.response.status, 400);
  assert.equal(invalidPhoto.payload.error.code, "INVALID_PHOTO");

  let uploaded;
  for (let index = 0; index < 6; index += 1) {
    const result = await request("/api/me/photos", { token: firstToken, method: "POST", body: { dataUrl } });
    assert.equal(result.response.status, 201);
    uploaded = result.payload.user;
  }
  assert.equal(uploaded.photos.length, 6);
  assert.equal(uploaded.photos[0].width, 4);
  assert.equal(uploaded.photos[0].height, 2);
  assert.equal(uploaded.photos[0].mime, "image/webp");
  const seventhPhoto = await request("/api/me/photos", {
    token: firstToken, method: "POST", body: { dataUrl }
  });
  assert.equal(seventhPhoto.response.status, 409);

  const primaryPhotoId = uploaded.photos[1].id;
  const makePrimary = await request(`/api/me/photos/${primaryPhotoId}/main`, {
    token: firstToken, method: "PUT"
  });
  assert.equal(makePrimary.payload.user.mainPhotoId, primaryPhotoId);
  const photoResponse = await fetch(`${baseUrl}/api/photos/${primaryPhotoId}`);
  assert.equal(photoResponse.status, 200);
  assert.match(photoResponse.headers.get("content-type"), /image\/webp/);

  const friendResponse = await request(`/api/friends/${second.user.id}`, {
    token: firstToken, method: "POST"
  });
  assert.equal(friendResponse.response.status, 200);
  assert.deepEqual((await request("/api/friends", { token: firstToken })).payload.friends.map((item) => item.id), [second.user.id]);
  assert.deepEqual((await request("/api/friends", { token: secondToken })).payload.friends, []);

  const firstDmListBefore = await request("/api/dms", { token: firstToken });
  assert.deepEqual(firstDmListBefore.payload.conversations, []);
  const firstDm = await request(`/api/dms/${second.user.id}/messages`, {
    token: firstToken, method: "POST", body: { text: "Привет, увидимся за столом?" }
  });
  assert.equal(firstDm.response.status, 201);
  assert.equal((await request("/api/dms", { token: firstToken })).payload.conversations[0].id, second.user.id);
  assert.deepEqual((await request("/api/dms", { token: secondToken })).payload.conversations, []);

  const createdRoom = await request("/api/rooms", { token: firstToken, method: "POST", body: {} });
  assert.equal(createdRoom.response.status, 201);
  const code = createdRoom.payload.code;
  const joined = await request(`/api/rooms/${code}/join`, { token: secondToken, method: "POST", body: {} });
  assert.equal(joined.response.status, 200);
  const capacityPassword = await makePassword("capacity-test-password");
  const now = Date.now();
  for (let index = 0; index < 11; index += 1) {
    const userId = newId();
    const username = `seat_player_${index}`;
    const token = createSessionToken();
    app.db.prepare(`
      INSERT INTO users (id, username, display_name, password_salt, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, username, `Место ${index + 3}`, capacityPassword.salt, capacityPassword.hash, now);
    app.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(hashToken(token), userId, now + 60_000, now);
    const seat = await request(`/api/rooms/${code}/join`, { token, method: "POST", body: {} });
    if (index < 10) assert.equal(seat.response.status, 200);
    else {
      assert.equal(seat.response.status, 409);
      assert.equal(seat.payload.error.code, "ROOM_FULL");
    }
  }
  const fullRoom = await request(`/api/rooms/${code}/state`, { token: firstToken });
  assert.equal(fullRoom.payload.state.members.length, 12);
  assert.equal(new Set(fullRoom.payload.state.members.map((member) => member.seatIndex)).size, 12);
  const firstSeatIndex = fullRoom.payload.state.members.find((member) => member.id === first.user.id).seatIndex;
  const secondSeatIndex = fullRoom.payload.state.members.find((member) => member.id === second.user.id).seatIndex;
  assert.equal(Math.abs(firstSeatIndex - secondSeatIndex), 6);

  const firstPeer = await createPeer(firstToken, code);
  const secondPeer = await createPeer(secondToken, code);
  await waitForRoomState(firstPeer, (state) => state.members.filter((member) => member.isOnline).length === 2);
  await waitForRoomState(secondPeer, (state) => state.members.filter((member) => member.isOnline).length === 2);

  const chat = await request(`/api/rooms/${code}/messages`, {
    token: firstToken, method: "POST", body: { text: "Сообщение для всех за столом." }
  });
  assert.equal(chat.response.status, 201);
  const syncedChatState = await waitForRoomState(secondPeer, (state) => state.messages.some((item) => item.text === "Сообщение для всех за столом."));
  assert.equal(syncedChatState.members.length, 12);
  assert.equal(syncedChatState.members.find((member) => member.id === first.user.id).mainPhotoId, primaryPhotoId);

  const choosingFirst = await waitForRoomState(firstPeer, (state) => state.round?.phase === "choosing");
  const choosingSecond = await waitForRoomState(secondPeer, (state) => state.round?.phase === "choosing");
  assert.deepEqual(new Set(choosingFirst.round.pairIds), new Set([first.user.id, second.user.id]));
  const memberById = new Map(choosingFirst.members.map((member) => [member.id, member]));
  assert.deepEqual(
    choosingFirst.round.targetSeatIndices,
    choosingFirst.round.pairIds.map((userId) => memberById.get(userId).seatIndex)
  );
  assert.equal(
    normalizeDegrees(choosingFirst.round.rotationTo),
    seatAngle(choosingFirst.round.targetSeatIndices[0])
  );
  assert.equal(
    Math.abs(choosingFirst.round.targetSeatIndices[0] - choosingFirst.round.targetSeatIndices[1]),
    6
  );
  assert.deepEqual(choosingSecond.round.targetSeatIndices, choosingFirst.round.targetSeatIndices);
  assert.deepEqual(choosingSecond.round.choices, null);
  firstPeer.clear();
  secondPeer.clear();

  const firstChoice = await request(`/api/rooms/${code}/choice`, {
    token: firstToken, method: "POST", body: { choice: "yes" }
  });
  assert.equal(firstChoice.response.status, 200);
  const privateFirstState = await waitForRoomState(firstPeer, (state) => state.round?.phase === "choosing" && state.round.myChoice === "yes");
  const privateSecondState = await waitForRoomState(secondPeer, (state) => state.round?.phase === "choosing" && state.round.myChoice === null);
  assert.equal(privateFirstState.round.choices, null);
  assert.equal(privateSecondState.round.choices, null);
  assert.equal(privateSecondState.round.myChoice, null);

  const secondChoice = await request(`/api/rooms/${code}/choice`, {
    token: secondToken, method: "POST", body: { choice: "no" }
  });
  assert.equal(secondChoice.response.status, 200);
  const firstResult = await waitForRoomState(firstPeer, (state) => state.round?.phase === "result");
  const secondResult = await waitForRoomState(secondPeer, (state) => state.round?.phase === "result");
  assert.deepEqual(firstResult.round.choices, {
    [first.user.id]: "yes",
    [second.user.id]: "no"
  });
  assert.deepEqual(secondResult.round.choices, firstResult.round.choices);

  const timedOutChoicePhase = await waitForRoomState(firstPeer, (state) =>
    state.round?.phase === "choosing" && state.round.id !== firstResult.round.id);
  const timedOutRoundId = timedOutChoicePhase.round.id;
  const timedOut = await waitForRoomState(firstPeer, (state) =>
    state.round?.id === timedOutRoundId && state.round.phase === "timed_out", 12_000);
  const timedOutForSecond = await waitForRoomState(secondPeer, (state) =>
    state.round?.id === timedOutRoundId && state.round.phase === "timed_out");
  assert.equal(timedOut.round.choices, null);
  assert.equal(timedOutForSecond.round.choices, null);
});
