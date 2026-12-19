import * as SQLite from 'expo-sqlite'

export type MediaStatus = 'pending' | 'uploading' | 'uploaded' | 'failed'

export type MediaQueueRow = {
  attachment_id: string
  visit_id: string
  patient_id: string
  file_uri: string
  mime_type: string
  byte_size: number
  caption: string
  status: MediaStatus
  attempts: number
  last_error: string | null
  created_at: number
}

export type NewMedia = Omit<
  MediaQueueRow,
  'status' | 'attempts' | 'last_error' | 'created_at'
>

let database: SQLite.SQLiteDatabase | null = null

export const getDatabase = async (): Promise<SQLite.SQLiteDatabase> => {
  if (database !== null) return database
  const opened = await SQLite.openDatabaseAsync('vetcare.db')
  await opened.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS media_outbox (
      attachment_id TEXT PRIMARY KEY NOT NULL,
      visit_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      file_uri TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at INTEGER NOT NULL
    );
  `)
  database = opened
  return opened
}

export const enqueueMedia = async (
  input: NewMedia,
): Promise<MediaQueueRow> => {
  const db = await getDatabase()
  const row: MediaQueueRow = {
    ...input,
    status: 'pending',
    attempts: 0,
    last_error: null,
    created_at: Date.now(),
  }
  await db.runAsync(
    `INSERT INTO media_outbox
       (attachment_id, visit_id, patient_id, file_uri, mime_type, byte_size,
        caption, status, attempts, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (attachment_id) DO UPDATE
     SET file_uri = excluded.file_uri, mime_type = excluded.mime_type,
         byte_size = excluded.byte_size, caption = excluded.caption`,
    row.attachment_id,
    row.visit_id,
    row.patient_id,
    row.file_uri,
    row.mime_type,
    row.byte_size,
    row.caption,
    row.status,
    row.attempts,
    row.last_error,
    row.created_at,
  )
  return row
}

export const listMedia = async (): Promise<MediaQueueRow[]> => {
  const db = await getDatabase()
  return db.getAllAsync<MediaQueueRow>(
    'SELECT * FROM media_outbox ORDER BY created_at DESC',
  )
}

export const getMedia = async (
  attachmentId: string,
): Promise<MediaQueueRow | null> => {
  const db = await getDatabase()
  return db.getFirstAsync<MediaQueueRow>(
    'SELECT * FROM media_outbox WHERE attachment_id = ?',
    attachmentId,
  )
}

export type MediaPatch = {
  status: MediaStatus
  lastError: string | null
  incrementAttempts?: boolean
}

export const updateMedia = async (
  attachmentId: string,
  patch: MediaPatch,
): Promise<MediaQueueRow | null> => {
  const db = await getDatabase()
  await db.runAsync(
    `UPDATE media_outbox
     SET status = ?, last_error = ?, attempts = attempts + ?
     WHERE attachment_id = ?`,
    patch.status,
    patch.lastError,
    patch.incrementAttempts === true ? 1 : 0,
    attachmentId,
  )
  return getMedia(attachmentId)
}
