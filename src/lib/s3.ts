import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { env } from '@/config/env'
import { randomUUID } from 'crypto'
import path from 'path'
import { uploadToLocal, deleteFromLocal } from './localUpload'


export const s3 = new S3Client({
  region:      env.AWS_REGION,
  credentials: {
    accessKeyId:     env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
})

/**
 * Upload a buffer to S3.
 * Returns the object key (e.g. "avatars/abc123/uuid.jpg").
 */
export async function uploadToS3(
  buffer:      Buffer,
  mimeType:    string,
  folder:      string,
  ownerId:     string,
): Promise<string> {
  // Use local upload if NODE_ENV is not 'production' or USE_LOCAL_UPLOAD is set
  if (env.NODE_ENV !== 'production' || env.USE_LOCAL_UPLOAD === 'true') {
    return uploadToLocal(buffer, mimeType, folder, ownerId)
  }
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg'
  const key = `${folder}/${ownerId}/${randomUUID()}.${ext}`
  await s3.send(new PutObjectCommand({
    Bucket:      env.AWS_S3_BUCKET,
    Key:         key,
    Body:        buffer,
    ContentType: mimeType,
  }))
  return key
}

/**
 * Delete an object from S3 by key. Silently ignores missing keys.
 */
export async function deleteFromS3(key: string, folder?: string, ownerId?: string): Promise<void> {
  // Use local delete if NODE_ENV is not 'production' or USE_LOCAL_UPLOAD is set
  if (env.NODE_ENV !== 'production' || env.USE_LOCAL_UPLOAD === 'true') {
    if (folder && ownerId) {
      await deleteFromLocal(key, folder, ownerId)
    }
    return
  }
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }))
  } catch {
    // best-effort
  }
}
