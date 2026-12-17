import { Link } from 'react-router-dom';
import { PlayCircle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { resolveVideoThumbnailUrl } from '@/lib/apiBase';

type ContinueWatchingItem = {
  video_id: number;
  title: string;
  folder_id?: number | null;
  folder_name?: string | null;
  thumbnail_url?: string | null;
  last_position_seconds: number;
  duration_seconds?: number | null;
  progress_percent?: number | null;
};

type ContinueWatchingResponse = {
  items: ContinueWatchingItem[];
};

export default function ContinueWatchingRow() {
  const { data, isLoading } = useQuery({
    queryKey: ['continueWatching'],
    queryFn: () => apiClient('/dashboard/continue-watching') as Promise<ContinueWatchingResponse>,
    staleTime: 60_000,
  });

  const items = data?.items ?? [];
  if (isLoading || items.length === 0) {
    return null;
  }

  return (
    <section className="mb-8">
      <h2 className="font-display font-bold text-xl text-slate mb-4">Continue watching</h2>
      <div className="flex gap-4 overflow-x-auto pb-2 -mx-1 px-1 snap-x snap-mandatory scrollbar-thin">
        {items.map((item) => {
          const thumb = resolveVideoThumbnailUrl(item.thumbnail_url);
          const pct = item.progress_percent ?? 0;
          return (
            <Link
              key={item.video_id}
              to={`/dashboard/videos/${item.video_id}`}
              className="snap-start shrink-0 w-[min(100%,240px)] sm:w-[220px] bg-chalk border border-border-soft rounded-sm overflow-hidden hover:border-mint/30 hover:shadow-sm transition-all group"
            >
              <div className="relative aspect-video bg-monitor-bg">
                {thumb ? (
                  <img src={thumb} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <PlayCircle size={28} className="text-chalk/50" />
                  </div>
                )}
                <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
                  <PlayCircle size={40} className="text-white drop-shadow-md" />
                </div>
                {pct > 0 && (
                  <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/40">
                    <div
                      className="h-full bg-mint"
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="p-3">
                <div className="font-sans text-sm font-semibold text-ink line-clamp-2 leading-snug">
                  {item.title}
                </div>
                {item.folder_name && (
                  <p className="font-mono text-[9px] text-mint mt-1 uppercase tracking-wide truncate">
                    {item.folder_name}
                  </p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}