import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { formatAmount, TYPOGRAPHY, useAppTheme } from '../theme';

export interface DonutSlice {
  id: string;
  label: string;
  valueMinor: number;
  percentage: number;
  color: string;
}

export interface DonutChartProps {
  slices: DonutSlice[];
  totalMinor: number;
  currency: string;
  size?: number;
  strokeWidth?: number;
}

export function DonutChart({
  slices,
  totalMinor,
  currency,
  size = 164,
  strokeWidth = 22,
}: DonutChartProps): React.JSX.Element {
  const theme = useAppTheme();
  const nonZeroSlices = slices.filter((s) => s.valueMinor > 0);
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  if (totalMinor <= 0 || nonZeroSlices.length === 0) {
    return (
      <View
        testID="donut-chart-empty"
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
          No expense data for this month yet.
        </Text>
      </View>
    );
  }

  const sliceArcs = nonZeroSlices.reduce<
    { slice: DonutSlice; arcLength: number; dashOffset: number }[]
  >((acc, slice) => {
    const prevEnd =
      acc.length > 0
        ? -acc[acc.length - 1].dashOffset + acc[acc.length - 1].arcLength
        : 0;
    const fraction = slice.valueMinor / totalMinor;
    const arcLength = Math.max(0.5, fraction * circumference);
    acc.push({
      slice,
      arcLength,
      dashOffset: -prevEnd,
    });
    return acc;
  }, []);

  return (
    <View testID="donut-chart" style={styles.container}>
      <View style={[styles.svgWrap, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <G rotation={-90} origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={theme.colors.bg.subtle}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            {sliceArcs.map(({ slice, arcLength, dashOffset }) => (
              <Circle
                key={slice.id}
                cx={center}
                cy={center}
                r={radius}
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${arcLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                fill="transparent"
              />
            ))}
          </G>
        </Svg>
        <View style={styles.centerOverlay} pointerEvents="none">
          <Text
            style={[TYPOGRAPHY.micro, { color: theme.colors.text.secondary }]}
          >
            Spent
          </Text>
          <Text
            testID="donut-chart-total"
            numberOfLines={1}
            style={[
              TYPOGRAPHY.amountMd,
              { color: theme.colors.text.primary, maxWidth: size - 48 },
            ]}
          >
            {formatAmount(totalMinor, currency)}
          </Text>
        </View>
      </View>

      <View style={styles.legend}>
        {nonZeroSlices.slice(0, 6).map((slice) => (
          <View key={slice.id} style={styles.legendRow}>
            <View
              style={[styles.dot, { backgroundColor: slice.color }]}
            />
            <Text
              numberOfLines={1}
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.primary, flex: 1 },
              ]}
            >
              {slice.label}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.amountSm,
                { color: theme.colors.text.secondary, marginRight: 8 },
              ]}
            >
              {Math.round(slice.percentage)}%
            </Text>
            <Text
              style={[TYPOGRAPHY.amountSm, { color: theme.colors.text.primary }]}
            >
              {formatAmount(slice.valueMinor, currency)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: 16,
  },
  svgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legend: {
    width: '100%',
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  emptyBox: {
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
});
