import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from '../src/navigation/router';
import { useTranslation } from 'react-i18next';

import { listBookNames } from '../src/db/repo';
import { enqueueImport } from '../src/import/queue';
import { Search } from '../src/ui/primitives';
import { radius, space, usePalette } from '../src/theme';

type Shelf = Awaited<ReturnType<typeof listBookNames>>;

/** A file shared in from another app: a book of its own, or more words for one already here. */
export default function Incoming() {
  const { t } = useTranslation();
  const palette = usePalette();
  const { uri, name } = useLocalSearchParams<{ uri: string; name: string }>();
  const [shelf, setShelf] = useState<Shelf>([]);
  const [into, setInto] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    listBookNames().then(setShelf).catch(() => setShelf([]));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const books = shelf.filter((b) => !q || `${b.title} ${b.author ?? ''}`.toLowerCase().includes(q));
    return books.sort((a, b) => a.title.localeCompare(b.title)).slice(0, 200);
  }, [shelf, query]);

  const go = (target: string | null) => {
    enqueueImport(target ? { uri, name, into: target } : { uri, name, match: true });
    router.back();
  };

  return (
    <View style={[styles.page, { backgroundColor: palette.bg }]}>
      <Stack.Screen options={{ title: t('incoming.title') }} />
      <Text style={{ color: palette.dim, fontSize: 13, paddingHorizontal: space.lg }}>{name}</Text>
      <Pressable
        onPress={() => go(null)}
        style={[styles.option, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>{t('incoming.newBook')}</Text>
      </Pressable>
      <Text style={[styles.label, { color: palette.dim }]}>{t('incoming.pick')}</Text>
      <View style={{ paddingHorizontal: space.lg }}>
        <Search value={query} onChange={setQuery} placeholder={t('incoming.search')} />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(b) => b.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              setInto(item.id);
              go(item.id);
            }}
            style={[styles.row, { borderColor: palette.border, opacity: into && into !== item.id ? 0.4 : 1 }]}
          >
            <Text style={{ color: palette.text, fontSize: 16 }} numberOfLines={1}>{item.title}</Text>
            {item.author ? <Text style={{ color: palette.dim, fontSize: 13 }} numberOfLines={1}>{item.author}</Text> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: space.md },
  option: { margin: space.lg, padding: space.lg, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 13, textTransform: 'uppercase', paddingHorizontal: space.lg, marginBottom: space.sm },
  row: { paddingVertical: space.md, paddingHorizontal: space.lg, borderBottomWidth: StyleSheet.hairlineWidth },
});
