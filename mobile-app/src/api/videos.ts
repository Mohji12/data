import { apiClient } from '@/src/api/client';

export type VideoFolder = { id: number; name: string };

export type VideoListItem = {
  id: number;
  title: string;
  thumbnail_url?: string | null;
  folder_name?: string;
};

export type VideoListPage = {
  items: VideoListItem[];
  total: number;
  has_more: boolean;
};

export type VideoDetail = {
  id: number;
  title: string;
  description?: string | null;
  video_url: string;
  thumbnail_url?: string | null;
};

export function fetchVideoFolders() {
  return apiClient<VideoFolder[]>('/videos/folders');
}

export function fetchVideos(params: {
  folderId?: number;
  title?: string;
  page?: number;
  pageSize?: number;
}) {
  const p = new URLSearchParams();
  if (params.folderId) p.set('folder_id', String(params.folderId));
  if (params.title) p.set('title', params.title);
  p.set('page', String(params.page ?? 1));
  p.set('page_size', String(params.pageSize ?? 20));
  return apiClient<VideoListPage>(`/videos?${p.toString()}`);
}

export function fetchVideoDetail(videoId: number) {
  return apiClient<VideoDetail>(`/videos/${videoId}`);
}

export function postPlayAudit(videoId: number) {
  return apiClient(`/videos/${videoId}/play-audit`, { method: 'POST', body: '{}' });
}

export function postVideoProgress(
  videoId: number,
  payload: { delta_seconds: number; position_seconds?: number },
) {
  return apiClient(`/videos/${videoId}/progress`, {
    method: 'POST',
    body: JSON.stringify({
      delta_seconds: payload.delta_seconds,
      position_seconds: payload.position_seconds,
    }),
  });
}