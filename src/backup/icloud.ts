import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from '../storage/fs';

import { drive, type DriveFile, type DriveStatus } from '../../modules/icloud';
import { contentHash } from '../ai/cache';
import { lastUploadedAnywhere, lastUploadHash, recordUpload } from '../db/jobs';
import { hasBooks, listBookIds } from '../db/repo';
import { yieldToUI } from '../async/yield';
import { buildBundle, fingerprint, openBundle, type AssetSink, type OpenedBundle } from './bundle';
import { bundleName, isBundleName, type BundleAbout, type Snapshot } from './format';
import { backedUpAt, libraryToken, markBackedUp, subscribeToChanges, unnoticed } from './changes';
import { restoreBundle, type RestoreReport } from './restore';
import { recordAttempt } from './attempts';

const AUTO = 'icloud.auto';
const RESTORED = 'icloud.restoredAt';
const STAGED = 'icloud-upload.zip';
const STAGED_FILE = 'icloud-file.bin';
/** Source files, covers and pictures: stored once each, never re-uploaded while unchanged. */
const FILES = 'files';
const FILE_LEDGER = 'icloud-files';
/**
 * Two parts, sized so iCloud holds about one library and never grows with time:
 * `files/<path>.bin` — every source file, cover and picture, once, uploaded
 * only when new or changed — and one small state bundle (text, notes, progress,
 * settings) that replaces yesterday's. Deleting the app doesn't delete the
 * work; the newest state plus the files is the whole library.
 *
 * `backup_log` in `attempts.ts` records every write.
 */
const backupName = () => bundleName('library-novel-man');
/**
 * Reuses the upload ledger the bucket sync already keeps; there is no bucket.
 * Keyed by the file name, so a new day is itself a reason to write — the first
 * change after midnight writes today's file rather than finding yesterday's
 * hash unchanged and skipping.
 */
const LEDGER = 'icloud';

let running = false;

export type { DriveFile, DriveStatus };

export async function isAuto(): Promise<boolean> {
  return (await AsyncStorage.getItem(AUTO)) === 'on';
}

/**
 * The switch is the whole interface: on means every change ends up there, off
 * means nothing does. Flipping it on backs up at once rather than waiting for
 * a next launch that could be days away — which is also how "did that work?"
 * gets answered without a Sync Now button next to it.
 */
export async function setAuto(on: boolean) {
  await AsyncStorage.setItem(AUTO, on ? 'on' : 'off');
  if (on) await backUp();
}

// The status can only change while the app is in the background — the fix for
// every blocked state lives in the Settings app — so it is read once and
// re-read on the way back in.
let status: DriveStatus | null = drive ? null : 'unsupported';
const listeners = new Set<() => void>();

/**
 * One ask at a time. Reaching the ubiquity container is slow and the native
 * module answers on a single queue, so a second caller starting a second ask
 * does not get an answer sooner — it makes the first one later. Everyone who
 * asks while one is in flight gets that one.
 */
let asking: Promise<DriveStatus> | null = null;

