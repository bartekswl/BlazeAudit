import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

type Identity = {
  accountId: string;
  keyId: string;
  backupId: string;
  snapshotAt: string;
};

const MAGIC = Buffer.from('BBA2', 'ascii');
const CONTEXT = Buffer.from('BlazeAudit.online-backup.v2', 'utf8');

function encryptionKey(keyX: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(keyX, 'hex'), Buffer.alloc(0), CONTEXT, 32));
}

function metadata(identity: Identity): Buffer {
  return Buffer.from(JSON.stringify([
    2,
    identity.accountId,
    identity.keyId,
    identity.backupId,
    new Date(identity.snapshotAt).toISOString(),
  ]), 'utf8');
}

export function encryptOnlineBackup(data: Buffer, keyX: string, identity: Identity): Buffer<ArrayBuffer> {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(keyX), nonce);
  cipher.setAAD(metadata(identity));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), encrypted]);
}

export function decryptOnlineBackup(data: Buffer, keyX: string, identity: Identity): Buffer {
  if (data.length <= 32 || !data.subarray(0, 4).equals(MAGIC)) {
    throw new Error('This is not a supported online backup.');
  }
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(keyX), data.subarray(4, 16));
  decipher.setAAD(metadata(identity));
  decipher.setAuthTag(data.subarray(16, 32));
  try {
    return Buffer.concat([decipher.update(data.subarray(32)), decipher.final()]);
  } catch {
    throw new Error('The backup could not be verified for this account.');
  }
}
