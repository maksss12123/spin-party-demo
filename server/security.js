import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import sharp from "sharp";

const scrypt = promisify(scryptCallback);

export function newId() {
  return randomBytes(16).toString("hex");
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function makePassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { salt: salt.toString("hex"), hash: Buffer.from(derived).toString("hex") };
}

export async function verifyPassword(password, saltHex, hashHex) {
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, "hex"), 64, { N: 16384, r: 8, p: 1 }));
  const expected = Buffer.from(hashHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

export async function normalizePhoto(dataUrl) {
  if (typeof dataUrl !== "string" || dataUrl.length > 3_000_000) {
    throw new Error("Фото слишком большое. Максимальный размер исходного файла — 2 МБ.");
  }

  const match = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) {
    throw new Error("Поддерживаются только фотографии JPEG, PNG и WebP.");
  }

  const input = Buffer.from(match[1], "base64");
  if (input.length === 0 || input.length > 2 * 1024 * 1024) {
    throw new Error("Максимальный размер исходного файла — 2 МБ.");
  }

  try {
    const image = sharp(input, { failOn: "error", limitInputPixels: 20_000_000, animated: false });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) > 1) {
      throw new Error("Поддерживаются только статичные фотографии JPEG, PNG и WebP.");
    }

    const result = await image
      .rotate()
      .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      body: result.data,
      width: result.info.width,
      height: result.info.height,
      mime: "image/webp"
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Поддерживаются")) throw error;
    throw new Error("Файл не удалось прочитать как безопасное изображение.");
  }
}
