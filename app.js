const STORAGE_KEY = "krug-social-room-v2";
const SEAT_TOTAL = 12;

const demoPlayers = [
  { id: "demo-lina", name: "Лина", about: "Кофе, море и хорошие разговоры." },
  { id: "demo-artem", name: "Артём", about: "Люблю настолки и странные факты." },
  { id: "demo-mira", name: "Мира", about: "Собираю плейлисты под настроение." },
  { id: "demo-danya", name: "Даня", about: "За спонтанные поездки и пиццу." },
  { id: "demo-alisa", name: "Алиса", about: "Ищу повод посмеяться каждый день." },
  { id: "demo-mark", name: "Марк", about: "Музыка, кино и прогулки без плана." },
  { id: "demo-sonya", name: "Соня", about: "Рисую, читаю, знакомлюсь." },
  { id: "demo-tim", name: "Тим", about: "Покажу смешной мем — обещаю." }
];

const serverPlayers = [
  { id: "server-ilya", name: "Илья", about: "Хозяин этой демо-комнаты." },
  { id: "server-nika", name: "Ника", about: "Музыка и спонтанные идеи." },
  { id: "server-lev", name: "Лев", about: "Всегда за хорошую компанию." },
  { id: "server-anya", name: "Аня", about: "Люблю уютные вечера." },
  { id: "server-maks", name: "Макс", about: "За настолки и приключения." },
  { id: "server-lena", name: "Лена", about: "Собираю смешные истории." },
  { id: "server-roma", name: "Рома", about: "Кофе, прогулки, разговоры." },
  { id: "server-kira", name: "Кира", about: "Могу посоветовать фильм." },
  { id: "server-egor", name: "Егор", about: "Главный по плейлистам." },
  { id: "server-olya", name: "Оля", about: "Новые люди — новые истории." },
  { id: "server-sasha", name: "Саша", about: "Улыбаюсь чаще, чем планировал." },
  { id: "server-mila", name: "Мила", about: "Здесь за хорошим настроением." }
];

const demoFriendGraph = {
  "demo-lina": ["demo-artem", "demo-mira"],
  "demo-artem": ["demo-lina", "demo-mark"],
  "demo-mira": ["demo-lina", "demo-sonya"],
  "demo-danya": ["demo-alisa"],
  "demo-alisa": ["demo-danya", "demo-sonya"],
  "demo-mark": ["demo-artem", "demo-tim"],
  "demo-sonya": ["demo-mira"],
  "demo-tim": ["demo-mark"]
};

const serverFriendGraph = {
  "server-ilya": ["server-nika", "server-anya"],
  "server-nika": ["server-ilya", "server-kira"],
  "server-lev": ["server-egor"],
  "server-anya": ["server-ilya", "server-lena"],
  "server-maks": ["server-roma", "server-sasha"],
  "server-lena": ["server-anya", "server-mila"],
  "server-roma": ["server-maks"],
  "server-kira": ["server-nika", "server-olya"],
  "server-egor": ["server-lev", "server-mila"],
  "server-olya": ["server-kira"],
  "server-sasha": ["server-maks"],
  "server-mila": ["server-lena", "server-egor"]
};

const palette = ["#a7f0d1", "#f1d68b", "#f8a7a0", "#b8b3f4", "#91c5f3", "#f4b77f", "#c5e28d", "#d9a6f1"];
const SERVER_SEAT_POSITIONS = [
  [21, 13], [40, 13], [60, 13], [79, 13],
  [92, 37], [92, 63], [79, 84], [60, 84],
  [40, 84], [21, 84], [8, 63], [8, 37]
];
const SERVER_SPIN_ANIMATION_MS = 3500;
const SERVER_CHOICE_WINDOW_MS = 5000;
const SERVER_RESULT_DISPLAY_MS = 2000;
const SERVER_BOT_RESPONSE_DELAY_MS = 1500;
const GENERATED_AVATAR_PREFIX = "data:image/svg+xml;charset=utf-8,";
const replyLines = [
  "Звучит здорово 🙂",
  "О, поддерживаю!",
  "Ха, отличный план.",
  "Расскажешь потом подробнее?",
  "Рад(а), что написал(а)!"
];

const state = {
  people: [],
  seats: Array(SEAT_TOTAL).fill(null),
  myPlayerId: null,
  friends: new Set(),
  friendGraph: {},
  roomMessages: [],
  dmMessages: {},
  serverFriends: new Set(),
  serverDmMessages: {},
  activeTab: "global",
  activeDmId: null,
  profileId: null,
  pair: null,
  choices: {},
  pairResolved: false,
  lastPair: [],
  roundHistory: [],
  rotation: 0,
  isSpinning: false,
  serverSimulation: false,
  roomSnapshot: null,
  pairTimedOut: false,
  choiceDeadline: null,
  spinTimer: null,
  cycleTimer: null,
  decisionTimer: null,
  botChoiceTimers: [],
  countdownTimer: null,
  pendingAvatar: "",
  avatarProcessing: false,
  galleryIndex: 0,
  tickerMessages: [
    "Лина заглянула в комнату",
    "Артём уже нашёл место за столом",
    "Вас ждёт компания для хорошего вечера"
  ],
  tickerIndex: 0,
  tickerTimer: null,
  toastTimer: null
};

const elements = {
  activityMessage: document.querySelector("#activity-message"),
  avatarFileName: document.querySelector("#profile-avatar-name"),
  bottle: document.querySelector("#bottle"),
  centerCaption: document.querySelector("#center-caption"),
  chatTabs: document.querySelectorAll(".chat-tab"),
  conversationList: document.querySelector("#conversation-list"),
  decisionOverlay: document.querySelector("#decision-overlay"),
  decisionClock: document.querySelector("#decision-clock"),
  decisionSeconds: document.querySelector("#decision-seconds"),
  dmBack: document.querySelector("#dm-back"),
  dmContact: document.querySelector("#dm-contact"),
  dmCount: document.querySelector("#dm-count"),
  dmInbox: document.querySelector("#dm-inbox"),
  dmMessage: document.querySelector("#dm-message"),
  dmMessageForm: document.querySelector("#dm-message-form"),
  dmMessages: document.querySelector("#dm-messages"),
  dmThread: document.querySelector("#dm-thread"),
  friendButton: document.querySelector("#friend-button"),
  friendsRoster: document.querySelector("#friends-roster"),
  friendsTab: document.querySelector("#friends-tab"),
  friendsView: document.querySelector("#friends-view"),
  globalMessage: document.querySelector("#global-message"),
  globalMessageForm: document.querySelector("#global-message-form"),
  globalMessages: document.querySelector("#global-messages"),
  globalView: document.querySelector("#global-view"),
  modalAbout: document.querySelector("#modal-about"),
  modalAvatar: document.querySelector("#modal-avatar"),
  modalClose: document.querySelector("#modal-close"),
  modalFacts: document.querySelector("#modal-facts"),
  modalFriends: document.querySelector("#modal-friends"),
  modalName: document.querySelector("#modal-name"),
  galleryNext: document.querySelector("#gallery-next"),
  galleryPosition: document.querySelector("#gallery-position"),
  galleryPrev: document.querySelector("#gallery-prev"),
  galleryThumbnails: document.querySelector("#gallery-thumbnails"),
  makeMainPhoto: document.querySelector("#make-main-photo"),
  photoCount: document.querySelector("#photo-count"),
  photoEditor: document.querySelector("#photo-editor"),
  photosFile: document.querySelector("#modal-photos-file"),
  onlineCount: document.querySelector("#online-count"),
  pairOutcome: document.querySelector("#pair-outcome"),
  pairCenter: document.querySelector("#pair-center"),
  pairPanel: document.querySelector("#pair-panel"),
  pairPlayers: document.querySelector("#pair-players"),
  pairResult: document.querySelector("#pair-result"),
  privateTab: document.querySelector("#private-tab"),
  privateView: document.querySelector("#private-view"),
  profileAbout: document.querySelector("#profile-about"),
  profileFile: document.querySelector("#profile-avatar-file"),
  profileBackdrop: document.querySelector("#profile-backdrop"),
  profileEdit: document.querySelector("#profile-edit"),
  editProfileName: document.querySelector("#edit-profile-name"),
  editProfileAbout: document.querySelector("#edit-profile-about"),
  profileForm: document.querySelector("#profile-form"),
  profileMessage: document.querySelector("#profile-message"),
  profileName: document.querySelector("#profile-name"),
  queueCount: document.querySelector("#queue-count"),
  queueBackdrop: document.querySelector("#queue-backdrop"),
  queueClose: document.querySelector("#queue-close"),
  queueEmpty: document.querySelector("#queue-empty"),
  queueList: document.querySelector("#queue-list"),
  queueToggle: document.querySelector("#queue-toggle"),
  quickSeat: document.querySelector("#quick-seat"),
  resetRoom: document.querySelector("#reset-room"),
  roomIntroCopy: document.querySelector("#room-intro-copy"),
  roomModeLabel: document.querySelector("#room-mode-label"),
  serverLiveBadge: document.querySelector("#server-live-badge"),
  roundHistory: document.querySelector("#round-history"),
  seatCount: document.querySelector("#seat-count"),
  spinButton: document.querySelector("#spin-button"),
  spinLabel: document.querySelector("#spin-label"),
  tableRound: document.querySelector("#table-round"),
  tableSeats: document.querySelector("#table-seats"),
  tableTitle: document.querySelector("#table-title"),
  tableFootnote: document.querySelector("#table-footnote"),
  toast: document.querySelector("#toast")
};