export function refreshDriveStatus(): Promise<DriveStatus> {
  asking ??= (drive ? drive.status() : Promise.resolve<DriveStatus>('unsupported'))
    .then((next) => {
      status = next;
      for (const listener of listeners) listener();
      return next;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

export function useDriveStatus(): DriveStatus | null {
  const [current, setCurrent] = useState(status);
  useEffect(() => {
    const listener = () => setCurrent(status);
    listeners.add(listener);
    void refreshDriveStatus();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refreshDriveStatus();
    });
    return () => {
      listeners.delete(listener);
      subscription.remove();
    };
  }, []);
  return current;
}

/** Across months: on the 1st, the last backup is still last month's. */
export async function lastBackupAt(): Promise<number | null> {
  return lastUploadedAnywhere(LEDGER);
}

/** What the log records beside the size: the library this copy was of. */
const counts = (bundle: { about: BundleAbout }) => ({
  books: bundle.about.books,
  words: bundle.about.words,
});

/** The native side works in paths, not URIs — and a URI can be percent-encoded. */
function nativePath(file: File): string {
  return decodeURIComponent(file.uri.replace('file://', ''));
}


/**
 * Everything but the keys — text, notes, profiles, translations, progress,
 * settings and the source files. It used to leave the manuscripts out, on the
 * reasoning that the reader still had the file; the one event that destroys
 * the work also destroys the files, so the copy that outlives the app now
 * carries the books themselves. It costs megabytes and buys a restore that
 * needs nothing else.
 */
export async function backUp(): Promise<boolean> {
  // Recording the upload is itself a write, so without this the backup would
  // schedule the next one forever. It also keeps two from overlapping.
  if (running) return false;
  // Two reads, and most launches end here: nothing has been written since the
  // last copy went up, so there is nothing to say.
  const token = await libraryToken();
  if ((await backedUpAt(LEDGER)) === token) return false;
  // An empty shelf overwrites today's copy under the same day-named key.
  if (!(await hasBooks())) return false;
  if (!drive) return false;
  // A destination that is switched on and cannot be reached is a failure worth
  // recording, not a quiet nothing: it is the state someone needs told about.
  const state = await refreshDriveStatus();
  if (state !== 'available') {
    await unnoticed(() => recordAttempt('icloud', { ok: false, error: `iCloud is ${state}` }));
    return false;
  }
  running = true;
  try {
    const name = backupName();
    const listed = new Set(await drive.files(FILES));
    const current = new Set<string>();
    const sink: AssetSink = async (path, bytes) => {
      const file = `${FILES}/${path}.bin`;
      current.add(file);
      const hash = contentHash('icloud', fingerprint(bytes));
      if (listed.has(file) && (await lastUploadHash(FILE_LEDGER, file)) === hash) return;
      const staged = new File(Paths.cache, STAGED_FILE);
      if (staged.exists) staged.delete();
      staged.create();
      await staged.writeInSlices(bytes, yieldToUI);
      try {
        await drive!.copyIn(nativePath(staged), file);
      } finally {
        staged.delete();
      }
      await unnoticed(() => recordUpload(FILE_LEDGER, file, hash));
    };
    const bundle = await buildBundle(undefined, undefined, sink);
    const body = bundle.body as Uint8Array;
    const hash = contentHash('icloud', fingerprint(body));
    if ((await lastUploadHash(LEDGER, name)) === hash) {
      // Up to date is up to date, however it got that way.
      await markBackedUp(LEDGER, token);
      await unnoticed(() =>
        recordAttempt('icloud', { ok: true, bytes: body.length, name, ...counts(bundle) })
      );
      return false;
    }

    const staged = new File(Paths.cache, STAGED);
    if (staged.exists) staged.delete();
    staged.create();
    await staged.writeInSlices(body, yieldToUI);
    try {
      await drive.copyIn(nativePath(staged), name);
    } finally {
      staged.delete();
    }
    await unnoticed(() => recordUpload(LEDGER, name, hash));
    await markBackedUp(LEDGER, token);
    await unnoticed(() =>
      recordAttempt('icloud', { ok: true, bytes: body.length, name, ...counts(bundle) })
    );
    await prune();
    for (const file of listed) if (!current.has(file)) await drive.remove?.(file).catch(() => undefined);
    return true;
  } catch (problem) {
    // Recorded and swallowed rather than thrown. A backup must never interrupt
    // someone who is reading — that part was always right; throwing the reason
    // away with the interruption was not, and is what made three weeks of
    // failure look exactly like three weeks of nothing to do.
    await unnoticed(() => recordAttempt('icloud', { ok: false, error: problem }));
    return false;
  } finally {
    running = false;
  }
}

/**
 * The user pays for iCloud, so a count is what bounds the bill — one copy: a new
 * day's file replaces the last one. The bucket tier
 * keeps everything instead; that is the one that answers "what did this look
 * like in March".
 *
 * Only ever deletes bundles this app named. A file someone dropped in the
 * folder themselves is not ours to tidy up.
 */
const KEEP = 1;

async function prune(): Promise<void> {
  if (!drive?.list || !drive.remove) return;
  try {
    const files = (await drive.list())
      .filter((file) => !file.name.includes('/') && isBundleName(file.name))
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
    for (const file of files.slice(KEEP)) await drive.remove(file.name);
  } catch {
    // A backup that was written is a backup that worked; tidying is not.
  }
}

/**
 * Every backup in the container, newest first — the one the app keeps, and
 * anything a reader dropped in the folder themselves.
 */
/** Shared the same way, and for the same reason, as the status above. */
let listing: Promise<DriveFile[]> | null = null;

export function listBackups(): Promise<DriveFile[]> {
  if (!drive?.list) return Promise.resolve([]);
  listing ??= drive
    .list()
    .then((files) =>
      files.filter((file) => isBundleName(file.name)).sort((a, b) => b.modifiedAt - a.modifiedAt)
    )
    .finally(() => {
      listing = null;
    });
  return listing;
}

/**
 * One of them, as bytes. It comes down through a file because that is what
 * the native side speaks, and because a bundle iCloud has only a placeholder
 * for has to be pulled down before it can be read at all.
 */
export async function readBackup(name: string): Promise<Uint8Array> {
  if (!drive) throw new Error('unsupported');
  const staged = new File(Paths.cache, 'icloud-restore.zip');
  if (staged.exists) staged.delete();
  await drive.copyOut(name, nativePath(staged));
  try {
    return staged.bytesSync();
  } finally {
    staged.delete();
  }
}

export async function openBackup(bytes: Uint8Array): Promise<OpenedBundle> {
  const opened = openBundle(bytes);
  if (!opened.snapshot.external) return opened;
  if (!drive) throw new Error('unsupported');
  for (const path of assetPaths(opened.snapshot)) {
    try {
      opened.assets[path] = await fetchFile(`${FILES}/${path}.bin`);
    } catch {
      // The book comes back waiting for its file, as it does for any missing source.
    }
  }
  return opened;
}

function assetPaths(snapshot: Snapshot): string[] {
  const paths: string[] = [];
  for (const { assets } of snapshot.books) {
    if (assets.cover) paths.push(assets.cover);
    if (assets.source) paths.push(assets.source);
    paths.push(...Object.values(assets.portraits), ...(assets.pictures ?? []));
  }
  return paths;
}

async function fetchFile(name: string): Promise<Uint8Array> {
  const staged = new File(Paths.cache, STAGED_FILE);
  if (staged.exists) staged.delete();
  await drive!.copyOut(name, nativePath(staged));
  try {
    return staged.bytesSync();
  } finally {
    staged.delete();
  }
}

export async function removeBackup(name: string): Promise<void> {
  if (drive?.remove) await drive.remove(name);
}

export async function backUpIfAuto(): Promise<void> {
  if (!(await isAuto())) return;
  await backUp();
}

/**
 * A change is a write, and the wait is what makes that affordable: importing a
 * novel is thousands of writes, and typing a note is one every keystroke, so
 * the backup runs once the writing has stopped rather than once per row.
 */
const QUIET = 30000;
let pending: ReturnType<typeof setTimeout> | null = null;

function schedule() {
  if (running) return;
  if (pending) clearTimeout(pending);
  // Nothing is awaited anywhere in here: a backup never makes anyone wait,
  // and a failed one is answered by the next change, not by an alert.
  pending = setTimeout(() => {
    pending = null;
    backUpIfAuto().catch(() => undefined);
  }, QUIET);
}

/**
 * Backs up whenever the data changes, and again on the way out — leaving the
 * app is the one moment a pending wait would otherwise be lost, and a real
 * background task would need a permission this feature hasn't earned.
 *
 * Launching is deliberately not one of those moments. A backup is seconds of
 * work, and the second the app opens is the second someone is waiting to read;
 * anything owed from a session that ended without one is taken on the way out
 * of this one, or by the next change, whichever comes first.
 */
export function watchForChanges(): () => void {
  const unsubscribe = subscribeToChanges(schedule);
  const subscription = AppState.addEventListener('change', (next) => {
    if (next !== 'background') return;
    if (pending) clearTimeout(pending);
    pending = null;
    backUpIfAuto().catch(() => undefined);
  });
  return () => {
    unsubscribe();
    subscription.remove();
  };
}

/**
 * A wipe empties the shelf and clears the marker below, which between them are
 * everything `restoreOnLaunch` checks — so without this the next launch quietly
 * pulls the library back, settings and all, and turns the switch back on.
 */
export async function suppressLaunchRestore(): Promise<void> {
  await AsyncStorage.setItem(RESTORED, String(Date.now()));
}

/**
 * A fresh install, once, before the shelf has anything on it — no prompt. The
 * user has no context for a "restore from backup?" dialog on first launch,
 * and getting their work back is the entire point of having backed it up.
 */
export async function restoreOnLaunch(): Promise<RestoreReport | null> {
  if (!drive) return null;
  if (await AsyncStorage.getItem(RESTORED)) return null;
  if ((await listBookIds()).length > 0) return null;
  if ((await refreshDriveStatus()) !== 'available') return null;

  const newest = await drive.latest();
  if (!newest) return null;

  const staged = new File(Paths.cache, STAGED);
  await drive.copyOut(newest.name, nativePath(staged));
  const bytes = staged.bytesSync();
  staged.delete();

  const report = await restoreBundle(await openBackup(bytes), { settings: true });
  await AsyncStorage.setItem(RESTORED, String(Date.now()));
  // The backup only exists because the switch was on before the reinstall.
  await AsyncStorage.setItem(AUTO, 'on');
  return report;
}
