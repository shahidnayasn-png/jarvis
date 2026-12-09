import React from 'react';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';
import { JARVIS_COLORS } from '@/constants/theme';

interface JarvisLogoProps {
  size?: number;
}

export const JarvisLogo: React.FC<JarvisLogoProps> = ({ size = 34 }) => {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <G fill="none" stroke={JARVIS_COLORS.cyan} strokeWidth={2.2}>
        <Circle cx="32" cy="32" r="28" strokeOpacity={0.35} />
        <Path
          d="M 32 8 A 24 24 0 0 1 56 32"
          stroke={JARVIS_COLORS.cyanBright}
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        <Path
          d="M 32 56 A 24 24 0 0 1 8 32"
          stroke={JARVIS_COLORS.electricBlue}
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        <Circle cx="32" cy="32" r="14" strokeOpacity={0.75} />
        <Line x1="32" y1="4" x2="32" y2="12" strokeOpacity={0.7} />
        <Line x1="32" y1="52" x2="32" y2="60" strokeOpacity={0.7} />
        <Line x1="4" y1="32" x2="12" y2="32" strokeOpacity={0.7} />
        <Line x1="52" y1="32" x2="60" y2="32" strokeOpacity={0.7} />
      </G>
      <Circle cx="32" cy="32" r="5.5" fill={JARVIS_COLORS.cyanBright} />
    </Svg>
  );
};
