import * as Haptics from 'expo-haptics';

async function safeHaptic(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch {
    // No-op when platform or device does not support haptics
  }
}

export async function hapticMicStart(enabled: boolean): Promise<void> {
  if (!enabled) {
    return;
  }
  await safeHaptic(() =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  );
}

export async function hapticMicStop(enabled: boolean): Promise<void> {
  if (!enabled) {
    return;
  }
  await safeHaptic(() =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  );
}

export async function hapticChipSelect(enabled: boolean): Promise<void> {
  if (!enabled) {
    return;
  }
  await safeHaptic(() => Haptics.selectionAsync());
}

export async function hapticSaveSuccess(enabled: boolean): Promise<void> {
  if (!enabled) {
    return;
  }
  await safeHaptic(() =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  );
}

export async function hapticDeleteWarning(enabled: boolean): Promise<void> {
  if (!enabled) {
    return;
  }
  await safeHaptic(() =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  );
}
