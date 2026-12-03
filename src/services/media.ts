import { upload } from '@vercel/blob/client';
import { api, ApiError } from './api';

export type MediaAsset = { id: string; name: string; contentType: string; size: number; createdAt: string; edited?: boolean };

export const MEDIA_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-matroska,audio/mpeg,audio/mp4,audio/wav,audio/x-wav,audio/ogg,audio/flac,audio/x-flac,image/jpeg,image/png,image/webp';
export const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv';

export const inferredMime = (file: File) => {
  const declared = file.type.toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  const extension = file.name.toLowerCase().split('.').pop() || '';
  const byExtension: Record<string, string> = {
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  };
  return byExtension[extension] || declared;
};

export const prettySize = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const listMedia = async () => (await api.get<{ assets: MediaAsset[] }>('/media/list')).assets || [];
export const mediaUrl = async (id: string) => (await api.get<{ url: string }>(`/media/url?id=${encodeURIComponent(id)}`)).url;

/** Uploads straight to private storage, then waits for the library entry the storage callback creates. */
export async function uploadMediaFile(file: File, onProgress?: (pct: number) => void): Promise<MediaAsset | null> {
  const before = new Set((await listMedia().catch(() => [] as MediaAsset[])).map((a) => a.id));
  try {
    await upload(`creator-media/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, file, {
      access: 'private',
      handleUploadUrl: '/api/media/upload',
      clientPayload: JSON.stringify({ name: file.name, type: inferredMime(file), size: file.size }),
      multipart: file.size > 100 * 1024 ** 2,
      onUploadProgress: ({ percentage }) => onProgress?.(Math.min(100, Math.round(percentage))),
    });
  } catch (e) {
    throw new ApiError(e instanceof ApiError ? e.status : 0, e instanceof Error ? e.message : 'Upload failed');
  }
  // The library row is written by the upload-completed callback; it usually lands within a few seconds.
  for (let attempt = 0; attempt < 12; attempt++) {
    const fresh = (await listMedia().catch(() => [] as MediaAsset[])).filter((a) => !before.has(a.id));
    const match = fresh.find((a) => a.name === file.name) || fresh[0];
    if (match) return match;
    await new Promise((r) => setTimeout(r, attempt < 4 ? 900 : 1800));
  }
  return null;
}
