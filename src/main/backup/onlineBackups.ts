import { dialog, safeStorage } from 'electron';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import type {
  OnlineBackup,
  OnlineBackupAccount,
  OnlineBackupPage,
} from '../../shared/onlineBackups';
import { BACKUP_DESCRIPTION_LIMIT } from '../../shared/onlineBackups';
import { requireActiveAccountId } from '../auth/context';
import { requireSessionKeyX } from '../auth/session';
import { readManifest } from '../auth/store';
import { accountDir } from '../db/paths';
import { buildDatabaseSnapshot } from './exportDatabaseBackup';
import { compareBackupRecency, readBackupHeader } from './format';
import { applyRestore } from './importDatabaseBackup';
import { decryptOnlineBackup, encryptOnlineBackup } from './onlineFormat';
import { computeLocalDataStamp } from './stamp';

const API_URL = 'https://api.subralab.net/v1/blazeaudit';
const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type LocalAccount = { id: string; email: string; keyX: string };
type DeviceCredential = { installationId: string; secret: string; linked: boolean };
type KeyIdentity = { id: string; fingerprint: string };
type CloudAccount = { account: OnlineBackupAccount; key: KeyIdentity };
type Transfer = { url: string; required_headers: Record<string, string> };

function localAccount(): LocalAccount {
  const email = readManifest()?.email?.trim().toLowerCase();
  if (!email) throw new Error('Log in to BlazeAudit before using online backups.');
  return { id: requireActiveAccountId(), email, keyX: requireSessionKeyX() };
}

function checkSession(account: LocalAccount): void {
  const current = localAccount();
  if (current.id !== account.id || current.keyX !== account.keyX) {
    throw new Error('The active BlazeAudit account changed.');
  }
}

function credentialPath(account: LocalAccount): string {
  return path.join(accountDir(account.id), 'online-backup-device.bin');
}

function readDevice(account: LocalAccount): DeviceCredential | null {
  const file = credentialPath(account);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))) as DeviceCredential;
}

