import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { getThemeTokens } from './tokens';

export interface GlassSurfaceProps {
  children: ReactNode;
  mode?: 'dark' | 'light';
  reduceTransparency?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Monochrome glass container with a reduce-transparency opaque fallback (#141414 / #efefef).
 * Caps blur intensity to 48 to keep Android mid-range rendering smooth.
 */
export function GlassSurface({
  children,
  mode = 'dark',
  reduceTransparency = false,
  style,
}: GlassSurfaceProps) {
  const tokens = getThemeTokens(mode);
  const borderStyle: ViewStyle = {
    borderWidth: 1,
    borderColor: tokens.glassBorder,
    borderRadius: tokens.radii.lg,
    overflow: 'hidden',
  };

  if (reduceTransparency) {
    return (
      <View
        style={[
          borderStyle,
          {
            backgroundColor: mode === 'dark' ? 'rgba(20,20,20,0.92)' : 'rgba(239,239,239,0.92)',
          },
          style,
        ]}
      >
        <View style={[styles.topHighlight, { backgroundColor: tokens.glassHighlight }]} />
        {children}
      </View>
    );
  }

  return (
    <View style={[borderStyle, style]}>
      <BlurView
        intensity={tokens.blurIntensity}
        tint={mode === 'dark' ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
        ]}
      />
      <View style={[styles.topHighlight, { backgroundColor: tokens.glassHighlight }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  topHighlight: {
    height: 1,
    width: '100%',
    opacity: 0.65,
  },
});
