import type { DomainRuntimeContext } from '@should-be-free/local-action-engine';

import type { AccountDto } from '../db';
import {
  EXPENSE_ACTION_REGISTRY,
  expenseTier2Parser,
  resolveAccountMatch,
  type LogTransactionItemArgs,
} from '../domain';

describe('Tier 2 Deterministic 6-Stage Parser (<10ms)', () => {
  const baseContext: DomainRuntimeContext = {
    referenceDateIso: '2026-03-18', // Wednesday
    timezone: 'Asia/Kolkata',
    locale: 'en-IN',
    metadata: {
      defaultCurrency: 'INR',
      defaultAccountName: 'UPI',
      accounts: [
        { id: 'acc_upi', name: 'UPI', type: 'upi' },
        { id: 'acc_cash', name: 'Cash', type: 'cash' },
        { id: 'acc_bank', name: 'Bank Account', type: 'bank' },
        { id: 'acc_credit_card', name: 'Credit Card', type: 'credit_card' },
        { id: 'acc_savings', name: 'Savings', type: 'savings' },
      ],
    },
  };

  const parseLogItems = (
    input: string,
    ctx: DomainRuntimeContext = baseContext,
  ): LogTransactionItemArgs[] => {
    const res = expenseTier2Parser.parse(input, ctx, EXPENSE_ACTION_REGISTRY);
    expect(Array.isArray(res)).toBe(true);
    if (!Array.isArray(res) || res.length === 0) {
      return [];
    }
    expect(res[0].action).toBe('log_transactions');
    return (res[0].arguments as { items: LogTransactionItemArgs[] }).items;
  };

  it('splits multi-item sentences with trailing shared account while preserving "chai and samosa"', () => {
    const multi = parseLogItems('Paid 120 for chai and 350 for lunch via UPI');
    expect(multi).toHaveLength(2);
    expect(multi[0]).toMatchObject({
      type: 'expense',
      amount: 120,
      category: 'Chai & Snacks',
      account: 'UPI',
    });
    expect(multi[1]).toMatchObject({
      type: 'expense',
      amount: 350,
      category: 'Food & Dining',
      account: 'UPI',
    });

    const single = parseLogItems('Paid 250 for chai and samosa');
    expect(single).toHaveLength(1);
    expect(single[0].amount).toBe(250);
    expect(single[0].description.toLowerCase()).toContain('chai');
    expect(single[0].description.toLowerCase()).toContain('samosa');
  });

  it('handles "got" disambiguation guard, Indian multipliers, bare shorthand, and multi-currency', () => {
    const gotExpense = parseLogItems('got coffee for 150');
    expect(gotExpense).toHaveLength(1);
    expect(gotExpense[0].type).toBe('expense');
    expect(gotExpense[0].amount).toBe(150);
    expect(gotExpense[0].category).toBe('Chai & Snacks');

    const gotIncome = parseLogItems('got 500 cashback from cred');
    expect(gotIncome).toHaveLength(1);
    expect(gotIncome[0].type).toBe('income');
    expect(gotIncome[0].amount).toBe(500);
    expect(gotIncome[0].category).toBe('Refund / Cashback');

    const bare = parseLogItems('450 uber');
    expect(bare).toHaveLength(1);
    expect(bare[0]).toMatchObject({
      type: 'expense',
      amount: 450,
      category: 'Transport & Auto',
      account: 'UPI',
    });

    const lakh = parseLogItems('Salary 1.2 lakh credited to HDFC');
    expect(lakh).toHaveLength(1);
    expect(lakh[0]).toMatchObject({
      type: 'income',
      amount: 120000,
      category: 'Salary',
      account: 'Bank Account',
    });

    const usd = parseLogItems('Paid $12 for ChatGPT on credit card');
    expect(usd).toHaveLength(1);
    expect(usd[0]).toMatchObject({
      type: 'expense',
      amount: 12,
      currency: 'USD',
      category: 'Subscriptions',
      account: 'Credit Card',
    });
  });

  it('handles spoken numbers, ATM withdrawals, and rejects invalid self-transfers', () => {
    const spoken = parseLogItems('spent two hundred fifty on snacks');
    expect(spoken).toHaveLength(1);
    expect(spoken[0].amount).toBe(250);

    const halfThousand = parseLogItems('paid one and a half thousand for dinner');
    expect(halfThousand).toHaveLength(1);
    expect(halfThousand[0].amount).toBe(1500);

    const atm = parseLogItems('Withdrew 2000 ATM from SBI');
    expect(atm).toHaveLength(1);
    expect(atm[0]).toMatchObject({
      type: 'transfer',
      amount: 2000,
      account: 'Bank Account',
      toAccount: 'Cash',
    });

    const selfTransfer = parseLogItems('transfer 500 from UPI to UPI');
    expect(selfTransfer).toHaveLength(0);
  });

  it('resolves Hinglish/relative/DD-MM dates before amounts and guards against impossible calendar dates', () => {
    const on15th = parseLogItems('Paid 800 for dinner on 15th');
    expect(on15th[0]).toMatchObject({ amount: 800, date: '2026-03-15' });

    const kal = parseLogItems('kal 60 auto');
    expect(kal[0]).toMatchObject({
      amount: 60,
      category: 'Transport & Auto',
      date: '2026-03-17',
    });

    const parso = parseLogItems('parso 90 chai');
    expect(parso[0]).toMatchObject({ amount: 90, date: '2026-03-16' });

    const twoDaysAgo = parseLogItems('2 days ago 150 auto');
    expect(twoDaysAgo[0]).toMatchObject({ amount: 150, date: '2026-03-16' });

    const lastFriday = parseLogItems('paid 400 movie last Friday');
    expect(lastFriday[0]).toMatchObject({ amount: 400, date: '2026-03-13' });

    const ddmmyyyy = parseLogItems('paid 500 groceries on 05/01/2026');
    expect(ddmmyyyy[0]).toMatchObject({ amount: 500, date: '2026-01-05' });

    // Impossible calendar dates must NEVER emit invalid ISO dates like 2026-02-31
    const feb31 = parseLogItems('paid 250 lunch on 31/02');
    expect(feb31).toHaveLength(1);
    expect(feb31[0].date).toBe('2026-03-18');
    expect(feb31[0].amount).toBe(250);

    const bad99 = parseLogItems('paid 100 chai on 99/99');
    expect(bad99).toHaveLength(1);
    expect(bad99[0].date).toBe('2026-03-18');
    expect(bad99[0].amount).toBe(100);
  });

  it('disambiguates merchant/address/quantity tokens and rejects negative, zero, or malformed decimals', () => {
    const sevenEleven = parseLogItems('paid 250 at 7-Eleven');
    expect(sevenEleven[0].amount).toBe(250);

    const sector18 = parseLogItems('paid 300 lunch at Sector 18');
    expect(sector18[0].amount).toBe(300);

    const qty = parseLogItems('2 coffees 180');
    expect(qty[0].amount).toBe(180);

    expect(parseLogItems('paid -200 for lunch')).toHaveLength(0);
    expect(parseLogItems('paid 0 for chai')).toHaveLength(0);
    expect(parseLogItems('Rs ..50 for snacks')).toHaveLength(0);
    expect(parseLogItems('hello how are you doing today')).toHaveLength(0);
    expect(parseLogItems('   ...   ')).toHaveLength(0);
  });

  it('parses NL edit and delete commands including compound edits', () => {
    const editLast = expenseTier2Parser.parse(
      'Change last expense to 200',
      baseContext,
      EXPENSE_ACTION_REGISTRY,
    ) as { action: string; arguments: Record<string, unknown> }[];
    expect(editLast).toHaveLength(1);
    expect(editLast[0].action).toBe('edit_transaction');
    expect(editLast[0].arguments).toEqual({
      target: { selector: 'last' },
      patch: { amount: 200 },
    });

    const editCompound = expenseTier2Parser.parse(
      'change uber to 500 via Cash',
      baseContext,
      EXPENSE_ACTION_REGISTRY,
    ) as { action: string; arguments: Record<string, unknown> }[];
    expect(editCompound).toHaveLength(1);
    expect(editCompound[0].action).toBe('edit_transaction');
    expect(editCompound[0].arguments).toEqual({
      target: { selector: 'by_description', query: 'uber' },
      patch: { amount: 500, account: 'Cash' },
    });

    const delLast = expenseTier2Parser.parse(
      'Delete the last entry',
      baseContext,
      EXPENSE_ACTION_REGISTRY,
    ) as { action: string; arguments: Record<string, unknown> }[];
    expect(delLast).toHaveLength(1);
    expect(delLast[0].action).toBe('delete_transaction');
    expect(delLast[0].arguments).toEqual({
      target: { selector: 'last' },
    });

    // Invalid explicit-field edits must return [] rather than mutating description
    expect(
      expenseTier2Parser.parse(
        'change last expense date to 31/02',
        baseContext,
        EXPENSE_ACTION_REGISTRY,
      ),
    ).toEqual([]);
    expect(
      expenseTier2Parser.parse(
        'change last expense amount to notanumber',
        baseContext,
        EXPENSE_ACTION_REGISTRY,
      ),
    ).toEqual([]);
    expect(
      expenseTier2Parser.parse(
        'change last expense account to unknownwallet',
        baseContext,
        EXPENSE_ACTION_REGISTRY,
      ),
    ).toEqual([]);
  });

  it('resolves single-sided destination transfers with distinct source and destination accounts', () => {
    const toSavings = parseLogItems('Transferred 5000 to Savings');
    expect(toSavings).toHaveLength(1);
    expect(toSavings[0]).toMatchObject({
      type: 'transfer',
      amount: 5000,
      account: 'UPI',
      toAccount: 'Savings',
    });
    expect(toSavings[0].account).not.toBe(toSavings[0].toAccount);

    const toUpi = parseLogItems('Transferred 500 to UPI');
    expect(toUpi).toHaveLength(1);
    expect(toUpi[0]).toMatchObject({
      type: 'transfer',
      amount: 500,
      account: 'Bank Account',
      toAccount: 'UPI',
    });
    expect(toUpi[0].account).not.toBe(toUpi[0].toAccount);

    const sentToBank = parseLogItems('Sent to my Bank Account 2000');
    expect(sentToBank).toHaveLength(1);
    expect(sentToBank[0]).toMatchObject({
      type: 'transfer',
      amount: 2000,
      account: 'UPI',
      toAccount: 'Bank Account',
    });

    const toppedUpCash = parseLogItems('Topped up Cash 500');
    expect(toppedUpCash).toHaveLength(1);
    expect(toppedUpCash[0]).toMatchObject({
      type: 'transfer',
      amount: 500,
      account: 'UPI',
      toAccount: 'Cash',
    });
  });

  it('parses two-sided "to <Dest> from <Source>" transfers and rejects self-transfers', () => {
    expect(parseLogItems('Transferred 500 to UPI from Bank Account')).toMatchObject([
      {
        type: 'transfer',
        amount: 500,
        account: 'Bank Account',
        toAccount: 'UPI',
      },
    ]);

    expect(parseLogItems('Transferred 500 to Cash from Savings')).toMatchObject([
      {
        type: 'transfer',
        amount: 500,
        account: 'Savings',
        toAccount: 'Cash',
      },
    ]);

    expect(parseLogItems('Transferred 500 to Cash from Bank Account')).toMatchObject([
      {
        type: 'transfer',
        amount: 500,
        account: 'Bank Account',
        toAccount: 'Cash',
      },
    ]);

    expect(parseLogItems('Transferred 500 to UPI from Savings')).toMatchObject([
      {
        type: 'transfer',
        amount: 500,
        account: 'Savings',
        toAccount: 'UPI',
      },
    ]);

    expect(
      parseLogItems('Transferred 500 to Cash from Savings for groceries'),
    ).toMatchObject([
      {
        type: 'transfer',
        amount: 500,
        account: 'Savings',
        toAccount: 'Cash',
      },
    ]);

    expect(parseLogItems('transfer 500 to UPI from UPI')).toHaveLength(0);
  });

  it('uses whole-word boundary matching in draftMapper resolveAccountMatch', () => {
    const accounts: AccountDto[] = [
      {
        id: 'acc_bank',
        name: 'Bank Account',
        type: 'bank',
        currency: 'INR',
        initialBalanceMinor: 0,
        openingBalanceMinor: 0,
        icon: 'bank',
        color: '#2563EB',
        isDefault: false,
        isArchived: false,
        sortOrder: 1,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'acc_upi',
        name: 'UPI',
        type: 'upi',
        currency: 'INR',
        initialBalanceMinor: 0,
        openingBalanceMinor: 0,
        icon: 'smartphone',
        color: '#0D9488',
        isDefault: true,
        isArchived: false,
        sortOrder: 2,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'acc_cc',
        name: 'Credit Card',
        type: 'credit_card',
        currency: 'INR',
        initialBalanceMinor: 0,
        openingBalanceMinor: 0,
        icon: 'credit-card',
        color: '#7C3AED',
        isDefault: false,
        isArchived: false,
        sortOrder: 3,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
    ];

    // Must not falsely match 'upi' inside 'Jupiter' or 'cc' inside 'Checking Account' / 'Access'
    expect(resolveAccountMatch('Jupiter', accounts, false)).toBeNull();
    expect(resolveAccountMatch('Checking Account', accounts, false)).toBeNull();
    expect(resolveAccountMatch('Access', accounts, false)).toBeNull();

    // Whole-word synonym matches still resolve accurately
    expect(resolveAccountMatch('cc', accounts, false)?.id).toBe('acc_cc');
    expect(resolveAccountMatch('paid via cc', accounts, false)?.id).toBe('acc_cc');
    expect(resolveAccountMatch('upi', accounts, false)?.id).toBe('acc_upi');
  });

  it('stays fast (<10ms normal, <25ms on 1000-char ReDoS stress input)', () => {
    // Cold-JIT warmup to avoid parallel worker startup jitter
    expenseTier2Parser.parse('100 tea', baseContext, EXPENSE_ACTION_REGISTRY);

    const t0 = performance.now();
    parseLogItems('Paid 120 for chai and 350 for lunch via UPI');
    const normalMs = performance.now() - t0;
    expect(normalMs).toBeLessThan(10);

    const stressInput = `${'paid '.repeat(100)} ${'and '.repeat(100)} 250 chai`;
    const t1 = performance.now();
    const stressRes = expenseTier2Parser.parse(
      stressInput,
      baseContext,
      EXPENSE_ACTION_REGISTRY,
    );
    const stressMs = performance.now() - t1;
    expect(Array.isArray(stressRes)).toBe(true);
    expect(stressMs).toBeLessThan(25);
  });

  it('routes common everyday items into refined categories instead of Other', () => {
    expect(parseLogItems('40 poha')[0]?.category).toBe('Food & Dining');
    expect(parseLogItems('280 tres leches')[0]?.category).toBe('Chai & Snacks');
    expect(parseLogItems('450 knife')[0]?.category).toBe('Home & Kitchen');
    expect(parseLogItems('300 haircut')[0]?.category).toBe('Personal Care');
    expect(parseLogItems('4800 indigo flight')[0]?.category).toBe('Travel');
    expect(parseLogItems('1200 udemy course')[0]?.category).toBe('Education');
    expect(parseLogItems('500 temple donation')[0]?.category).toBe(
      'Gifts & Donations',
    );
    expect(parseLogItems('15000 income tax')[0]?.category).toBe(
      'Finance & Fees',
    );
  });
});
