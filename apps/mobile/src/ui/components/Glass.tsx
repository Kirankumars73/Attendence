import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDeviceHealthStore } from '../../state/stores';
import { GlassSurface } from '../theme/blur';
import { getThemeTokens } from '../theme/tokens';

export function ScreenShell({
  children,
  scroll = true,
}: {
  children: ReactNode;
  scroll?: boolean;
}) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const networkOnline = useDeviceHealthStore((s) => s.networkOnline);
  const tokens = getThemeTokens(theme);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.bg }]}>
      <View
        pointerEvents="none"
        style={[
          styles.blobA,
          { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.05)' },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.blobB,
          { backgroundColor: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
        ]}
      />
      {!networkOnline ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <Banner text="Offline — sightings are queued safely on this device and will sync automatically." />
        </View>
      ) : null}
      {scroll ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>{children}</ScrollView>
      ) : (
        <View style={styles.scrollContent}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function GlassCard({ children }: { children: ReactNode }) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const reduceTransparency = useDeviceHealthStore((s) => s.reduceTransparency);
  return (
    <GlassSurface mode={theme} reduceTransparency={reduceTransparency} style={styles.card}>
      <View style={styles.cardInner}>{children}</View>
    </GlassSurface>
  );
}

export function GlassButton({
  label,
  onPress,
  variant = 'secondary',
  disabled = false,
  loading = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  loading?: boolean;
}) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const isPrimary = variant === 'primary';
  const bg = isPrimary ? tokens.text : tokens.glassStrong;
  const fg = isPrimary ? tokens.bg : tokens.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === 'destructive' ? tokens.text2 : tokens.glassBorder,
          borderStyle: variant === 'destructive' ? 'dashed' : 'solid',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>
          {variant === 'destructive' ? `⌫ ${label}` : label}
        </Text>
      )}
    </Pressable>
  );
}

export function GlassInput(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  return (
    <View style={styles.inputWrap}>
      {label ? <Text style={[styles.label, { color: tokens.text2 }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={tokens.text3}
        style={[
          styles.input,
          {
            color: tokens.text,
            backgroundColor: tokens.glass,
            borderColor: tokens.glassBorder,
          },
          style,
        ]}
        {...rest}
      />
    </View>
  );
}

export function Banner({ text }: { text: string }) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.banner,
        { backgroundColor: tokens.glassStrong, borderColor: tokens.glassBorder },
      ]}
    >
      <Text style={{ color: tokens.text, fontSize: 14 }}>△ {text}</Text>
    </View>
  );
}

export function StatusChip({ status }: { status: string }) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const labelMap: Record<string, { icon: string; label: string }> = {
    present: { icon: '✓', label: 'Present' },
    partial: { icon: '◐', label: 'Partial' },
    absent: { icon: '×', label: 'Absent' },
    excused: { icon: '◇', label: 'Excused' },
  };
  const entry = labelMap[status] ?? { icon: '○', label: status };
  const isPresent = status === 'present';
  return (
    <View
      accessibilityLabel={`Status: ${entry.label}`}
      style={[
        styles.chip,
        {
          backgroundColor: isPresent ? tokens.text : 'transparent',
          borderColor: tokens.glassBorder,
          borderStyle: status === 'absent' ? 'dashed' : 'solid',
        },
      ]}
    >
      <Text style={{ color: isPresent ? tokens.bg : tokens.text, fontSize: 12, fontWeight: '600' }}>
        {entry.icon} {entry.label}
      </Text>
    </View>
  );
}

export function LiveDot({ state }: { state: string }) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const map: Record<string, { icon: string; label: string }> = {
    detected: { icon: '●', label: 'Detected' },
    recently_seen: { icon: '◐', label: 'Recently seen' },
    not_detected: { icon: '○', label: 'Not detected' },
    bt_off: { icon: '⊘', label: 'Bluetooth off' },
    no_device: { icon: '□', label: 'No device' },
    silent_device: { icon: '☾', label: 'Silent device' },
  };
  const entry = map[state] ?? { icon: '○', label: state };
  return (
    <Text style={{ color: tokens.text2, fontSize: 12 }}>
      {entry.icon} {entry.label}
    </Text>
  );
}

export function TimelineBar({
  startMs,
  endMs,
  intervals,
}: {
  startMs: number;
  endMs: number;
  intervals: Array<{ startsAt: string; endsAt: string }>;
}) {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const span = Math.max(1, endMs - startMs);
  return (
    <View style={[styles.timelineTrack, { backgroundColor: tokens.glassStrong }]}>
      {intervals.map((iv, idx) => {
        const s = Math.max(startMs, Date.parse(iv.startsAt));
        const e = Math.min(endMs, Date.parse(iv.endsAt));
        if (e <= s) return null;
        const leftPct = ((s - startMs) / span) * 100;
        const widthPct = Math.max(2, ((e - s) / span) * 100);
        return (
          <View
            key={`${idx}-${iv.startsAt}`}
            style={[
              styles.timelineFill,
              { left: `${leftPct}%`, width: `${widthPct}%`, backgroundColor: tokens.text },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  blobA: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    top: -60,
    left: -60,
  },
  blobB: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    bottom: -40,
    right: -50,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },
  card: {
    width: '100%',
  },
  cardInner: {
    padding: 16,
    gap: 12,
  },
  button: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  inputWrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '500' },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  banner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  timelineTrack: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    position: 'relative',
  },
  timelineFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 5,
  },
});
