import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { JARVIS_COLORS } from '@/constants/theme';
import { OrbState } from '@/types/jarvis';

interface SoundWaveVisualizerProps {
  orbState: OrbState;
  rmsLevel: number;
  barCount?: number;
}

const WaveBar: React.FC<{
  index: number;
  total: number;
  active: boolean;
  rmsLevel: number;
  color: string;
}> = ({ index, total, active, rmsLevel, color }) => {
  const height = useSharedValue(8);

  useEffect(() => {
    const center = (total - 1) / 2;
    const dist = 1 - Math.abs(index - center) / Math.max(1, center);
    if (!active) {
      height.value = withTiming(8 + dist * 6, { duration: 250 });
      return;
    }
    const waveOffset = Math.abs(Math.sin(Date.now() * 0.008 + index * 0.7));
    const energy = Math.max(0.22, rmsLevel);
    const target = 10 + (dist * 34 + waveOffset * 18) * energy;
    height.value = withTiming(target, { duration: 110 });
  }, [active, rmsLevel, index, total, height]);

  const animStyle = useAnimatedStyle(() => ({
    height: height.value,
    backgroundColor: color,
  }));

  return <Animated.View style={[styles.bar, animStyle]} />;
};

export const SoundWaveVisualizer: React.FC<SoundWaveVisualizerProps> = ({
  orbState,
  rmsLevel,
  barCount = 19,
}) => {
  const active = orbState === 'listening' || orbState === 'speaking';
  const color =
    orbState === 'speaking'
      ? JARVIS_COLORS.emerald
      : orbState === 'listening'
      ? JARVIS_COLORS.cyanBright
      : orbState === 'thinking'
      ? '#818CF8'
      : JARVIS_COLORS.textMuted;

  const effectiveRms = orbState === 'speaking' ? 0.65 : rmsLevel;

  return (
    <View style={styles.container}>
      {Array.from({ length: barCount }).map((_, idx) => (
        <WaveBar
          key={idx}
          index={idx}
          total={barCount}
          active={active}
          rmsLevel={effectiveRms}
          color={color}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  bar: {
    width: 4,
    borderRadius: 99,
    minHeight: 6,
  },
});
