/** Daily Snapshot naming and rotation (CONTEXT.md: last seven kept). */

export const SNAPSHOT_KEEP = 7

const SNAPSHOT_FILE = /^snapshot-(\d{4}-\d{2}-\d{2})\.zip$/

export const snapshotFileName = (dayKey: string): string => `snapshot-${dayKey}.zip`

export const isSnapshotFile = (fileName: string): boolean => SNAPSHOT_FILE.test(fileName)

/** Oldest-first names beyond `keep`; file names sort with their clinic day. */
export const snapshotsToPrune = (fileNames: string[], keep: number = SNAPSHOT_KEEP): string[] => {
  const snapshots = fileNames.filter(isSnapshotFile).toSorted()
  return snapshots.length > keep ? snapshots.slice(0, snapshots.length - keep) : []
}
