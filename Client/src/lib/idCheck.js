import api from '../api/http';

// Photos are shrunk in the browser before the check (the server's AI check skips files over ~3.7 MB).
const MAX_SIDE = 1600;

async function shrink(file) {
  if (!/^image\/(png|jpe?g|webp)$/i.test(String(file?.type || ''))) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob || file;
  } catch {
    return file;
  }
}

/**
 * Asks the server whether a photo shows an ID or passport. Resolves false only when the check clearly says it
 * doesn't; any error (not signed in, offline, AI unavailable) resolves true, and the server checks again at booking.
 */
export async function looksLikeId(file) {
  try {
    const small = await shrink(file);
    const body = new FormData();
    body.append('photo', small, small === file ? file.name : 'id-photo.jpg');
    const { data } = await api.post('/id-check', body, { timeout: 30000 });
    return data?.ok !== false;
  } catch {
    return true;
  }
}
