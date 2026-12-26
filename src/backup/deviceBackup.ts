import type { Directory } from '../storage/fs';
import { drive } from '../../modules/icloud';

const done = new Set<string>();

/** Our own backup folders are already copied elsewhere; the device's iCloud backup must not store them again. */
export function keepOutOfDeviceBackup(dir: Directory): void {
  if (!drive?.excludeFromBackup || done.has(dir.uri)) return;
  done.add(dir.uri);
  drive.excludeFromBackup(decodeURIComponent(dir.uri.replace('file://', ''))).catch(() => done.delete(dir.uri));
}
