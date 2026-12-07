import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import sharp from 'sharp';

export const mugPersonalization = new Set(['caneca-ceramica', 'caneca-chopp']);
export const artworkIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const acceptedTypes = new Map([['image/png', 'png'], ['image/jpeg', 'jpeg'], ['image/webp', 'webp']]);

export function artworkFile(root, owner, id) {
  if (typeof id !== 'string' || !artworkIdPattern.test(id)) return null;
  const directory = crypto.createHash('sha256').update(owner).digest('hex');
  return path.join(root, directory, `${id.toLowerCase()}.png`);
}

export function parsePersonalization(value, productId, variationId) {
  if (!value || !mugPersonalization.has(productId)
    || typeof value.uploadId !== 'string' || !artworkIdPattern.test(value.uploadId)
    || !['own', 'face'].includes(value.mode) || Boolean(variationId) !== (value.mode === 'face')
    || !['x', 'y', 'scale'].every(key => Number.isInteger(value[key]) && value[key] >= (key === 'scale' ? 10 : 0) && value[key] <= 100)) {
    return null;
  }
  return { uploadId: value.uploadId.toLowerCase(), mode: value.mode, x: value.x, y: value.y, scale: value.scale };
}

export async function sanitizeArtwork(buffer, type) {
  const format = acceptedTypes.get(type);
  if (!format || !Buffer.isBuffer(buffer) || !buffer.length) return null;
  try {
    const image = sharp(buffer, { limitInputPixels: 25000000, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== format || (meta.pages ?? 1) !== 1) return null;
    return await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}

export async function storeArtwork(file, sanitized) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(file, sanitized, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') await fs.rm(file, { force: true });
    throw error;
  }
}
