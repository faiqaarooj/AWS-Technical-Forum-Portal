/**
 * Pure formatting and parsing helpers for the Student Portal.
 * Zero state, zero styling dependencies.
 */

/**
 * Format raw byte integer into human-readable string (B, KB, MB, GB).
 * @param {number|null|undefined} bytes
 * @returns {string} e.g. "42.6 KB", "1.2 MB", "0 B", or ""
 */
export const formatBytes = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

/**
 * Extract normalized file extension from filename or MIME type.
 * @param {string|null|undefined} filename
 * @param {string|null|undefined} fileType
 * @returns {string} e.g. "pdf", "docx", "pptx", "txt", or "file"
 */
export const getExt = (filename, fileType) => {
  if (filename && filename.includes('.')) {
    return filename.split('.').pop().toLowerCase();
  }
  if (fileType) {
    if (fileType.includes('pdf')) return 'pdf';
    if (fileType.includes('word') || fileType.includes('docx')) return 'docx';
    if (fileType.includes('presentation') || fileType.includes('pptx')) return 'pptx';
    if (fileType.includes('text') || fileType.includes('plain')) return 'txt';
  }
  return 'file';
};

