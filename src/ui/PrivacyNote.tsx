import { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { demoMode } from '../dev/demo';
import { radius, space, usePalette } from '../theme';

export const SOURCE_URL = 'https://github.com/solomonxie/novel-man';
const SOURCE_LABEL = SOURCE_URL.replace('https://', '');
const SEEN = 'privacy.noteSeen';

let settle: () => void = () => undefined;
const settled = new Promise<void>((resolve) => {
  settle = resolve;
});

/** Resolves once the first-launch sheet is out of the way, so launch alerts can wait for it. */
export const privacyNoteSettled = () => settled;

export function PrivacyNoteOnFirstLaunch({ skip }: { skip: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (skip || demoMode()) return settle();
    AsyncStorage.getItem(SEEN)
      .then((seen) => (seen ? settle() : setVisible(true)))
      .catch(settle);
  }, [skip]);

  return (
    <PrivacyNote
      visible={visible}
      onClose={() => {
        setVisible(false);
        void AsyncStorage.setItem(SEEN, 'yes').catch(() => undefined);
        settle();
      }}
    />
  );
}

export function PrivacyNote({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const palette = usePalette();
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, backgroundColor: palette.surface }}>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.lock}>
            <Text style={styles.lockGlyph}>🔒</Text>
          </View>
          <Text style={[styles.title, { color: palette.text }]}>{t('privacy.title')}</Text>
          <Text style={[styles.sub, { color: palette.dim }]}>{t('privacy.sub')}</Text>
          <Item icon="📱" tint="rgba(59,130,246,0.2)" title={t('privacy.deviceTitle')} body={t('privacy.deviceBody')} />
          <Item icon="☁️" tint="rgba(139,92,246,0.2)" title={t('privacy.storageTitle')} body={t('privacy.storageBody')} />
          <Item icon="🌐" tint="rgba(234,179,8,0.2)" title={t('privacy.onlineTitle')} body={t('privacy.onlineBody')} />
          <Item icon="🧑‍💻" tint="rgba(52,211,153,0.2)" title={t('privacy.sourceTitle')} body={t('privacy.sourceBody')}>
            <Pressable onPress={() => void Linking.openURL(SOURCE_URL)} hitSlop={8} accessibilityRole="link">
              <Text style={[styles.text, { color: palette.accent }]}>{SOURCE_LABEL}</Text>
            </Pressable>
          </Item>
        </ScrollView>
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={[styles.button, { backgroundColor: palette.accent }]}
          >
            <Text style={[styles.buttonText, { color: palette.onAccent }]}>{t('privacy.gotIt')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Item({ icon, tint, title, body, children }: {
  icon: string;
  tint: string;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={styles.item}>
      <View style={[styles.icon, { backgroundColor: tint }]}>
        <Text>{icon}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.itemTitle, { color: palette.text }]}>{title}</Text>
        <Text style={[styles.text, { color: palette.dim }]}>{body}</Text>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingTop: space.xxl, paddingBottom: space.lg },
  lock: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(52,211,153,0.16)',
    marginBottom: space.md,
  },
  lockGlyph: { fontSize: 28 },
  title: { fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: space.sm },
  sub: { fontSize: 14, textAlign: 'center', marginBottom: space.xl },
  item: { flexDirection: 'row', gap: space.md, marginBottom: space.lg },
  icon: { width: 30, height: 30, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  text: { fontSize: 14, lineHeight: 19 },
  foot: { paddingHorizontal: space.xl, paddingTop: space.md },
  button: { height: 50, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700' },
});
