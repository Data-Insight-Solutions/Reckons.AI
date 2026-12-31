/**
 * F217.1 — the person's signing key, kept on this device.
 *
 * One key signs every package the person makes, so it lives in the app-wide database (`kbase-app`)
 * rather than in the database that holds one collection of facts. It is generated in the browser the first time it is
 * needed and never sent anywhere (the F217.1 constraint in the roadmap).
 *
 * SAID PLAINLY: the private key sits in this browser profile's storage, readable by this app's own
 * pages. Anyone who can use this browser profile can sign as this key. It is not in a hardware
 * keystore, because the person must be able to back it up, and a non-extractable key cannot be.
 *
 * LOSS AND ROTATION — Matt, 2026-12-01 ("Backup file + handover"):
 *   - Settings saves the key as a passphrase-protected file (PBKDF2-SHA-256 → AES-GCM, WebCrypto).
 *   - To move to a new key, the old key signs a handover naming the new one; later packages carry
 *     the handovers, so earlier packages still verify and the new key is visibly endorsed by the old.
 *   - A key lost with no backup means a new key; the old packages then say "signed by an earlier key"
 *     on a device that knew it, and nothing on one that did not. Nothing can recover a lost key.
 */
import {
  type Handover, type SignOptions, type SigningKey, createHandover, describeProblem, fromBase64Url, generateSigningKey,
  importSigningKey, keyFingerprint, shortFingerprint, signPackage, toBase64Url, verifyPackage,
} from './package-manifest';
import type { ShareSignature } from '../rdf/types';

export type SigningKeyRow = {
  /** The key's full fingerprint (SHA-256 of the raw public key, hex). */
  id: string;
  /** Base64url of the 32 raw public-key bytes. */
  publicKey: string;
  /** The private half. Absent for an earlier key this device knows only from a backup's handovers. */
  privateJwk?: JsonWebKey;
  createdAt: number;
  state: 'current' | 'earlier';
  /** Recorded once this key has handed over to the next one. */
  handover?: Handover;
  origin: 'generated' | 'restored' | 'known';
};

/** The part of a Dexie table this module needs, so it can be tested with an in-memory fake. */
export type KeyStore = {
  toArray(): Promise<SigningKeyRow[]>;
  put(row: SigningKeyRow): Promise<unknown>;
};

async function defaultStore(): Promise<KeyStore> {
  const { appDb } = await import('../storage/app-db');
  return appDb.signingKeys;
}

export function currentRow(rows: SigningKeyRow[]): SigningKeyRow | undefined {
  return rows.filter((r) => r.state === 'current' && r.privateJwk).sort((a, b) => b.createdAt - a.createdAt)[0];
}

/** The current key, or undefined when this device has never made or restored one. */
export async function currentSigningKey(store?: KeyStore): Promise<SigningKeyRow | undefined> {
  return currentRow(await (store ?? (await defaultStore())).toArray());
}

/** The current key, made now if there is none. */
export async function ensureSigningKey(store?: KeyStore): Promise<{ row: SigningKeyRow; key: SigningKey; created: boolean }> {
  const s = store ?? (await defaultStore());
  const have = currentRow(await s.toArray());
  if (have?.privateJwk) return { row: have, key: await importSigningKey(have.privateJwk), created: false };
  const made = await generateSigningKey();
  const row: SigningKeyRow = {
    id: await keyFingerprint(made.publicKey), publicKey: made.publicKey, privateJwk: made.privateJwk,
    createdAt: Date.now(), state: 'current', origin: 'generated',
  };
  await s.put(row);
  return { row, key: made, created: true };
}

/** The handovers that lead to this key, oldest first. */
export function handoversTo(rows: SigningKeyRow[], publicKey: string): Handover[] {
  const byTo = new Map(rows.filter((r) => r.handover).map((r) => [r.handover!.to, r.handover!]));
  const chain: Handover[] = [];
  const seen = new Set<string>([publicKey]);
  for (let h = byTo.get(publicKey); h && !seen.has(h.from); h = byTo.get(h.from)) {
    seen.add(h.from);
    chain.unshift(h);
  }
  return chain;
}

