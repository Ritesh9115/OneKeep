// =========================================================================
// WYNKIE — Unified Email Template System (Registry & Dispatcher)
// Covers all 23 canonical transactional templates across 3 core categories:
// 1. Auth & Account (1 to 8) - Wynkie <no-reply@wynkie.in> or Wynkie Welcome <welcome@wynkie.in>
// 2. Commerce & Orders (9 to 17) - Wynkie Updates <updates@wynkie.in>
// 3. Booking & Vendor Operations (18 to 23) - Wynkie Updates <updates@wynkie.in>
// =========================================================================

const {
  renderWelcomeTemplate,
  renderEmailVerificationOtpTemplate,
  renderEmailVerificationLinkTemplate,
  renderLoginOtpTemplate,
  renderPasswordResetTemplate,
  renderPasswordChangedTemplate,
  renderEmailChangedTemplate,
  renderSecurityNotificationTemplate,
} = require('./templates/auth.templates');

const {
  renderOrderPlacedTemplate,
  renderPaymentSuccessTemplate,
  renderPaymentFailedTemplate,
  renderOrderAcceptedTemplate,
  renderOrderReadyTemplate,
  renderOrderOutForDeliveryTemplate,
  renderOrderDeliveredTemplate,
  renderOrderCancelledTemplate,
  renderRefundProcessedTemplate,
} = require('./templates/commerce.templates');

const {
  renderBookingConfirmedTemplate,
  renderBookingCancelledTemplate,
  renderBookingReminderTemplate,
  renderVendorApplicationReceivedTemplate,
  renderVendorApplicationDecisionTemplate,
  renderVendorOperationalNoticeTemplate,
} = require('./templates/booking-vendor.templates');

