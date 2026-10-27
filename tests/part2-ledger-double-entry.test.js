// =========================================================================
// ONE KEEP — Part 2 Test Suite: Double-Entry Financial Ledger
// Validates:
// 1. Strict double-entry balancing invariant: SUM(Debits) === SUM(Credits)
// 2. Rejection of unbalanced batches, negative amounts, and mixed currencies
// 3. Idempotent journal batch posting via referenceId
// 4. Order payment balanced entries (Asset Clearing vs Vendor Payable + Commission + Delivery)
// 5. Refund balanced entries (Vendor Deduction + Commission Clawback vs Customer Disbursal)
// 6. Net payable balance query aggregation from immutable ledger records
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const LedgerRepository = require('../src/repositories/LedgerRepository');

function createLedgerTestHarness() {
  const state = {
    ledgerEntries: [],
  };

  const client = {
    vendorLedgerEntry: {
      findFirst: async ({ where }) => {
        return state.ledgerEntries.find((e) => {
          let match = true;
          if (where.vendorId && e.vendorId !== where.vendorId) match = false;
          if (where.referenceType && e.referenceType !== where.referenceType) match = false;
          if (where.referenceId && e.referenceId !== where.referenceId) match = false;
          return match;
        }) || null;
      },
      createMany: async ({ data }) => {
        for (const item of data) {
          state.ledgerEntries.push({
            id: `vle-${state.ledgerEntries.length + 1}`,
            ...item,
            createdAt: new Date(),
          });
        }
        return { count: data.length };
      },
      findMany: async ({ where, select }) => {
        return state.ledgerEntries.filter((e) => {
          if (where.vendorId && e.vendorId !== where.vendorId) return false;
          if (where.accountType && e.accountType !== where.accountType) return false;
          return true;
        });
      },
    },
  };

  return { state, client };
}

