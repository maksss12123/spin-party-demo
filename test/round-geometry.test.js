import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  angularDistance,
  bearingFromCenter,
  mapLogicalRotationToVisual,
  normalizeDegrees,
  ROOM_SEAT_ASSIGNMENT_ORDER,
  rotationEndingAt,
  seatAngle,
  selectBottleTargets,
  targetsAtAngle
} from "../round-geometry.js";
import { createDatabase } from "../server/db.js";

const allSeats = Array.from({ length: 12 }, (_, seatIndex) => ({
  userId: `player-${seatIndex}`,
  seatIndex
}));

test("new members are seated in opposing pairs", () => {
  assert.equal(ROOM_SEAT_ASSIGNMENT_ORDER.length, 12);
  assert.equal(new Set(ROOM_SEAT_ASSIGNMENT_ORDER).size, 12);
  for (let index = 0; index < ROOM_SEAT_ASSIGNMENT_ORDER.length; index += 2) {
    assert.equal(
      Math.abs(ROOM_SEAT_ASSIGNMENT_ORDER[index] - ROOM_SEAT_ASSIGNMENT_ORDER[index + 1]),
      6
    );
  }
});

test("bottle targets follow seat geometry across angle wrap and both table sides", () => {
  const cases = [-1, 0, 1, 29, 30, 89, 90, 179, 180, 270, 359, 360];
  for (const angle of cases) {
    const targets = targetsAtAngle(allSeats, angle);
    assert.ok(angularDistance(angle, seatAngle(targets.first.seatIndex)) <= 15);
    assert.ok(angularDistance(angle + 180, seatAngle(targets.second.seatIndex)) <= 15);
    assert.deepEqual(targets.targetSeatIndices, [
      targets.first.seatIndex,
      targets.second.seatIndex
    ]);
    assert.equal(targets.targetAngle, seatAngle(targets.first.seatIndex));
  }
});

test("selected IDs and target seats derive from the same final bottle angle", () => {
  const oppositeSeats = allSeats.filter((member) => member.seatIndex % 2 === 0);
  const selected = selectBottleTargets(oppositeSeats, null, () => 0);
  assert.ok(selected);
  assert.deepEqual(selected.targetSeatIndices, [
    selected.first.seatIndex,
    selected.second.seatIndex
  ]);
  assert.equal(selected.targetAngle, seatAngle(selected.first.seatIndex));
  assert.equal(
    angularDistance(selected.targetAngle + 180, seatAngle(selected.second.seatIndex)),
    0
  );
  const derivedAtFinalAngle = targetsAtAngle(oppositeSeats, selected.targetAngle);
  assert.deepEqual(
    [derivedAtFinalAngle.first.userId, derivedAtFinalAngle.second.userId],
    [selected.first.userId, selected.second.userId]
  );
});

test("target selection avoids the previous pair when a geometric alternative exists", () => {
  const selected = selectBottleTargets(allSeats, {
    first_user_id: "player-0",
    second_user_id: "player-6"
  }, () => 0);
  assert.ok(selected);
  assert.notDeepEqual(
    new Set([selected.first.userId, selected.second.userId]),
    new Set(["player-0", "player-6"])
  );
});

test("target accuracy takes priority over avoiding a pair when it is the only aligned pair", () => {
  const activeSeats = [0, 3, 6].map((seatIndex) => allSeats[seatIndex]);
  const selected = selectBottleTargets(activeSeats, {
    first_user_id: "player-0",
    second_user_id: "player-6"
  }, () => 0);
  assert.ok(selected);
  assert.deepEqual(
    new Set([selected.first.userId, selected.second.userId]),
    new Set(["player-0", "player-6"])
  );
  assert.equal(
    angularDistance(selected.targetAngle + 180, seatAngle(selected.second.seatIndex)),
    0
  );
});

test("rotation reaches the target bearing after full turns, including 0/360 transitions", () => {
  for (const rotationFrom of [0, 29, 359, 360, 2719]) {
    for (const target of [0, 1, 90, 180, 270, 359]) {
      const rotationTo = rotationEndingAt(rotationFrom, target);
      assert.ok(rotationTo >= rotationFrom + 4 * 360);
      assert.ok(Math.abs(normalizeDegrees(rotationTo) - target) < 1e-9);
    }
  }
});

test("logical rotation maps to actual seat bearings without a wrap jump", () => {
  const visualBearings = [0, 36, 67, 90, 113, 144, 180, 216, 247, 270, 293, 324];
  for (let seatIndex = 0; seatIndex < visualBearings.length; seatIndex += 1) {
    assert.ok(Math.abs(
      mapLogicalRotationToVisual(seatIndex * 30, visualBearings) - visualBearings[seatIndex]
    ) < 1e-9);
  }
  assert.ok(mapLogicalRotationToVisual(359, visualBearings) > visualBearings[11]);
  assert.equal(mapLogicalRotationToVisual(360, visualBearings), 360);
  assert.ok(mapLogicalRotationToVisual(361, visualBearings) > 360);
  assert.ok(mapLogicalRotationToVisual(-1, visualBearings) < 0);
});

test("CSS bottle bearings use up/right/down/left as 0/90/180/270 degrees", () => {
  const center = [40, 50];
  assert.equal(bearingFromCenter(...center, 40, 20), 0);
  assert.equal(bearingFromCenter(...center, 70, 50), 90);
  assert.equal(bearingFromCenter(...center, 40, 80), 180);
  assert.equal(bearingFromCenter(...center, 10, 50), 270);
});

test("existing round databases gain persisted target-seat columns", async () => {
  const directory = await mkdtemp(join(tmpdir(), "spin-party-round-migration-"));
  const databasePath = join(directory, "legacy.sqlite");
  try {
    const legacy = new Database(databasePath);
    legacy.exec(`
      CREATE TABLE rounds (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        first_user_id TEXT NOT NULL,
        second_user_id TEXT NOT NULL,
        phase TEXT NOT NULL,
        spin_started_at INTEGER NOT NULL,
        spin_ends_at INTEGER NOT NULL,
        choice_deadline INTEGER,
        result_ends_at INTEGER,
        rotation_from REAL NOT NULL,
        rotation_to REAL NOT NULL,
        first_choice TEXT,
        second_choice TEXT,
        created_at INTEGER NOT NULL
      );
    `);
    legacy.close();

    const migrated = createDatabase(databasePath);
    try {
      const columns = new Set(migrated.pragma("table_info(rounds)").map((column) => column.name));
      assert.ok(columns.has("first_seat_index"));
      assert.ok(columns.has("second_seat_index"));
    } finally {
      migrated.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
