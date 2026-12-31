import {
  createLocalActionEngine,
  validateAndNormalizeEngineOutput,
  type DomainRuntimeContext,
  type EngineParseResult,
  type LLMProvider,
} from '@should-be-free/local-action-engine';

import {
  createAccountsRepository,
  createCategoriesRepository,
  createNodeSqliteDriver,
  createTransactionsRepository,
  runMigrations,
  seedDefaults,
  type DatabaseDriver,
} from '../db';
import { mapProposalsToAppResult } from '../domain/draftMapper';
import { EXPENSE_ACTION_REGISTRY } from '../domain/expenseActions';

interface PromptEvalCase {
  id: string;
  label: string;
  transcript: string;
  simulatedLlmJson: string;
  expectValid: boolean;
  expectedDraftCount?: number;
  expectedEditCount?: number;
  expectedDeleteCount?: number;
  expectedCurrencies?: string[];
  expectedTotalAmountMinor?: number;
  expectedCategories?: string[];
}

const REFERENCE_DATE = '2026-12-30';

const EVAL_CASES: readonly PromptEvalCase[] = [
  {
    id: 'noisy_homophone_tea',
    label: 'STT homophone ("tee") + missing currency',
    transcript: 'spent one twenty on tee via gpay',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 120,
                description: 'tea',
                category: 'Chai & Snacks',
                account: 'UPI',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 12000,
    expectedCategories: ['Chai & Snacks'],
  },
  {
    id: 'spoken_numbers_two_fifty',
    label: 'Spoken numbers without digits ("two fifty")',
    transcript: 'two fifty for auto ride home cash',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 250,
                description: 'auto ride home',
                category: 'Transport & Auto',
                account: 'Cash',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 25000,
    expectedCategories: ['Transport & Auto'],
  },
  {
    id: 'run_on_no_punctuation_multi',
    label: 'Run-on STT without punctuation or "and"',
    transcript: '120 chai 350 lunch 80 auto all upi',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 120,
                description: 'chai',
                category: 'Chai & Snacks',
                account: 'UPI',
              },
              {
                type: 'expense',
                amount: 350,
                description: 'lunch',
                category: 'Food & Dining',
                account: 'UPI',
              },
              {
                type: 'expense',
                amount: 80,
                description: 'auto',
                category: 'Transport & Auto',
                account: 'UPI',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 3,
    expectedTotalAmountMinor: 55000,
  },
  {
    id: 'period_separated_dictation',
    label: 'Period-separated voice sentences',
    transcript: 'Paid 120 for chai. 350 for lunch. 1500 electricity bill.',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 120,
                description: 'chai',
                category: 'Chai & Snacks',
              },
              {
                type: 'expense',
                amount: 350,
                description: 'lunch',
                category: 'Food & Dining',
              },
              {
                type: 'expense',
                amount: 1500,
                description: 'electricity bill',
                category: 'Bills & Utilities',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 3,
    expectedTotalAmountMinor: 197000,
  },
  {
    id: 'hinglish_dictation',
    label: 'Hinglish mixed expense',
    transcript: 'kal raat dinner pe 850 kharch kiye credit card se',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 850,
                description: 'dinner',
                category: 'Food & Dining',
                account: 'Credit Card',
                date: '2026-12-29',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 85000,
  },
  {
    id: 'self_correction_stt',
    label: 'Self-correction inside voice dictation',
    transcript: 'paid 400 wait no 450 for poha and tres leches at cafe',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 450,
                description: 'poha and tres leches',
                category: 'Food & Dining',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 45000,
  },
  {
    id: 'household_knife_category',
    label: 'Non-keyword item ("chef knife") -> Home & Kitchen',
    transcript: 'bought a sharp chef knife for 699 on amazon',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 699,
                description: 'chef knife',
                merchant: 'Amazon',
                category: 'Home & Kitchen',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedCategories: ['Home & Kitchen'],
  },
  {
    id: 'multi_currency_usd',
    label: 'Foreign currency expense (USD)',
    transcript: 'paid twelve dollars fifty cents for cloud app',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 12.5,
                currency: 'USD',
                description: 'cloud app',
                category: 'Subscriptions',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedCurrencies: ['USD'],
    expectedTotalAmountMinor: 1250,
  },
  {
    id: 'multi_currency_eur',
    label: 'Foreign currency expense (EUR)',
    transcript: 'euro 18 for museum ticket',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 18,
                currency: 'EUR',
                description: 'museum ticket',
                category: 'Entertainment',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedCurrencies: ['EUR'],
    expectedTotalAmountMinor: 1800,
  },
  {
    id: 'income_tax_is_expense',
    label: 'Income tax should remain expense, not income',
    transcript: 'paid 15000 income tax from bank account',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 15000,
                description: 'income tax',
                category: 'Finance & Fees',
                account: 'Bank Account',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedCategories: ['Finance & Fees'],
  },
  {
    id: 'salary_lakh_shorthand',
    label: 'Indian lakh shorthand income',
    transcript: 'salary one point two lakh credited to bank',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'income',
                amount: 120000,
                description: 'salary',
                category: 'Salary',
                account: 'Bank Account',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 12000000,
  },
  {
    id: 'transfer_accounts',
    label: 'Transfer between distinct accounts',
    transcript: 'moved 5000 from bank to cash wallet',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'transfer',
                amount: 5000,
                description: 'transfer to cash',
                account: 'Bank Account',
                toAccount: 'Cash',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 1,
    expectedTotalAmountMinor: 500000,
  },
  {
    id: 'mixed_expense_and_income',
    label: 'Multi-entry mixing expense and refund income',
    transcript: 'spent 900 on groceries and got 200 cashback on credit card',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 900,
                description: 'groceries',
                category: 'Groceries',
              },
              {
                type: 'income',
                amount: 200,
                description: 'cashback',
                category: 'Refund / Cashback',
                account: 'Credit Card',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 2,
    expectedTotalAmountMinor: 110000,
  },
  {
    id: 'multiline_paste',
    label: 'Multi-line notes paste',
    transcript: '180 metro\n420 pharmacy\n1100 haircut',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 180,
                description: 'metro',
                category: 'Transport & Auto',
              },
              {
                type: 'expense',
                amount: 420,
                description: 'pharmacy',
                category: 'Health & Medical',
              },
              {
                type: 'expense',
                amount: 1100,
                description: 'haircut',
                category: 'Personal Care',
              },
            ],
          },
        },
      ],
    }),
    expectValid: true,
    expectedDraftCount: 3,
    expectedTotalAmountMinor: 170000,
  },
  {
    id: 'edit_last_entry',
    label: 'Edit last transaction amount',
    transcript: 'actually change the last expense to 220',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'edit_transaction',
          arguments: {
            target: { selector: 'last' },
            patch: { amount: 220 },
          },
        },
      ],
    }),
    expectValid: true,
    expectedEditCount: 1,
  },
  {
    id: 'delete_by_description',
    label: 'Delete entry by description',
    transcript: 'remove the coffee entry please',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'delete_transaction',
          arguments: {
            target: { selector: 'by_description', query: 'coffee' },
          },
        },
      ],
    }),
    expectValid: true,
    expectedDeleteCount: 1,
  },
  {
    id: 'non_financial_chatter',
    label: 'Non-financial chatter empty actions array is rejected by envelope min(1)',
    transcript: 'uh hello testing microphone check one two',
    simulatedLlmJson: JSON.stringify({ actions: [] }),
    expectValid: false,
  },
  {
    id: 'reject_negative_amount',
    label: 'Sanity check rejects negative amount',
    transcript: 'refund minus 100',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: -100,
                description: 'bad entry',
              },
            ],
          },
        },
      ],
    }),
    expectValid: false,
  },
  {
    id: 'reject_zero_amount',
    label: 'Sanity check rejects zero amount',
    transcript: 'free sample zero rupees',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 0,
                description: 'zero entry',
              },
            ],
          },
        },
      ],
    }),
    expectValid: false,
  },
  {
    id: 'reject_empty_description',
    label: 'Sanity check rejects blank description',
    transcript: 'spent 50',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 50,
                description: '   ',
              },
            ],
          },
        },
      ],
    }),
    expectValid: false,
  },
  {
    id: 'reject_too_many_items',
    label: 'Sanity check rejects > 8 items in one batch',
    transcript: 'nine coffees',
    simulatedLlmJson: JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: Array.from({ length: 9 }, (_, i) => ({
              type: 'expense',
              amount: 10 + i,
              description: `item ${i + 1}`,
            })),
          },
        },
      ],
    }),
    expectValid: false,
  },
  {
    id: 'reject_malformed_json',
    label: 'Malformed LLM prose without JSON is rejected cleanly',
    transcript: 'um I am not sure what you mean',
    simulatedLlmJson: 'Sure! Here is your expense summary.',
    expectValid: false,
  },
];