const TEMPLATE_REGISTRY = {
  // --- AUTH & ACCOUNT (1-8) ---
  'welcome': {
    id: 'welcome',
    category: 'AUTH',
    title: 'Welcome (Verified Signup)',
    defaultSender: 'welcome@wynkie.in',
    senderLabel: 'Wynkie <welcome@wynkie.in>',
    renderer: renderWelcomeTemplate,
    sampleData: {
      displayName: 'Aarav Sharma',
      appName: 'WYNKIE',
      exploreUrl: 'https://wynkie.in/explore',
    },
  },
  'email_verification_otp': {
    id: 'email_verification_otp',
    category: 'AUTH',
    title: 'Email Verification OTP',
    defaultSender: 'no-reply@wynkie.in',
    senderLabel: 'Wynkie <no-reply@wynkie.in>',
    renderer: renderEmailVerificationOtpTemplate,
    sampleData: {
      otp: '728491',
      expiresInMinutes: 10,
    },
  },
  'email_verification_link': {
    id: 'email_verification_link',
    category: 'AUTH',
    title: 'Email Verification Link',
    defaultSender: 'no-reply@wynkie.in',
    senderLabel: 'Wynkie <no-reply@wynkie.in>',
    renderer: renderEmailVerificationLinkTemplate,
    sampleData: {
      verifyUrl: 'https://wynkie.in/auth/verify?token=sample_verification_token_123',
      expiresInMinutes: 30,
    },
  },
  'login_otp': {
    id: 'login_otp',
    category: 'AUTH',
    title: 'Login OTP (Magic Code)',
    defaultSender: 'no-reply@wynkie.in',
    senderLabel: 'Wynkie <no-reply@wynkie.in>',
    renderer: renderLoginOtpTemplate,
    sampleData: {
      otp: '492015',
      expiresInMinutes: 5,
    },
  },
  'password_reset': {
    id: 'password_reset',
    category: 'AUTH',
    title: 'Password Reset',
    defaultSender: 'no-reply@wynkie.in',
    senderLabel: 'Wynkie <no-reply@wynkie.in>',
    renderer: renderPasswordResetTemplate,
    sampleData: {
      otp: '839201',
      resetUrl: 'https://wynkie.in/auth/reset-password?token=sample_reset_token_456',
      expiresInMinutes: 15,
    },
  },
  'password_changed': {
    id: 'password_changed',
    category: 'AUTH',
    title: 'Password Changed Confirmation',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderPasswordChangedTemplate,
    sampleData: {
      userEmail: 'aarav@example.com',
      deviceInfo: 'Chrome on macOS (Mumbai, IN)',
    },
  },
  'email_changed': {
    id: 'email_changed',
    category: 'AUTH',
    title: 'Email Address Changed Confirmation',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderEmailChangedTemplate,
    sampleData: {
      oldEmail: 'aarav.old@example.com',
      newEmail: 'aarav.new@example.com',
      deviceInfo: 'Safari on iPhone 16 (Bengaluru, IN)',
    },
  },
  'security_notification': {
    id: 'security_notification',
    category: 'AUTH',
    title: 'Security Notification',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderSecurityNotificationTemplate,
    sampleData: {
      actionType: 'phone_changed_notification',
      metadata: { phone: '+91 98765 43210' },
      deviceInfo: 'Firefox on Linux (Delhi, IN)',
    },
  },

  // --- COMMERCE & ORDERS (9-17) ---
  'order_placed': {
    id: 'order_placed',
    category: 'COMMERCE',
    title: 'Order Placed Confirmation',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderPlacedTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      items: [
        { title: 'Organic Alphonso Mangoes (1 Box)', quantity: 2, totalPrice: 1100, vendorName: 'Ratnagiri Farms' },
        { title: 'Artisanal Sourdough Loaf', quantity: 1, totalPrice: 220, vendorName: 'Crust & Co' },
      ],
      totalAmount: 1320,
      deliveryAddress: 'Flat 402, Sunshine Heights, Indiranagar, Bengaluru 560038',
      trackingUrl: 'https://wynkie.in/orders/ORD-89412',
    },
  },
  'payment_success': {
    id: 'payment_success',
    category: 'COMMERCE',
    title: 'Payment Successful',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderPaymentSuccessTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      amount: 1320,
      paymentId: 'pay_Wynkie98234710',
      paymentMethod: 'UPI (Google Pay)',
      invoiceUrl: 'https://wynkie.in/invoices/INV-89412',
    },
  },
  'payment_failed': {
    id: 'payment_failed',
    category: 'COMMERCE',
    title: 'Payment Failed',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderPaymentFailedTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      amount: 1320,
      reason: 'Transaction timed out by issuing bank',
      retryUrl: 'https://wynkie.in/checkout/retry?order=ORD-89412',
    },
  },
  'order_accepted': {
    id: 'order_accepted',
    category: 'COMMERCE',
    title: 'Order Accepted by Merchant',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderAcceptedTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      merchantName: 'Ratnagiri Farms & Crust & Co',
      estimatedPrepTime: '20-25 mins',
      trackingUrl: 'https://wynkie.in/orders/ORD-89412',
    },
  },
  'order_ready': {
    id: 'order_ready',
    category: 'COMMERCE',
    title: 'Order Ready for Pickup / Dispatch',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderReadyTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      pickupCode: 'WK-8941',
      pickupAddress: 'Ratnagiri Farms, 12th Main, Indiranagar',
      trackingUrl: 'https://wynkie.in/orders/ORD-89412',
    },
  },
  'order_out_for_delivery': {
    id: 'order_out_for_delivery',
    category: 'COMMERCE',
    title: 'Out for Delivery (with Handover OTP)',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderOutForDeliveryTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      deliveryHeroName: 'Ramesh Kumar',
      deliveryHeroPhone: '+91 98200 11223',
      deliveryOtp: '6194',
      eta: '18 minutes',
      liveTrackingUrl: 'https://wynkie.in/orders/track/ORD-89412',
    },
  },
  'order_delivered': {
    id: 'order_delivered',
    category: 'COMMERCE',
    title: 'Order Delivered',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderDeliveredTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      deliveredAt: '2:45 PM',
      reviewUrl: 'https://wynkie.in/orders/ORD-89412/review',
      invoiceUrl: 'https://wynkie.in/invoices/INV-89412',
    },
  },
  'order_cancelled': {
    id: 'order_cancelled',
    category: 'COMMERCE',
    title: 'Order Cancelled',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderOrderCancelledTemplate,
    sampleData: {
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      cancelledReason: 'Item unavailable at local branch',
      refundStatus: 'Refund of ₹1320.00 initiated to original UPI account',
      supportUrl: 'https://wynkie.in/support',
    },
  },
  'refund_processed': {
    id: 'refund_processed',
    category: 'COMMERCE',
    title: 'Refund Processed',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderRefundProcessedTemplate,
    sampleData: {
      refundId: 'rfnd_Wynkie55102',
      orderNumber: 'ORD-89412',
      customerName: 'Priya Patel',
      refundAmount: 1320,
      paymentMethod: 'UPI (Ending in 4242)',
      estimatedSettlement: '2-4 business days',
    },
  },

  // --- BOOKING & VENDOR OPERATIONS (18-23) ---
  'booking_confirmed': {
    id: 'booking_confirmed',
    category: 'BOOKING_VENDOR',
    title: 'Booking Confirmed',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderBookingConfirmedTemplate,
    sampleData: {
      customerName: 'Rohit Verma',
      bookingReference: 'BK-70192',
      serviceName: 'Deep Home Cleaning & Sanitization',
      vendorName: 'SparkleClean Services',
      branchAddress: 'Koramangala 4th Block, Bengaluru',
      appointmentDate: 'Saturday, Nov 8, 2026',
      appointmentTime: '10:00 AM',
      specialistName: 'Manoj S.',
      totalAmount: 1499,
      manageUrl: 'https://wynkie.in/account/bookings/BK-70192',
    },
  },
  'booking_cancelled': {
    id: 'booking_cancelled',
    category: 'BOOKING_VENDOR',
    title: 'Booking Cancelled / Rescheduled',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderBookingCancelledTemplate,
    sampleData: {
      customerName: 'Rohit Verma',
      bookingReference: 'BK-70192',
      serviceName: 'Deep Home Cleaning & Sanitization',
      vendorName: 'SparkleClean Services',
      originalDate: 'Saturday, Nov 8, 2026 at 10:00 AM',
      cancellationReason: 'Customer requested reschedule',
      refundAmount: 1499,
      rescheduleUrl: 'https://wynkie.in/services',
    },
  },
  'booking_reminder': {
    id: 'booking_reminder',
    category: 'BOOKING_VENDOR',
    title: 'Booking Reminder',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderBookingReminderTemplate,
    sampleData: {
      customerName: 'Rohit Verma',
      bookingReference: 'BK-70192',
      serviceName: 'Deep Home Cleaning & Sanitization',
      vendorName: 'SparkleClean Services',
      branchAddress: 'Koramangala 4th Block, Bengaluru',
      appointmentDate: 'Tomorrow, Nov 8, 2026',
      appointmentTime: '10:00 AM',
      directionsUrl: 'https://maps.google.com/?q=SparkleClean+Koramangala',
    },
  },
  'vendor_application_received': {
    id: 'vendor_application_received',
    category: 'BOOKING_VENDOR',
    title: 'Vendor Application Received',
    defaultSender: 'welcome@wynkie.in',
    senderLabel: 'Wynkie Welcome <welcome@wynkie.in>',
    renderer: renderVendorApplicationReceivedTemplate,
    sampleData: {
      applicantName: 'Vikram Mehta',
      businessName: 'Mehta Organic Grocers',
      applicationId: 'VAPP-2026-904',
      category: 'Grocery & Gourmet Essentials',
      statusUrl: 'https://wynkie.in/partner/status/VAPP-2026-904',
    },
  },
  'vendor_application_decision': {
    id: 'vendor_application_decision',
    category: 'BOOKING_VENDOR',
    title: 'Vendor Application Decision (Approved / Rejected)',
    defaultSender: 'welcome@wynkie.in',
    senderLabel: 'Wynkie Welcome <welcome@wynkie.in>',
    renderer: renderVendorApplicationDecisionTemplate,
    sampleData: {
      applicantName: 'Vikram Mehta',
      businessName: 'Mehta Organic Grocers',
      applicationId: 'VAPP-2026-904',
      decision: 'approved',
      dashboardUrl: 'https://wynkie.in/vendor/dashboard',
    },
  },
  'vendor_operational_notice': {
    id: 'vendor_operational_notice',
    category: 'BOOKING_VENDOR',
    title: 'Vendor Operational Notice (Low Stock / Payout / Policy)',
    defaultSender: 'updates@wynkie.in',
    senderLabel: 'Wynkie Updates <updates@wynkie.in>',
    renderer: renderVendorOperationalNoticeTemplate,
    sampleData: {
      vendorName: 'Mehta Organic Grocers',
      noticeType: 'low_stock',
      data: {
        itemName: 'Cold-Pressed Mustard Oil (1L)',
        currentStock: 3,
        threshold: 10,
        branchName: 'Indiranagar Store',
      },
      actionUrl: 'https://wynkie.in/vendor/inventory',
    },
  },
};

