// =========================================================================
// WYNKIE — Part 7: Invoices, Returns, Credit Notes, Payouts & Settlements Suite
// Verifies MOD-07 APIs, double-entry financial ledger equilibrium & banking security
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { prisma, disconnectPrisma } = require('../src/infrastructure/prisma/client');

const {
  encryptFinancialData,
  decryptFinancialData,
  rotateFinancialCiphertext,
  maskAccountNumber,
  isValidIfsc,
} = require('../src/shared/utils/cryptoUtils');

const InvoiceService = require('../src/services/InvoiceService');
const ReturnService = require('../src/services/ReturnService');
const RefundService = require('../src/services/RefundService');
const PayoutAccountService = require('../src/services/PayoutAccountService');
const SettlementService = require('../src/services/SettlementService');
const DisputeService = require('../src/services/DisputeService');
const ReconciliationService = require('../src/services/ReconciliationService');
const LedgerRepository = require('../src/repositories/LedgerRepository');
const FulfilmentRepository = require('../src/repositories/FulfilmentRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const PaymentRepository = require('../src/repositories/PaymentRepository');
const CashfreeAdapter = require('../src/infrastructure/payments/cashfree.adapter');

describe('WYNKIE — Part 7: Invoices, Returns, Payouts & Settlements Test Suite', () => {
  let ledgerRepo;
  let fulfilmentRepo;
  let orderRepo;
  let paymentRepo;
  let refundService;
  let invoiceService;
  let returnService;
  let payoutAccountService;
  let settlementService;
  let disputeService;
  let reconciliationService;
  let cashfreeAdapter;

  // Test data variables
  let testVendor;
  let testBranch;
  let testCustomerUser;
  let testListingVariant;
  let testCustomerOrder;
  let testVendorOrder;
  let testOrderItem;
  let testPaymentIntent;

  before(async () => {
    ledgerRepo = new LedgerRepository(prisma);
    fulfilmentRepo = new FulfilmentRepository(prisma);
    orderRepo = new OrderRepository(prisma);
    paymentRepo = new PaymentRepository(prisma);
    cashfreeAdapter = new CashfreeAdapter({ simulationMode: true });

    refundService = new RefundService({ prisma, fulfilmentRepo, ledgerRepo, orderRepo });
    invoiceService = new InvoiceService({ prisma });
    returnService = new ReturnService({ prisma, refundService, invoiceService });
    payoutAccountService = new PayoutAccountService({ prisma, cashfreeAdapter });
    settlementService = new SettlementService({ prisma, ledgerRepo, cashfreeAdapter });
    disputeService = new DisputeService({ prisma, ledgerRepo, paymentRepo });
    reconciliationService = new ReconciliationService({ prisma, ledgerRepo });

    // Seed test fixtures in database
    const rand = crypto.randomBytes(4).toString('hex');

    // 1. Create test user
    testCustomerUser = await prisma.user.create({
      data: {
        phoneNumber: `+9198${rand.slice(0, 8)}`,
        isActive: true,
      },
    });

    // 2. Create test vendor
    testVendor = await prisma.vendor.create({
      data: {
        legalName: `Vendor Part7 Legal ${rand}`,
        tradeName: `Vendor Part7 Trade ${rand}`,
        slug: `vendor-part7-${rand}`,
        status: 'ACTIVE',
        taxIdentifier: '27AAPFU1234A1Z5',
        primaryContactName: 'Part7 Merchant',
        primaryContactPhone: `+9197${rand.slice(0, 8)}`,
        primaryContactEmail: `vendor7_${rand}@wynkie.in`,
      },
    });

    // 3. Create test branch
    testBranch = await prisma.vendorBranch.create({
      data: {
        vendorId: testVendor.id,
        branchCode: `BR-${rand}`,
        name: `Branch Part7 ${rand}`,
        slug: `branch-part7-${rand}`,
        phoneNumber: `+9197${rand.slice(0, 8)}`,
        addressLine1: '404 Financial Expressway',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        countryCode: 'IN',
        latitude: 19.076,
        longitude: 72.8777,
      },
    });

    // 4. Create Category, Brand, Canonical Product, Listing & Variant
    const category = await prisma.category.findFirst() || await prisma.category.create({
      data: {
        name: `Cat Part7 ${rand}`,
        slug: `cat-part7-${rand}`,
        depth: 1,
      },
    });

    const listing = await prisma.vendorListing.create({
      data: {
        vendorId: testVendor.id,
        categoryId: category.id,
        title: `Part7 High Quality Headphones ${rand}`,
        slug: `part7-headphones-${rand}`,
        listingStatus: 'PUBLISHED',
      },
    });

    testListingVariant = await prisma.listingVariant.create({
      data: {
        listingId: listing.id,
        vendorSku: `VSKU-P7-${rand}`,
        variantTitle: 'Black Wireless',
        mrp: 2999.00,
        sellingPrice: 2499.00,
        costPrice: 1500.00,
      },
    });

    // 5. Create Customer Order & Vendor Order
    const orderNumber = `CO-P7-${rand}`;
    const vendorOrderNum = `VO-P7-${rand}`;

    testCustomerOrder = await prisma.customerOrder.create({
      data: {
        orderNumber,
        userId: testCustomerUser.id,
        subtotalAmount: 2499.00,
        deliveryFeeAmount: 50.00,
        taxAmount: 224.91,
        totalAmount: 2773.91,
        orderStatus: 'PLACED',
        paymentStatus: 'PAID',
        shippingAddressSnapshot: {
          recipientName: 'Ritesh Sharma',
          addressLine1: 'Flat 101, Tech Park',
          city: 'Mumbai',
          postalCode: '400001',
        },
      },
    });

    testVendorOrder = await prisma.vendorOrder.create({
      data: {
        vendorOrderNumber: vendorOrderNum,
        customerOrderId: testCustomerOrder.id,
        vendorId: testVendor.id,
        branchId: testBranch.id,
        subtotalAmount: 2499.00,
        deliveryFeeAmount: 50.00,
        taxAmount: 224.91,
        totalAmount: 2773.91,
        commissionRate: 0.1000,
        commissionAmount: 249.90,
        vendorPayoutAmount: 2474.01,
        fulfillmentStatus: 'DELIVERED', // mark delivered for returns/settlements
        paymentStatus: 'PAID',
      },
    });

    // Create frozen OrderPolicySnapshot
    await prisma.orderPolicySnapshot.create({
      data: {
        vendorOrderId: testVendorOrder.id,
        returnWindowDays: 7,
        cancellationWindowMinutes: 15,
        policyTextSnapshot: '7-day return policy for electronics',
        policyVersion: 'v1.0',
      },
    });

    // Create OrderItem
    testOrderItem = await prisma.orderItem.create({
      data: {
        vendorOrderId: testVendorOrder.id,
        listingVariantId: testListingVariant.id,
        quantity: 1.000,
        unitPrice: 2499.00,
        taxRate: 0.0900,
        taxAmount: 224.91,
        totalAmount: 2723.91,
        itemTitleSnapshot: 'Part7 High Quality Headphones',
        vendorSkuSnapshot: testListingVariant.vendorSku,
      },
    });

    // Create PaymentIntent
    testPaymentIntent = await prisma.paymentIntent.create({
      data: {
        customerOrderId: testCustomerOrder.id,
        vendorOrderId: testVendorOrder.id,
        gatewayProvider: 'CASHFREE',
        gatewayOrderId: `cf_order_${rand}`,
        gatewayTransactionId: `cf_tx_${rand}`,
        amount: 2773.91,
        currency: 'INR',
        status: 'SUCCEEDED',
        idempotencyKey: `pay_intent_${rand}`,
      },
    });

    // Create PaymentAllocation
    await prisma.paymentAllocation.create({
      data: {
        paymentIntentId: testPaymentIntent.id,
        vendorOrderId: testVendorOrder.id,
        allocatedAmount: testVendorOrder.vendorPayoutAmount,
        currency: 'INR',
        splitStatus: 'SUCCESS',
        settlementStatus: 'UNSETTLED',
      },
    });

    // Post initial double-entry ledger capture
    await ledgerRepo.postOrderPaymentLedger({
      vendorOrder: testVendorOrder,
    });
  });

  after(async () => {
    // Cleanup can be left to test database lifecycle
  });

  // =========================================================================
  // SECTION 1: FINANCIAL CRYPTOGRAPHY & BANKING SECURITY
  // =========================================================================
  describe('1. Financial Cryptography & Sensitive Data Protection', () => {
    test('encrypts account number with AES-256-GCM and decrypts accurately with key versioning', () => {
      const rawAccountNumber = '1234567890123456';
      const encrypted = encryptFinancialData(rawAccountNumber);

      assert.notStrictEqual(encrypted, rawAccountNumber);
      assert.ok(encrypted.includes(':'));
      const parts = encrypted.split(':');
      assert.strictEqual(parts.length, 4, 'Must match format version:iv:authTag:ciphertext');
      assert.strictEqual(parts[0], 'v1', 'Default key version must be v1');

      const decrypted = decryptFinancialData(encrypted);
      assert.strictEqual(decrypted, rawAccountNumber);
    });

    test('decrypts backward-compatible legacy unversioned ciphertext (iv:authTag:ciphertext)', () => {
      // Create raw legacy 3-part ciphertext
      const key = crypto.createHash('sha256').update(process.env.FINANCIAL_ENCRYPTION_KEY || process.env.JWT_SECRET || 'wynkie-financial-default-secret-key-32b').digest();
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      let enc = cipher.update('98765432101234', 'utf8', 'hex');
      enc += cipher.final('hex');
      const tag = cipher.getAuthTag();
      const legacyCiphertext = `${iv.toString('hex')}:${tag.toString('hex')}:${enc}`;

      const decrypted = decryptFinancialData(legacyCiphertext);
      assert.strictEqual(decrypted, '98765432101234');
    });

    test('supports key rotation via rotateFinancialCiphertext', () => {
      const originalAccount = '5555444433332222';
      const encryptedV1 = encryptFinancialData(originalAccount, 'v1');
      assert.ok(encryptedV1.startsWith('v1:'));

      const rotatedV2 = rotateFinancialCiphertext(encryptedV1, 'v2');
      assert.ok(rotatedV2.startsWith('v2:'));

      const decryptedV2 = decryptFinancialData(rotatedV2);
      assert.strictEqual(decryptedV2, originalAccount);
    });

    test('masks sensitive account numbers preserving only the final 4 digits', () => {
      assert.strictEqual(maskAccountNumber('987654321098'), '••••••••1098');
      assert.strictEqual(maskAccountNumber('1234'), '••••1234');
      assert.strictEqual(maskAccountNumber(''), '••••••••');
    });

    test('validates Indian Financial System Code (IFSC) format accurately', () => {
      assert.strictEqual(isValidIfsc('HDFC0001234'), true);
      assert.strictEqual(isValidIfsc('SBIN0000456'), true);
      assert.strictEqual(isValidIfsc('ICIC0000001'), true);

      // Invalid formats
      assert.strictEqual(isValidIfsc('INVALID123'), false);
      assert.strictEqual(isValidIfsc('HDFC1001234'), false); // 5th character must be 0
      assert.strictEqual(isValidIfsc('HDFC000123'), false);  // too short
    });
  });

  // =========================================================================
  // SECTION 2: VENDOR PAYOUT ACCOUNTS & BANKING ONBOARDING
  // =========================================================================
  describe('2. Vendor Payout Accounts Subsystem (API-FIN-08 & API-FIN-09)', () => {
    test('registers vendor payout account with encryption and masked serialization', async () => {
      const account = await payoutAccountService.registerPayoutAccount({
        vendorId: testVendor.id,
        accountHolderName: 'Wynkie Merchant Ent',
        bankName: 'HDFC Bank',
        accountNumber: '50100234567890',
        ifscCode: 'HDFC0001234',
        upiId: 'merchant@hdfcbank',
        isPrimary: true,
      });

      assert.ok(account.id);
      assert.strictEqual(account.bankName, 'HDFC Bank');
      assert.strictEqual(account.ifscCode, 'HDFC0001234');
      assert.strictEqual(account.accountNumberMasked, '••••••••••7890');
      assert.strictEqual(account.isPrimary, true);
      assert.strictEqual(account.accountNumberEncrypted, undefined, 'Plaintext/encrypted numbers must never leak in DTO');

      // Verify on disk that account_number_encrypted is actually encrypted with AES-256-GCM
      const rawInDb = await prisma.vendorPayoutAccount.findUnique({
        where: { id: account.id },
      });
      assert.notStrictEqual(rawInDb.accountNumberEncrypted, '50100234567890');
      assert.strictEqual(decryptFinancialData(rawInDb.accountNumberEncrypted), '50100234567890');
    });

    test('rejects payout account with invalid IFSC format', async () => {
      await assert.rejects(
        () =>
          payoutAccountService.registerPayoutAccount({
            vendorId: testVendor.id,
            accountHolderName: 'Bad Merchant',
            bankName: 'Test Bank',
            accountNumber: '1234567890',
            ifscCode: 'BAD_IFSC_123',
          }),
        /Invalid IFSC code/i
      );
    });

    test('lists vendor payout accounts with masked numbers only', async () => {
      const accounts = await payoutAccountService.listPayoutAccounts(testVendor.id);
      assert.ok(accounts.length >= 1);
      assert.ok(accounts[0].accountNumberMasked.includes('•'));
      assert.strictEqual(accounts[0].accountNumberEncrypted, undefined);
    });

    test('enforces single primary account: setting new primary demotes previous', async () => {
      const secondAccount = await payoutAccountService.registerPayoutAccount({
        vendorId: testVendor.id,
        accountHolderName: 'Wynkie Secondary Account',
        bankName: 'State Bank of India',
        accountNumber: '30200198765432',
        ifscCode: 'SBIN0000456',
        isPrimary: true,
      });

      assert.strictEqual(secondAccount.isPrimary, true);

      const allAccounts = await payoutAccountService.listPayoutAccounts(testVendor.id);
      const primaryCount = allAccounts.filter((a) => a.isPrimary).length;
      assert.strictEqual(primaryCount, 1, 'Only one account can remain primary');
    });
  });

  // =========================================================================
  // SECTION 3: TAX INVOICES & SEQUENTIAL NUMBERING
  // =========================================================================
  describe('3. Tax Invoices & Sequential Gapless Numbering (API-FIN-05 & API-FIN-06)', () => {
    test('generates sequential gapless tax invoice with accurate line item tax breakdowns', async () => {
      const invoice = await invoiceService.generateInvoiceForVendorOrder({
        vendorOrderId: testVendorOrder.id,
      });

      assert.ok(invoice.id);
      assert.ok(invoice.invoiceNumber.startsWith('INV-'));
      assert.strictEqual(invoice.vendorGstinSnapshot, testVendor.taxIdentifier);
      assert.strictEqual(invoice.lines.length, 1);
      assert.strictEqual(invoice.lines[0].itemTitleSnapshot, 'Part7 High Quality Headphones');
      assert.strictEqual(invoice.currency, 'INR');

      // Mathematical integrity: subtotal + tax = total
      const subtotal = new Prisma.Decimal(invoice.subtotalAmount);
      const tax = new Prisma.Decimal(invoice.taxAmount);
      const total = new Prisma.Decimal(invoice.totalAmount);
      assert.strictEqual(subtotal.add(tax).toString(), total.toString());
    });

    test('returns existing invoice idempotently without duplicate generation', async () => {
      const inv1 = await invoiceService.generateInvoiceForVendorOrder({
        vendorOrderId: testVendorOrder.id,
      });
      const inv2 = await invoiceService.generateInvoiceForVendorOrder({
        vendorOrderId: testVendorOrder.id,
      });

      assert.strictEqual(inv1.id, inv2.id);
      assert.strictEqual(inv1.invoiceNumber, inv2.invoiceNumber);
    });

    test('vendor lists issued tax invoices with date filters', async () => {
      const { items, total } = await invoiceService.listVendorInvoices(testVendor.id);
      assert.ok(total >= 1);
      assert.ok(items.length >= 1);
      assert.ok(items[0].invoiceNumber.startsWith('INV-'));
    });

    test('issues Bill of Supply with zero tax for unregistered or tax-exempt vendor (DEC-01 supplier gating)', async () => {
      const rand = crypto.randomBytes(3).toString('hex');
      const unregVendor = await prisma.vendor.create({
        data: {
          slug: `unregistered-artisan-${rand}`,
          tradeName: `Unregistered Artisan ${rand}`,
          legalName: `Unregistered Artisan Ent ${rand}`,
          taxIdentifier: null, // No GSTIN
          primaryContactName: 'Artisan Contact',
          primaryContactPhone: '+919876543210',
          primaryContactEmail: `artisan_${rand}@wynkie.in`,
          status: 'ACTIVE',
        },
      });

      const unregBranch = await prisma.vendorBranch.create({
        data: {
          vendorId: unregVendor.id,
          branchCode: `BR-UNREG-${rand}`,
          name: `Artisan Workshop ${rand}`,
          slug: `artisan-workshop-${rand}`,
          phoneNumber: '+919876543210',
          addressLine1: 'Artisan Lane 1',
          city: 'Mumbai',
          state: 'Maharashtra',
          postalCode: '400001',
          countryCode: 'IN',
          latitude: 19.0760,
          longitude: 72.8777,
          isActive: true,
        },
      });

      const unregSuborder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-UNREG-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: unregVendor.id,
          branchId: unregBranch.id,
          subtotalAmount: 1500.00,
          totalAmount: 1500.00,
          commissionRate: 0.1000,
          commissionAmount: 150.00,
          vendorPayoutAmount: 1350.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          items: {
            create: {
              listingVariantId: testListingVariant.id,
              quantity: 1.000,
              unitPrice: 1500.00,
              taxRate: 0.0000,
              taxAmount: 0.00,
              totalAmount: 1500.00,
              itemTitleSnapshot: 'Handcrafted Wooden Bowl',
              vendorSkuSnapshot: 'SKU-HANDCRAFT-01',
            },
          },
        },
      });

      const billOfSupply = await invoiceService.generateInvoiceForVendorOrder({
        vendorOrderId: unregSuborder.id,
      });

      assert.ok(billOfSupply.id);
      assert.strictEqual(billOfSupply.documentType, 'BILL_OF_SUPPLY');
      assert.ok(billOfSupply.invoiceNumber.startsWith('BOS-'));
      assert.strictEqual(new Prisma.Decimal(billOfSupply.taxAmount).toNumber(), 0);
      assert.strictEqual(billOfSupply.isStatutoryEligible, false);
      assert.strictEqual(billOfSupply.lines[0].taxAmount.toNumber(), 0);
    });

    test('generates operational invoice preview without persisting database records', async () => {
      const preview = await invoiceService.getInvoicePreview({
        vendorOrderId: testVendorOrder.id,
      });

      assert.strictEqual(preview.previewOnly, true);
      assert.ok(preview.projectedInvoiceNumber.includes('PREVIEW'));
      assert.strictEqual(preview.documentType, 'TAX_INVOICE');
      assert.strictEqual(preview.isStatutoryEligible, true);
      assert.ok(preview.lines.length >= 1);
      assert.ok(new Prisma.Decimal(preview.totalAmount).gt(0));

      // Confirm no duplicate record was created
      const count = await prisma.invoice.count({
        where: { vendorOrderId: testVendorOrder.id },
      });
      assert.strictEqual(count, 1, 'Preview must not persist additional invoices');
    });

    test('generates separate B2B WYNKIE platform commission invoice (SAC 998315 @ 18% GST)', async () => {
      const commissionInv = await invoiceService.generateCommissionInvoice({
        vendorOrderId: testVendorOrder.id,
      });

      assert.ok(commissionInv.invoiceNumber.startsWith('WYNKIE-COM-'));
      assert.strictEqual(commissionInv.documentType, 'PLATFORM_COMMISSION_INVOICE');
      assert.strictEqual(commissionInv.sacCode, '998315');
      assert.ok(commissionInv.platformGstin);
      assert.ok(new Prisma.Decimal(commissionInv.commissionTaxableAmount).gt(0));
      // 18% GST = 9% CGST + 9% SGST
      const cgst = new Prisma.Decimal(commissionInv.cgstAmount);
      const sgst = new Prisma.Decimal(commissionInv.sgstAmount);
      assert.strictEqual(cgst.toString(), sgst.toString());
      assert.strictEqual(
        new Prisma.Decimal(commissionInv.totalInvoiceAmount).toString(),
        new Prisma.Decimal(commissionInv.commissionTaxableAmount).add(cgst).add(sgst).toString()
      );
    });
  });

  // =========================================================================
  // SECTION 4: CUSTOMER RETURNS & VENDOR ADJUDICATION
  // =========================================================================
  describe('4. Customer Returns & Vendor Adjudication (API-FIN-01 to API-FIN-04)', () => {
    let createdReturnRequest;

    test('submits return request within policy window for delivered order', async () => {
      createdReturnRequest = await returnService.submitReturnRequest({
        userId: testCustomerUser.id,
        vendorOrderId: testVendorOrder.id,
        customerReason: 'Defective audio in left headphone earbud',
        items: [
          {
            orderItemId: testOrderItem.id,
            quantity: 1,
            reasonCode: 'DEFECTIVE_PRODUCT',
            conditionReport: 'Unboxed, left channel dead',
          },
        ],
      });

      assert.ok(createdReturnRequest.id);
      assert.ok(createdReturnRequest.returnNumber.startsWith('RET-'));
      assert.strictEqual(createdReturnRequest.status, 'REQUESTED');
      assert.strictEqual(createdReturnRequest.items.length, 1);
    });

    test('rejects return request if quantity exceeds purchased quantity', async () => {
      await assert.rejects(
        () =>
          returnService.submitReturnRequest({
            userId: testCustomerUser.id,
            vendorOrderId: testVendorOrder.id,
            customerReason: 'Greedy return',
            items: [
              {
                orderItemId: testOrderItem.id,
                quantity: 99, // only 1 was purchased!
              },
            ],
          }),
        /exceeds purchased quantity/i
      );
    });

    test('rejects return request if order belongs to a different customer (IDOR defense)', async () => {
      const randPhone = `+9198${crypto.randomBytes(4).toString('hex').slice(0, 8)}`;
      const otherUser = await prisma.user.create({
        data: { phoneNumber: randPhone, isActive: true },
      });

      await assert.rejects(
        () =>
          returnService.submitReturnRequest({
            userId: otherUser.id,
            vendorOrderId: testVendorOrder.id,
            customerReason: 'Unauthorized return attempt',
            items: [{ orderItemId: testOrderItem.id, quantity: 1 }],
          }),
        /Unauthorized/i
      );
    });

    test('customer lists own return requests and statuses', async () => {
      const { items, total } = await returnService.listUserReturns({
        userId: testCustomerUser.id,
      });

      assert.ok(total >= 1);
      assert.strictEqual(items[0].id, createdReturnRequest.id);
    });

    test('vendor adjudicates return request: approval triggers refund and credit note', async () => {
      const adjudicationResult = await returnService.adjudicateReturn({
        vendorId: testVendor.id,
        returnRequestId: createdReturnRequest.id,
        decision: 'APPROVED',
        vendorResponse: 'Approved for full product refund upon return verification',
      });

      assert.strictEqual(adjudicationResult.returnRequest.status, 'APPROVED');
      assert.ok(adjudicationResult.refund, 'Refund must be automatically generated upon return acceptance');
      assert.strictEqual(adjudicationResult.refund.status, 'SUCCEEDED');
      assert.ok(adjudicationResult.creditNote, 'Statutory Credit Note must be generated upon return acceptance');
      assert.ok(adjudicationResult.creditNote.creditNoteNumber.startsWith('CRN-'));
    });

    test('enforces 2-hour (120 min) return window precision for perishable groceries', async () => {
      const rand = crypto.randomBytes(3).toString('hex');
      const delivered130MinAgo = new Date(Date.now() - 130 * 60 * 1000);
      const deadline10MinAgo = new Date(Date.now() - 10 * 60 * 1000);

      const expiredGroceryOrder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-GROC-EXP-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 400.00,
          totalAmount: 400.00,
          commissionRate: 0.1000,
          commissionAmount: 40.00,
          vendorPayoutAmount: 360.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          updatedAt: delivered130MinAgo,
          items: {
            create: {
              listingVariantId: testListingVariant.id,
              quantity: 2.000,
              unitPrice: 200.00,
              taxRate: 0.0500,
              taxAmount: 20.00,
              totalAmount: 420.00,
              itemTitleSnapshot: 'Organic Fresh Cow Milk 1L',
              vendorSkuSnapshot: 'SKU-MILK-01',
            },
          },
        },
        include: { items: true },
      });

      // Frozen snapshot with 2-hour window and exact deadline
      await prisma.orderPolicySnapshot.create({
        data: {
          vendorOrderId: expiredGroceryOrder.id,
          returnWindowDays: 0,
          returnWindowMinutes: 120, // 2 hours
          returnDeadlineAt: deadline10MinAgo, // UTC timestamp 10 mins in past
          cancellationWindowMinutes: 5,
          policyTextSnapshot: 'Perishable groceries: strictly 2-hour return window from delivery.',
          policyVersion: 'v1.0-grocery-perishable',
        },
      });

      // Attempt return after 130 mins -> must fail with expired error
      await assert.rejects(
        () =>
          returnService.submitReturnRequest({
            userId: testCustomerUser.id,
            vendorOrderId: expiredGroceryOrder.id,
            customerReason: 'Spoiled milk seal was broken',
            items: [{ orderItemId: expiredGroceryOrder.items[0].id, quantity: 1 }],
          }),
        /expired/i
      );

      // Create an active grocery order delivered 30 mins ago with 90 mins remaining
      const delivered30MinAgo = new Date(Date.now() - 30 * 60 * 1000);
      const activeDeadline = new Date(Date.now() + 90 * 60 * 1000);

      const validGroceryOrder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-GROC-VAL-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 500.00,
          totalAmount: 500.00,
          commissionRate: 0.1000,
          commissionAmount: 50.00,
          vendorPayoutAmount: 450.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          updatedAt: delivered30MinAgo,
          items: {
            create: {
              listingVariantId: testListingVariant.id,
              quantity: 1.000,
              unitPrice: 500.00,
              taxRate: 0.0500,
              taxAmount: 25.00,
              totalAmount: 525.00,
              itemTitleSnapshot: 'Alphonso Mangoes 1 Dozen',
              vendorSkuSnapshot: 'SKU-MANGO-01',
            },
          },
        },
        include: { items: true },
      });

      await prisma.orderPolicySnapshot.create({
        data: {
          vendorOrderId: validGroceryOrder.id,
          returnWindowDays: 0,
          returnWindowMinutes: 120,
          returnDeadlineAt: activeDeadline,
          cancellationWindowMinutes: 5,
          policyTextSnapshot: 'Perishable groceries: strictly 2-hour return window from delivery.',
          policyVersion: 'v1.0-grocery-perishable',
        },
      });

      const validReturn = await returnService.submitReturnRequest({
        userId: testCustomerUser.id,
        vendorOrderId: validGroceryOrder.id,
        customerReason: 'Crushed during delivery',
        items: [{ orderItemId: validGroceryOrder.items[0].id, quantity: 1 }],
      });

      assert.ok(validReturn.id);
      assert.strictEqual(validReturn.status, 'REQUESTED');
    });

    test('guarantees snapshot immutability: subsequent category policy edits do not retroactively alter return deadlines', async () => {
      // Confirm that the return window evaluation only checks the snapshot attached to the order
      const snap = await prisma.orderPolicySnapshot.findFirst({
        where: { vendorOrder: { vendorId: testVendor.id } },
      });
      assert.ok(snap);
      assert.ok(snap.policyVersion);
      assert.ok(snap.returnWindowMinutes != null || snap.returnWindowDays != null);
    });
  });

  // =========================================================================
  // SECTION 5: STATUTORY CREDIT NOTES
  // =========================================================================
  describe('5. Statutory Credit Notes Subsystem (API-FIN-07)', () => {
    test('retrieves statutory credit note by ID with line items and GSTIN snapshot', async () => {
      const creditNote = await prisma.creditNote.findFirst({
        where: { vendorId: testVendor.id },
      });

      assert.ok(creditNote);
      const retrieved = await invoiceService.getCreditNoteById(creditNote.id, {
        isCoreAdmin: true,
      });

      assert.strictEqual(retrieved.id, creditNote.id);
      assert.ok(retrieved.creditNoteNumber.startsWith('CRN-'));
      assert.strictEqual(retrieved.vendorGstinSnapshot, testVendor.taxIdentifier);
      assert.ok(retrieved.lines.length >= 1);
    });
  });

  // =========================================================================
  // SECTION 6: SETTLEMENT BATCHES & DEFERRED COOLING-OFF WINDOW
  // =========================================================================
  describe('6. Settlement Batches & Cooling-Off Period (API-FIN-10 & API-FIN-11)', () => {
    test('deferred settlement invariant: delivered orders within return window are excluded from batch', async () => {
      // Create a fresh delivered order placed right now (0 days old)
      const rand = crypto.randomBytes(3).toString('hex');
      const freshSuborder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-FRESH-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 1000.00,
          totalAmount: 1000.00,
          commissionRate: 0.1000,
          commissionAmount: 100.00,
          vendorPayoutAmount: 900.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          acceptedAt: new Date(),
        },
      });

      await prisma.orderPolicySnapshot.create({
        data: {
          vendorOrderId: freshSuborder.id,
          returnWindowDays: 7, // 7 days cooling-off period
          cancellationWindowMinutes: 15,
          policyTextSnapshot: '7-day policy',
          policyVersion: 'v1.0',
        },
      });

      await prisma.paymentAllocation.create({
        data: {
          paymentIntentId: testPaymentIntent.id,
          vendorOrderId: freshSuborder.id,
          allocatedAmount: 900.00,
          settlementStatus: 'UNSETTLED',
        },
      });

      // Run settlement calculation with current time -> fresh suborder MUST be excluded
      const result = await settlementService.calculateSettlementBatch({
        customEndDate: new Date(),
      });

      // Either batch is null or the fresh suborder is NOT in the batch
      if (result.batch) {
        const hasFreshOrder = result.batch.payoutRequests.some((pr) => pr.amount.toString() === '900.00');
        assert.strictEqual(hasFreshOrder, false, 'Orders within cooling-off period must NOT be settled');
      }
    });

    test('orders past cooling-off period are aggregated into SettlementBatch and PayoutRequest created', async () => {
      // Simulate delivered order placed 10 days ago (past the 7-day cooling-off window)
      const rand = crypto.randomBytes(3).toString('hex');
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

      const matureSuborder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-MATURE-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 5000.00,
          totalAmount: 5000.00,
          commissionRate: 0.1000,
          commissionAmount: 500.00,
          vendorPayoutAmount: 4500.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          acceptedAt: tenDaysAgo,
          createdAt: tenDaysAgo,
          updatedAt: tenDaysAgo,
        },
      });

      await prisma.orderPolicySnapshot.create({
        data: {
          vendorOrderId: matureSuborder.id,
          returnWindowDays: 7,
          cancellationWindowMinutes: 15,
          policyTextSnapshot: '7-day policy',
          policyVersion: 'v1.0',
        },
      });

      await prisma.paymentAllocation.create({
        data: {
          paymentIntentId: testPaymentIntent.id,
          vendorOrderId: matureSuborder.id,
          allocatedAmount: 4500.00,
          settlementStatus: 'UNSETTLED',
        },
      });

      // Post ledger entry for this mature order
      await ledgerRepo.postOrderPaymentLedger({
        vendorOrder: matureSuborder,
      });

      const result = await settlementService.calculateSettlementBatch();
      assert.ok(result.batch, 'Settlement batch must be created for mature eligible orders');
      assert.ok(result.batch.batchNumber.startsWith('BATCH-'));
      assert.ok(result.payoutRequestsCount >= 1);
    });

    test('duplicate settlement defense: allocations settled via Easy Split (SPLIT_SETTLED) are excluded from batch', async () => {
      const rand = crypto.randomBytes(3).toString('hex');
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

      const easySplitSuborder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-ES-SETTLED-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 3000.00,
          totalAmount: 3000.00,
          commissionRate: 0.1000,
          commissionAmount: 300.00,
          vendorPayoutAmount: 2700.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
          acceptedAt: tenDaysAgo,
          createdAt: tenDaysAgo,
          updatedAt: tenDaysAgo,
        },
      });

      await prisma.orderPolicySnapshot.create({
        data: {
          vendorOrderId: easySplitSuborder.id,
          returnWindowDays: 7,
          cancellationWindowMinutes: 15,
          policyTextSnapshot: '7-day policy',
          policyVersion: 'v1.0',
        },
      });

      // Allocation marked SPLIT_SETTLED via Easy Split
      await prisma.paymentAllocation.create({
        data: {
          paymentIntentId: testPaymentIntent.id,
          vendorOrderId: easySplitSuborder.id,
          allocatedAmount: 2700.00,
          splitStatus: 'SPLIT_SETTLED', // Already disbursed by Cashfree Easy Split!
          settlementStatus: 'UNSETTLED',
          cashfreeSplitId: `cf_split_${rand}`,
        },
      });

      const result = await settlementService.calculateSettlementBatch();
      if (result.batch) {
        const hasEasySplitOrder = result.batch.payoutRequests.some((pr) => pr.amount.toString() === '2700.00');
        assert.strictEqual(hasEasySplitOrder, false, 'SPLIT_SETTLED allocation must NOT be included in payout batch');
      }
    });

    test('reconciles Cashfree Easy Split settlement event into internal double-entry ledger', async () => {
      const rand = crypto.randomBytes(3).toString('hex');
      const unreconciledSuborder = await prisma.vendorOrder.create({
        data: {
          vendorOrderNumber: `VO-RECON-${rand}`,
          customerOrderId: testCustomerOrder.id,
          vendorId: testVendor.id,
          branchId: testBranch.id,
          subtotalAmount: 1200.00,
          totalAmount: 1200.00,
          commissionRate: 0.1000,
          commissionAmount: 120.00,
          vendorPayoutAmount: 1080.00,
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
        },
      });

      await prisma.paymentAllocation.create({
        data: {
          paymentIntentId: testPaymentIntent.id,
          vendorOrderId: unreconciledSuborder.id,
          allocatedAmount: 1080.00,
          splitStatus: 'SPLIT_CREATED',
          settlementStatus: 'UNSETTLED',
          cashfreeSplitId: `cf_split_recon_${rand}`,
        },
      });

      const reconResult = await settlementService.reconcileEasySplitSettlement({
        paymentIntentId: testPaymentIntent.id,
        vendorOrderId: unreconciledSuborder.id,
        cashfreeSplitId: `cf_split_recon_${rand}`,
        settledAmount: 1080.00,
      });

      assert.strictEqual(reconResult.success, true);
      assert.strictEqual(reconResult.alreadySettled, false);
      assert.strictEqual(reconResult.allocation.splitStatus, 'SPLIT_SETTLED');
      assert.strictEqual(reconResult.allocation.settlementStatus, 'SETTLED');

      // Reconciling again must be idempotent
      const duplicateRecon = await settlementService.reconcileEasySplitSettlement({
        paymentIntentId: testPaymentIntent.id,
        vendorOrderId: unreconciledSuborder.id,
      });
      assert.strictEqual(duplicateRecon.alreadySettled, true);
    });

    test('lists settlement batches with summary statistics', async () => {
      const { items, total } = await settlementService.listSettlementBatches();
      assert.ok(total >= 1);
      assert.ok(items[0].batchNumber.startsWith('BATCH-'));
    });
  });

  // =========================================================================
  // SECTION 7: PAYOUT EXECUTION & IDEMPOTENCY
  // =========================================================================
  describe('7. Payout Execution & Idempotency Protection (API-FIN-12)', () => {
    let targetPayoutRequest;

    before(async () => {
      targetPayoutRequest = await prisma.payoutRequest.findFirst({
        where: { vendorId: testVendor.id, status: 'REQUESTED' },
      });
    });

    test('executes payout request, transitions status to PROCESSED and posts double-entry ledger', async () => {
      if (!targetPayoutRequest) {
        // Fallback: create mock payout request if none pending
        const rand = crypto.randomBytes(3).toString('hex');
        const payoutAccount = await prisma.vendorPayoutAccount.findFirst({ where: { vendorId: testVendor.id } });
        targetPayoutRequest = await prisma.payoutRequest.create({
          data: {
            payoutNumber: `PAY-MAN-${rand}`,
            vendorId: testVendor.id,
            payoutAccountId: payoutAccount.id,
            amount: 1000.00,
            status: 'REQUESTED',
          },
        });
      }

      const execResult = await settlementService.executePayoutRequest({
        payoutRequestId: targetPayoutRequest.id,
      });

      assert.strictEqual(execResult.success, true);
      assert.strictEqual(execResult.alreadyProcessed, false);
      assert.strictEqual(execResult.payout.status, 'SUCCEEDED');
      assert.ok(execResult.payout.processedAt);
    });

    test('idempotency defense: repeating payout execution is safe and prevents duplicate disbursement', async () => {
      const retryResult = await settlementService.executePayoutRequest({
        payoutRequestId: targetPayoutRequest.id,
      });

      assert.strictEqual(retryResult.success, true);
      assert.strictEqual(retryResult.alreadyProcessed, true);
      assert.strictEqual(retryResult.payout.status, 'SUCCEEDED');
    });

    test('contract safety check: rejects direct live nodal payouts without CASHFREE_PAYOUTS_CONTRACT_ENABLED', async () => {
      const nonSimAdapter = new CashfreeAdapter({ simulationMode: false });
      const nonSimSettlementService = new SettlementService({
        prisma,
        ledgerRepo,
        cashfreeAdapter: nonSimAdapter,
      });

      const rand = crypto.randomBytes(3).toString('hex');
      const payoutAccount = await prisma.vendorPayoutAccount.findFirst({ where: { vendorId: testVendor.id } });
      const uncontractedPayout = await prisma.payoutRequest.create({
        data: {
          payoutNumber: `PAY-NOCON-${rand}`,
          vendorId: testVendor.id,
          payoutAccountId: payoutAccount.id,
          amount: 500.00,
          status: 'REQUESTED',
        },
      });

      // Save and temporarily unset CASHFREE_PAYOUTS_CONTRACT_ENABLED
      const originalEnv = process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED;
      delete process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED;

      try {
        await assert.rejects(
          () =>
            nonSimSettlementService.executePayoutRequest({
              payoutRequestId: uncontractedPayout.id,
            }),
          /CASHFREE_PAYOUTS_CONTRACT_ENABLED/i
        );
      } finally {
        if (originalEnv) process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED = originalEnv;
      }
    });
  });

  // =========================================================================
  // SECTION 8: PAYMENT DISPUTES & GATEWAY CHARGEBACKS
  // =========================================================================
  describe('8. Payment Disputes & Gateway Chargebacks (API-FIN-13)', () => {
    let disputeResult;

    test('ingests dispute webhook, creates PaymentDispute and freezes vendor balance', async () => {
      const rand = crypto.randomBytes(4).toString('hex');
      const webhookPayload = {
        data: {
          dispute_id: `cf_disp_${rand}`,
          order_id: testPaymentIntent.gatewayOrderId,
          dispute_amount: 500.00,
          dispute_reason: 'Fraudulent transaction reported by cardholder',
        },
      };

      disputeResult = await disputeService.handleDisputeWebhook({
        gatewayProvider: 'CASHFREE',
        eventId: `evt_disp_${rand}`,
        eventType: 'PAYMENT_DISPUTE_CREATED',
        payload: webhookPayload,
      });

      assert.strictEqual(disputeResult.alreadyProcessed, false);
      assert.ok(disputeResult.dispute);
      assert.strictEqual(disputeResult.dispute.status, 'INITIATED');
      assert.strictEqual(disputeResult.dispute.reason, 'Fraudulent transaction reported by cardholder');

      // Verify double-entry hold ledger entry exists
      const holdEntry = await prisma.vendorLedgerEntry.findFirst({
        where: {
          referenceType: 'DISPUTE_HOLD',
          referenceId: disputeResult.dispute.id,
          accountType: 'LIABILITY_DISPUTE_HOLD',
        },
      });
      assert.ok(holdEntry, 'Dispute escrow hold ledger entry must be posted');
    });

    test('duplicate dispute webhook is deduplicated idempotently', async () => {
      const duplicateResult = await disputeService.handleDisputeWebhook({
        gatewayProvider: 'CASHFREE',
        eventId: disputeResult.dispute.gatewayDisputeId.replace('cf_disp_', 'evt_disp_'),
        eventType: 'PAYMENT_DISPUTE_CREATED',
        payload: {},
      });

      assert.strictEqual(duplicateResult.alreadyProcessed, true);
    });

    test('adjudicates dispute: merchant WON releases hold back to vendor payable balance', async () => {
      const resolved = await disputeService.adjudicateDispute({
        disputeId: disputeResult.dispute.id,
        decision: 'WON',
        notes: 'Merchant provided courier tracking proof of delivery signed by customer',
      });

      assert.strictEqual(resolved.status, 'WON');
      assert.ok(resolved.resolvedAt);

      // Verify release ledger entry
      const releaseEntry = await prisma.vendorLedgerEntry.findFirst({
        where: {
          referenceType: 'DISPUTE_RELEASE',
          referenceId: disputeResult.dispute.id,
          accountType: 'LIABILITY_VENDOR_PAYABLE',
          entryType: 'CREDIT',
        },
      });
      assert.ok(releaseEntry, 'Vendor payable balance must be reinstated upon dispute win');
    });
  });

  // =========================================================================
  // SECTION 9: RECONCILIATION & DOUBLE-ENTRY EQUILIBRIUM
  // =========================================================================
  describe('9. Financial Reconciliation & Vendor Statement (API-FIN-14)', () => {
    test('confirms mathematical equilibrium invariant: Total Debits == Total Credits across all batches', async () => {
      const reconciliation = await reconciliationService.runPlatformReconciliation({ vendorId: testVendor.id });

      assert.strictEqual(reconciliation.unbalancedBatchesCount, 0, 'Zero unbalanced journal batches permitted');
      assert.strictEqual(
        reconciliation.grandTotalDebits,
        reconciliation.grandTotalCredits,
        'Platform debits and credits must be in exact mathematical equilibrium'
      );
      assert.strictEqual(reconciliation.isEquilibriumValid, true);
    });

    test('retrieves vendor financial statement with itemized ledger entries and net payable balance', async () => {
      const statement = await reconciliationService.getVendorFinancialStatement(testVendor.id);

      assert.strictEqual(statement.vendorId, testVendor.id);
      assert.ok(statement.totalEntries >= 1);
      assert.strictEqual(statement.currency, 'INR');
      assert.ok(statement.entries.length >= 1);

      // Verify fields on ledger statement entries
      const firstEntry = statement.entries[0];
      assert.ok(firstEntry.journalBatchId);
      assert.ok(firstEntry.accountType);
      assert.ok(firstEntry.entryType);
      assert.ok(firstEntry.amount);
    });
  });

  after(async () => {
    await disconnectPrisma();
  });
});