function initials(name) {
  const words = name.trim().split(/\s+/);
  return words.length > 1
    ? `${words[0][0]}${words[1][0]}`.toLocaleUpperCase("ru")
    : name.slice(0, 2).toLocaleUpperCase("ru");
}

function validAvatar(value) {
  return typeof value === "string" &&
    value.length <= 450000 &&
    /^data:image\/(?:jpeg|png|webp);base64,/.test(value);
}

function avatarContents(person) {
  const savedAvatar = validAvatar(person.avatar) ||
    (person.id.startsWith("server-") && typeof person.avatar === "string" && person.avatar.startsWith(GENERATED_AVATAR_PREFIX));
  return savedAvatar
    ? `<img class="avatar-image" src="${escapeText(person.avatar)}" alt="" />`
    : escapeText(initials(person.name));
}

function avatarMarkup(person, className) {
  return `<span class="${className}" style="--avatar-color:${colorFor(person.id)}">${avatarContents(person)}</span>`;
}

function colorFor(id) {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

function createServerAvatar(seed) {
  const backgrounds = ["#d4c8f5", "#b6d7ef", "#f2c6bb", "#d9e7b5", "#f3d9a6", "#c3deda"];
  const skinTones = ["#f1c7a6", "#dfaa83", "#c88862", "#f0d0b1", "#ad7055", "#e4b996"];
  const hairTones = ["#392b2c", "#764a3a", "#252735", "#b36b42", "#433b38", "#30283f"];
  const shirtTones = ["#8064bd", "#477f9c", "#c45f68", "#4b8c70", "#d08346", "#5e6ca8"];
  const hairstyles = [
    "M57 132 Q49 54 115 51 Q184 54 170 137 L156 112 Q132 91 91 110 L73 141Z",
    "M52 139 Q43 54 113 49 Q181 52 175 122 L158 103 Q138 123 119 110 Q91 96 69 132Z",
    "M57 119 Q61 48 119 50 Q174 54 172 130 Q161 112 157 91 Q136 112 105 99 Q78 91 61 133Z",
    "M52 135 Q48 57 115 50 Q177 50 176 135 L160 119 Q151 158 142 154 L147 105 Q112 94 79 113 L73 151Z"
  ];
  const background = backgrounds[seed % backgrounds.length];
  const skin = skinTones[(seed * 3 + 1) % skinTones.length];
  const hair = hairTones[(seed * 5 + 2) % hairTones.length];
  const shirt = shirtTones[(seed * 7 + 3) % shirtTones.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 280">
    <defs><linearGradient id="bg" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${background}"/><stop offset="1" stop-color="#f8e9dc"/></linearGradient></defs>
    <rect width="220" height="280" fill="url(#bg)"/>
    <circle cx="${35 + (seed * 13) % 145}" cy="${38 + (seed * 11) % 60}" r="${28 + seed % 16}" fill="#fff" opacity=".22"/>
    <path d="M20 280 Q31 203 73 190 L110 178 L151 190 Q194 207 202 280Z" fill="${shirt}"/>
    <path d="M89 171 L132 171 L139 204 Q113 224 80 202Z" fill="${skin}"/>
    <ellipse cx="110" cy="121" rx="54" ry="69" fill="${skin}"/>
    <path d="${hairstyles[seed % hairstyles.length]}" fill="${hair}"/>
    <path d="M77 128 Q88 122 98 128 M123 128 Q134 122 144 128" fill="none" stroke="#483335" stroke-width="4" stroke-linecap="round"/>
    <circle cx="89" cy="137" r="3.3" fill="#33292c"/><circle cx="134" cy="137" r="3.3" fill="#33292c"/>
    <path d="M103 155 Q111 161 119 155" fill="none" stroke="#9e5d58" stroke-width="3" stroke-linecap="round"/>
    <path d="M68 111 Q76 89 102 89" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="8" stroke-linecap="round"/>
    <path d="M48 279 Q56 229 84 207 L110 225 L137 207 Q166 232 173 279Z" fill="${shirt}"/>
  </svg>`;
  return `${GENERATED_AVATAR_PREFIX}${encodeURIComponent(svg)}`;
}

function shuffledIndexes(total) {
  const indexes = Array.from({ length: total }, (_, index) => index);
  for (let index = indexes.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [indexes[index], indexes[swap]] = [indexes[swap], indexes[index]];
  }
  return indexes;
}

function shuffleItems(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function createServerPeople(currentProfile) {
  const opponents = serverPlayers.filter((person) => person.id !== "server-ilya");
  const avatarSeeds = shuffledIndexes(opponents.length);
  const demoRoster = opponents.map((person, index) => ({
    ...person,
    avatar: createServerAvatar(avatarSeeds[index]),
    photos: [],
    createdAt: Date.now()
  }));
  return shuffleItems([...demoRoster, currentProfile]);
}

function serverFriendGraphFor(currentId) {
  const graph = {};
  Object.entries(serverFriendGraph).forEach(([id, friends]) => {
    if (id !== "server-ilya") graph[id] = friends.filter((friendId) => friendId !== "server-ilya");
  });
  graph[currentId] = [];
  graph["server-nika"] = [currentId, "server-kira"];
  graph["server-anya"] = [currentId, "server-lena"];
  return graph;
}

function escapeText(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

function personById(id) {
  return state.people.find((person) => person.id === id);
}

function seatedIds() {
  return new Set(state.seats.filter(Boolean));
}

function queuedPeople() {
  const seated = seatedIds();
  return state.people.filter((person) => !seated.has(person.id));
}

function cleanedFriendGraph(source, people) {
  const knownIds = new Set(people.map((person) => person.id));
  const graph = {};
  people.forEach((person) => {
    const friends = source && Array.isArray(source[person.id]) ? source[person.id] : [];
    graph[person.id] = [...new Set(friends.filter((id) => typeof id === "string" && id !== person.id && knownIds.has(id)))];
  });
  return graph;
}

function safeId() {
  return globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function restoreState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object" || !Array.isArray(saved.people)) {
      state.people = demoPlayers.map((player) => ({ ...player }));
      state.friendGraph = cleanedFriendGraph(demoFriendGraph, state.people);
      state.roomMessages = [
        { id: safeId(), senderId: "demo-lina", senderName: "Лина", text: "Всем привет! Кто первый крутит?", time: Date.now() - 180000 },
        { id: safeId(), senderId: "demo-artem", senderName: "Артём", text: "Я уже занял место, стол свободен 🙂", time: Date.now() - 95000 }
      ];
      return;
    }

    state.people = saved.people
      .filter((person) => person && typeof person.id === "string" && typeof person.name === "string")
      .slice(0, SEAT_TOTAL + 24)
      .map((person) => ({
        id: person.id,
        name: person.name.trim().slice(0, 18),
        about: typeof person.about === "string" ? person.about.slice(0, 64) : "",
        avatar: validAvatar(person.avatar) ? person.avatar : "",
        photos: Array.isArray(person.photos) ? person.photos.filter(validAvatar).slice(0, 5) : [],
        createdAt: Number(person.createdAt) || Date.now()
      }))
      .filter((person) => person.name);
    state.friendGraph = cleanedFriendGraph(saved.friendGraph || demoFriendGraph, state.people);
    state.seats = Array(SEAT_TOTAL).fill(null);
    if (Array.isArray(saved.seats)) {
      const restoredIds = new Set();
      saved.seats.forEach((id, index) => {
        if (index >= SEAT_TOTAL || !id || restoredIds.has(id) || !state.people.some((person) => person.id === id)) return;
        state.seats[index] = id;
        restoredIds.add(id);
      });
    }
    state.myPlayerId = state.people.some((person) => person.id === saved.myPlayerId) ? saved.myPlayerId : null;
    state.friends = new Set(Array.isArray(saved.friends) ? saved.friends.filter((id) => state.people.some((person) => person.id === id)) : []);
    state.roomMessages = Array.isArray(saved.roomMessages) ? saved.roomMessages.slice(-80) : [];
    state.dmMessages = saved.dmMessages && typeof saved.dmMessages === "object" ? saved.dmMessages : {};
    state.serverFriends = new Set(Array.isArray(saved.serverFriends)
      ? saved.serverFriends.filter((id) => typeof id === "string" && id.startsWith("server-"))
      : []);
    state.serverDmMessages = saved.serverDmMessages && typeof saved.serverDmMessages === "object" ? saved.serverDmMessages : {};
    state.roundHistory = Array.isArray(saved.roundHistory) ? saved.roundHistory.slice(-30) : [];
  } catch (error) {
    state.people = demoPlayers.map((player) => ({ ...player }));
    state.seats = Array(SEAT_TOTAL).fill(null);
    state.friendGraph = cleanedFriendGraph(demoFriendGraph, state.people);
    state.roomMessages = [];
    localStorage.removeItem(STORAGE_KEY);
  }
}

function saveState() {
  const source = state.serverSimulation ? state.roomSnapshot : state;
  if (!source) return true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      people: source.people,
      seats: source.seats,
      myPlayerId: source.myPlayerId,
      friends: [...source.friends],
      friendGraph: source.friendGraph,
      roomMessages: source.roomMessages.slice(-80),
      dmMessages: source.dmMessages,
      serverFriends: [...state.serverFriends],
      serverDmMessages: state.serverDmMessages,
      roundHistory: source.roundHistory.slice(-30)
    }));
    return true;
  } catch (error) {
    if (error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED" || error.code === 22)) {
      showToast("Не хватает места в хранилище браузера. Удалите часть данных и попробуйте снова.");
      return false;
    }
    throw error;
  }
}

function showToast(message) {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  state.toastTimer = window.setTimeout(() => elements.toast.classList.remove("visible"), 2600);
}

async function processAvatarFile(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Выберите изображение в формате JPG, PNG или WebP.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Размер исходного изображения должен быть меньше 10 МБ.");
  }
  if (typeof createImageBitmap !== "function") {
    throw new Error("Этот браузер не поддерживает локальную обработку аватаров.");
  }

  const image = await createImageBitmap(file);
  const maxDimension = 512;
  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    image.close();
    throw new Error("Не удалось подготовить изображение.");
  }
  context.drawImage(image, 0, 0, width, height);
  image.close();

  const data = canvas.toDataURL("image/webp", 0.72);
  if (!validAvatar(data)) throw new Error("Не удалось преобразовать изображение.");
  if (data.length > 180000) throw new Error("Изображение слишком детализировано. Выберите другое фото.");
  return data;
}

function galleryPhotos(person) {
  const mainPhoto = validAvatar(person.avatar) ||
    (person.id.startsWith("server-") && person.avatar?.startsWith(GENERATED_AVATAR_PREFIX))
    ? person.avatar
    : "";
  const additionalPhotos = Array.isArray(person.photos) ? person.photos.filter(validAvatar).slice(0, 5) : [];
  return [mainPhoto, ...additionalPhotos];
}

function renderProfileGallery(person) {
  const photos = galleryPhotos(person);
  state.galleryIndex = Math.min(state.galleryIndex, photos.length - 1);
  const activePhoto = photos[state.galleryIndex];
  elements.modalAvatar.innerHTML = activePhoto
    ? `<img class="gallery-main-image" src="${escapeText(activePhoto)}" alt="Фото профиля ${escapeText(person.name)}" />`
    : escapeText(initials(person.name));
  elements.modalAvatar.style.setProperty("--avatar-color", colorFor(person.id));
  elements.galleryPosition.textContent = `${state.galleryIndex + 1} / ${photos.length}`;
  elements.galleryPrev.disabled = photos.length < 2;
  elements.galleryNext.disabled = photos.length < 2;
  elements.galleryThumbnails.replaceChildren();

  photos.forEach((photo, index) => {
    const thumbnail = document.createElement("button");
    thumbnail.className = `gallery-thumbnail${index === state.galleryIndex ? " selected" : ""}`;
    thumbnail.type = "button";
    thumbnail.dataset.galleryIndex = String(index);
    thumbnail.style.setProperty("--avatar-color", colorFor(person.id));
    thumbnail.setAttribute("aria-label", `${index === 0 ? "Основное фото" : `Фото ${index + 1}`}, ${person.name}`);
    thumbnail.setAttribute("aria-pressed", String(index === state.galleryIndex));
    thumbnail.innerHTML = `
      <span class="gallery-thumbnail-image">${photo
        ? `<img src="${escapeText(photo)}" alt="" />`
        : escapeText(initials(person.name))}</span>
      <small>${index === 0 ? "Главное" : `Фото ${index + 1}`}</small>
    `;
    elements.galleryThumbnails.append(thumbnail);
  });

  const isSelf = person.id === state.myPlayerId;
  elements.makeMainPhoto.hidden = !isSelf || state.galleryIndex === 0 || !activePhoto;
  elements.photoEditor.hidden = !isSelf;
  const additionalCount = Array.isArray(person.photos) ? person.photos.length : 0;
  elements.photoCount.textContent = `${additionalCount} / 5 дополнительных фото`;
  elements.photosFile.disabled = !isSelf || state.avatarProcessing || additionalCount >= 5;
  elements.photoEditor.classList.toggle("is-disabled", elements.photosFile.disabled);
}

async function addProfilePhotos(files, person) {
  if (!person || person.id !== state.myPlayerId) return;
  const existing = Array.isArray(person.photos) ? person.photos : [];
  const slots = Math.max(0, 5 - existing.length);
  if (slots === 0) {
    showToast("В галерее уже есть 5 дополнительных фото.");
    return;
  }
  const selectedFiles = Array.from(files).slice(0, slots);
  if (!selectedFiles.length) return;

  state.avatarProcessing = true;
  elements.photosFile.disabled = true;
  try {
    const addedPhotos = [];
    for (const file of selectedFiles) addedPhotos.push(await processAvatarFile(file));
    const previousPhotos = person.photos;
    person.photos = [...existing, ...addedPhotos];
    if (!saveState()) {
      person.photos = previousPhotos;
      return;
    }
    renderAll();
    if (state.profileId === person.id) openProfile(person.id);
    const overflow = files.length > slots ? ` Добавлено только ${slots} из выбранных фото.` : "";
    showToast(`${addedPhotos.length} фото добавлено в профиль ${person.name}.${overflow}`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не удалось добавить фото.");
  } finally {
    state.avatarProcessing = false;
    if (state.profileId === person.id) renderProfileGallery(person);
  }
}

function addActivity(message) {
  state.tickerMessages.unshift(message);
  state.tickerMessages = state.tickerMessages.slice(0, 8);
  state.tickerIndex = 0;
  renderTicker();
}

function renderTicker() {
  const message = state.tickerMessages[state.tickerIndex % state.tickerMessages.length];
  elements.activityMessage.classList.remove("ticker-in");
  void elements.activityMessage.offsetWidth;
  elements.activityMessage.textContent = message;
  elements.activityMessage.classList.add("ticker-in");
}

function renderQueue() {
  const queued = queuedPeople();
  elements.queueList.replaceChildren();
  elements.queueCount.textContent = String(queued.length).padStart(2, "0");
  elements.onlineCount.textContent = String(state.people.length).padStart(2, "0");
  elements.queueEmpty.hidden = queued.length > 0;
  elements.profileForm.classList.toggle("is-disabled", state.serverSimulation);
  elements.profileForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = state.serverSimulation;
  });
  elements.avatarFileName.textContent = state.pendingAvatar ? "Аватар выбран" : "Фото необязательно";

  queued.forEach((person, index) => {
    const row = document.createElement("div");
    row.className = "queue-person";
    row.innerHTML = `
      <button class="queue-profile" type="button" data-profile="${escapeText(person.id)}" aria-label="Открыть профиль ${escapeText(person.name)}">
        ${avatarMarkup(person, "queue-avatar")}
        <span class="queue-person-copy">
          <span class="queue-name">${escapeText(person.name)}${person.id === state.myPlayerId ? '<i class="you-tag">ВЫ</i>' : ""}</span>
          <span class="queue-status">${index === 0 ? "Следующий за столом" : "Ждёт свободное место"}</span>
        </span>
      </button>
      <button class="queue-seat" type="button" data-seat-player="${escapeText(person.id)}" ${!state.isSpinning && !state.serverSimulation && state.seats.includes(null) ? "" : "disabled"}>Сесть</button>
    `;
    elements.queueList.append(row);
  });

  elements.quickSeat.disabled = state.isSpinning || state.serverSimulation || queued.length === 0 || !state.seats.includes(null);
  elements.quickSeat.textContent = state.serverSimulation
    ? "Все 12 мест заняты"
    : queued.length
      ? `Посадить первых ${Math.min(4, queued.length, state.seats.filter((seat) => seat === null).length)}`
      : "Очередь пока пуста";
}

function renderSeats() {
  elements.tableSeats.replaceChildren();
  for (let index = 0; index < SEAT_TOTAL; index += 1) {
    const angle = (index / SEAT_TOTAL) * Math.PI * 2 - Math.PI / 2;
    const horizontalRadius = window.matchMedia("(max-width: 460px)").matches ? 37 : 41;
    const [x, y] = state.serverSimulation
      ? SERVER_SEAT_POSITIONS[index]
      : [50 + Math.cos(angle) * horizontalRadius, 50 + Math.sin(angle) * 38];
    const person = personById(state.seats[index]);
    const point = document.createElement("div");
    point.className = `seat-point${person ? " occupied" : " empty"}${!state.isSpinning && state.pair?.includes(person?.id) ? " pair-seat" : ""}`;
    point.style.left = `${x}%`;
    point.style.top = `${y}%`;
    point.innerHTML = person
      ? `<button class="seat-card" type="button" data-profile="${escapeText(person.id)}" aria-label="Профиль игрока ${escapeText(person.name)}">
          ${avatarMarkup(person, "seat-avatar")}
          <span class="seat-name">${escapeText(person.name)}${person.id === state.myPlayerId ? '<i class="you-tag">ВЫ</i>' : ""}</span>
        </button>
        <button class="seat-leave" type="button" data-leave-seat="${index}" aria-label="Освободить место ${index + 1}">×</button>`
      : `<button class="seat-card empty-seat" type="button" data-seat-index="${index}" aria-label="Занять свободное место ${index + 1}" ${state.isSpinning || state.serverSimulation ? "disabled" : ""}>
          <span class="empty-seat-mark">+</span>
          <span class="seat-name">МЕСТО ${String(index + 1).padStart(2, "0")}</span>
        </button>`;
    if (person && (state.isSpinning || state.serverSimulation)) point.querySelector(".seat-leave").disabled = true;
    elements.tableSeats.append(point);
  }

  const occupied = seatedIds().size;
  elements.seatCount.textContent = String(occupied);
  elements.tableTitle.textContent = state.serverSimulation
    ? "Серверная демо-комната"
    : occupied === 0 ? "Выберите место" : occupied === 1 ? "Первый игрок за столом" : "Компания за столом";
  const displayedRound = state.pair && state.pairResolved ? state.roundHistory.length : state.roundHistory.length + 1;
  elements.tableRound.textContent = `РАУНД ${String(displayedRound).padStart(2, "0")}`;
  if (!state.isSpinning && !state.pair) {
    elements.centerCaption.textContent = occupied < 2 ? `Для начала займите ${2 - occupied} ${occupied === 1 ? "место" : "места"}` : "Крутите бутылку и выбирайте пару";
  }
}

function renderPairCenter(first, second) {
  const bothAnswered = state.pairResolved && state.pair.every((id) => ["yes", "no"].includes(state.choices[id]));
  const bothYes = bothAnswered && state.choices[first.id] === "yes" && state.choices[second.id] === "yes";
  const heartClass = bothAnswered ? bothYes ? "whole-hearts" : "broken-hearts" : "";
  const heart = heartClass
    ? `<div class="pair-center-hearts ${heartClass}" aria-hidden="true"><span>${heartClass === "whole-hearts" ? "♥" : "💔"}</span><span>${heartClass === "whole-hearts" ? "♥" : "💔"}</span><span>${heartClass === "whole-hearts" ? "♥" : "💔"}</span></div>`
    : "";
  const renderPlayer = (person, side) => {
    const choice = state.choices[person.id];
    const status = choice === "yes" ? "Да, целую" : choice === "no" ? "Нет, не целую" : choice === "timeout" ? "Без ответа" : "";
    const arrow = side === "left" ? "→" : "←";
    return `
      <div class="pair-center-player pair-center-${side}">
        ${avatarMarkup(person, "pair-center-avatar")}
        <strong class="pair-center-name">${escapeText(person.name)}</strong>
        ${bothAnswered ? `<div class="pair-center-result answer-${choice}"><span class="pair-center-arrow" aria-hidden="true">${arrow}</span><span>${status}</span></div>` : ""}
      </div>
    `;
  };
  elements.pairCenter.innerHTML = `${renderPlayer(first, "left")}<div class="pair-center-middle">${heart}</div>${renderPlayer(second, "right")}`;
  elements.pairCenter.hidden = false;
}

function renderPair() {
  elements.pairPanel.classList.toggle("server-choice-popup", state.serverSimulation);
  if (state.isSpinning || !state.pair) {
    elements.pairCenter.hidden = true;
    elements.pairCenter.replaceChildren();
    elements.decisionOverlay.hidden = true;
    elements.centerCaption.hidden = false;
    elements.centerCaption.classList.remove("is-result");
    if (state.isSpinning) elements.centerCaption.textContent = "Случай выбирает двоих...";
    return;
  }

  const first = personById(state.pair[0]);
  const second = personById(state.pair[1]);
  if (!first || !second) {
    elements.pairCenter.hidden = true;
    elements.pairCenter.replaceChildren();
    state.pair = null;
    state.choices = {};
    state.pairResolved = false;
    elements.decisionOverlay.hidden = true;
    elements.centerCaption.hidden = false;
    return;
  }

  renderPairCenter(first, second);
  const userIsSelected = state.pair.includes(state.myPlayerId);
  elements.pairResult.textContent = state.serverSimulation
    ? state.pairResolved
      ? "Следующий раунд начнётся автоматически"
      : userIsSelected ? "Ваш личный выбор" : ""
    : "Решение пары";
  elements.pairPlayers.replaceChildren();
  elements.pairPlayers.hidden = state.pairResolved;
  elements.pairPlayers.classList.toggle("single-choice", state.serverSimulation && userIsSelected);
  const visiblePlayers = state.serverSimulation ? userIsSelected ? [personById(state.myPlayerId)] : [] : [first, second];
  visiblePlayers.filter(Boolean).forEach((person) => {
    const hasAnswered = Boolean(state.choices[person.id]);
    const card = document.createElement("div");
    card.className = "choice-card";
    card.innerHTML = `
      <div class="choice-person" role="group" aria-label="Личный выбор ${escapeText(person.name)}">
        ${avatarMarkup(person, "choice-avatar")}
        <strong>${escapeText(person.name)}</strong>
      </div>
      ${hasAnswered
        ? '<div class="choice-private" role="status">Ответ принят · выбор скрыт</div>'
        : `<div class="choice-buttons">
            <button class="choice-yes" type="button" data-choice="${escapeText(person.id)}" data-answer="yes">Да, целую</button>
            <button class="choice-no" type="button" data-choice="${escapeText(person.id)}" data-answer="no">Нет, не целую</button>
          </div>`}
    `;
    elements.pairPlayers.append(card);
  });

  if (state.pairResolved) {
    const bothYes = state.choices[first.id] === "yes" && state.choices[second.id] === "yes";
    elements.pairOutcome.className = `pair-outcome ${bothYes ? "agreed" : "declined"}`;
    elements.pairOutcome.textContent = state.pairTimedOut
      ? "Время вышло. Без двух ответов раунд закончился — готовимся к следующему."
      : bothYes
      ? "Совместное решение: оба согласны. Только по взаимному желанию 💚"
      : "Нет взаимного «Да» — всё хорошо, скоро начнётся следующий раунд.";
  }

  elements.pairOutcome.hidden = !state.pairResolved;
  elements.decisionOverlay.hidden = state.pairResolved || (state.serverSimulation && !userIsSelected);
  elements.decisionClock.hidden = !state.serverSimulation || !userIsSelected || state.isSpinning || state.pairResolved || !state.choiceDeadline;
  updateDecisionClock();
  elements.centerCaption.classList.toggle("is-result", state.pairResolved);
  if (state.pairResolved) {
    const bothYes = state.choices[first.id] === "yes" && state.choices[second.id] === "yes";
    elements.centerCaption.hidden = false;
    elements.centerCaption.textContent = state.pairTimedOut
      ? "Время вышло — следующий раунд скоро"
      : bothYes ? "Оба согласны" : "Нет взаимного «Да»";
  } else {
    elements.centerCaption.hidden = true;
  }
}

function renderHistory() {
  elements.roundHistory.hidden = state.serverSimulation;
  elements.roundHistory.replaceChildren();
  state.roundHistory.slice(-3).reverse().forEach((round) => {
    const row = document.createElement("div");
    row.className = "history-chip";
    const outcome = round.outcome === "yes" ? "оба согласны" : round.outcome === "timeout" ? "время вышло" : "крутим дальше";
    row.innerHTML = `<span>${String(round.number).padStart(2, "0")}</span><strong>${escapeText(round.names.join(" + "))}</strong><em>${outcome}</em>`;
    elements.roundHistory.append(row);
  });
}

function updateDecisionClock() {
  if (!state.serverSimulation || !state.pair?.includes(state.myPlayerId) || !state.choiceDeadline || state.pairResolved || state.isSpinning) {
    elements.decisionClock.hidden = true;
    return;
  }
  const remaining = Math.max(0, state.choiceDeadline - Date.now());
  elements.decisionSeconds.textContent = String(Math.ceil(remaining / 1000)).padStart(2, "0");
  elements.decisionClock.hidden = false;
  elements.decisionClock.classList.toggle("is-urgent", remaining <= 1000);
}

function renderControls() {
  const occupied = seatedIds().size;
  const needsDecision = state.pair && !state.pairResolved;
  elements.spinButton.disabled = state.serverSimulation || state.isSpinning || occupied < 2 || needsDecision;
  if (state.serverSimulation) {
    elements.spinLabel.textContent = "Следующий раунд после решения пары";
  } else if (state.isSpinning) {
    elements.spinLabel.textContent = "Бутылка выбирает пару...";
  } else if (occupied < 2) {
    elements.spinLabel.textContent = `Нужно минимум 2 игрока (${occupied}/2)`;
  } else if (needsDecision) {
    elements.spinLabel.textContent = "Сначала дождитесь двух ответов";
  } else {
    elements.spinLabel.textContent = state.roundHistory.length ? "Крутить ещё раз" : "Крутить бутылку";
  }
  elements.centerCaption.classList.toggle("is-spinning", state.isSpinning);
  elements.tableFootnote.innerHTML = state.serverSimulation
    ? `<span class="key-hint">ОТВЕТИТЬ НУЖНО ЗА ${SERVER_CHOICE_WINDOW_MS / 1000} СЕКУНД</span><span class="footnote-divider"></span><span>Результат только общий</span>`
    : state.pair && !state.pairResolved
    ? '<span class="key-hint">НУЖНЫ ДВА ОТВЕТА</span><span class="footnote-divider"></span><span>Согласие нужно от обоих</span>'
    : '<span class="key-hint">ОБА МОГУТ СКАЗАТЬ «НЕТ»</span><span class="footnote-divider"></span><span>Решение каждого — только его собственное</span>';
  elements.serverLiveBadge.hidden = !state.serverSimulation;
  elements.serverLiveBadge.innerHTML = state.serverSimulation ? "<i></i> СЕРВЕРНАЯ СИМУЛЯЦИЯ · 12 ИГРОКОВ" : "";
  elements.resetRoom.hidden = state.serverSimulation;
  elements.queueToggle.hidden = state.serverSimulation;
  if (state.serverSimulation) elements.queueBackdrop.hidden = true;
  elements.roomModeLabel.textContent = state.serverSimulation ? "СЕРВЕРНАЯ СИМУЛЯЦИЯ" : "ВАША КОМНАТА";
  elements.roomIntroCopy.textContent = state.serverSimulation
    ? "Все 12 мест заняты. После решений пары следующий раунд начнётся автоматически."
    : "Займите место, знакомьтесь и крутите бутылку. Любой ответ — только по желанию.";
  document.body.classList.toggle("server-simulation", state.serverSimulation);
}

function renderMessages(container, messages, ownId) {
  container.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";
    empty.textContent = "Пока тихо. Начните разговор 🙂";
    container.append(empty);
    return;
  }

  messages.forEach((message) => {
    const mine = message.senderId === ownId;
    const sender = personById(message.senderId);
    const item = document.createElement("article");
    item.className = `chat-message${mine ? " mine" : ""}`;
    item.innerHTML = `
      ${mine || !sender ? "" : avatarMarkup(sender, "message-avatar")}
      <div class="message-main">
        <div class="message-meta"><strong>${mine ? "Вы" : escapeText(message.senderName)}</strong><time>${new Date(message.time).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })}</time></div>
        <p>${escapeText(message.text)}</p>
      </div>
    `;
    container.append(item);
  });
  container.scrollTop = container.scrollHeight;
}

function startedConversations() {
  return state.people
    .filter((person) => person.id !== state.myPlayerId)
    .filter((person) => Array.isArray(state.dmMessages[person.id]) &&
      state.dmMessages[person.id].some((message) => message && message.senderId === state.myPlayerId))
    .sort((a, b) => Number(state.friends.has(b.id)) - Number(state.friends.has(a.id)));
}

function renderConversationList() {
  const people = startedConversations();
  elements.conversationList.replaceChildren();
  if (!people.length) {
    elements.conversationList.innerHTML = '<div class="chat-empty">Личных переписок пока нет. Они появятся после отправки первого сообщения.</div>';
    return;
  }

  people.forEach((person) => {
    const messages = state.dmMessages[person.id] || [];
    const latest = messages[messages.length - 1];
    const button = document.createElement("button");
    button.className = `conversation-row${person.id === state.activeDmId ? " selected" : ""}`;
    button.type = "button";
    button.dataset.openDm = person.id;
    button.innerHTML = `
      ${avatarMarkup(person, "conversation-avatar")}
      <span class="conversation-copy">
        <span class="conversation-name">${escapeText(person.name)}${state.friends.has(person.id) ? '<i class="friend-star">★</i>' : ""}</span>
        <span class="conversation-preview">${escapeText(latest.text)}</span>
      </span>
      <span class="conversation-arrow">›</span>
    `;
    elements.conversationList.append(button);
  });
}

function renderFriendGraph() {
  elements.friendsRoster.replaceChildren();
  const friends = state.people.filter((person) => state.friends.has(person.id));
  if (!friends.length) {
    elements.friendsRoster.innerHTML = '<div class="chat-empty">Вы пока никого не добавили в друзья. Откройте профиль игрока, чтобы добавить его.</div>';
    return;
  }
  friends.forEach((person) => {
    const row = document.createElement("article");
    row.className = "friend-network-card";
    row.innerHTML = `
      <button class="friend-owner" type="button" data-profile="${escapeText(person.id)}">
        ${avatarMarkup(person, "friend-owner-avatar")}
        <span>${escapeText(person.name)}<small>Вы добавили этого игрока</small></span>
      </button>
    `;
    elements.friendsRoster.append(row);
  });
}

function renderChat() {
  elements.chatTabs.forEach((tab) => {
    const active = tab.dataset.tab === state.activeTab;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  elements.globalView.hidden = state.activeTab !== "global";
  elements.privateView.hidden = state.activeTab !== "private";
  elements.friendsView.hidden = state.activeTab !== "friends";
  renderMessages(elements.globalMessages, state.roomMessages, state.myPlayerId);
  renderConversationList();
  renderFriendGraph();

  const activeContact = personById(state.activeDmId);
  elements.dmInbox.hidden = Boolean(activeContact);
  elements.dmThread.hidden = !activeContact;
  if (activeContact) {
    elements.dmContact.innerHTML = `
      <button class="dm-contact-avatar" type="button" data-profile="${escapeText(activeContact.id)}" style="--avatar-color:${colorFor(activeContact.id)}">${avatarContents(activeContact)}</button>
      <button class="dm-contact-name" type="button" data-profile="${escapeText(activeContact.id)}">${escapeText(activeContact.name)} <span>${state.friends.has(activeContact.id) ? "★ Друг" : "В комнате"}</span></button>
    `;
    renderMessages(elements.dmMessages, state.dmMessages[activeContact.id] || [], state.myPlayerId);
  }

  const conversationCount = startedConversations().length;
  elements.dmCount.textContent = conversationCount ? `· ${conversationCount}` : "";
}

function renderAll() {
  renderQueue();
  renderSeats();
  renderPair();
  renderHistory();
  renderChat();
  renderControls();
}

function enqueueProfile(name, about, avatar = state.pendingAvatar) {
  if (state.serverSimulation) return;
  if (state.avatarProcessing) {
    showToast("Подождите, пока аватар будет подготовлен.");
    return;
  }
  const cleanName = name.trim().replace(/\s+/g, " ").slice(0, 18);
  if (!cleanName) return;
  if (state.people.some((person) => person.name.toLocaleLowerCase("ru") === cleanName.toLocaleLowerCase("ru"))) {
    showToast("Такое имя уже есть в комнате.");
    return;
  }
  if (state.people.length >= SEAT_TOTAL + 24) {
    showToast("В демо-комнате закончились профили.");
    return;
  }
  const person = { id: safeId(), name: cleanName, about: about.trim().slice(0, 64), avatar, createdAt: Date.now() };
  state.people.push(person);
  state.friendGraph[person.id] = [];
  state.myPlayerId = person.id;
  state.pendingAvatar = "";
  elements.profileFile.value = "";
  const saved = saveState();
  renderAll();
  addActivity(`${person.name} встал(а) в очередь`);
  elements.profileName.value = "";
  elements.profileAbout.value = "";
  showToast(saved
    ? `${person.name}, вы в очереди. Выберите свободное место.`
    : `${person.name} добавлен(а) на эту вкладку, но браузеру не удалось сохранить профиль.`);
}

function seatPlayer(playerId, targetIndex = null) {
  if (state.isSpinning || state.serverSimulation) return;
  const person = personById(playerId);
  const seatIndex = targetIndex === null ? state.seats.indexOf(null) : targetIndex;
  if (!person || state.seats.includes(playerId)) return;
  if (seatIndex < 0 || seatIndex >= SEAT_TOTAL || state.seats[seatIndex] !== null) {
    showToast("Свободных мест сейчас нет.");
    return;
  }
  state.seats[seatIndex] = playerId;
  saveState();
  renderAll();
  addActivity(`${person.name} занял(а) место за столом`);
}

function quickSeat() {
  if (state.isSpinning || state.serverSimulation) return;
  const queued = queuedPeople();
  let placed = 0;
  queued.slice(0, 4).forEach((person) => {
    const index = state.seats.indexOf(null);
    if (index >= 0) {
      state.seats[index] = person.id;
      placed += 1;
    }
  });
  if (placed) {
    saveState();
    renderAll();
    addActivity(`${placed} игрока присоединились к столу`);
  }
}

function leaveSeat(index) {
  if (state.isSpinning || state.serverSimulation) return;
  const id = state.seats[index];
  const person = personById(id);
  if (!person) return;
  state.seats[index] = null;
  if (state.pair?.includes(id)) {
    state.pair = null;
    state.choices = {};
    state.pairResolved = false;
  }
  saveState();
  renderAll();
  addActivity(`${person.name} освободил(а) место`);
}

function openProfile(id) {
  const person = personById(id);
  if (!person) return;
  state.profileId = id;
  state.galleryIndex = 0;
  elements.modalName.textContent = person.name;
  elements.modalAbout.textContent = person.about || "Пока ничего не рассказал(а) о себе.";
  elements.editProfileName.value = person.name;
  elements.editProfileAbout.value = person.about || "";
  elements.profileEdit.hidden = person.id !== state.myPlayerId;
  renderProfileGallery(person);
  const friends = (state.friendGraph[id] || []).map(personById).filter(Boolean);
  elements.modalFriends.innerHTML = friends.length
    ? `<span class="profile-friends-label">ДРУЗЬЯ ИГРОКА</span><div class="profile-friends-list">${friends.map((friend) => `<button type="button" class="profile-friend" data-profile="${escapeText(friend.id)}">${avatarMarkup(friend, "profile-friend-avatar")}<span>${escapeText(friend.name)}</span></button>`).join("")}</div>`
    : '<span class="profile-friends-label">ДРУЗЬЯ ИГРОКА</span><span class="profile-friends-empty">Пока нет добавленных друзей</span>';
  const seatIndex = state.seats.indexOf(person.id);
  elements.modalFacts.textContent = seatIndex >= 0
    ? `За столом · место ${String(seatIndex + 1).padStart(2, "0")}${person.id === state.myPlayerId ? " · это вы" : ""}`
    : `${person.id === state.myPlayerId ? "Вы в очереди" : "Ждёт свободное место"}`;
  const isSelf = person.id === state.myPlayerId;
  elements.friendButton.disabled = isSelf;
  elements.profileMessage.disabled = isSelf;
  elements.friendButton.textContent = isSelf ? "Это вы" : state.friends.has(id) ? "✓ Уже в друзьях" : "＋ Добавить в друзья";
  elements.profileMessage.textContent = isSelf ? "Ваш профиль" : "Написать";
  elements.friendButton.classList.toggle("is-friend", state.friends.has(id));
  elements.profileBackdrop.hidden = false;
  elements.modalClose.focus();
}

function closeProfile() {
  elements.profileBackdrop.hidden = true;
  state.profileId = null;
}

function makeGalleryPhotoMain() {
  const person = personById(state.profileId);
  if (!person || person.id !== state.myPlayerId || state.galleryIndex === 0) return;
  const photoIndex = state.galleryIndex - 1;
  const photo = person.photos?.[photoIndex];
  if (!photo || !validAvatar(photo)) return;
  const previousAvatar = person.avatar;
  person.avatar = photo;
  if (previousAvatar) person.photos[photoIndex] = previousAvatar;
  else person.photos.splice(photoIndex, 1);
  if (!saveState()) {
    if (previousAvatar) person.photos[photoIndex] = photo;
    else person.photos.splice(photoIndex, 0, photo);
    person.avatar = previousAvatar;
    return;
  }
  state.galleryIndex = 0;
  renderAll();
  openProfile(person.id);
  showToast(`${person.name}: главное фото обновлено.`);
}

function openQueue() {
  if (state.serverSimulation) return;
  elements.queueBackdrop.hidden = false;
  elements.profileName.focus();
}

function closeQueue() {
  elements.queueBackdrop.hidden = true;
}

function saveOwnProfile(event) {
  event.preventDefault();
  const person = personById(state.myPlayerId);
  if (!person) return;
  const name = elements.editProfileName.value.trim().replace(/\s+/g, " ").slice(0, 18);
  const about = elements.editProfileAbout.value.trim().slice(0, 64);
  if (!name) {
    showToast("Укажите имя для профиля.");
    elements.editProfileName.focus();
    return;
  }
  if (state.people.some((other) => other.id !== person.id && other.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"))) {
    showToast("Такое имя уже занято в комнате.");
    elements.editProfileName.focus();
    return;
  }
  const previous = { name: person.name, about: person.about };
  person.name = name;
  person.about = about;
  if (!saveState()) {
    person.name = previous.name;
    person.about = previous.about;
    return;
  }
  renderAll();
  openProfile(person.id);
  showToast("Профиль сохранён в этом браузере.");
}

function openDm(id) {
  const person = personById(id);
  if (!person) return;
  if (id === state.myPlayerId) {
    showToast("Это ваш профиль.");
    return;
  }
  state.activeDmId = id;
  state.activeTab = "private";
  closeProfile();
  renderChat();
  elements.dmMessage.focus();
}

function sendMessage(text, recipientId = null) {
  const cleanText = text.trim();
  const sender = personById(state.myPlayerId);
  if (!sender) {
    showToast("Сначала создайте профиль в окне «Профиль и очередь».");
    openQueue();
    return false;
  }
  if (!cleanText) return false;
  const message = { id: safeId(), senderId: sender.id, senderName: sender.name, text: cleanText.slice(0, 240), time: Date.now() };
  if (recipientId) {
    state.dmMessages[recipientId] = [...(state.dmMessages[recipientId] || []), message].slice(-60);
  } else {
    state.roomMessages.push(message);
    state.roomMessages = state.roomMessages.slice(-80);
  }
  saveState();
  renderChat();

  const replyId = recipientId || state.seats.find((id) => id && id !== sender.id);
  const replyTo = personById(replyId);
  if (replyTo && replyTo.id !== sender.id && (replyTo.id.startsWith("demo-") || replyTo.id.startsWith("server-"))) {
    window.setTimeout(() => {
      const reply = {
        id: safeId(),
        senderId: replyTo.id,
        senderName: replyTo.name,
        text: replyLines[Math.floor(Math.random() * replyLines.length)],
        time: Date.now()
      };
      if (recipientId) {
        state.dmMessages[recipientId] = [...(state.dmMessages[recipientId] || []), reply].slice(-60);
      } else {
        state.roomMessages.push(reply);
        state.roomMessages = state.roomMessages.slice(-80);
      }
      saveState();
      renderChat();
    }, 900);
  }
  return true;
}

function startSpin({ automatic = false } = {}) {
  if (automatic) {
    if (!state.serverSimulation || state.isSpinning || (state.pair && !state.pairResolved)) return;
  } else if (state.serverSimulation || state.isSpinning || seatedIds().size < 2 || (state.pair && !state.pairResolved)) {
    return;
  }

  window.clearTimeout(state.cycleTimer);
  state.cycleTimer = null;
  clearBotChoiceTimers();
  const seated = state.seats.filter(Boolean);
  const allPairs = [];
  for (let first = 0; first < seated.length; first += 1) {
    for (let second = first + 1; second < seated.length; second += 1) {
      allPairs.push([seated[first], seated[second]]);
    }
  }
  const freshPairs = allPairs.filter((pair) => !state.lastPair.length || !state.lastPair.every((id) => pair.includes(id)));
  const pairPool = freshPairs.length ? freshPairs : allPairs;
  const pair = pairPool[Math.floor(Math.random() * pairPool.length)];
  state.pair = pair;
  state.choices = {};
  state.pairResolved = false;
  state.pairTimedOut = false;
  state.choiceDeadline = null;
  state.isSpinning = true;
  const firstSeatIndex = state.seats.indexOf(pair[0]);
  const targetAngle = (firstSeatIndex / SEAT_TOTAL) * 360 + 15;
  const currentAngle = ((state.rotation % 360) + 360) % 360;
  state.rotation += 360 * 5 + ((targetAngle - currentAngle + 360) % 360);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const spinDuration = reducedMotion ? 150 : automatic ? SERVER_SPIN_ANIMATION_MS : 4100;
  elements.bottle.style.transform = `translateX(-50%) rotate(${state.rotation}deg)`;
  elements.bottle.style.transitionDuration = `${spinDuration - 50}ms`;
  renderAll();
  state.spinTimer = window.setTimeout(() => {
    if (automatic && !state.serverSimulation) return;
    state.isSpinning = false;
    if (automatic) {
      state.choiceDeadline = Date.now() + SERVER_CHOICE_WINDOW_MS;
      state.decisionTimer = window.setTimeout(finishServerTimeout, SERVER_CHOICE_WINDOW_MS);
    }
    renderAll();
    const first = personById(pair[0]);
    const second = personById(pair[1]);
    if (first && second) addActivity(`Бутылочка выбрала ${first.name} и ${second.name}`);
    if (automatic) scheduleServerBotChoices();
  }, spinDuration);
}

function stopDecisionTimer() {
  window.clearTimeout(state.decisionTimer);
  state.decisionTimer = null;
  state.choiceDeadline = null;
}

function clearBotChoiceTimers() {
  state.botChoiceTimers.forEach((timer) => window.clearTimeout(timer));
  state.botChoiceTimers = [];
}

function scheduleServerBotChoices() {
  clearBotChoiceTimers();
  if (!state.serverSimulation || !state.pair) return;
  const botIds = state.pair.filter((id) => id !== state.myPlayerId);
  const userIsSelected = state.pair.includes(state.myPlayerId);
  botIds.forEach((id, index) => {
    const delay = userIsSelected
      ? SERVER_BOT_RESPONSE_DELAY_MS
      : SERVER_BOT_RESPONSE_DELAY_MS + index * 500;
    const timer = window.setTimeout(() => {
      if (!state.serverSimulation || !state.pair?.includes(id) || state.pairResolved || state.choices[id]) return;
      state.choices[id] = Math.random() < 0.5 ? "yes" : "no";
      if (!recordPairOutcome()) renderAll();
    }, delay);
    state.botChoiceTimers.push(timer);
  });
}

function finishServerTimeout() {
  if (!state.serverSimulation || !state.pair || state.pairResolved) return;
  state.pair.forEach((id) => {
    if (!state.choices[id]) state.choices[id] = "timeout";
  });
  state.pairTimedOut = true;
  recordPairOutcome();
}

function recordPairOutcome() {
  if (!state.pair || state.pairResolved || !state.pair.every((id) => state.choices[id])) return false;
  const first = personById(state.pair[0]);
  const second = personById(state.pair[1]);
  const bothYes = state.choices[first.id] === "yes" && state.choices[second.id] === "yes";
  state.pairResolved = true;
  state.lastPair = [...state.pair];
  state.roundHistory.push({
    number: state.roundHistory.length + 1,
    names: [first.name, second.name],
    outcome: state.pairTimedOut ? "timeout" : bothYes ? "yes" : "no"
  });
  state.roundHistory = state.roundHistory.slice(-30);
  stopDecisionTimer();
  clearBotChoiceTimers();
  saveState();
  renderAll();
  addActivity(state.pairTimedOut
    ? "Время пары вышло — следующий раунд скоро начнётся"
    : bothYes ? "Пара пришла к общему согласию" : "Пара завершила раунд без взаимного согласия");
  if (state.serverSimulation) {
    state.cycleTimer = window.setTimeout(() => startSpin({ automatic: true }), SERVER_RESULT_DISPLAY_MS);
  }
  return true;
}

function answerChoice(playerId, answer) {
  if (!state.pair || state.isSpinning || state.pairResolved || !state.pair.includes(playerId) ||
      (state.serverSimulation && playerId !== state.myPlayerId) ||
      !["yes", "no"].includes(answer) || state.choices[playerId]) return;
  state.choices[playerId] = answer;
  if (!recordPairOutcome()) renderAll();
}

function resetRoom() {
  if (state.serverSimulation) {
    showToast("Вернитесь в свою комнату, чтобы сбросить места.");
    return;
  }
  if (state.isSpinning) {
    showToast("Подождите, пока бутылочка остановится.");
    return;
  }
  stopDecisionTimer();
  state.seats = Array(SEAT_TOTAL).fill(null);
  state.pair = null;
  state.choices = {};
  state.pairResolved = false;
  state.pairTimedOut = false;
  state.lastPair = [];
  state.roundHistory = [];
  state.rotation = 0;
  elements.bottle.style.transition = "none";
  elements.bottle.style.transform = "translateX(-50%) rotate(0deg)";
  requestAnimationFrame(() => requestAnimationFrame(() => { elements.bottle.style.transition = ""; }));
  saveState();
  renderAll();
  addActivity("Стол сброшен — можно занимать места заново");
}

function captureRoomState() {
  return {
    people: state.people,
    seats: state.seats,
    myPlayerId: state.myPlayerId,
    friends: state.friends,
    friendGraph: state.friendGraph,
    roomMessages: state.roomMessages,
    dmMessages: state.dmMessages,
    activeTab: state.activeTab,
    activeDmId: state.activeDmId,
    pair: state.pair,
    choices: state.choices,
    pairResolved: state.pairResolved,
    pairTimedOut: state.pairTimedOut,
    lastPair: state.lastPair,
    roundHistory: state.roundHistory,
    rotation: state.rotation,
    tickerMessages: state.tickerMessages,
    tickerIndex: state.tickerIndex,
    pendingAvatar: state.pendingAvatar
  };
}

function enterServerSimulation() {
  if (state.serverSimulation) return;
  if (state.avatarProcessing) {
    showToast("Подождите, пока аватар будет подготовлен.");
    return;
  }
  if (state.isSpinning) {
    showToast("Дождитесь остановки бутылочки перед запуском симуляции.");
    return;
  }
  if (!state.myPlayerId || !personById(state.myPlayerId)) {
    const profile = {
      id: safeId(),
      name: "Игрок",
      about: "Ваш профиль в комнате.",
      avatar: "",
      photos: [],
      createdAt: Date.now()
    };
    state.people.push(profile);
    state.myPlayerId = profile.id;
    state.friendGraph[profile.id] = [];
  }
  saveState();
  const currentProfile = personById(state.myPlayerId);
  state.roomSnapshot = captureRoomState();
  state.serverSimulation = true;
  state.people = createServerPeople(currentProfile);
  state.seats = state.people.map((person) => person.id);
  state.serverFriends = new Set([...state.serverFriends].filter((id) => state.people.some((person) => person.id === id)));
  state.friends = state.serverFriends;
  state.friendGraph = cleanedFriendGraph(serverFriendGraphFor(state.myPlayerId), state.people);
  state.friendGraph[state.myPlayerId] = [...state.friends];
  state.roomMessages = [
    { id: safeId(), senderId: "server-nika", senderName: "Ника", text: "Всем привет! Кто готов к первому раунду?", time: Date.now() - 150000 },
    { id: safeId(), senderId: "server-lev", senderName: "Лев", text: "Уже за столом, давайте крутить 🙂", time: Date.now() - 80000 }
  ];
  state.dmMessages = state.serverDmMessages;
  state.activeTab = "global";
  state.activeDmId = null;
  state.profileId = null;
  state.pair = null;
  state.choices = {};
  state.pairResolved = false;
  state.pairTimedOut = false;
  state.lastPair = [];
  state.roundHistory = [];
  state.rotation = 0;
  state.isSpinning = false;
  state.choiceDeadline = null;
  state.tickerMessages = [
    "12 игроков подключились к серверной демо-комнате",
    "Решать может только игрок, выбранный бутылочкой",
    "Следующий раунд начнётся после решений пары"
  ];
  state.tickerIndex = 0;
  elements.profileBackdrop.hidden = true;
  elements.queueBackdrop.hidden = true;
  elements.resetRoom.hidden = true;
  renderAll();
  state.countdownTimer = window.setInterval(updateDecisionClock, 100);
  startSpin({ automatic: true });
}

elements.profileForm.addEventListener("submit", (event) => {
  event.preventDefault();
  enqueueProfile(elements.profileName.value, elements.profileAbout.value);
});

elements.profileEdit.addEventListener("submit", saveOwnProfile);

elements.profileFile.addEventListener("change", async () => {
  const file = elements.profileFile.files[0];
  if (!file) return;
  const submitButton = elements.profileForm.querySelector(".join-queue-button");
  state.avatarProcessing = true;
  submitButton.disabled = true;
  try {
    state.pendingAvatar = await processAvatarFile(file);
    elements.avatarFileName.textContent = file.name;
    showToast("Аватар уменьшен и готов к сохранению в профиле.");
  } catch (error) {
    elements.profileFile.value = "";
    state.pendingAvatar = "";
    elements.avatarFileName.textContent = "Фото необязательно";
    showToast(error instanceof Error ? error.message : "Не удалось загрузить аватар.");
  } finally {
    state.avatarProcessing = false;
    submitButton.disabled = state.serverSimulation;
  }
});

elements.photosFile.addEventListener("change", async () => {
  const files = elements.photosFile.files;
  const person = personById(state.profileId);
  if (files.length && person && person.id === state.myPlayerId) await addProfilePhotos(files, person);
  elements.photosFile.value = "";
});

elements.queueList.addEventListener("click", (event) => {
  const profileButton = event.target.closest("[data-profile]");
  const seatButton = event.target.closest("[data-seat-player]");
  if (profileButton) openProfile(profileButton.dataset.profile);
  else if (seatButton) seatPlayer(seatButton.dataset.seatPlayer);
});

elements.tableSeats.addEventListener("click", (event) => {
  const leaveButton = event.target.closest("[data-leave-seat]");
  const profileButton = event.target.closest("[data-profile]");
  const emptySeatButton = event.target.closest("[data-seat-index]");
  if (leaveButton) leaveSeat(Number(leaveButton.dataset.leaveSeat));
  else if (profileButton) openProfile(profileButton.dataset.profile);
  else if (emptySeatButton) {
    const queued = queuedPeople();
    if (!queued.length) {
      showToast("Сначала создайте профиль в окне «Профиль и очередь».");
      openQueue();
      return;
    }
    seatPlayer(queued[0].id, Number(emptySeatButton.dataset.seatIndex));
  }
});

elements.quickSeat.addEventListener("click", quickSeat);
elements.spinButton.addEventListener("click", startSpin);
elements.resetRoom.addEventListener("click", resetRoom);

elements.pairPlayers.addEventListener("click", (event) => {
  const button = event.target.closest("[data-choice]");
  if (button) answerChoice(button.dataset.choice, button.dataset.answer);
});

elements.chatTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    state.activeTab = tab.dataset.tab;
    renderChat();
  });
});

elements.globalMessageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (sendMessage(elements.globalMessage.value)) elements.globalMessage.value = "";
});

elements.dmMessageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.activeDmId && sendMessage(elements.dmMessage.value, state.activeDmId)) elements.dmMessage.value = "";
});

elements.conversationList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-open-dm]");
  if (button) {
    state.activeDmId = button.dataset.openDm;
    renderChat();
  }
});

elements.dmBack.addEventListener("click", () => {
  state.activeDmId = null;
  renderChat();
});

elements.privateView.addEventListener("click", (event) => {
  const profileButton = event.target.closest("[data-profile]");
  if (profileButton) openProfile(profileButton.dataset.profile);
});

elements.friendsRoster.addEventListener("click", (event) => {
  const profileButton = event.target.closest("[data-profile]");
  if (profileButton) openProfile(profileButton.dataset.profile);
});

elements.modalFriends.addEventListener("click", (event) => {
  const profileButton = event.target.closest("[data-profile]");
  if (profileButton) openProfile(profileButton.dataset.profile);
});

elements.profileBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.profileBackdrop) closeProfile();
});
elements.modalClose.addEventListener("click", closeProfile);
elements.queueToggle.addEventListener("click", openQueue);
elements.queueClose.addEventListener("click", closeQueue);
elements.queueBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.queueBackdrop) closeQueue();
});
elements.galleryPrev.addEventListener("click", () => {
  const person = personById(state.profileId);
  if (!person) return;
  const total = galleryPhotos(person).length;
  state.galleryIndex = (state.galleryIndex - 1 + total) % total;
  renderProfileGallery(person);
});
elements.galleryNext.addEventListener("click", () => {
  const person = personById(state.profileId);
  if (!person) return;
  const total = galleryPhotos(person).length;
  state.galleryIndex = (state.galleryIndex + 1) % total;
  renderProfileGallery(person);
});
elements.galleryThumbnails.addEventListener("click", (event) => {
  const button = event.target.closest("[data-gallery-index]");
  const person = personById(state.profileId);
  if (!button || !person) return;
  state.galleryIndex = Number(button.dataset.galleryIndex);
  renderProfileGallery(person);
});
elements.makeMainPhoto.addEventListener("click", makeGalleryPhotoMain);
elements.friendButton.addEventListener("click", () => {
  if (!state.profileId || state.profileId === state.myPlayerId) return;
  if (state.friends.has(state.profileId)) {
    state.friends.delete(state.profileId);
    if (state.myPlayerId) state.friendGraph[state.myPlayerId] = (state.friendGraph[state.myPlayerId] || []).filter((id) => id !== state.profileId);
    showToast("Игрок удалён из друзей.");
  } else {
    state.friends.add(state.profileId);
    if (state.myPlayerId && !(state.friendGraph[state.myPlayerId] || []).includes(state.profileId)) {
      state.friendGraph[state.myPlayerId] = [...(state.friendGraph[state.myPlayerId] || []), state.profileId];
    }
    showToast("Добавлено в друзья.");
  }
  saveState();
  renderChat();
  openProfile(state.profileId);
});
elements.profileMessage.addEventListener("click", () => {
  if (state.profileId) openDm(state.profileId);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.profileBackdrop.hidden) closeProfile();
  else if (event.key === "Escape" && !elements.queueBackdrop.hidden) closeQueue();
});

restoreState();
enterServerSimulation();
renderTicker();
state.tickerTimer = window.setInterval(() => {
  state.tickerIndex = (state.tickerIndex + 1) % state.tickerMessages.length;
  renderTicker();
}, 4200);