/**
 * Renders a registered template by ID with data and theme options.
 * @param {string} templateId
 * @param {Object} [data]
 * @param {Object} [options]
 * @param {'light'|'dark'} [options.theme='light']
 * @returns {{ subject: string, html: string, text: string, from: string, templateId: string }}
 */
function renderTemplate(templateId, data = {}, options = {}) {
  const meta = TEMPLATE_REGISTRY[templateId];
  if (!meta) {
    throw new Error(`Unknown email template: "${templateId}". Must be one of: ${Object.keys(TEMPLATE_REGISTRY).join(', ')}`);
  }

  const theme = options.theme || data.theme || 'light';
  const mergedData = { ...meta.sampleData, ...data, theme };

  const result = meta.renderer(mergedData);
  return {
    templateId,
    title: meta.title,
    from: meta.senderLabel,
    defaultSender: meta.defaultSender,
    subject: result.subject,
    html: result.html,
    text: result.text,
  };
}

/**
 * Returns a list of all registered templates with metadata
 */
function listTemplates() {
  return Object.values(TEMPLATE_REGISTRY).map((t) => ({
    id: t.id,
    category: t.category,
    title: t.title,
    sender: t.defaultSender,
    senderLabel: t.senderLabel,
  }));
}

/**
 * Gets template definition and sample data
 */
function getTemplateDefinition(templateId) {
  return TEMPLATE_REGISTRY[templateId] || null;
}

module.exports = {
  TEMPLATE_REGISTRY,
  renderTemplate,
  listTemplates,
  getTemplateDefinition,
};

