import type { BookRecord } from '../db/repo';

export const BUNDLE_FORMAT = 'novel-man-bundle';
export const BUNDLE_VERSION = 3;
export const BUNDLE_EXTENSION = 'zip';
/** What the bundle was called before it was named for what it already was. */
export const LEGACY_EXTENSION = 'nmbak';

/** Either name opens: a backup taken by an older build is still a backup. */
export function isBundleName(name: string): boolean {
  return name.endsWith(`.${BUNDLE_EXTENSION}`) || name.endsWith(`.${LEGACY_EXTENSION}`);
}

/**
 * One versioned shape for every destination — a file you keep and a bucket you
 * own carry the same bytes, so a restore path never has to care where it came
 * from. No credential is ever a field here: keys live in the keychain and stay
 * on the device that made them.
 */
export type Snapshot = {
  format: typeof BUNDLE_FORMAT;
  version: number;
  createdAt: number;
  app: string;
  books: BundledBook[];
  /** App preferences. Never a credential: those live in the keychain. */
  settings?: Record<string, string>;
  /**
   * Which source catalogs this device had kept, and how big each was — not the
   * rows themselves. A catalog is 78,000 lines of somebody else's public list:
   * it would be most of the bundle, it goes stale, and it can be fetched
   * again. What cannot be fetched again is the knowledge that this reader had
   * bothered to keep it, so a restore queues them back.
   */
  catalogs?: { source: string; fetchedAt: number; count: number }[];
  /**
   * Written by builds that left the manuscripts out, and still read because
   * those bundles are still in people's iCloud folders: their books arrive
   * without text and wait for the file. Nothing writes it any more.
   */
  contentOmitted?: boolean;
  /**
   * Set on a daily copy that holds only what changed since a weekly one. Such
   * a bundle is restored together with that weekly copy — see `chain.ts`.
   */
  changes?: Changes;
  /** Source files, covers and pictures are not in this bundle; they sit beside it once each, under `files/`. */
  external?: boolean;
};

export type Changes = {
  /** The weekly copy's file name, in the same folder. */
  base: string;
  baseCreatedAt: number;
  /** Every book on the shelf that day, changed or not: what is gone is gone. */
  present: string[];
  /** Reading position of every book, which moves daily and weighs nothing. */
  offsets: Record<string, number>;
};

/** A daily copy is a newer shape than an older build can restore on its own. */
export const CHANGES_VERSION = 4;
export const EXTERNAL_VERSION = 5;

/**
 * The one page of a backup anybody reads before restoring it: how much is in
 * there. It rides in its own tiny entry rather than being worked out from the
 * snapshot, because the snapshot is a book's worth of JSON per book and the
 * question "which of these ten copies do I want" should not cost a parse of
 * thirteen megabytes to answer.
 */
export type BundleAbout = {
  createdAt: number;
  books: number;
  chapters: number;
  notes: number;
  people: number;
  places: number;
  terms: number;
  words: number;
};

export const ABOUT = 'about.json';

export type BundledBook = BookRecord & {
  /** Paths inside the bundle, so a reader never touches a device path. */
  assets: {
    cover?: string;
    portraits: Record<string, string>;
    source?: string;
    /** Drawn images, under the names their rows already point at. */
    pictures?: string[];
  };
  /** Text, chapters and the heavy rows unchanged: they are in the weekly copy. */
  fromBase?: boolean;
};

export class BundleError extends Error {
  constructor(
    public code: 'not-a-bundle' | 'too-new' | 'unreadable' | 'missing-base',
    public detail?: string
  ) {
    super(code);
  }
}

export function validate(snapshot: unknown): Snapshot {
  const candidate = snapshot as Snapshot;
  if (!candidate || candidate.format !== BUNDLE_FORMAT) throw new BundleError('not-a-bundle');
  // A newer bundle may carry fields this build would silently drop on restore.
  if (candidate.version > EXTERNAL_VERSION) throw new BundleError('too-new', String(candidate.version));
  if (!Array.isArray(candidate.books)) throw new BundleError('unreadable');
  return candidate;
}

/**
 * One file per day, named for the day, sorting chronologically because the
 * stamp leads — first when it was taken, then what it is for, then whose it
 * is: `2026-03-09-library-novel-man.zip`. A dated file is the only way to
 * answer "what did this look like in March" — a name that is overwritten all
 * month cannot, because by the time you ask, March has written over itself
 * thirty times.
 *
 * What bounds the count is retention, not the name: iCloud keeps the latest
 * few and prunes, a bucket keeps every one. See `backup-restore`.
 *
 * Local time, because the day someone means is the one on their calendar.
 */
export function dayStamp(at = new Date()): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${at.getFullYear()}-${month}-${day}`;
}

export function bundleName(label: string, at = new Date()): string {
  return `${dayStamp(at)}-${label}.${BUNDLE_EXTENSION}`;
}

/**
 * To the second, for the copies where a day is not enough to tell two apart:
 * emptying an already-empty library twice must not overwrite the first file.
 */
export function secondStamp(at = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}` +
    `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  );
}

/**
 * The day a bundle is for, read back off its name. Bundles from the monthly
 * scheme before this one are still bundles, and still readable, so their names
 * are still understood — the first of that month.
 */
export function dateOf(name: string): Date | null {
  const second = /(?:^|[-/])(\d{4})(\d{2})(\d{2})\d{6}(?:\D|$)/.exec(name);
  if (second) {
    const at = new Date(Number(second[1]), Number(second[2]) - 1, Number(second[3]));
    return Number.isNaN(at.getTime()) || Number(second[2]) > 12 || Number(second[3]) > 31 ? null : at;
  }
  const day = /(?:^|[-/])(\d{4})-(\d{2})-(\d{2})(?:\D|$)/.exec(name);
  if (day) {
    const at = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
    return Number.isNaN(at.getTime()) || Number(day[2]) > 12 || Number(day[3]) > 31 ? null : at;
  }
  const month = /(?:^|\/)(\d{4})(0[1-9]|1[0-2])-/.exec(name);
  return month ? new Date(Number(month[1]), Number(month[2]) - 1, 1) : null;
}
