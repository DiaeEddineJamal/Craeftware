/* The media library's data: list, upload (field `files`, up to 30 at once), alt text, delete. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';

export type Media = {
  id: number;
  filename: string;
  original_name: string;
  mime: string;
  size: number;
  url: string;
  alt: string | null;
  folder: string | null;
  created_at: string;
};
export type MediaKind = '' | 'image' | 'video' | 'file';

export const useMedia = (kind: MediaKind) =>
  useQuery({
    queryKey: ['media', kind],
    queryFn: () => api<Media[]>(`/api/admin/media${kind ? `?kind=${kind}` : ''}`),
  });

export function useUpload() {
  const qc = useQueryClient();
  return async (files: FileList | File[]) => {
    const form = new FormData();
    for (const f of Array.from(files)) form.append('files', f);
    const out = await api<Media[]>('/api/admin/media', { form });
    void qc.invalidateQueries({ queryKey: ['media'] });
    void qc.invalidateQueries({ queryKey: ['stats'] });
    return out;
  };
}

export const isImage = (m: Pick<Media, 'mime'>) => m.mime.startsWith('image/');
export const isVideo = (m: Pick<Media, 'mime'>) => m.mime.startsWith('video/');

export function fileSize(bytes: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[i], maximumFractionDigits: 1 }).format(n);
}
