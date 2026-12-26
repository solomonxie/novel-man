import { NativeModules } from 'react-native';

/**
 * Five states, not two. A row that could never work here (no native module,
 * wrong platform) is hidden; one that could work later stays visible, or the
 * feature is invisible to exactly the people who need telling about it.
 */
export type DriveStatus = 'unsupported' | 'notEntitled' | 'driveOff' | 'notReady' | 'available';

export type DriveFile = { name: string; modifiedAt: number };

type NativeDrive = {
  status(): Promise<Exclude<DriveStatus, 'unsupported'>>;
  copyIn(fromPath: string, name: string): Promise<number>;
  copyOut(name: string, toPath: string): Promise<void>;
  latest(): Promise<DriveFile | null>;
  /** Every bundle in the container. Retention is decided here, not natively. */
  list(): Promise<DriveFile[]>;
  remove(name: string): Promise<void>;
  /** Every file under a folder of the container, as paths relative to it. */
  files(folder: string): Promise<string[]>;
  /** Keeps a folder out of the device's iCloud backup, which would count it a second time. */
  excludeFromBackup(path: string): Promise<void>;
};

/** Null on Android, and in any build this module was not compiled into. */
/** Absent in any build without the native module, which is a state the
 *  settings row already knows how to show. */
export const drive: NativeDrive | null =
  (NativeModules.IcloudDrive as NativeDrive | undefined) ?? null;
