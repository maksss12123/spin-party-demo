import {
  ROOM_SEAT_COUNT,
  bearingFromCenter,
  mapLogicalRotationToVisual
} from "./round-geometry.js?v=5";

(() => {
  const SESSION_KEY = "spin-party-session-v1";
  const githubPages = location.hostname.endsWith(".github.io") || location.hostname === "github.io";
  const configuredApi = window.SPIN_PARTY_CONFIG?.apiBaseUrl?.trim().replace(/\/+$/, "") ?? "";
  const apiBase = configuredApi || (githubPages ? "" : location.origin);
  const $ = (selector) => document.querySelector(selector);

  const ui = {
    auth: $("#auth-view"),
    lobby: $("#lobby-view"),
    room: $("#room-view"),
    backendNote: $("#backend-note"),
    connectionDot: $("#connection-dot"),
    connectionLabel: $("#connection-label"),
    authError: $("#auth-error"),
    loginForm: $("#login-form"),
    registerForm: $("#register-form"),
    authHeading: $("#auth-heading"),
    loginTab: $("#login-tab"),
    registerTab: $("#register-tab"),
    logout: $("#logout-button"),
    myProfile: $("#my-profile-button"),
    profileBackdrop: $("#profile-backdrop"),
    profileGallery: $("#profile-gallery"),
    decisionOverlay: $("#decision-overlay"),
    pairPanel: $("#pair-panel"),
    toast: $("#toast")
  };

  let token = sessionStorage.getItem(SESSION_KEY);
  let currentUser = null;
  let roomState = null;
  let roomCode = "";
  let socket = null;
  let socketAuthenticated = false;
  let reconnectTimer = null;
  let reconnectDelay = 600;
  let serverOffset = 0;
  let currentTab = "global";
  let activeDmId = null;
  let activeDmUser = null;
  let profileUser = null;
  let galleryIndex = 0;
  let friends = [];
  let conversations = [];
  let bottleFrame = 0;
  let toastTimer = null;
  let timerInterval = null;

  function setConnection(state, label) {
    ui.connectionDot.classList.toggle("connected", state === "connected");
    ui.connectionDot.classList.toggle("connecting", state === "connecting");
    ui.connectionLabel.textContent = label;
  }

  function showToast(message, isError = false) {
    clearTimeout(toastTimer);
    ui.toast.textContent = message;
    ui.toast.classList.toggle("is-error", isError);
    ui.toast.classList.add("visible");
    toastTimer = setTimeout(() => ui.toast.classList.remove("visible"), 3200);
  }

  function reportError(error) {
    showToast(error instanceof Error ? error.message : "Не удалось выполнить действие.", true);
  }

  async function api(path, options = {}) {
    if (!apiBase) throw new Error("Онлайн-сервер ещё не подключён к этой странице.");
    const headers = new Headers(options.headers ?? {});
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
    const response = await fetch(`${apiBase}${path}`, { ...options, headers });
    const contentType = response.headers.get("content-type") ?? "";
    const payload = contentType.includes("application/json") ? await response.json() : {};
    if (!response.ok) {
      const error = new Error(payload.error?.message ?? `Ошибка сервера (${response.status}).`);
      error.code = payload.error?.code;
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function jsonBody(value) {
    return JSON.stringify(value);
  }

  function setView(view) {
    ui.auth.hidden = view !== "auth";
    ui.lobby.hidden = view !== "lobby";
    ui.room.hidden = view !== "room";
    ui.logout.hidden = !currentUser;
    ui.myProfile.hidden = !currentUser;
  }

  function showBackendNotConfigured() {
    if (!githubPages || apiBase) return;
    ui.backendNote.hidden = false;
    ui.backendNote.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = "Онлайн-сервер не подключён.";
    const detail = document.createTextNode(" Эта страница размещена отдельно от игрового сервера; аккаунты и синхронизация пока недоступны. Локальный запуск и инструкция по серверу — в README репозитория.");
    ui.backendNote.append(title, detail);
    ui.auth.querySelectorAll("input, button[type='submit']").forEach((element) => { element.disabled = true; });
    setConnection("offline", "СЕРВЕР НЕ НАСТРОЕН");
  }

  function setAuthMode(mode) {
    const register = mode === "register";
    ui.loginForm.hidden = register;
    ui.registerForm.hidden = !register;
    ui.loginTab.classList.toggle("active", !register);
    ui.registerTab.classList.toggle("active", register);
    ui.loginTab.setAttribute("aria-selected", String(!register));
    ui.registerTab.setAttribute("aria-selected", String(register));
    ui.authHeading.textContent = register ? "Создайте аккаунт" : "С возвращением";
    ui.authError.textContent = "";
  }

  async function acceptSession(session) {
    token = session.token;
    sessionStorage.setItem(SESSION_KEY, token);
    currentUser = session.user;
    setView("lobby");
    setConnection("connecting", "ПОДКЛЮЧАЕМСЯ");
    connectRealtime();
    await Promise.all([loadFriends(), loadConversations()]);
    await resumeRoom();
  }

  async function resumeRoom() {
    if (!currentUser) return;
    try {
      const result = await api("/api/me/room");
      if (result.room) {
        roomCode = result.room.code;
        roomState = result.room.state;
        updateInviteUrl(roomCode);
        setView("room");
        renderRoom(roomState);
        if (socketAuthenticated) socket.send(JSON.stringify({ type: "room.subscribe", code: roomCode }));
        else connectRealtime();
      } else {
        roomCode = "";
        roomState = null;
        const inviteCode = new URLSearchParams(location.search).get("room")?.toUpperCase();
        if (inviteCode && /^[A-Z0-9]{6}$/.test(inviteCode)) {
          await enterRoom(inviteCode);
          return;
        }
        setView("lobby");
      }
    } catch (error) {
      if (error.status === 401) return clearSession();
      reportError(error);
    }
  }

  function clearSession() {
    token = null;
    currentUser = null;
    roomCode = "";
    roomState = null;
    updateInviteUrl("");
    sessionStorage.removeItem(SESSION_KEY);
    if (socket) socket.close();
    socket = null;
    setView("auth");
    setConnection("offline", "НЕ В СЕТИ");
  }

  function connectRealtime() {
    if (!token || !apiBase || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
    clearTimeout(reconnectTimer);
    setConnection("connecting", "СИНХРОНИЗАЦИЯ");
    const wsUrl = new URL("/realtime", apiBase);
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
    const connection = new WebSocket(wsUrl);
    socket = connection;
    connection.addEventListener("open", () => {
      reconnectDelay = 600;
      connection.send(JSON.stringify({ type: "auth", token }));
    });
    $("#copy-room-link").addEventListener("click", async () => {
      const inviteUrl = new URL(location.href);
      inviteUrl.searchParams.set("room", roomCode);
      try {
        await navigator.clipboard.writeText(inviteUrl.toString());
        showToast("Ссылка-приглашение скопирована.");
      } catch {
        showToast(`Ссылка комнаты: ${inviteUrl.toString()}`);
      }
    });
    connection.addEventListener("message", (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === "auth.ok") {
        socketAuthenticated = true;
        setConnection("connected", "СИНХРОНИЗИРОВАНО");
        if (roomCode) connection.send(JSON.stringify({ type: "room.subscribe", code: roomCode }));
        return;
      }
      if (payload.type === "room.state") {
        roomState = payload.state;
        serverOffset = payload.state.serverNow - Date.now();
        if (roomState?.code) {
          roomCode = roomState.code;
          setView("room");
          renderRoom(roomState);
        }
        return;
      }
      if (payload.type === "room.left") {
        roomCode = "";
        roomState = null;
        setView("lobby");
        return;
      }
      if (payload.type === "friends.updated") {
        void loadFriends();
        return;
      }
      if (payload.type === "dm.message" && payload.message) {
        if (payload.message.senderId === currentUser?.id && activeDmId === payload.message.recipientId) void loadDmThread(activeDmId);
        return;
      }
      if (payload.type === "dm.received") {
        if (activeDmId === payload.from?.id) void loadDmThread(activeDmId);
        else showToast(`Новое личное сообщение от ${payload.from?.displayName ?? "игрока"}.`);
        return;
      }
      if (payload.type === "profile.updated" && payload.user) {
        if (roomState) {
          roomState.members = roomState.members.map((member) => member.id === payload.user.id
            ? { ...member, ...payload.user }
            : member);
          renderRoom(roomState);
        }
        if (profileUser?.id === payload.user.id) void openProfile(payload.user.id);
      }
      if (payload.type === "error") showToast(payload.error?.message ?? "Ошибка синхронизации.", true);
    });
    connection.addEventListener("close", (event) => {
      if (socket !== connection) return;
      socket = null;
      socketAuthenticated = false;
      if (!token) return;
      if (event.code === 1008) {
        clearSession();
        showToast("Сессия завершилась. Войдите снова.", true);
        return;
      }
      setConnection("offline", "ПЕРЕПОДКЛЮЧЕНИЕ");
      reconnectTimer = setTimeout(connectRealtime, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.7, 8000);
    });
    connection.addEventListener("error", () => setConnection("offline", "НЕТ СВЯЗИ"));
  }

  async function loadFriends() {
    if (!token) return;
    try {
      const data = await api("/api/friends");
      friends = data.friends;
      renderFriends();
    } catch (error) {
      if (error.status !== 401) reportError(error);
    }
  }

  async function loadConversations() {
    if (!token) return;
    try {
      const data = await api("/api/dms");
      conversations = data.conversations;
      renderConversations();
    } catch (error) {
      if (error.status !== 401) reportError(error);
    }
  }

  function imageUrl(photoId) {
    return photoId && apiBase ? `${apiBase}/api/photos/${photoId}` : "";
  }

  function makeAvatar(photoId, name, className = "") {
    const wrapper = document.createElement("span");
    wrapper.className = `avatar ${className}`.trim();
    const src = imageUrl(photoId);
    if (src) {
      const image = document.createElement("img");
      image.src = src;
      image.alt = name ?? "";
      image.loading = "lazy";
      wrapper.append(image);
    } else {
      const initials = document.createElement("span");
      initials.textContent = (name ?? "?").trim().slice(0, 1).toLocaleUpperCase("ru");
      wrapper.append(initials);
    }
    return wrapper;
  }

  function renderRoom(state) {
    if (!state) return;
    $("#room-title").textContent = `Комната ${state.code}`;
    $("#room-code-label").textContent = state.code;
    $("#table-room-code").textContent = state.code;
    const online = state.members.filter((member) => member.isOnline).length;
    $("#seat-count").textContent = String(state.members.length);
    $("#online-count").textContent = String(online);
    $("#online-suffix").textContent = online === 1 ? "игрок онлайн" : online >= 2 && online <= 4 ? "игрока онлайн" : "игроков онлайн";
    $("#table-status").textContent = online >= 2 ? "Раунд идёт автоматически" : "Ждём игроков";

    const seats = $("#table-seats");
    seats.replaceChildren();
    const showTargetSeats = state.round
      && ["choosing", "result", "timed_out"].includes(state.round.phase);
    const targetSeatIndices = new Set(showTargetSeats ? state.round.targetSeatIndices ?? [] : []);
    for (let index = 0; index < ROOM_SEAT_COUNT; index += 1) {
      const angle = (index / ROOM_SEAT_COUNT) * Math.PI * 2 - Math.PI / 2;
      const member = state.members.find((item) => item.seatIndex === index);
      const seat = document.createElement("button");
      seat.type = "button";
      seat.className = `player-seat${member ? " occupied" : " empty"}${member?.id === currentUser?.id ? " is-me" : ""}${member && !member.isOnline ? " is-away" : ""}${targetSeatIndices.has(index) ? " is-round-target" : ""}`;
      seat.dataset.seatIndex = String(index);
      if (member) seat.dataset.userId = member.id;
      seat.style.left = `${50 + 43 * Math.cos(angle)}%`;
      seat.style.top = `${50 + 42 * Math.sin(angle)}%`;
      seat.setAttribute("aria-label", member ? `Профиль ${member.displayName}` : `Свободное место ${index + 1}`);
      if (member) {
        const avatar = makeAvatar(member.mainPhotoId, member.displayName, "seat-avatar");
        const name = document.createElement("span");
        name.className = "seat-name";
        name.textContent = member.displayName;
        const indicator = document.createElement("i");
        indicator.className = "seat-online";
        seat.append(avatar, name, indicator);
        seat.addEventListener("click", () => void openProfile(member.id));
      } else {
        const emptyMark = document.createElement("span");
        emptyMark.className = "empty-seat-mark";
        emptyMark.textContent = "+";
        const emptyText = document.createElement("span");
        emptyText.className = "empty-seat-label";
        emptyText.textContent = "свободно";
        seat.append(emptyMark, emptyText);
        seat.disabled = true;
      }
      seats.append(seat);
    }

    renderBottle(state.round);
    renderRound(state.round);
    renderRoomMessages(state.messages ?? []);
    if (currentTab === "dms") void loadConversations();
    renderTimerLabels();
  }

  function renderBottle(round) {
    const bottle = $("#bottle");
    if (bottleFrame) cancelAnimationFrame(bottleFrame);
    bottleFrame = 0;
    if (!round) {
      bottle.style.transform = "rotate(0deg)";
      $("#round-status").textContent = "ОЖИДАНИЕ";
      $("#center-caption").textContent = "Для первого раунда нужны два игрока онлайн";
      return;
    }
    const seatBearings = getSeatBearings(bottle);
    if (round.phase === "spinning") {
      $("#round-status").textContent = "БУТЫЛОЧКА";
      $("#center-caption").textContent = "Выбирается пара…";
      const from = round.rotationFrom;
      const to = round.rotationTo;
      const duration = Math.max(1, round.spinEndsAt - round.spinStartedAt);
      const step = () => {
        const progress = Math.max(0, Math.min(1, ((Date.now() + serverOffset) - round.spinStartedAt) / duration));
        const ease = 1 - Math.pow(1 - progress, 3);
        const logicalRotation = from + (to - from) * ease;
        const visualRotation = mapLogicalRotationToVisual(logicalRotation, seatBearings);
        bottle.style.transform = `rotate(${visualRotation}deg)`;
        if (progress < 1) bottleFrame = requestAnimationFrame(step);
        else bottleFrame = 0;
      };
      step();
    } else {
      const visualRotation = mapLogicalRotationToVisual(round.rotationTo, seatBearings);
      bottle.style.transform = `rotate(${visualRotation}deg)`;
      $("#round-status").textContent = round.phase === "choosing" ? "ВЫБОР ПАРЫ" : "РАУНД ЗАВЕРШЁН";
      $("#center-caption").textContent = round.phase === "choosing"
        ? "Пара решает вдвоём"
        : round.phase === "timed_out" ? "Раунд завершён" : "Ответы приняты";
    }
  }

  function getSeatBearings(bottle) {
    const bottleRect = bottle.getBoundingClientRect();
    const centerX = bottleRect.left + bottleRect.width / 2;
    const centerY = bottleRect.top + bottleRect.height / 2;
    return Array.from({ length: ROOM_SEAT_COUNT }, (_, seatIndex) => {
      const seat = document.querySelector(`#table-seats [data-seat-index="${seatIndex}"]`);
      if (!seat) throw new Error(`Missing table seat ${seatIndex}.`);
      const rect = seat.getBoundingClientRect();
      return bearingFromCenter(
        centerX,
        centerY,
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
    });
  }

  function avatarBlock(person, className = "") {
    const block = document.createElement("div");
    block.className = `pair-person ${className}`.trim();
    const avatar = makeAvatar(person.mainPhotoId, person.displayName, "pair-avatar");
    const name = document.createElement("span");
    name.className = "pair-name";
    name.textContent = person.displayName;
    block.append(avatar, name);
    return block;
  }

  function renderRound(round) {
    const center = $("#pair-center");
    const isInPair = round?.pairIds.includes(currentUser?.id) ?? false;
    const shouldShowCenter = round && ["choosing", "result", "timed_out"].includes(round.phase);
    center.hidden = !shouldShowCenter;
    if (shouldShowCenter) {
      center.replaceChildren();
      const first = avatarBlock(round.pair[0], "pair-person-left");
      const second = avatarBlock(round.pair[1], "pair-person-right");
      center.append(first, second);
    }

    const showOverlay = round
      && ["choosing", "result", "timed_out"].includes(round.phase)
      && (round.phase === "result" || isInPair);
    ui.decisionOverlay.hidden = !showOverlay;
    if (!showOverlay) return;
    ui.pairPanel.replaceChildren();
    const heading = document.createElement("div");
    heading.className = "pair-overlay-heading";
    const kicker = document.createElement("div");
    kicker.className = "card-kicker";
    kicker.textContent = round.phase === "choosing" ? "ВЫБОР ПАРЫ" : round.phase === "timed_out" ? "РАУНД ЗАВЕРШЁН" : "ОБЩИЙ РЕЗУЛЬТАТ";
    const title = document.createElement("h2");
    title.textContent = round.phase === "choosing"
      ? isInPair ? "Ваш выбор — только ваш" : "Два игрока за одним решением"
      : round.phase === "timed_out" ? "Время ответа закончилось" : "Оба ответа открыты";
    heading.append(kicker, title);

    const players = document.createElement("div");
    players.className = "pair-overlay-players";
    players.append(
      avatarBlock(round.pair[0], "pair-person-left"),
      makeArrow(round, round.pair[0].id),
      makeArrow(round, round.pair[1].id),
      avatarBlock(round.pair[1], "pair-person-right")
    );
    ui.pairPanel.append(heading, players);

    if (round.phase === "choosing") {
      const remaining = Math.max(0, Math.ceil((round.choiceDeadline - (Date.now() + serverOffset)) / 1000));
      const timer = document.createElement("div");
      timer.className = "choice-timer";
      timer.innerHTML = `ОСТАЛОСЬ <strong data-choice-seconds>${String(remaining).padStart(2, "0")}</strong> СЕК.`;
      ui.pairPanel.append(timer);
      if (isInPair && !round.myChoice) {
        const actions = document.createElement("div");
        actions.className = "choice-actions";
        const yes = document.createElement("button");
        yes.type = "button";
        yes.className = "choice-button choice-yes";
        yes.textContent = "Да, целую";
        yes.addEventListener("click", () => void submitChoice("yes"));
        const no = document.createElement("button");
        no.type = "button";
        no.className = "choice-button choice-no";
        no.textContent = "Нет, не целую";
        no.addEventListener("click", () => void submitChoice("no"));
        actions.append(yes, no);
        ui.pairPanel.append(actions);
      } else if (isInPair) {
        const waiting = document.createElement("p");
        waiting.className = "private-waiting";
        waiting.textContent = "Ваш ответ принят. Результат появится после завершения выбора пары.";
        ui.pairPanel.append(waiting);
      }
    } else if (round.phase === "result") {
      const firstChoice = round.choices?.[round.pairIds[0]];
      const secondChoice = round.choices?.[round.pairIds[1]];
      const outcome = document.createElement("div");
      outcome.className = `pair-outcome ${firstChoice === "yes" && secondChoice === "yes" ? "all-yes" : "has-no"}`;
      const labels = document.createElement("div");
      labels.className = "choice-result-labels";
      labels.append(
        resultLabel(round.pair[0].displayName, firstChoice),
        resultLabel(round.pair[1].displayName, secondChoice)
      );
      const hearts = document.createElement("div");
      hearts.className = "heart-effect";
      hearts.setAttribute("aria-hidden", "true");
      hearts.textContent = firstChoice === "yes" && secondChoice === "yes" ? "♥  ♥  ♥" : "♥  ♡  ♥";
      outcome.append(labels, hearts);
      ui.pairPanel.append(outcome);
    } else {
      const timeout = document.createElement("p");
      timeout.className = "private-waiting";
      timeout.textContent = "Выбор завершён без раскрытия неполных ответов.";
      ui.pairPanel.append(timeout);
    }
  }

  function makeArrow(round, userId) {
    const arrow = document.createElement("div");
    arrow.className = "pair-arrow";
    if (round.phase === "result") {
      const choice = round.choices?.[userId];
      arrow.classList.add(choice === "yes" ? "arrow-yes" : "arrow-no");
      arrow.textContent = userId === round.pairIds[0] ? "→" : "←";
      arrow.setAttribute("aria-label", choice === "yes" ? "Согласен" : "Отказался");
    } else {
      arrow.textContent = "↔";
    }
    return arrow;
  }

  function resultLabel(name, choice) {
    const label = document.createElement("span");
    label.className = `result-label ${choice === "yes" ? "result-yes" : "result-no"}`;
    label.textContent = `${name}: ${choice === "yes" ? "да" : "нет"}`;
    return label;
  }

  async function submitChoice(choice) {
    if (!roomCode) return;
    try {
      await api(`/api/rooms/${roomCode}/choice`, { method: "POST", body: jsonBody({ choice }) });
      showToast("Ответ принят — он пока виден только вам.");
    } catch (error) {
      reportError(error);
    }
  }

  function renderTimerLabels() {
    if (!timerInterval) {
      timerInterval = setInterval(() => {
        const round = roomState?.round;
        if (!round || round.phase !== "choosing") return;
        const output = document.querySelector("[data-choice-seconds]");
        if (output) {
          const remaining = Math.max(0, Math.ceil((round.choiceDeadline - (Date.now() + serverOffset)) / 1000));
          output.textContent = String(remaining).padStart(2, "0");
        }
      }, 100);
    }
  }

  function renderRoomMessages(messages) {
    const container = $("#room-messages");
    const shouldStick = container.scrollHeight - container.scrollTop - container.clientHeight < 70;
    container.replaceChildren();
    for (const message of messages) {
      const row = document.createElement("article");
      row.className = `chat-message${message.userId === currentUser?.id ? " own-message" : ""}`;
      row.append(makeAvatar(message.mainPhotoId, message.displayName, "chat-avatar"));
      const body = document.createElement("div");
      body.className = "chat-message-body";
      const meta = document.createElement("div");
      meta.className = "chat-message-meta";
      const sender = document.createElement("button");
      sender.type = "button";
      sender.className = "sender-name";
      sender.textContent = message.displayName;
      sender.addEventListener("click", () => void openProfile(message.userId));
      const time = document.createElement("time");
      time.textContent = formatTime(message.createdAt);
      meta.append(sender, time);
      const text = document.createElement("p");
      text.textContent = message.text;
      body.append(meta, text);
      row.append(body);
      container.append(row);
    }
    if (shouldStick) container.scrollTop = container.scrollHeight;
  }

  function formatTime(timestamp) {
    return new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" }).format(new Date(timestamp));
  }

  function updateInviteUrl(code) {
    const url = new URL(location.href);
    if (code) url.searchParams.set("room", code);
    else url.searchParams.delete("room");
    history.replaceState(null, "", url);
  }

  function renderFriends() {
    const list = $("#friends-list");
    list.replaceChildren();
    $("#friends-empty").hidden = friends.length > 0;
    for (const person of friends) {
      const row = document.createElement("div");
      row.className = "social-row";
      const profile = document.createElement("button");
      profile.type = "button";
      profile.className = "social-profile";
      profile.append(makeAvatar(person.mainPhotoId, person.displayName, "social-avatar"));
      const title = document.createElement("span");
      title.textContent = person.displayName;
      profile.append(title);
      profile.addEventListener("click", () => void openProfile(person.id));
      const message = document.createElement("button");
      message.type = "button";
      message.className = "social-action";
      message.textContent = "Написать";
      message.addEventListener("click", () => void openDm(person.id, person));
      row.append(profile, message);
      list.append(row);
    }
  }

  function renderConversations() {
    const list = $("#conversation-list");
    list.replaceChildren();
    $("#dm-empty").hidden = conversations.length > 0;
    for (const person of conversations) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "conversation-row";
      row.append(makeAvatar(person.mainPhotoId, person.displayName, "social-avatar"));
      const copy = document.createElement("span");
      copy.className = "conversation-copy";
      const name = document.createElement("strong");
      name.textContent = person.displayName;
      const last = document.createElement("span");
      last.textContent = person.lastMessage;
      copy.append(name, last);
      row.append(copy);
      row.addEventListener("click", () => void openDm(person.id, person));
      list.append(row);
    }
  }

  async function openDm(userId, userHint = null) {
    activeDmId = userId;
    activeDmUser = userHint ?? friends.find((friend) => friend.id === userId) ?? conversations.find((person) => person.id === userId);
    if (!activeDmUser) {
      try {
        activeDmUser = (await api(`/api/users/${userId}`)).user;
      } catch (error) {
        reportError(error);
        return;
      }
    }
    selectTab("dms");
    $("#dm-inbox").hidden = true;
    $("#dm-thread").hidden = false;
    renderDmHeader();
    await loadDmThread(userId);
  }

  function renderDmHeader() {
    const contact = $("#dm-contact");
    contact.replaceChildren();
    if (!activeDmUser) return;
    contact.append(makeAvatar(activeDmUser.mainPhotoId, activeDmUser.displayName, "social-avatar"));
    const title = document.createElement("strong");
    title.textContent = activeDmUser.displayName;
    contact.append(title);
  }

  async function loadDmThread(userId) {
    if (!userId || activeDmId !== userId) return;
    try {
      const data = await api(`/api/dms/${userId}`);
      renderDmMessages(data.messages);
    } catch (error) {
      if (error.code === "CONVERSATION_NOT_STARTED") {
        $("#dm-messages").replaceChildren();
      } else if (error.status !== 401) {
        reportError(error);
      }
    }
  }

  function renderDmMessages(messages) {
    const container = $("#dm-messages");
    container.replaceChildren();
    for (const message of messages) {
      const row = document.createElement("article");
      row.className = `dm-message${message.senderId === currentUser?.id ? " own-message" : ""}`;
      const text = document.createElement("p");
      text.textContent = message.text;
      const time = document.createElement("time");
      time.textContent = formatTime(message.createdAt);
      row.append(text, time);
      container.append(row);
    }
    container.scrollTop = container.scrollHeight;
  }

  function selectTab(tab) {
    currentTab = tab;
    document.querySelectorAll(".chat-tab").forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    $("#global-view").hidden = tab !== "global";
    $("#dms-view").hidden = tab !== "dms";
    $("#friends-view").hidden = tab !== "friends";
    if (tab === "friends") void loadFriends();
    if (tab === "dms" && !activeDmId) void loadConversations();
  }

  async function openProfile(userId) {
    try {
      const data = await api(`/api/users/${userId}`);
      profileUser = data.user;
      profileUser.isFriend = data.isFriend;
      galleryIndex = 0;
      renderProfile();
      ui.profileBackdrop.hidden = false;
      document.body.classList.add("modal-open");
    } catch (error) {
      reportError(error);
    }
  }

  function closeProfile() {
    ui.profileBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
    profileUser = null;
  }

  function renderProfile() {
    if (!profileUser) return;
    const isOwn = profileUser.id === currentUser?.id;
    $("#profile-kicker").textContent = isOwn ? "ВАШ ПРОФИЛЬ" : "ПРОФИЛЬ ИГРОКА";
    $("#modal-name").textContent = profileUser.displayName;
    $("#modal-username").textContent = `@${profileUser.username}`;
    $("#modal-about").textContent = profileUser.about || "Пока ничего не рассказал о себе.";
    $("#gallery-count").textContent = `${profileUser.photos.length} / 6 фотографий`;
    $("#upload-photo-label").hidden = !isOwn || profileUser.photos.length >= 6;
    $("#profile-photo-input").disabled = profileUser.photos.length >= 6;
    $("#profile-edit-form").hidden = true;
    $("#edit-profile-action").hidden = !isOwn;
    $("#friend-action").hidden = isOwn;
    $("#message-action").hidden = isOwn;
    if (!isOwn) {
      $("#friend-action").textContent = profileUser.isFriend ? "Убрать из друзей" : "Добавить в друзья";
    }
    const actions = $("#profile-actions");
    actions.hidden = !isOwn && !roomState?.members.some((member) => member.id === profileUser.id);
    const main = $("#profile-avatar");
    main.replaceChildren();
    const mainPhoto = profileUser.photos.find((photo) => photo.id === profileUser.mainPhotoId);
    if (mainPhoto) {
      const image = document.createElement("img");
      image.src = imageUrl(mainPhoto.id);
      image.alt = profileUser.displayName;
      main.append(image);
    } else {
      main.textContent = profileUser.displayName.trim().slice(0, 1).toLocaleUpperCase("ru");
    }

    const gallery = ui.profileGallery;
    gallery.replaceChildren();
    for (const photo of profileUser.photos) {
      const item = document.createElement("article");
      item.className = `gallery-photo${photo.id === profileUser.mainPhotoId ? " is-main" : ""}`;
      const image = document.createElement("img");
      image.src = imageUrl(photo.id);
      image.alt = `Фото ${profileUser.displayName}`;
      image.loading = "lazy";
      image.addEventListener("click", () => openPhotoViewer(photo));
      const controls = document.createElement("div");
      controls.className = "gallery-photo-actions";
      const state = document.createElement("span");
      state.textContent = photo.id === profileUser.mainPhotoId ? "Главная" : "";
      controls.append(state);
      if (isOwn && photo.id !== profileUser.mainPhotoId) {
        const choose = document.createElement("button");
        choose.type = "button";
        choose.textContent = "Сделать аватаром";
        choose.addEventListener("click", () => void selectMainPhoto(photo.id));
        controls.append(choose);
      }
      if (isOwn) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-photo";
        remove.textContent = "Удалить";
        remove.addEventListener("click", () => void deletePhoto(photo.id));
        controls.append(remove);
      }
      item.append(image, controls);
      gallery.append(item);
    }
  }

  function openPhotoViewer(photo) {
    const viewer = document.createElement("div");
    viewer.className = "photo-viewer";
    viewer.setAttribute("role", "dialog");
    viewer.setAttribute("aria-modal", "true");
    const close = document.createElement("button");
    close.type = "button";
    close.className = "photo-viewer-close";
    close.textContent = "×";
    close.setAttribute("aria-label", "Закрыть фото");
    const image = document.createElement("img");
    image.src = imageUrl(photo.id);
    image.alt = `Фото ${profileUser?.displayName ?? ""}`;
    close.addEventListener("click", () => viewer.remove());
    viewer.addEventListener("click", (event) => { if (event.target === viewer) viewer.remove(); });
    viewer.append(close, image);
    document.body.append(viewer);
  }

  async function refreshOwnProfile() {
    const data = await api("/api/me");
    currentUser = data.user;
    if (profileUser?.id === currentUser.id) {
      profileUser = currentUser;
      renderProfile();
    }
  }

  async function selectMainPhoto(photoId) {
    try {
      const result = await api(`/api/me/photos/${photoId}/main`, { method: "PUT" });
      currentUser = result.user;
      profileUser = result.user;
      renderProfile();
      showToast("Главное фото профиля обновлено.");
    } catch (error) {
      reportError(error);
    }
  }

  async function deletePhoto(photoId) {
    try {
      const result = await api(`/api/me/photos/${photoId}`, { method: "DELETE" });
      currentUser = result.user;
      profileUser = result.user;
      galleryIndex = 0;
      renderProfile();
      showToast("Фото удалено из профиля.");
    } catch (error) {
      reportError(error);
    }
  }

  function selectTabAndOpenDm(userId, userHint) {
    closeProfile();
    void openDm(userId, userHint);
  }

  async function enterRoom(code, alreadyJoined = false) {
    try {
      const result = alreadyJoined
        ? { state: (await api(`/api/rooms/${code}/state`)).state }
        : await api(`/api/rooms/${code}/join`, { method: "POST", body: "{}" });
      roomCode = code;
      roomState = result.state;
      updateInviteUrl(code);
      setView("room");
      renderRoom(roomState);
      if (socketAuthenticated) socket.send(JSON.stringify({ type: "room.subscribe", code }));
      else connectRealtime();
    } catch (error) {
      reportError(error);
    }
  }

  async function leaveRoom() {
    if (!roomCode) return;
    const oldCode = roomCode;
    try {
      await api(`/api/rooms/${oldCode}/leave`, { method: "POST", body: "{}" });
      roomCode = "";
      roomState = null;
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "room.unsubscribe" }));
      setView("lobby");
      showToast("Вы вышли из комнаты.");
    } catch (error) {
      reportError(error);
    }
  }

  async function postMessage(form, input, path) {
    const text = input.value.trim();
    if (!text) return;
    input.disabled = true;
    try {
      await api(path, { method: "POST", body: jsonBody({ text }) });
      input.value = "";
    } catch (error) {
      reportError(error);
    } finally {
      input.disabled = false;
      input.focus();
    }
  }

  function setBusy(button, busy, label) {
    button.disabled = busy;
    if (busy) {
      button.dataset.originalHtml = button.innerHTML;
      button.textContent = label;
    } else if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }

  ui.loginTab.addEventListener("click", () => setAuthMode("login"));
  ui.registerTab.addEventListener("click", () => setAuthMode("register"));
  ui.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    ui.authError.textContent = "";
    const button = ui.loginForm.querySelector("button[type='submit']");
    setBusy(button, true, "Входим…");
    try {
      const form = new FormData(ui.loginForm);
      await acceptSession(await api("/api/auth/login", { method: "POST", body: jsonBody({
        username: form.get("username"),
        password: form.get("password")
      }) }));
    } catch (error) {
      ui.authError.textContent = error.message;
    } finally {
      setBusy(button, false);
    }
  });
  ui.registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    ui.authError.textContent = "";
    const button = ui.registerForm.querySelector("button[type='submit']");
    setBusy(button, true, "Создаём аккаунт…");
    try {
      const form = new FormData(ui.registerForm);
      await acceptSession(await api("/api/auth/register", { method: "POST", body: jsonBody({
        displayName: form.get("displayName"),
        username: form.get("username"),
        password: form.get("password")
      }) }));
    } catch (error) {
      ui.authError.textContent = error.message;
    } finally {
      setBusy(button, false);
    }
  });

  $("#create-room-button").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "Создаём…");
    try {
      const result = await api("/api/rooms", { method: "POST", body: "{}" });
      roomCode = result.code;
      roomState = result.state;
      updateInviteUrl(roomCode);
      setView("room");
      renderRoom(roomState);
      if (socketAuthenticated) socket.send(JSON.stringify({ type: "room.subscribe", code: roomCode }));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(button, false);
    }
  });
  $("#join-room-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const code = $("#room-code-input").value.trim().toUpperCase();
    void enterRoom(code);
  });
  $("#leave-room-button").addEventListener("click", () => void leaveRoom());
  $("#copy-room-code").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      showToast("Код комнаты скопирован.");
    } catch {
      showToast(`Код комнаты: ${roomCode}`);
    }
  });
  $("#room-message-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void postMessage(event.currentTarget, $("#room-message-input"), `/api/rooms/${roomCode}/messages`);
  });
  $("#dm-message-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeDmId) return;
    await postMessage(event.currentTarget, $("#dm-message-input"), `/api/dms/${activeDmId}/messages`);
    await Promise.all([loadDmThread(activeDmId), loadConversations()]);
  });
  $("#dm-back").addEventListener("click", () => {
    activeDmId = null;
    activeDmUser = null;
    $("#dm-inbox").hidden = false;
    $("#dm-thread").hidden = true;
    void loadConversations();
  });
  document.querySelectorAll(".chat-tab").forEach((button) => button.addEventListener("click", () => selectTab(button.dataset.tab)));
  $("#my-profile-button").addEventListener("click", () => { if (currentUser) void openProfile(currentUser.id); });
  $("#lobby-profile-button").addEventListener("click", () => { if (currentUser) void openProfile(currentUser.id); });
  $("#profile-close").addEventListener("click", closeProfile);
  ui.profileBackdrop.addEventListener("click", (event) => { if (event.target === ui.profileBackdrop) closeProfile(); });
  $("#friend-action").addEventListener("click", async () => {
    if (!profileUser) return;
    try {
      const action = profileUser.isFriend ? "DELETE" : "POST";
      await api(`/api/friends/${profileUser.id}`, { method: action });
      profileUser.isFriend = !profileUser.isFriend;
      renderProfile();
      await loadFriends();
      showToast(profileUser.isFriend ? "Игрок добавлен в друзья." : "Игрок удалён из друзей.");
    } catch (error) {
      reportError(error);
    }
  });
  $("#message-action").addEventListener("click", () => {
    if (profileUser) selectTabAndOpenDm(profileUser.id, profileUser);
  });
  $("#edit-profile-action").addEventListener("click", () => {
    $("#edit-display-name").value = profileUser?.displayName ?? "";
    $("#edit-about").value = profileUser?.about ?? "";
    $("#profile-edit-form").hidden = false;
  });
  $("#profile-edit-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api("/api/me", { method: "PATCH", body: jsonBody({
        displayName: $("#edit-display-name").value,
        about: $("#edit-about").value
      }) });
      currentUser = result.user;
      profileUser = result.user;
      renderProfile();
      if (roomState) renderRoom(roomState);
      showToast("Профиль сохранён.");
    } catch (error) {
      reportError(error);
    }
  });
  $("#profile-photo-input").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      showToast("Выберите JPEG, PNG или WebP до 2 МБ.", true);
      event.target.value = "";
      return;
    }
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(reader.result));
        reader.addEventListener("error", () => reject(new Error("Не удалось прочитать файл.")));
        reader.readAsDataURL(file);
      });
      const result = await api("/api/me/photos", { method: "POST", body: jsonBody({ dataUrl }) });
      currentUser = result.user;
      profileUser = result.user;
      renderProfile();
      if (roomState) renderRoom(roomState);
      showToast("Фото добавлено в профиль.");
    } catch (error) {
      reportError(error);
    } finally {
      event.target.value = "";
    }
  });
  $("#logout-button").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
    } catch (error) {
      if (error.status !== 401) reportError(error);
    } finally {
      clearSession();
    }
  });

  window.addEventListener("beforeunload", () => {
    if (socket) socket.close();
    if (bottleFrame) cancelAnimationFrame(bottleFrame);
    if (timerInterval) clearInterval(timerInterval);
  });
  window.addEventListener("online", connectRealtime);

  async function bootstrap() {
    if (!apiBase) {
      setView("auth");
      showBackendNotConfigured();
      return;
    }
    if (token) {
      try {
        const data = await api("/api/me");
        currentUser = data.user;
        setView("lobby");
        connectRealtime();
        await Promise.all([loadFriends(), loadConversations(), resumeRoom()]);
        return;
      } catch (error) {
        if (error.status !== 401) {
          setConnection("offline", "СЕРВЕР НЕДОСТУПЕН");
          showToast(error.message, true);
        }
        sessionStorage.removeItem(SESSION_KEY);
        token = null;
      }
    }
    setView("auth");
    setConnection("offline", "НЕ В СЕТИ");
  }

  showBackendNotConfigured();
  void bootstrap();
})();