describe('Noisy-STT & Multi-Entry Prompt Contract Eval', () => {
  it('keeps the compiled system prompt compact and explicitly multi-entry aware', async () => {
    let capturedPrompt = '';
    const captureProvider: LLMProvider = {
      tier: 'tier1_llama_rn',
      isAvailable: async () => ({ available: true }),
      generate: async (req) => {
        capturedPrompt = req.systemPrompt;
        return {
          ok: true,
          rawText: '{"actions":[]}',
          latencyMs: 1,
        };
      },
    };

    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      await runMigrations(driver);
      await seedDefaults(driver);
      const accounts = await createAccountsRepository(driver).list(false);
      const categories = await createCategoriesRepository(driver).list(
        undefined,
        false,
      );

      const engine = createLocalActionEngine({
        registry: EXPENSE_ACTION_REGISTRY,
        tier1Provider: captureProvider,
        preferredTierOrder: ['tier1_llama_rn'],
      });

      const context: DomainRuntimeContext = {
        referenceDateIso: REFERENCE_DATE,
        timezone: 'Asia/Kolkata',
        locale: 'en-IN',
        promptContextLines: [
          'Default currency: INR',
          'Default account: UPI',
          `Accounts: ${accounts.map((a) => a.name).join(', ')}`,
          `Categories: ${categories.map((c) => `${c.name} (${c.type})`).join(', ')}`,
        ],
      };

      await engine.parseText('120 chai 350 lunch', context);

      expect(capturedPrompt.length).toBeGreaterThan(200);
      expect(capturedPrompt.length).toBeLessThan(2600);
      expect(capturedPrompt).toContain('separate item per expense');
      expect(capturedPrompt).toContain('noisy speech-to-text');
      expect(capturedPrompt).toContain('strictly positive');
      expect(capturedPrompt).toContain('Omit unmentioned optional fields');
      expect(capturedPrompt).toContain('Paid 120 for chai and 350 for lunch');
    } finally {
      await driver.closeAsync();
    }
  });

  it('validates and maps all 22 noisy-STT, multi-entry, and sanity-check cases', async () => {
    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      await runMigrations(driver);
      await seedDefaults(driver);
      const accounts = await createAccountsRepository(driver).list(false);
      const categories = await createCategoriesRepository(driver).list(
        undefined,
        false,
      );
      const transactionsRepo = createTransactionsRepository(driver);

      for (const tc of EVAL_CASES) {
        const validated = validateAndNormalizeEngineOutput(
          tc.simulatedLlmJson,
          EXPENSE_ACTION_REGISTRY,
          'tier1_llama_rn',
          0.85,
        );

        expect({ id: tc.id, label: tc.label, ok: validated.ok }).toEqual({
          id: tc.id,
          label: tc.label,
          ok: tc.expectValid,
        });

        if (!tc.expectValid || !validated.ok) {
          continue;
        }

        const engineResult: EngineParseResult = {
          transcript: tc.transcript,
          proposals: validated.proposals,
          tierUsed: 'tier1_llama_rn',
          totalLatencyMs: 5,
          trace: [{ tier: 'tier1_llama_rn', status: 'succeeded', latencyMs: 5 }],
        };

        const mapped = await mapProposalsToAppResult(engineResult, {
          accounts,
          categories,
          defaultCurrency: 'INR',
          referenceDateIso: REFERENCE_DATE,
          transactionsRepo,
        });

        if (tc.expectedDraftCount !== undefined) {
          expect({ id: tc.id, drafts: mapped.drafts.length }).toEqual({
            id: tc.id,
            drafts: tc.expectedDraftCount,
          });
        }
        if (tc.expectedEditCount !== undefined) {
          expect({ id: tc.id, edits: mapped.editProposals.length }).toEqual({
            id: tc.id,
            edits: tc.expectedEditCount,
          });
        }
        if (tc.expectedDeleteCount !== undefined) {
          expect({ id: tc.id, deletes: mapped.deleteProposals.length }).toEqual({
            id: tc.id,
            deletes: tc.expectedDeleteCount,
          });
        }
        if (tc.expectedCurrencies) {
          expect(mapped.drafts.map((d) => d.currency)).toEqual(
            tc.expectedCurrencies,
          );
        }
        if (tc.expectedTotalAmountMinor !== undefined) {
          const sum = mapped.drafts.reduce((acc, d) => acc + d.amountMinor, 0);
          expect({ id: tc.id, sum }).toEqual({
            id: tc.id,
            sum: tc.expectedTotalAmountMinor,
          });
        }
        if (tc.expectedCategories) {
          expect(mapped.drafts.map((d) => d.categoryName)).toEqual(
            tc.expectedCategories,
          );
        }
      }
    } finally {
      await driver.closeAsync();
    }
  });
});