/** Sign a package with this device's key, making the key first if needed. */
export async function signWithMyKey(files: Record<string, Uint8Array>, store?: KeyStore, attest?: SignOptions['attest']) {
  const s = store ?? (await defaultStore());
  const { row, key, created } = await ensureSigningKey(s);
  const signed = await signPackage(files, key, { handovers: handoversTo(await s.toArray(), row.publicKey), attest });
  return { files: signed, row, created };
}

/** Move to a new key: the old one signs a handover naming it, then steps down. */
export async function handOverToNewKey(store?: KeyStore): Promise<SigningKeyRow> {
  const s = store ?? (await defaultStore());
  const old = currentRow(await s.toArray());
  if (!old?.privateJwk) throw new Error('there is no key on this device to hand over from');
  const made = await generateSigningKey();
  const handover = await createHandover(await importSigningKey(old.privateJwk), made.publicKey);
  const next: SigningKeyRow = {
    id: await keyFingerprint(made.publicKey), publicKey: made.publicKey, privateJwk: made.privateJwk,
    createdAt: Date.now(), state: 'current', origin: 'generated',
  };
  await s.put({ ...old, state: 'earlier', handover });
  await s.put(next);
  return next;
}

/** How a fingerprint relates to this device's keys, for the place an import is reviewed. */
export function relationToMe(fingerprint: string | undefined, rows: SigningKeyRow[]): 'mine' | 'my-earlier' | null {
  const row = fingerprint ? rows.find((r) => r.id === fingerprint) : undefined;
  if (!row) return null;
  return row.state === 'current' && row.privateJwk ? 'mine' : 'my-earlier';
}

// ── The backup file ───────────────────────────────────────────────────────────────────────────

export const BACKUP_FORMAT = 'reckons-signing-key';
export const DEFAULT_ITERATIONS = 600_000; // OWASP's 2023 figure for PBKDF2-HMAC-SHA-256
export const MIN_PASSPHRASE = 8;

type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: 1;
  publicKey: string;
  fingerprint: string;
  createdAt: string;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  /** The private key as JWK JSON, encrypted; the public key is bound to it as additional data. */
  privateKey: string;
  /** The handovers that lead to this key. Public statements, so not encrypted. */
  handovers: Handover[];
};

const u8 = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

async function wrappingKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: u8(salt), iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** The current key as a passphrase-protected file's text. */
export async function backupText(passphrase: string, store?: KeyStore, iterations = DEFAULT_ITERATIONS): Promise<{ text: string; row: SigningKeyRow }> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`a passphrase needs at least ${MIN_PASSPHRASE} characters`);
  const s = store ?? (await defaultStore());
  const rows = await s.toArray();
  const row = currentRow(rows);
  if (!row?.privateJwk) throw new Error('there is no key on this device to back up');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(row.publicKey) },
    await wrappingKey(passphrase, salt, iterations),
    new TextEncoder().encode(JSON.stringify(row.privateJwk)),
  );
  const file: BackupFile = {
    format: BACKUP_FORMAT, version: 1, publicKey: row.publicKey, fingerprint: row.id,
    createdAt: new Date(row.createdAt).toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64Url(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64Url(iv) },
    privateKey: toBase64Url(new Uint8Array(sealed)),
    handovers: handoversTo(rows, row.publicKey),
  };
  return { text: JSON.stringify(file, null, 2) + '\n', row };
}

/**
 * Open a backup file WITHOUT storing anything: the key, its private half as JWK, and its handovers.
 * F217.2's registry tool signs with a key opened this way and keeps it only in memory. A wrong
 * passphrase and a damaged file give the same message, because AES-GCM cannot tell them apart.
 */
