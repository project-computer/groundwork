/**
 * Saves a Blob through a temporary anchor and returns the download filename.
 * The object URL is revoked on the next task so the browser has time to start
 * the download before the URL disappears.
 */
export const downloadBlob = (filename: string, blob: Blob): string => {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
  return anchor.download
}
