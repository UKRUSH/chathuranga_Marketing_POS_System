/** Public URL of a stored file (shared by server and browser code). */
export function fileUrl(fileId: string): string {
  return `/api/files/${fileId}`;
}
