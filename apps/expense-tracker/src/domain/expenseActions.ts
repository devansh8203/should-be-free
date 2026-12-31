import type { ActionRegistry } from '@should-be-free/local-action-engine';

export interface LogTransactionItemArgs {
  type: 'expense' | 'income' | 'transfer';
  amount: number;
  currency?: string;
  description: string;
  merchant?: string;
  category?: string;
  account?: string;
  toAccount?: string;
  date?: string;
}

export interface LogTransactionsArgs {
  items: LogTransactionItemArgs[];
}

export interface ActionTargetArgs {
  selector: 'last' | 'by_description';
  query?: string;
}

export interface EditTransactionPatchArgs {
  amount?: number;
  currency?: string;
  category?: string;
  account?: string;
  toAccount?: string;
  date?: string;
  description?: string;
  merchant?: string;
  type?: 'expense' | 'income' | 'transfer';
}

export interface EditTransactionArgs {
  target: ActionTargetArgs;
  patch: EditTransactionPatchArgs;
}

export interface DeleteTransactionArgs {
  target: ActionTargetArgs;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const VALID_TYPES = new Set(['expense', 'income', 'transfer']);

function isLogTransactionsArgs(
  args: unknown,
): args is Record<string, unknown> {
  if (!isPlainRecord(args) || !Array.isArray(args.items)) {
    return false;
  }
  if (args.items.length < 1 || args.items.length > 8) {
    return false;
  }
  return args.items.every((item) => {
    if (!isPlainRecord(item)) {
      return false;
    }
    if (typeof item.type !== 'string' || !VALID_TYPES.has(item.type)) {
      return false;
    }
    if (
      typeof item.amount !== 'number' ||
      !Number.isFinite(item.amount) ||
      item.amount <= 0
    ) {
      return false;
    }
    if (
      typeof item.description !== 'string' ||
      item.description.trim().length === 0
    ) {
      return false;
    }
    return true;
  });
}

function isActionTarget(value: unknown): boolean {
  if (!isPlainRecord(value)) {
    return false;
  }
  return value.selector === 'last' || value.selector === 'by_description';
}

function isEditTransactionArgs(
  args: unknown,
): args is Record<string, unknown> {
  if (!isPlainRecord(args)) {
    return false;
  }
  if (!isActionTarget(args.target) || !isPlainRecord(args.patch)) {
    return false;
  }
  if (
    args.patch.amount !== undefined &&
    (typeof args.patch.amount !== 'number' ||
      !Number.isFinite(args.patch.amount) ||
      args.patch.amount <= 0)
  ) {
    return false;
  }
  return true;
}

function isDeleteTransactionArgs(
  args: unknown,
): args is Record<string, unknown> {
  if (!isPlainRecord(args)) {
    return false;
  }
  return isActionTarget(args.target);
}

export function createExpenseActionRegistry(): ActionRegistry {
  return {
    domainName: 'expense-tracker',
    systemPromptPreamble:
      'Extract personal finance actions from English/Hinglish text (including noisy speech-to-text typos, homophones, spoken numbers, and missing punctuation) into compact JSON. Always emit one separate item per expense in log_transactions.items—even across separate sentences, lines, or without "and". Use ISO YYYY-MM-DD anchored to referenceDateIso, strictly positive numeric amounts, and only the provided category and account names. Omit unmentioned optional fields to keep output short.',
    tools: [
      {
        name: 'log_transactions',
        description:
          'Log one or more expense, income, or account-transfer transactions parsed from natural language.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 8,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['type', 'amount', 'description'],
                properties: {
                  type: {
                    type: 'string',
                    enum: ['expense', 'income', 'transfer'],
                  },
                  amount: {
                    type: 'number',
                    minimum: 0.0001,
                  },
                  currency: {
                    type: 'string',
                  },
                  description: {
                    type: 'string',
                    minLength: 1,
                  },
                  merchant: {
                    type: 'string',
                  },
                  category: {
                    type: 'string',
                  },
                  account: {
                    type: 'string',
                  },
                  toAccount: {
                    type: 'string',
                  },
                  date: {
                    type: 'string',
                    format: 'date',
                  },
                },
              },
            },
          },
        },
        examples: [
          {
            input: 'Paid 120 for chai and 350 for lunch via UPI',
            output: {
              items: [
                {
                  type: 'expense',
                  amount: 120,
                  currency: 'INR',
                  description: 'chai',
                  category: 'Chai & Snacks',
                  account: 'UPI',
                },
                {
                  type: 'expense',
                  amount: 350,
                  currency: 'INR',
                  description: 'lunch',
                  category: 'Food & Dining',
                  account: 'UPI',
                },
              ],
            },
          },
          {
            input: 'Salary 1.2 lakh credited to Bank Account',
            output: {
              items: [
                {
                  type: 'income',
                  amount: 120000,
                  currency: 'INR',
                  description: 'Salary',
                  category: 'Salary',
                  account: 'Bank Account',
                },
              ],
            },
          },
        ],
        validate: isLogTransactionsArgs,
      },
      {
        name: 'edit_transaction',
        description:
          'Edit an existing transaction (either the latest entry or matched by description).',
        parameters: {
          type: 'object',
          additionalProperties: false,
          required: ['target', 'patch'],
          properties: {
            target: {
              type: 'object',
              additionalProperties: false,
              required: ['selector'],
              properties: {
                selector: {
                  type: 'string',
                  enum: ['last', 'by_description'],
                },
                query: {
                  type: 'string',
                },
              },
            },
            patch: {
              type: 'object',
              additionalProperties: false,
              properties: {
                amount: {
                  type: 'number',
                  minimum: 0.0001,
                },
                currency: {
                  type: 'string',
                },
                category: {
                  type: 'string',
                },
                account: {
                  type: 'string',
                },
                toAccount: {
                  type: 'string',
                },
                date: {
                  type: 'string',
                  format: 'date',
                },
                description: {
                  type: 'string',
                },
                merchant: {
                  type: 'string',
                },
                type: {
                  type: 'string',
                  enum: ['expense', 'income', 'transfer'],
                },
              },
            },
          },
        },
        examples: [
          {
            input: 'Change last expense to 200',
            output: {
              target: { selector: 'last' },
              patch: { amount: 200 },
            },
          },
        ],
        validate: isEditTransactionArgs,
      },
      {
        name: 'delete_transaction',
        description:
          'Delete an existing transaction (either the latest entry or matched by description).',
        parameters: {
          type: 'object',
          additionalProperties: false,
          required: ['target'],
          properties: {
            target: {
              type: 'object',
              additionalProperties: false,
              required: ['selector'],
              properties: {
                selector: {
                  type: 'string',
                  enum: ['last', 'by_description'],
                },
                query: {
                  type: 'string',
                },
              },
            },
          },
        },
        examples: [
          {
            input: 'Delete the last entry',
            output: {
              target: { selector: 'last' },
            },
          },
        ],
        validate: isDeleteTransactionArgs,
      },
    ],
  };
}

export const EXPENSE_ACTION_REGISTRY: ActionRegistry =
  createExpenseActionRegistry();
