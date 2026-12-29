import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { formatCompactAmount, TYPOGRAPHY, useAppTheme } from '../theme';

export interface TrendBarBucket {
  label: string;
  amountMinor: number;
  isCurrent?: boolean;
}

export interface TrendBarChartProps {
  buckets: TrendBarBucket[];
  currency: string;
  height?: number;
  accentColor?: string;
}

export function TrendBarChart({
  buckets,
  currency,
  height = 148,
  accentColor,
}: TrendBarChartProps): React.JSX.Element {
  const theme = useAppTheme();
  const barTint = accentColor ?? theme.colors.accent.primary;
  const maxMinor = buckets.reduce(
    (max, b) => Math.max(max, b.amountMinor),
    0,
  );

  if (buckets.length === 0 || maxMinor <= 0) {
    return (
      <View
        testID="trend-chart-empty"
        style={[
          styles.emptyBox,
          {
            backgroundColor: theme.colors.bg.subtle,
            borderRadius: theme.radii.lg,
          },
        ]}
      >
        <Text
          style={[TYPOGRAPHY.body, { color: theme.colors.text.secondary }]}
        >
          No spending trend bars yet for this period.
        </Text>
      </View>
    );
  }

  const width = 320;
  const topPad = 14;
  const bottomPad = 24;
  const plotHeight = height - topPad - bottomPad;
  const count = buckets.length;
  const step = width / count;
  const barWidth = Math.max(4, Math.min(28, step * 0.62));
  const labelInterval = count > 12 ? Math.ceil(count / 6) : 1;

  return (
    <View testID="trend-bar-chart" style={styles.container}>
      <View style={styles.headerRow}>
        <Text
          style={[TYPOGRAPHY.micro, { color: theme.colors.text.secondary }]}
        >
          Peak: {formatCompactAmount(maxMinor, currency)}
        </Text>
      </View>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <Line
          x1={0}
          y1={topPad + plotHeight}
          x2={width}
          y2={topPad + plotHeight}
          stroke={theme.colors.border.hairline}
          strokeWidth={1}
        />
        {buckets.map((bucket, idx) => {
          const ratio = bucket.amountMinor > 0 ? bucket.amountMinor / maxMinor : 0;
          const barH = bucket.amountMinor > 0 ? Math.max(3, ratio * plotHeight) : 0;
          const x = idx * step + (step - barWidth) / 2;
          const y = topPad + plotHeight - barH;
          const showLabel =
            idx === 0 || idx === count - 1 || idx % labelInterval === 0;

          return (
            <React.Fragment key={`${bucket.label}-${idx}`}>
              {barH > 0 ? (
                <Rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={barH}
                  rx={Math.min(4, barWidth / 2)}
                  fill={bucket.isCurrent ? barTint : `${barTint}99`}
                />
              ) : null}
              {showLabel ? (
                <SvgText
                  x={x + barWidth / 2}
                  y={height - 6}
                  fontSize={9}
                  fill={theme.colors.text.secondary}
                  textAnchor="middle"
                >
                  {bucket.label}
                </SvgText>
              ) : null}
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 4,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  emptyBox: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
});
