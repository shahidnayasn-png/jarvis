import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { JARVIS_COLORS } from '@/constants/theme';
import { OrbState } from '@/types/jarvis';

interface JarvisOrbProps {
  state: OrbState;
  rmsLevel?: number;
  size?: number;
  onPress?: () => void;
}

const STATE_META: Record<
  OrbState,
  { primary: string; secondary: string; label: string }
> = {
  idle: {
    primary: JARVIS_COLORS.cyan,
    secondary: JARVIS_COLORS.electricBlue,
    label: 'STANDBY',
  },
  listening: {
    primary: JARVIS_COLORS.cyanBright,
    secondary: '#0EA5E9',
    label: 'LISTENING',
  },
  thinking: {
    primary: '#818CF8',
    secondary: JARVIS_COLORS.electricBlue,
    label: 'PROCESSING',
  },
  speaking: {
    primary: JARVIS_COLORS.emerald,
    secondary: JARVIS_COLORS.cyan,
    label: 'SPEAKING',
  },
  error: {
    primary: JARVIS_COLORS.crimson,
    secondary: '#FB7185',
    label: 'ATTENTION',
  },
};

export const JarvisOrb: React.FC<JarvisOrbProps> = ({
  state,
  rmsLevel = 0,
  size = 210,
  onPress,
}) => {
  const outerRotate = useSharedValue(0);
  const innerRotate = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    const outerDuration =
      state === 'thinking' ? 2400 : state === 'listening' ? 4200 : 11000;
    const innerDuration =
      state === 'thinking' ? 1800 : state === 'speaking' ? 3200 : 8000;

    outerRotate.value = 0;
    outerRotate.value = withRepeat(
      withTiming(360, { duration: outerDuration, easing: Easing.linear }),
      -1,
      false
    );

    innerRotate.value = 0;
    innerRotate.value = withRepeat(
      withTiming(-360, { duration: innerDuration, easing: Easing.linear }),
      -1,
      false
    );
  }, [state, outerRotate, innerRotate]);

  useEffect(() => {
    const targetScale =
      state === 'listening'
        ? 1.06 + rmsLevel * 0.14
        : state === 'speaking'
        ? 1.09
        : state === 'thinking'
        ? 1.04
        : state === 'error'
        ? 1.05
        : 1.03;

    const duration =
      state === 'listening' ? 180 : state === 'speaking' ? 420 : state === 'thinking' ? 600 : 2200;

    pulse.value = withRepeat(
      withTiming(targetScale, { duration, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [state, rmsLevel, pulse]);

  const outerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${outerRotate.value}deg` }],
  }));

  const innerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${innerRotate.value}deg` }, { scale: pulse.value }],
  }));

  const corePulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const meta = STATE_META[state];

  return (
    <Pressable onPress={onPress} style={[styles.container, { width: size, height: size }]}>
      {/* Ambient Halo */}
      <Animated.View
        style={[
          styles.halo,
          corePulseStyle,
          {
            width: size * 0.92,
            height: size * 0.92,
            borderRadius: size,
            borderColor: meta.primary,
            shadowColor: meta.primary,
          },
        ]}
      />

      {/* Outer HUD Ring */}
      <Animated.View style={[styles.layer, outerStyle, { width: size, height: size }]}>
        <Svg width={size} height={size} viewBox="0 0 200 200">
          <Circle
            cx="100"
            cy="100"
            r="90"
            stroke={meta.secondary}
            strokeWidth="1.5"
            strokeOpacity="0.35"
            fill="none"
            strokeDasharray="10 6"
          />
          <Path
            d="M 100 10 A 90 90 0 0 1 182 62"
            stroke={meta.primary}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 100 190 A 90 90 0 0 1 18 138"
            stroke={meta.primary}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      </Animated.View>

      {/* Inner Segmented Ring */}
      <Animated.View style={[styles.layer, innerStyle, { width: size, height: size }]}>
        <Svg width={size} height={size} viewBox="0 0 200 200">
          <Circle
            cx="100"
            cy="100"
            r="68"
            stroke={meta.primary}
            strokeWidth="2.4"
            strokeOpacity="0.65"
            strokeDasharray="24 14 8 14"
            fill="none"
          />
          <Circle
            cx="100"
            cy="100"
            r="50"
            stroke={meta.secondary}
            strokeWidth="1.6"
            strokeOpacity="0.55"
            fill="none"
          />
        </Svg>
      </Animated.View>

      {/* Central Core */}
      <Animated.View style={[styles.coreWrap, corePulseStyle]}>
        <Svg width={size * 0.48} height={size * 0.48} viewBox="0 0 100 100">
          <Defs>
            <RadialGradient id="jarvisCoreGrad" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
              <Stop offset="38%" stopColor={meta.primary} stopOpacity="0.85" />
              <Stop offset="85%" stopColor={meta.secondary} stopOpacity="0.28" />
              <Stop offset="100%" stopColor={meta.secondary} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx="50" cy="50" r="48" fill="url(#jarvisCoreGrad)" />
          <Circle
            cx="50"
            cy="50"
            r="22"
            stroke="#E0F7FF"
            strokeWidth="1.5"
            strokeOpacity="0.7"
            fill="none"
          />
        </Svg>
        <Text style={[styles.stateLabel, { color: meta.primary }]}>{meta.label}</Text>
      </Animated.View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  layer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: JARVIS_COLORS.cyan,
    backgroundColor: 'rgba(29, 142, 255, 0.06)',
    shadowOpacity: 0.4,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  coreWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateLabel: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.4,
  },
});