export async function openBackup(text: string, passphrase: string): Promise<{
  key: SigningKey; jwk: JsonWebKey; handovers: Handover[]; createdAt: string;
}> {
  let file: BackupFile;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('this is not a signing-key backup file');
  }
  if (file?.format !== BACKUP_FORMAT || file.version !== 1) throw new Error('this is not a signing-key backup file');
  const it = file.kdf?.iterations;
  if (!Number.isInteger(it) || it < 1_000 || it > 10_000_000) throw new Error('the backup file asks for an unusable key-derivation setting');

  let jwk: JsonWebKey;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: u8(fromBase64Url(file.cipher.iv)), additionalData: new TextEncoder().encode(file.publicKey) },
      await wrappingKey(passphrase, fromBase64Url(file.kdf.salt), it),
      u8(fromBase64Url(file.privateKey)),
    );
    jwk = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('wrong passphrase, or the file is damaged');
  }
  const key = await importSigningKey(jwk);
  if (key.publicKey !== file.publicKey) throw new Error('the key inside the file does not match the key it names');
  return { key, jwk, handovers: file.handovers ?? [], createdAt: file.createdAt };
}

/**
 * Restore a key from its backup file. It becomes this device's current key; a different key that
 * was current steps down to earlier (no handover: a restore is not an endorsement).
 */
export async function restoreFromBackup(text: string, passphrase: string, store?: KeyStore): Promise<SigningKeyRow> {
  const { key, jwk, handovers, createdAt } = await openBackup(text, passphrase);
  const file = { handovers, createdAt };

  const s = store ?? (await defaultStore());
  const rows = await s.toArray();
  const id = await keyFingerprint(key.publicKey);
  for (const r of rows) if (r.state === 'current' && r.id !== id) await s.put({ ...r, state: 'earlier' });
  // The handovers that led to this key, so packages signed after a restore still carry them.
  for (const h of file.handovers ?? []) {
    const fromId = await keyFingerprint(h.from);
    const known = rows.find((r) => r.id === fromId);
    await s.put(known ? { ...known, state: 'earlier', handover: h }
      : { id: fromId, publicKey: h.from, createdAt: Date.parse(h.at) || 0, state: 'earlier', handover: h, origin: 'known' });
  }
  const existing = rows.find((r) => r.id === id);
  const row: SigningKeyRow = {
    ...(existing ?? { createdAt: Date.parse(file.createdAt) || Date.now(), origin: 'restored' as const }),
    id, publicKey: key.publicKey, privateJwk: jwk, state: 'current',
  };
  await s.put(row);
  return row;
}

// ── Checking a package on import ──────────────────────────────────────────────────────────────

/** Verify a package and say how its key relates to this device's keys. Never throws on bad input. */
export async function checkPackage(files: Record<string, Uint8Array>, store?: KeyStore): Promise<ShareSignature> {
  const v = await verifyPackage(files);
  if (v.state === 'unsigned') return { state: 'unsigned', files: v.files };
  let rows: SigningKeyRow[] = [];
  try {
    rows = await (store ?? (await defaultStore())).toArray();
  } catch {
    // The app database can be unavailable (a private window); the check itself still stands.
  }
  return {
    state: v.state, fingerprint: v.fingerprint, signedAt: v.signedAt, files: v.files,
    problems: v.problems.map(describeProblem), earlierKeys: v.earlierKeys,
    relation: relationToMe(v.fingerprint, rows),
  };
}

/** The one line shown where the import is reviewed. Names a key, never a person. */
export function signatureHeadline(s: ShareSignature): string {
  if (s.state === 'unsigned') return 'unsigned — nothing in it says who made it';
  const whose = s.relation === 'mine' ? ' (your key)' : s.relation === 'my-earlier' ? ' (your earlier key)' : '';
  const key = s.fingerprint ? `key ${shortFingerprint(s.fingerprint)}${whose}` : 'an unreadable key';
  const when = s.signedAt && !Number.isNaN(Date.parse(s.signedAt)) ? ` · ${s.signedAt.slice(0, 10)}` : '';
  switch (s.state) {
    case 'intact': return `signed and intact · ${key}${when}`;
    case 'altered': return `signed but altered · ${key}${when}`;
    case 'unverifiable': return `signed by ${key}${when} · this browser cannot check signatures; every file matches its listed hash`;
  }
}
