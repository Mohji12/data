import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { fetchVideoDetail, postPlayAudit } from '@/src/api/videos';
import { useVideoWatchProgress } from '@/src/hooks/useVideoWatchProgress';
import { buildWebViewVideoHtml, toEmbeddableVideoUrl } from '@/src/lib/videoEmbed';
import { colors, spacing } from '@/src/constants/theme';

export default function VideoPlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const videoId = Number(id);

  const { data: video, isLoading, error } = useQuery({
    queryKey: ['video', videoId],
    enabled: Number.isFinite(videoId),
    queryFn: () => fetchVideoDetail(videoId),
  });

  useVideoWatchProgress(Number.isFinite(videoId) ? videoId : null);

  useEffect(() => {
    if (!video?.video_url) return;
    void postPlayAudit(videoId).catch(() => {});
  }, [video?.video_url, videoId]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.mint} />
      </View>
    );
  }

  if (error || !video) {
    return (
      <View style={styles.center}>
        <Text style={styles.err}>{error instanceof Error ? error.message : 'Video unavailable'}</Text>
      </View>
    );
  }

  const embed = toEmbeddableVideoUrl(video.video_url);
  if (!embed) {
    return (
      <View style={styles.center}>
        <Text style={styles.err}>No playable link for this video.</Text>
      </View>
    );
  }

  const html = buildWebViewVideoHtml(embed, video.title);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{video.title}</Text>
      <View style={styles.player}>
        <WebView
          source={{ html }}
          style={styles.webview}
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
          javaScriptEnabled
        />
      </View>
      {video.description ? <Text style={styles.desc}>{video.description}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.chalkWarm, padding: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  err: { color: colors.blush, textAlign: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.slate, marginBottom: spacing.sm },
  player: { height: 220, backgroundColor: colors.monitorBg, borderRadius: 6, overflow: 'hidden' },
  webview: { flex: 1 },
  desc: { marginTop: spacing.md, color: colors.inkMuted, fontSize: 14, lineHeight: 20 },
});