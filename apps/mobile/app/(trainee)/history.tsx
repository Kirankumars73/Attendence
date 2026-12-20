import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileApi, type DeviceAttendanceItem } from '../../src/api/endpoints';
import { useDeviceHealthStore } from '../../src/state/stores';
import { GlassCard, ScreenShell, StatusChip, TimelineBar } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function TraineeHistoryScreen() {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const [selected, setSelected] = useState<DeviceAttendanceItem | null>(null);

  const query = useQuery({
    queryKey: ['device-attendance'],
    queryFn: () => mobileApi.getDeviceAttendance(),
  });

  const items = query.data?.items ?? [];

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>History</Text>

      {selected ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            {selected.session.title}
          </Text>
          <View
            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <StatusChip status={selected.status} />
            <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
              {selected.percent.toFixed(1)}%
            </Text>
          </View>
          {selected.session.startedAt && selected.session.endedAt ? (
            <TimelineBar
              startMs={Date.parse(selected.session.startedAt)}
              endMs={Date.parse(selected.session.endedAt)}
              intervals={selected.intervals}
            />
          ) : null}
          <Text style={{ color: tokens.text2, fontSize: 13 }}>
            Present {Math.round(selected.presentSeconds / 60)}m / Active{' '}
            {Math.round(selected.activeSeconds / 60)}m
          </Text>
          {selected.flags.length > 0 ? (
            <Text style={{ color: tokens.text2, fontSize: 12 }}>
              Flags: {selected.flags.join(', ')}
            </Text>
          ) : null}
          <Pressable
            onPress={() => {
              setSelected(null);
            }}
          >
            <Text style={{ color: tokens.text, fontSize: 14, textDecorationLine: 'underline' }}>
              Back to list
            </Text>
          </Pressable>
        </GlassCard>
      ) : null}

      {items.length === 0 && !query.isLoading ? (
        <GlassCard>
          <Text style={{ color: tokens.text2, fontSize: 14 }}>
            No recorded attendance sessions yet.
          </Text>
        </GlassCard>
      ) : null}

      {items.map((item) => (
        <Pressable
          key={item.session.id}
          onPress={() => {
            setSelected(item);
          }}
        >
          <GlassCard>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600', flex: 1 }}>
                {item.session.title}
              </Text>
              <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>
                {item.percent.toFixed(1)}%
              </Text>
            </View>
            <StatusChip status={item.status} />
          </GlassCard>
        </Pressable>
      ))}
    </ScreenShell>
  );
}
