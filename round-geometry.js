export const ROOM_SEAT_COUNT = 12;
export const DEGREES_PER_SEAT = 360 / ROOM_SEAT_COUNT;
export const SPIN_REVOLUTIONS = 4;
export const ROOM_SEAT_ASSIGNMENT_ORDER = Object.freeze([0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11]);

const ANGLE_EPSILON = 1e-9;

export function normalizeDegrees(angle) {
  if (!Number.isFinite(angle)) throw new TypeError("Angle must be finite.");
  return ((angle % 360) + 360) % 360;
}

export function seatAngle(seatIndex) {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= ROOM_SEAT_COUNT) {
    throw new RangeError(`Seat index must be between 0 and ${ROOM_SEAT_COUNT - 1}.`);
  }
  return seatIndex * DEGREES_PER_SEAT;
}

export function angularDistance(from, to) {
  const delta = normalizeDegrees(to - from);
  return Math.min(delta, 360 - delta);
}

export function bearingFromCenter(centerX, centerY, pointX, pointY) {
  return normalizeDegrees(Math.atan2(pointX - centerX, centerY - pointY) * 180 / Math.PI);
}

function orderedMembers(members) {
  if (!Array.isArray(members)) throw new TypeError("Members must be an array.");
  const ordered = [...members].sort((left, right) =>
    left.seatIndex - right.seatIndex || left.userId.localeCompare(right.userId)
  );
  const seats = new Set();
  const users = new Set();
  for (const member of ordered) {
    seatAngle(member.seatIndex);
    if (typeof member.userId !== "string" || !member.userId) {
      throw new TypeError("Each member must have a userId.");
    }
    if (seats.has(member.seatIndex) || users.has(member.userId)) {
      throw new RangeError("Member seats and user IDs must be unique.");
    }
    seats.add(member.seatIndex);
    users.add(member.userId);
  }
  return ordered;
}

function nearestMember(members, targetAngle, excludedUserId = null) {
  return members
    .filter((member) => member.userId !== excludedUserId)
    .map((member) => ({
      member,
      distance: angularDistance(targetAngle, seatAngle(member.seatIndex))
    }))
    .sort((left, right) =>
      left.distance - right.distance
      || left.member.seatIndex - right.member.seatIndex
      || left.member.userId.localeCompare(right.member.userId)
    )[0]?.member ?? null;
}

export function targetsAtAngle(members, targetAngle) {
  const ordered = orderedMembers(members);
  if (ordered.length < 2) throw new RangeError("At least two members are required.");
  const angle = normalizeDegrees(targetAngle);
  const first = nearestMember(ordered, angle);
  const second = nearestMember(ordered, angle + 180, first.userId);
  return {
    first,
    second,
    targetSeatIndices: [first.seatIndex, second.seatIndex],
    targetAngle: seatAngle(first.seatIndex),
    tailError: angularDistance(angle + 180, seatAngle(second.seatIndex))
  };
}

function samePair(candidate, firstUserId, secondUserId) {
  return new Set([candidate.first.userId, candidate.second.userId])
    .has(firstUserId)
    && new Set([candidate.first.userId, candidate.second.userId])
      .has(secondUserId);
}

export function selectBottleTargets(members, previousRound = null, random = Math.random) {
  const ordered = orderedMembers(members);
  if (ordered.length < 2) return null;
  if (typeof random !== "function") throw new TypeError("random must be a function.");

  let candidates = ordered.map((front) => targetsAtAngle(ordered, seatAngle(front.seatIndex)));
  const bestTailError = Math.min(...candidates.map((candidate) => candidate.tailError));
  candidates = candidates.filter((candidate) =>
    Math.abs(candidate.tailError - bestTailError) <= ANGLE_EPSILON
  );
  if (previousRound?.first_user_id && previousRound?.second_user_id) {
    const alternatives = candidates.filter((candidate) =>
      !samePair(candidate, previousRound.first_user_id, previousRound.second_user_id)
    );
    if (alternatives.length > 0) candidates = alternatives;
  }

  const randomIndex = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  const selected = candidates[randomIndex];
  return {
    first: selected.first,
    second: selected.second,
    targetSeatIndices: selected.targetSeatIndices,
    targetAngle: selected.targetAngle
  };
}

export function rotationEndingAt(rotationFrom, targetAngle, minimumRevolutions = SPIN_REVOLUTIONS) {
  if (!Number.isFinite(rotationFrom)) throw new TypeError("Starting rotation must be finite.");
  if (!Number.isInteger(minimumRevolutions) || minimumRevolutions < 0) {
    throw new RangeError("minimumRevolutions must be a non-negative integer.");
  }
  const target = normalizeDegrees(targetAngle);
  const minimumRotation = rotationFrom + minimumRevolutions * 360;
  return target + Math.max(0, Math.ceil((minimumRotation - target) / 360)) * 360;
}

export function mapLogicalRotationToVisual(rotation, seatBearings) {
  if (!Number.isFinite(rotation)) throw new TypeError("Rotation must be finite.");
  if (!Array.isArray(seatBearings) || seatBearings.length !== ROOM_SEAT_COUNT) {
    throw new RangeError(`Exactly ${ROOM_SEAT_COUNT} seat bearings are required.`);
  }
  const bearings = seatBearings.map(normalizeDegrees);
  const turns = Math.floor(rotation / 360);
  const normalized = normalizeDegrees(rotation);
  const seatStep = normalized / DEGREES_PER_SEAT;
  const seatIndex = Math.floor(seatStep);
  const progress = seatStep - seatIndex;
  const start = bearings[seatIndex];
  let end = bearings[(seatIndex + 1) % ROOM_SEAT_COUNT];
  if (seatIndex === ROOM_SEAT_COUNT - 1) end += 360;
  while (end <= start) end += 360;
  return turns * 360 + start + (end - start) * progress;
}
