import { isSnapshotFile, SNAPSHOT_KEEP, snapshotFileName, snapshotsToPrune } from '../snapshots'

describe('daily Snapshot naming and rotation', () => {
  it('names a Snapshot by its clinic day', () => {
    expect(snapshotFileName('2026-12-08')).toBe('snapshot-2026-12-08.zip')
    expect(isSnapshotFile('snapshot-2026-12-08.zip')).toBe(true)
    expect(isSnapshotFile('vetcare-backup-2026-12-08.zip')).toBe(false)
    expect(isSnapshotFile('snapshot-2026-12-08.zip.bak')).toBe(false)
  })

  it('prunes nothing at or under the keep limit', () => {
    expect(snapshotsToPrune([])).toEqual([])
    expect(snapshotsToPrune(['snapshot-2026-12-01.zip', 'snapshot-2026-12-02.zip'])).toEqual([])
  })

  it('prunes the oldest days beyond seven, whatever the input order', () => {
    const files = [
      'other.zip',
      'snapshot-2026-12-08.zip',
      'snapshot-2026-12-01.zip',
      'snapshot-2026-12-03.zip',
      'snapshot-2026-12-02.zip',
      'snapshot-2026-12-07.zip',
      'snapshot-2026-12-04.zip',
      'snapshot-2026-12-06.zip',
      'snapshot-2026-12-05.zip',
      'snapshot-2026-12-09.zip',
    ]
    expect(snapshotsToPrune(files)).toEqual(['snapshot-2026-12-01.zip', 'snapshot-2026-12-02.zip'])
    expect(SNAPSHOT_KEEP).toBe(7)
  })
})
