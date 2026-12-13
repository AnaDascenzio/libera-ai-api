import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { FileStorage } from '../../application/ports/file-storage.js';


function assertSafeKey(key: string): void {
  if (!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)?$/.test(key)) {
    throw new Error('Chave de armazenamento inválida.');
  }
}

export function createDiskStorage(directory: string): FileStorage {
  const root = resolve(directory);
  const pathFor = (key: string) => {
    assertSafeKey(key);
    return join(root, key);
  };

  return {
    async put(key, content) {
      const path = pathFor(key);
      await mkdir(root, { recursive: true });
      await writeFile(path, content, { flag: 'wx' });
    },
    async get(key) {
      return readFile(pathFor(key));
    },
    async delete(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}

export function createS3Storage(bucket: string, client: S3Client): FileStorage {
  return {
    async put(key, content, contentType) {
      assertSafeKey(key);
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: content,
        ContentType: contentType,
      }));
    },
    async get(key) {
      assertSafeKey(key);
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!response.Body) throw new Error('Arquivo sem conteúdo no armazenamento.');
      return Buffer.from(await response.Body.transformToByteArray());
    },
    async delete(key) {
      assertSafeKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export function createFileStorage(env: NodeJS.ProcessEnv = process.env): FileStorage {
  const driver = env.STORAGE_DRIVER || 'disk';
  if (driver === 'disk') return createDiskStorage(env.STORAGE_PATH || './storage');
  if (driver !== 's3') throw new Error('STORAGE_DRIVER deve ser "disk" ou "s3".');
  if (!env.S3_BUCKET) throw new Error('S3_BUCKET não foi configurado.');

  return createS3Storage(env.S3_BUCKET, new S3Client({
    region: env.S3_REGION || 'us-east-1',
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    // Sem chaves no ambiente, o SDK usa as credenciais do próprio provedor.
    ...(env.S3_ACCESS_KEY && env.S3_SECRET_KEY
      ? { credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY } }
      : {}),
  }));
}

export const fileStorage = createFileStorage();