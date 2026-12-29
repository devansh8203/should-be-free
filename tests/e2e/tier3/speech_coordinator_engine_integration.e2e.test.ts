import {
  buildCategoryInput,
  createTestSpeechCoordinator,
  findAccountByName,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import {
  createFakeSpeechAdapter,
  createTestApp,
} from '../helpers/harness';

describe('Tier 3 — SpeechCoordinator × LocalActionEngine × Expense Registry', () => {
  it('T3-18: OS offline STT unavailable cascades to whisper_rn, piping transcript into AppController capture & commit', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.settings.setWhisperEnabled(true);
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );

    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: false,
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: true,
      transcript: 'Paid 280 for filter coffee and dosa via UPI',
      durationMs: 2100,
    });

    const coordinator = createTestSpeechCoordinator([osStt, whisper]);
    await coordinator.start({
      locale: 'en-IN',
      preferOffline: true,
      contextualStrings: ['UPI', 'Swiggy', 'Zomato', 'dosa'],
    });
    const speechResult = await coordinator.stop();
    expect(speechResult.provider).toBe('whisper_rn');

    const cap = normalizeCaptureResult(
      await app.controller.captureText(speechResult.transcript, '2026-06-15'),
    );
    expect(cap.drafts.length).toBeGreaterThanOrEqual(1);
    const totalMinor = cap.drafts.reduce((s, d) => s + d.amountMinor, 0);
    expect(totalMinor).toBe(28000);

    await app.controller.commitDrafts(cap.rawDrafts);
    const txs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(txs.reduce((s, t) => s + t.amountMinor, 0)).toBe(28000);
    expect(txs.every((t) => t.accountId === upi.id)).toBe(true);
  });

  it('T3-19: OS offline STT en-IN streams partials, handles mid-speech abort() cleanly, and skips Whisper', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.categories.create(
      buildCategoryInput({ name: 'Pet Care', keywords: ['pedigree', 'kibble'] }),
    );

    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: true,
      partials: ['Paid 120', 'Paid 120 for chai'],
      transcript: 'Paid 120 for chai via UPI',
      durationMs: 1300,
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: true,
      transcript: 'should not be used',
    });

    const coordinator = createTestSpeechCoordinator([osStt, whisper]);
    const customVocab = ['UPI', 'Cash', 'Credit Card', 'pedigree', 'kibble'];

    // Capture #1 aborted mid-speech -> zero DB writes
    await coordinator.start({
      locale: 'en-IN',
      preferOffline: true,
      contextualStrings: customVocab,
    });
    await coordinator.abort();
    expect(osStt.abortCount).toBe(1);
    expect(await app.controller.transactions.list()).toHaveLength(0);

    // Capture #2 succeeds with streaming partials
    const partials: string[] = [];
    await coordinator.start({
      locale: 'en-IN',
      preferOffline: true,
      contextualStrings: customVocab,
      onPartialResult: (t) => partials.push(t),
    });
    const speechRes = await coordinator.stop();

    expect(speechRes.provider).toBe('expo_speech_recognition');
    expect(partials).toEqual(['Paid 120', 'Paid 120 for chai']);
    expect(osStt.startCalls[1].contextualStrings).toEqual(customVocab);
    expect(whisper.startCalls).toHaveLength(0);

    const cap = normalizeCaptureResult(
      await app.controller.captureText(speechRes.transcript, '2026-06-15'),
    );
    await app.controller.commitDrafts(cap.rawDrafts);
    const txs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(txs).toHaveLength(1);
    expect(txs[0].amountMinor).toBe(12000);
  });
});
