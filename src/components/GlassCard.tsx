import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { JARVIS_COLORS } from '@/constants/theme';

interface GlassCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  highlight?: boolean;
}

export const GlassCard: React.FC<GlassCardProps> = ({ children, style, highlight = false }) => {
  return (
    <View
      style={[
        styles.card,
        highlight && styles.highlighted,
        style,
      ]}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    padding: 16,
  },
  highlighted: {
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.bgElevated,
  },
});
