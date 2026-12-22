import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function createDatabase(databasePath) {
  const resolvedPath = resolve(databasePath);
  mkdirSync(dirname(resolvedPath), { recursive: true });

  const db = new Database(resolvedPath);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      about TEXT NOT NULL DEFAULT '',
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      main_photo_id TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mime TEXT NOT NULL,
      body BLOB NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS photos_user_idx ON photos(user_id, created_at);

    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      created_by TEXT NOT NULL REFERENCES users(id),
      rotation REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_members (
      room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index < 12),
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (room_code, user_id),
      UNIQUE (room_code, seat_index)
    );

    CREATE TABLE IF NOT EXISTS room_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS room_messages_room_idx ON room_messages(room_code, id);

    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, friend_id),
      CHECK (user_id <> friend_id)
    );

    CREATE TABLE IF NOT EXISTS dm_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK (sender_id <> recipient_id)
    );
    CREATE INDEX IF NOT EXISTS dm_pair_idx ON dm_messages(sender_id, recipient_id, id);

    CREATE TABLE IF NOT EXISTS rounds (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      first_user_id TEXT NOT NULL REFERENCES users(id),
      second_user_id TEXT NOT NULL REFERENCES users(id),
      phase TEXT NOT NULL CHECK (phase IN ('spinning', 'choosing', 'result', 'timed_out')),
      spin_started_at INTEGER NOT NULL,
      spin_ends_at INTEGER NOT NULL,
      choice_deadline INTEGER,
      result_ends_at INTEGER,
      rotation_from REAL NOT NULL,
      rotation_to REAL NOT NULL,
      first_seat_index INTEGER CHECK (first_seat_index IS NULL OR first_seat_index BETWEEN 0 AND 11),
      second_seat_index INTEGER CHECK (second_seat_index IS NULL OR second_seat_index BETWEEN 0 AND 11),
      first_choice TEXT CHECK (first_choice IN ('yes', 'no') OR first_choice IS NULL),
      second_choice TEXT CHECK (second_choice IN ('yes', 'no') OR second_choice IS NULL),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rounds_room_idx ON rounds(room_code, created_at DESC);
  `);

  const roundColumns = new Set(db.pragma("table_info(rounds)").map((column) => column.name));
  if (!roundColumns.has("first_seat_index")) {
    db.exec("ALTER TABLE rounds ADD COLUMN first_seat_index INTEGER");
  }
  if (!roundColumns.has("second_seat_index")) {
    db.exec("ALTER TABLE rounds ADD COLUMN second_seat_index INTEGER");
  }
  db.exec(`
    UPDATE rounds
    SET first_seat_index = (
      SELECT seat_index FROM room_members
      WHERE room_code = rounds.room_code AND user_id = rounds.first_user_id
    )
    WHERE first_seat_index IS NULL;
    UPDATE rounds
    SET second_seat_index = (
      SELECT seat_index FROM room_members
      WHERE room_code = rounds.room_code AND user_id = rounds.second_user_id
    )
    WHERE second_seat_index IS NULL;
  `);

  return db;
}
