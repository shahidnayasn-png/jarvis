import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { JARVIS_COLORS } from '@/constants/theme';

interface StatusPillProps {
  isOnline: boolean;
  micActive: boolean;
  wakeWordActive: boolean;
  onStopMic?: () => void;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  isOnline,
  micActive,
  wakeWordActive,
  onStopMic,
}) => {
  return (
    <View style={styles.row}>
      <View
        style={[
          styles.pill,
          { borderColor: isOnline ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.45)' },
        ]}
      >
        <View
          style={[
            styles.dot,
            { backgroundColor: isOnline ? JARVIS_COLORS.emerald : JARVIS_COLORS.amber },
          ]}
        />
        <Text style={styles.pillText}>{isOnline ? 'ONLINE' : 'OFFLINE MODE'}</Text>
      </View>

      {(micActive || wakeWordActive) && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onStopMic}
          style={[styles.pill, styles.micPill]}
        >
          <Ionicons name="mic" size={12} color={JARVIS_COLORS.cyanBright} />
          <Text style={[styles.pillText, { color: JARVIS_COLORS.cyanBright }]}>
            {micActive ? 'MIC LIVE' : 'WAKE ACTIVE'}
          </Text>
          {onStopMic && (
            <Ionicons name="close-circle" size={13} color={JARVIS_COLORS.cyanBright} />
          )}
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(8, 16, 34, 0.85)',
  },
  micPill: {
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pillText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
});
