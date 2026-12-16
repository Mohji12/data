/** Port of critical-pulse-hub-main/src/lib/videoUrl.ts (embed helpers). */
export function toEmbeddableVideoUrl(rawUrl?: string | null): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === 'player.vimeo.com' && u.pathname.startsWith('/video/')) return u.toString();
    if (host.endsWith('vimeo.com')) {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] === 'video' && parts[1]) return `https://player.vimeo.com/video/${parts[1]}`;
      if (parts[0] && /^\d+$/.test(parts[0])) return `https://player.vimeo.com/video/${parts[0]}`;
    }
    if (host.includes('youtube.com') && u.pathname.startsWith('/embed/')) return u.toString();
    if (host.includes('youtube.com') && u.pathname === '/watch') {
      const id = u.searchParams.get('v');
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
    if (host.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
  } catch {
    /* legacy */
  }
  return url.replace('watch?v=', 'embed/').replace('youtu.be/', 'youtube.com/embed/');
}

export function buildWebViewVideoHtml(embedUrl: string, title: string): string {
  const src = embedUrl.replace(/"/g, '&quot;');
  const safeTitle = title.replace(/</g, '&lt;');
  return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0"/>
<style>html,body{margin:0;padding:0;background:#111927;height:100%;} iframe{width:100%;height:100%;border:0;}</style>
</head><body>
<iframe src="${src}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="${safeTitle}"></iframe>
</body></html>`;
}