function saveDevice(account: LocalAccount, device: DeviceCredential): void {
  const file = credentialPath(account);
  const temporary = `${file}.${randomUUID()}`;
  try {
    fs.writeFileSync(temporary, safeStorage.encryptString(JSON.stringify(device)), { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

class OnlineApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(
  secret: string,
  route: string,
  method = 'GET',
  body?: object,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error('Could not reach the online backup service.');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { message?: string } | null;
    throw new OnlineApiError(response.status, error?.message || 'The online backup request failed.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function keyFingerprint(keyX: string): string {
  return createHash('sha256').update(Buffer.from(keyX, 'hex')).digest('hex');
}

function checkBinding(account: LocalAccount, online: CloudAccount): void {
  if (!UUID.test(online.account.id) || !UUID.test(online.key.id)
      || online.account.email.trim().toLowerCase() !== account.email
      || online.key.fingerprint !== keyFingerprint(account.keyX)) {
    throw new Error('The online account does not match this email and encryption key.');
  }
}

export async function connectOnlineBackups(password: string): Promise<OnlineBackupAccount> {
  if (typeof password !== 'string' || !password || password.length > 1024) {
    throw new Error('Enter the password for this BlazeAudit account.');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Windows credential protection is unavailable.');
  }
  const local = localAccount();
  let device = readDevice(local);
  if (!device) {
    device = { installationId: randomUUID(), secret: randomBytes(32).toString('base64url'), linked: false };
    saveDevice(local, device);
  }
  const identity = { email: local.email, installation_id: device.installationId };
  const { challenge } = await request<{ challenge: string }>(
    device.secret, '/sessions/challenge', 'POST', identity,
  );
  checkSession(local);
  if (!/^[A-Za-z0-9_-]{96}$/.test(challenge)) {
    throw new Error('The online backup service sent an invalid sign-in challenge.');
  }
  const proofKey = createHmac('sha256', Buffer.from(local.keyX, 'hex'))
    .update('BlazeAudit.enrollment.proof.v1').digest();
  const proof = createHmac('sha256', proofKey).update(challenge, 'ascii').digest('hex');
  const online = await request<CloudAccount>(device.secret, '/sessions', 'POST', {
    ...identity,
    password,
    device_name: hostname().trim().slice(0, 120) || 'Windows PC',
    challenge,
    proof,
  });
  checkSession(local);
  checkBinding(local, online);
  saveDevice(local, { ...device, linked: true });
  return online.account;
}

export async function onlineBackupAccount(): Promise<OnlineBackupAccount | null> {
  const local = localAccount();
  const device = readDevice(local);
  if (!device?.linked) return null;
  try {
    const online = await request<CloudAccount>(device.secret, '/account');
    checkSession(local);
    checkBinding(local, online);
    return online.account;
  } catch (error) {
    if (error instanceof OnlineApiError && error.status === 401) return null;
    throw error;
  }
}

function linkedDevice(local: LocalAccount): DeviceCredential {
  const device = readDevice(local);
  if (!device?.linked) throw new Error('Connect this device to online backups first.');
  return device;
}

export async function listOnlineBackups(cursor?: string): Promise<OnlineBackupPage> {
  const local = localAccount();
  const device = linkedDevice(local);
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const page = await request<OnlineBackupPage>(device.secret, `/backups${query}`);
  checkSession(local);
  return page;
}

function note(value: string): string | null {
  if (typeof value !== 'string' || [...value.trim()].length > BACKUP_DESCRIPTION_LIMIT) {
    throw new Error(`Notes can contain up to ${BACKUP_DESCRIPTION_LIMIT} characters.`);
  }
  return value.trim() || null;
}

function backupRoute(backupId: string): string {
  if (!UUID.test(backupId)) throw new Error('Invalid backup ID.');
  return `/backups/${backupId}`;
}

async function transferObject(
  transfer: Transfer,
  method: 'GET' | 'PUT',
  data?: Buffer<ArrayBuffer>,
): Promise<Response> {
  if (new URL(transfer.url).protocol !== 'https:') throw new Error('Invalid backup storage URL.');
  let response: Response;
  try {
    response = await fetch(transfer.url, {
      method,
      headers: transfer.required_headers,
      body: data,
      redirect: 'error',
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    throw new Error('Could not transfer the backup to or from storage.');
  }
  if (!response.ok) throw new Error(`The backup transfer failed (HTTP ${response.status}).`);
  return response;
}

export async function createOnlineBackup(description: string): Promise<OnlineBackup> {
  const descriptionValue = note(description);
  const local = localAccount();
  const device = linkedDevice(local);
  const online = await request<CloudAccount>(device.secret, '/account');
  checkSession(local);
  checkBinding(local, online);
  const { file, createdAt } = buildDatabaseSnapshot(false);
  const id = randomUUID();
  const encrypted = encryptOnlineBackup(file, local.keyX, {
    accountId: online.account.id,
    keyId: online.key.id,
    backupId: id,
    snapshotAt: createdAt,
  });
  if (encrypted.length > MAX_BACKUP_BYTES) throw new Error('This backup exceeds 256 MB.');
  const route = backupRoute(id);
  const reserved = await request<{ status: 'pending'; upload: Transfer } | OnlineBackup>(
    device.secret, route, 'PUT', {
      key_id: online.key.id,
      format_version: 2,
      snapshot_at: createdAt,
      size_bytes: encrypted.length,
      sha256: createHash('sha256').update(encrypted).digest('hex'),
      description: descriptionValue,
    },
  );
  checkSession(local);
  if (reserved.status === 'ready') return reserved;
  await transferObject(reserved.upload, 'PUT', encrypted);
  checkSession(local);
  const ready = await request<OnlineBackup>(device.secret, `${route}/complete`, 'POST');
  checkSession(local);
  return ready;
}

export async function updateOnlineBackupNote(id: string, description: string): Promise<OnlineBackup> {
  const local = localAccount();
  return request<OnlineBackup>(linkedDevice(local).secret, backupRoute(id), 'PATCH', {
    description: note(description),
  });
}

export async function removeOnlineBackup(id: string): Promise<boolean> {
  const local = localAccount();
  const device = linkedDevice(local);
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Remove online backup',
    message: 'Remove this backup from online storage?',
    detail: 'You’ll no longer be able to restore this backup from another device.',
    buttons: ['Cancel', 'Remove backup'],
    defaultId: 0,
    cancelId: 0,
  });
  if (response === 0) return false;
  checkSession(local);
  await request<void>(device.secret, backupRoute(id), 'DELETE');
  return true;
}

async function readBackupObject(response: Response, size: number): Promise<Buffer> {
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BACKUP_BYTES || !response.body) {
    throw new Error('The backup file size is invalid or exceeds 256 MB.');
  }
  const data = Buffer.allocUnsafe(size);
  let offset = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size) throw new Error('The backup size did not match.');
      data.set(value, offset);
      offset += value.byteLength;
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (offset !== size) throw new Error('The backup download is incomplete.');
  return data;
}

export async function restoreOnlineBackup(id: string): Promise<boolean> {
  const local = localAccount();
  const device = linkedDevice(local);
  const online = await request<CloudAccount>(device.secret, '/account');
  checkBinding(local, online);
  const { backup, key, download } = await request<{ backup: OnlineBackup; key: KeyIdentity; download: Transfer }>(
    device.secret, `${backupRoute(id)}/download`, 'POST',
  );
  if (backup.id !== id || backup.key_id !== online.key.id || key.id !== online.key.id
      || key.fingerprint !== online.key.fingerprint || !/^[0-9a-f]{64}$/.test(backup.sha256)) {
    throw new Error('The selected backup does not match this account.');
  }
  checkSession(local);
  const response = await transferObject(download, 'GET');
  const encrypted = await readBackupObject(response, backup.size_bytes);
  if (!timingSafeEqual(createHash('sha256').update(encrypted).digest(), Buffer.from(backup.sha256, 'hex'))) {
    throw new Error('The download failed its integrity check.');
  }
  const raw = decryptOnlineBackup(encrypted, local.keyX, {
    accountId: online.account.id,
    keyId: key.id,
    backupId: id,
    snapshotAt: backup.snapshot_at,
  });
  const header = readBackupHeader(raw);
  checkSession(local);
  const recency = compareBackupRecency(header.dataStamp, computeLocalDataStamp());
  const { response: confirm } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Restore online backup',
    message: recency === 'older' ? 'Restore an older backup?' : 'Restore this online backup?',
    detail: `Snapshot: ${new Date(backup.snapshot_at).toLocaleString()}. BlazeAudit will save a local recovery copy before replacing this account’s active data.`,
    buttons: ['Cancel', 'Restore backup'],
    defaultId: 0,
    cancelId: 0,
  });
  if (confirm !== 1) return false;
  checkSession(local);
  return applyRestore(raw, 'Online backup', 'Online').applied;
}
