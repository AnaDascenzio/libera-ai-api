import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { S3Client } from '@aws-sdk/client-s3';
import { createDiskStorage, createFileStorage, createS3Storage } from './storage.js';

test('disk storage saves, reads and deletes a file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'libera-storage-'));
  try {
    const storage = createDiskStorage(directory);
    const content = Buffer.from('conteudo');

    await storage.put('arquivo.pdf', content, 'application/pdf');
    assert.deepEqual(await storage.get('arquivo.pdf'), content);
    await assert.rejects(storage.put('arquivo.pdf', content, 'application/pdf'));

    await storage.delete('arquivo.pdf');
    await assert.rejects(storage.get('arquivo.pdf'));
    await storage.delete('arquivo.pdf');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('storage rejects keys that could leave its directory', async () => {
  const storage = createDiskStorage(tmpdir());
  for (const key of ['../segredo', 'pasta/arquivo.pdf', '..', '']) {
    await assert.rejects(storage.get(key), /inválida/);
  }
});

test('S3 storage sends the bucket, key and content type', async () => {
  const sent: unknown[] = [];
  const client = {
    send: async (command: { input: unknown }) => {
      sent.push(command.input);
      return { Body: { transformToByteArray: async () => new Uint8Array([1, 2]) } };
    },
  } as unknown as S3Client;
  const storage = createS3Storage('documentos', client);

  await storage.put('a.png', Buffer.from('x'), 'image/png');
  assert.deepEqual(await storage.get('a.png'), Buffer.from([1, 2]));

  assert.deepEqual(sent[0], {
    Bucket: 'documentos',
    Key: 'a.png',
    Body: Buffer.from('x'),
    ContentType: 'image/png',
  });
});

test('storage configuration fails early when incomplete', () => {
  assert.throws(() => createFileStorage({ STORAGE_DRIVER: 's3' }), /S3_BUCKET/);
  assert.throws(() => createFileStorage({ STORAGE_DRIVER: 'ftp' }), /STORAGE_DRIVER/);
});