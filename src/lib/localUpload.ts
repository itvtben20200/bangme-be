import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

export async function uploadToLocal(
  buffer: Buffer,
  mimeType: string,
  folder: string,
  ownerId: string
): Promise<string> {
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
  const dir = path.join(UPLOADS_DIR, folder, ownerId);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${randomUUID()}.${ext}`;
  const filePath = path.join(dir, filename);
  await fs.writeFile(filePath, buffer);
  // Return relative path for serving
  return path.relative(UPLOADS_DIR, filePath).replace(/\\/g, '/');
}

export async function deleteFromLocal(key: string, folder: string, ownerId: string): Promise<void> {
  const filePath = path.join(UPLOADS_DIR, key);
  try {
    await fs.unlink(filePath);
  } catch {
    // ignore if file does not exist
  }
}
