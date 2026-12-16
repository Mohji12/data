import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { fetchVideoFolders, fetchVideos } from '@/src/api/videos';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';

export default function VideosScreen() {
  const router = useRouter();
  const [folder, setFolder] = useState<{ id: number; name: string } | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const { data: folders, isLoading: foldersLoading } = useQuery({
    queryKey: ['videoFolders'],
    queryFn: fetchVideoFolders,
  });

  const activeSearch = search.trim().length >= 2 ? search.trim() : '';
  const { data: videoPage, isLoading: videosLoading } = useQuery({
    queryKey: ['videos', folder?.id, page, activeSearch],
    enabled: !!folder,
    queryFn: () =>
      fetchVideos({
        folderId: folder!.id,
        title: activeSearch || undefined,
        page,
        pageSize: 20,
      }),
  });

  if (!folder) {
    return (
      <Screen scroll={false}>
        <Text style={styles.title}>Video library</Text>
        {foldersLoading ? (
          <ActivityIndicator color={colors.mint} />
        ) : (
          <FlatList
            data={folders || []}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ paddingBottom: 40 }}
            renderItem={({ item }) => (
              <Pressable style={styles.folder} onPress={() => setFolder({ id: item.id, name: item.name })}>
                <Text style={styles.folderName}>{item.name}</Text>
                <Text style={styles.arrow}>→</Text>
              </Pressable>
            )}
            ListEmptyComponent={<Text style={styles.muted}>No folders available.</Text>}
          />
        )}
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      <Pressable onPress={() => { setFolder(null); setPage(1); }}>
        <Text style={styles.back}>← Folders</Text>
      </Pressable>
      <Text style={styles.title}>{folder.name}</Text>
      <TextInput
        style={styles.search}
        placeholder="Search videos…"
        placeholderTextColor={colors.inkFaint}
        value={search}
        onChangeText={(t) => { setSearch(t); setPage(1); }}
      />
      {videosLoading ? (
        <ActivityIndicator color={colors.mint} />
      ) : (
        <FlatList
          data={videoPage?.items || []}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <Pressable
              style={styles.videoRow}
              onPress={() => router.push({ pathname: '/(app)/video/[id]', params: { id: String(item.id) } })}
            >
              <Text style={styles.videoTitle}>{item.title}</Text>
            </Pressable>
          )}
          ListEmptyComponent={<Text style={styles.muted}>No videos in this folder.</Text>}
          ListFooterComponent={
            videoPage?.has_more ? (
              <Pressable style={styles.more} onPress={() => setPage((p) => p + 1)}>
                <Text style={styles.moreText}>Load more</Text>
              </Pressable>
            ) : undefined
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: colors.slate, marginBottom: spacing.md },
  back: { color: colors.mint, marginBottom: spacing.sm },
  folder: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    marginBottom: spacing.sm,
  },
  folderName: { fontSize: 16, color: colors.slate, flex: 1 },
  arrow: { color: colors.mint },
  search: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.chalk,
    borderRadius: 4,
    padding: 12,
    marginBottom: spacing.md,
    color: colors.ink,
  },
  videoRow: {
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  videoTitle: { color: colors.slate, fontSize: 15 },
  muted: { color: colors.inkMuted, marginTop: spacing.md },
  more: { padding: spacing.md, alignItems: 'center' },
  moreText: { color: colors.mint, fontWeight: '600' },
});