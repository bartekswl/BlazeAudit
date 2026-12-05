import { app } from 'electron';
import { constants, copyFileSync, cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { accountIdFromEmail } from '../../shared/accountId';
import { setActiveAccountId } from '../auth/context';
import { wrapKeyWithPassword } from '../auth/crypto';
import { createInstanceId } from '../auth/instance';
import { keyXFingerprint } from '../auth/keyX';
import { hasAnyAccount, registerAccount } from '../auth/registry';
import { ensureAccountRecordSecret } from '../auth/recordSecret';
import { ensureProfileRecordSecret } from '../auth/profileSecret';
import {
  storeActivationToken,
  storeDpapiKeyX,
  storePasswordWrap,
  writeManifest,
} from '../auth/store';
import { issueDevActivationToken } from '../auth/token';
import { clearAuthStatusCache } from '../auth/statusCache';
import { setLoginPolicy as persistLoginPolicy } from '../settings/store';
import { accountDir } from '../db/paths';
import { demoResourcesDir, isDemoBuild } from './isDemoBuild';

type DemoAuth = { email: string; keyX: string; password: string };

function readDemoAuth(): DemoAuth {
  const auth: Partial<DemoAuth> = JSON.parse(readFileSync(path.join(demoResourcesDir(), 'auth.json'), 'utf8'));
  if (typeof auth?.email !== 'string' || !auth.email.trim()
      || typeof auth.keyX !== 'string' || !/^[0-9a-f]{64}$/.test(auth.keyX)
      || typeof auth.password !== 'string' || !auth.password) {
    throw new Error('The demo installer account fixture is invalid.');
  }
  return { email: auth.email.trim().toLowerCase(), keyX: auth.keyX, password: auth.password };
}

async function writeKnownDemoAuth({ email, keyX, password }: DemoAuth, accountId: string): Promise<void> {
  setActiveAccountId(accountId);
  ensureProfileRecordSecret();
  ensureAccountRecordSecret();

  const instanceId = createInstanceId();
  const token = issueDevActivationToken({
    email,
    instanceId,
    issuedAt: new Date().toISOString(),
  });

  const wrap = await wrapKeyWithPassword(keyX, password);
  storePasswordWrap(wrap);
  storeActivationToken(token);

  writeManifest({
    version: 1,
    email,
    instanceId,
    activatedAt: new Date().toISOString(),
    passwordSet: true,
    keyXId: keyXFingerprint(keyX),
    unlockEpoch: 1,
    lastUnlockAt: new Date().toISOString(),
    requirePasswordOnLaunch: false,
  });

  persistLoginPolicy('never');
  storeDpapiKeyX(keyX, 1);
  clearAuthStatusCache();
}

async function provisionFreshDemo(auth: DemoAuth): Promise<void> {
  const seedDb = path.join(demoResourcesDir(), 'blazeaudit.db');
  if (!existsSync(seedDb)) {
    console.warn('[demo] Seed database missing — skipping demo provisioning.');
    return;
  }

  const accountId = accountIdFromEmail(auth.email);
  const root = accountDir(accountId);
  if (readdirSync(root).length > 0) {
    console.warn('[demo] Existing account files found. Skipping demo provisioning.');
    return;
  }

  copyFileSync(seedDb, path.join(root, 'blazeaudit.db'), constants.COPYFILE_EXCL);
  const seedAssets = path.join(demoResourcesDir(), 'assets');
  if (existsSync(seedAssets)) {
    cpSync(seedAssets, path.join(root, 'assets'), { recursive: true, force: false, errorOnExist: true });
  }
  await writeKnownDemoAuth(auth, accountId);
  registerAccount(auth.email);
}

/** Seed a fresh tester profile on first launch. */
export async function provisionDemoIfNeeded(): Promise<void> {
  if (!app.isPackaged || !isDemoBuild()) return;

  try {
    if (hasAnyAccount()) return;
    await provisionFreshDemo(readDemoAuth());
  } catch (error) {
    setActiveAccountId(null);
    console.warn('[demo] Could not provision the tester account.', error);
  }
}