describe('ONE KEEP — Part 2: Double-Entry Financial Ledger', () => {
  let harness;
  let ledgerRepo;

  beforeEach(() => {
    harness = createLedgerTestHarness();
    ledgerRepo = new LedgerRepository(harness.client);
  });

  it('rejects unbalanced journal batches where total debits != total credits', async () => {
    await assert.rejects(
      async () => {
        await ledgerRepo.postBalancedJournalBatch({
          vendorId: 'vendor-1',
          referenceType: 'TEST_UNBALANCED',
          entries: [
            { accountType: 'ASSET_GATEWAY_CLEARING', entryType: 'DEBIT', amount: '100.00', currency: 'INR' },
            { accountType: 'LIABILITY_VENDOR_PAYABLE', entryType: 'CREDIT', amount: '90.00', currency: 'INR' }, // Off by 10!
          ],
        });
      },
      /UNBALANCED_JOURNAL_BATCH: Total debits \(100\) do not equal total credits \(90\)/
    );
  });

  it('rejects entries with non-positive amounts or invalid entry types', async () => {
    await assert.rejects(
      async () => {
        await ledgerRepo.postBalancedJournalBatch({
          vendorId: 'vendor-1',
          referenceType: 'TEST_ZERO',
          entries: [
            { accountType: 'ASSET_GATEWAY_CLEARING', entryType: 'DEBIT', amount: '0.00', currency: 'INR' },
            { accountType: 'LIABILITY_VENDOR_PAYABLE', entryType: 'CREDIT', amount: '0.00', currency: 'INR' },
          ],
        });
      },
      /All ledger entry amounts must be strictly positive/
    );
  });

  it('rejects multi-currency mismatches within a single journal batch', async () => {
    await assert.rejects(
      async () => {
        await ledgerRepo.postBalancedJournalBatch({
          vendorId: 'vendor-1',
          referenceType: 'TEST_CURRENCY',
          entries: [
            { accountType: 'ASSET_GATEWAY_CLEARING', entryType: 'DEBIT', amount: '100.00', currency: 'INR' },
            { accountType: 'LIABILITY_VENDOR_PAYABLE', entryType: 'CREDIT', amount: '100.00', currency: 'USD' },
          ],
        });
      },
      /Multi-currency mismatch within journal batch: INR vs USD/
    );
  });

  it('posts a balanced order payment batch with vendor payable, commission, and delivery fee', async () => {
    // Order total: 320 (Subtotal 300 + Delivery 20). Commission 10% on 300 = 30. Net vendor payout = 270.
    const vendorOrder = {
      id: 'vo-101',
      vendorId: 'vendor-fresh-mart',
      vendorOrderNumber: 'ORD-1-V1',
      totalAmount: new Prisma.Decimal('320.00'),
      vendorPayoutAmount: new Prisma.Decimal('270.00'),
      commissionAmount: new Prisma.Decimal('30.00'),
      deliveryFeeAmount: new Prisma.Decimal('20.00'),
      currency: 'INR',
    };

    const result = await ledgerRepo.postOrderPaymentLedger({ vendorOrder });

    assert.ok(result.journalBatchId);
    assert.equal(result.entryCount, 4);
  });

  it('verifies exact debit and credit equilibrium for order payment', async () => {
    // If order total is 340 (Subtotal 300, Delivery 20, Tax 20). Commission: 30. Net payout: 290.
    // Total amount captured = 340.
    // Let's test with exact matching: Total = 340. Vendor payout: 290. Commission: 30. Delivery: 20.
    // 290 + 30 + 20 = 340. Balanced!
    const vendorOrder = {
      id: 'vo-102',
      vendorId: 'vendor-fresh-mart',
      vendorOrderNumber: 'ORD-2-V1',
      totalAmount: new Prisma.Decimal('340.00'),
      vendorPayoutAmount: new Prisma.Decimal('290.00'),
      commissionAmount: new Prisma.Decimal('30.00'),
      deliveryFeeAmount: new Prisma.Decimal('20.00'),
      currency: 'INR',
    };

    const result = await ledgerRepo.postOrderPaymentLedger({ vendorOrder });
    assert.equal(result.entryCount, 4);

    const debits = harness.state.ledgerEntries.filter((e) => e.entryType === 'DEBIT');
    const credits = harness.state.ledgerEntries.filter((e) => e.entryType === 'CREDIT');

    assert.equal(debits.length, 1);
    assert.equal(debits[0].amount.toString(), '340');
    assert.equal(debits[0].accountType, 'ASSET_GATEWAY_CLEARING');

    const totalCredits = credits.reduce((acc, c) => acc.add(c.amount), new Prisma.Decimal(0));
    assert.equal(totalCredits.toString(), '340');
  });

  it('enforces idempotency preventing duplicate ledger posting for the same order', async () => {
    const vendorOrder = {
      id: 'vo-idempotent',
      vendorId: 'vendor-fresh-mart',
      vendorOrderNumber: 'ORD-IDEMPOTENT',
      totalAmount: new Prisma.Decimal('100.00'),
      vendorPayoutAmount: new Prisma.Decimal('90.00'),
      commissionAmount: new Prisma.Decimal('10.00'),
      deliveryFeeAmount: new Prisma.Decimal('0.00'),
      currency: 'INR',
    };

    const firstPost = await ledgerRepo.postOrderPaymentLedger({ vendorOrder });
    assert.equal(firstPost.entryCount, 3);

    const secondPost = await ledgerRepo.postOrderPaymentLedger({ vendorOrder });
    assert.equal(secondPost.alreadyPosted, true);
    assert.equal(secondPost.entryCount, 0);
  });

  it('posts balanced refund entries and calculates accurate net payable balance', async () => {
    // 1. Post initial order: Payout 290, Commission 30, Total 320 (Delivery 0)
    const vendorOrder = {
      id: 'vo-balance-test',
      vendorId: 'vendor-fresh-mart',
      vendorOrderNumber: 'ORD-BAL-1',
      totalAmount: new Prisma.Decimal('300.00'),
      vendorPayoutAmount: new Prisma.Decimal('270.00'),
      commissionAmount: new Prisma.Decimal('30.00'),
      deliveryFeeAmount: new Prisma.Decimal('0.00'),
      currency: 'INR',
    };
    await ledgerRepo.postOrderPaymentLedger({ vendorOrder });

    // Initial net payable: +270
    let bal = await ledgerRepo.getVendorNetPayableBalance('vendor-fresh-mart');
    assert.equal(bal.netPayableBalance.toString(), '270');

    // 2. Post partial refund of 100 with 10% commission clawback:
    //    Vendor deduction: 90
    //    Commission clawback: 10
    //    Customer refund: 100
    // Debits: 90 + 10 = 100. Credits: 100. Balanced!
    const refundResult = await ledgerRepo.postRefundLedger({
      vendorId: 'vendor-fresh-mart',
      vendorOrderId: 'vo-balance-test',
      refundId: 'ref-1',
      refundAmount: '100.00',
      commissionRate: 0.1000,
    });

    assert.ok(refundResult.journalBatchId);

    // New net payable balance: 270 - 90 = 180
    bal = await ledgerRepo.getVendorNetPayableBalance('vendor-fresh-mart');
    assert.equal(bal.netPayableBalance.toString(), '180');
  });
});
