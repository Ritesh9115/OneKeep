// =========================================================================
// WYNKIE — Commerce & Order Lifecycle Email Templates (9 to 17)
// Sender: Wynkie Updates <updates@wynkie.in>
// =========================================================================

const {
  renderBaseEmail,
  renderButton,
  renderCalloutBox,
  htmlToPlainText,
} = require('./base.template');

/**
 * 9. Order Placed Confirmation
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderPlacedTemplate({
  orderNumber,
  customerName = 'Valued Customer',
  items = [],
  totalAmount = 0,
  currency = 'INR',
  deliveryAddress = '',
  trackingUrl = `https://wynkie.in/orders`,
  theme = 'light',
}) {
  const title = `Order Confirmed: #${orderNumber}`;
  const preheader = `Your order #${orderNumber} for ₹${Number(totalAmount).toFixed(2)} has been placed successfully.`;

  const itemsHtml = items.length > 0 ? `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 20px 0; border: 1px solid #EADFD4; border-radius: 14px; overflow: hidden;">
      <tr style="background-color: #F5ECE3;">
        <th align="left" style="padding: 10px 14px; font-size: 11px; text-transform: uppercase; color: #7A6D63; font-weight: 700;">Item</th>
        <th align="center" style="padding: 10px 14px; font-size: 11px; text-transform: uppercase; color: #7A6D63; font-weight: 700;">Qty</th>
        <th align="right" style="padding: 10px 14px; font-size: 11px; text-transform: uppercase; color: #7A6D63; font-weight: 700;">Price</th>
      </tr>
      ${items.map((it) => `
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 14px; font-size: 13px; color: #1C1612; font-weight: 600;">
          ${it.title || it.name || 'Product'}
          ${it.vendorName ? `<br><small style="font-size: 11px; font-weight: 400; color: #7A6D63;">From: ${it.vendorName}</small>` : ''}
        </td>
        <td align="center" style="padding: 12px 14px; font-size: 13px; color: #1C1612;">${it.quantity || 1}</td>
        <td align="right" style="padding: 12px 14px; font-size: 13px; font-weight: 700; color: #1C1612;">₹${Number(it.totalPrice || it.price || 0).toFixed(2)}</td>
      </tr>
      `).join('')}
      <tr style="background-color: #F5ECE3; border-top: 2px solid #EADFD4;">
        <td colspan="2" style="padding: 12px 14px; font-size: 13px; font-weight: 700; color: #1C1612;">Total Paid:</td>
        <td align="right" style="padding: 12px 14px; font-size: 15px; font-weight: 800; color: #FF5A1F;">₹${Number(totalAmount).toFixed(2)}</td>
      </tr>
    </table>` : '';

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${customerName}</strong>, thank you for ordering through WYNKIE! Your order <strong>#${orderNumber}</strong> has been received and routed to our local partner branches.
    </p>

    ${itemsHtml}

    ${deliveryAddress ? `
    <div style="background-color: #F5ECE3; border: 1px solid #EADFD4; border-radius: 12px; padding: 14px; margin: 16px 0; font-size: 12px;">
      <strong style="color: #1C1612; display: block; margin-bottom: 4px;">&#128205; Delivery Destination:</strong>
      <span style="color: #7A6D63;">${deliveryAddress}</span>
    </div>` : ''}

    ${renderButton('Track Your Order', trackingUrl)}

    <p style="font-size: 12px; color: #7A6D63; margin-top: 20px; line-height: 1.5;">
      Each vendor will pack their items and dispatch via assigned delivery riders. You can monitor live tracking on your WYNKIE orders dashboard.
    </p>
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Order Placed',
  });

  return {
    subject: `WYNKIE Order ${orderNumber}: Confirmed • ₹${Number(totalAmount).toFixed(2)}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 10. Payment Successful
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderPaymentSuccessTemplate({
  orderNumber,
  paymentIntentId = '',
  amount = 0,
  currency = 'INR',
  paymentMethod = 'UPI / Online Card',
  receiptUrl = null,
  theme = 'light',
}) {
  const title = 'Payment Received';
  const preheader = `Payment of ₹${Number(amount).toFixed(2)} for Order #${orderNumber} was successful.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Your payment for order <strong>#${orderNumber}</strong> has been successfully processed and verified.
    </p>

    <div style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 16px; padding: 20px; margin: 20px 0;">
      <table border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #166534;">Amount Paid:</td>
          <td align="right" style="padding: 6px 0; font-size: 16px; font-weight: 800; color: #15803D;">₹${Number(amount).toFixed(2)} ${currency}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #166534;">Order Reference:</td>
          <td align="right" style="padding: 6px 0; font-size: 12px; font-weight: 600; color: #15803D;">#${orderNumber}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #166534;">Payment Method:</td>
          <td align="right" style="padding: 6px 0; font-size: 12px; color: #15803D;">${paymentMethod}</td>
        </tr>
        ${paymentIntentId ? `
        <tr>
          <td style="padding: 6px 0; font-size: 11px; color: #166534;">Transaction Ref:</td>
          <td align="right" style="padding: 6px 0; font-size: 11px; font-family: monospace; color: #15803D;">${paymentIntentId}</td>
        </tr>` : ''}
      </table>
    </div>

    ${receiptUrl ? renderButton('Download Digital Receipt', receiptUrl) : ''}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Payment Success',
  });

  return {
    subject: `WYNKIE Payment Successful: ₹${Number(amount).toFixed(2)} for Order #${orderNumber}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 11. Payment Failed or Pending
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderPaymentFailedTemplate({
  orderNumber,
  amount = 0,
  reason = 'Bank authorization declined',
  retryUrl = 'https://wynkie.in/checkout',
  theme = 'light',
}) {
  const title = 'Payment Incomplete';
  const preheader = `Payment for Order #${orderNumber} could not be completed.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      We were unable to process your payment of <strong>₹${Number(amount).toFixed(2)}</strong> for order <strong>#${orderNumber}</strong>.
    </p>

    ${renderCalloutBox(
      'Failure Reason',
      `${reason}. If any money was debited from your bank account or UPI app, it will be automatically refunded by your bank within 24-48 hours.`,
      true
    )}

    <p style="font-size: 14px; line-height: 1.5; color: #1C1612; margin: 16px 0;">
      Your stock reservation is held for a brief period. You can retry with another payment method or UPI handle:
    </p>

    ${renderButton('Retry Payment', retryUrl)}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Payment Alert',
  });

  return {
    subject: `Action Required: Payment Failed for WYNKIE Order #${orderNumber}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 12. Order Accepted by Vendor
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderAcceptedTemplate({
  orderNumber,
  vendorName = 'Local Merchant',
  suborderNumber = null,
  estimatedReadyTime = '15-25 minutes',
  trackingUrl = 'https://wynkie.in/orders',
  theme = 'light',
}) {
  const title = 'Your Order Has Been Accepted';
  const preheader = `${vendorName} has accepted your order #${orderNumber} and started preparation.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Great news! <strong>${vendorName}</strong> has accepted your order <strong>#${orderNumber}</strong>${suborderNumber ? ` (Suborder #${suborderNumber})` : ''} and is actively preparing it.
    </p>

    <div style="background-color: #F5ECE3; border: 1px solid #EADFD4; border-radius: 14px; padding: 16px; margin: 20px 0;">
      <span style="font-size: 12px; color: #7A6D63; display: block;">Estimated Preparation Time:</span>
      <span style="font-size: 16px; font-weight: 800; color: #1C1612;">&#9200; ${estimatedReadyTime}</span>
    </div>

    ${renderButton('View Order Progress', trackingUrl)}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Order Accepted',
  });

  return {
    subject: `WYNKIE Order #${orderNumber}: Accepted by ${vendorName}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 13. Order Ready for Pickup / Handover
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderReadyTemplate({
  orderNumber,
  vendorName = 'Local Merchant',
  pickupInstructions = 'Your items are packaged and waiting at the counter.',
  trackingUrl = 'https://wynkie.in/orders',
  theme = 'light',
}) {
  const title = 'Your Order is Packed & Ready';
  const preheader = `Your order from ${vendorName} is packaged and ready for pickup.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Items for order <strong>#${orderNumber}</strong> from <strong>${vendorName}</strong> are packaged and ready.
    </p>

    <div style="background-color: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 14px; padding: 16px; margin: 20px 0;">
      <strong style="font-size: 13px; color: #1E40AF; display: block; margin-bottom: 4px;">Pickup Notice</strong>
      <p style="margin: 0; font-size: 12px; color: #1D4ED8;">${pickupInstructions}</p>
    </div>

    ${renderButton('Inspect Order', trackingUrl)}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Ready for Pickup',
  });

  return {
    subject: `WYNKIE Order #${orderNumber}: Ready at ${vendorName}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 14. Order Out for Delivery
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderOutForDeliveryTemplate({
  orderNumber,
  riderName = 'Assigned Rider',
  deliveryEta = '15-20 minutes',
  deliveryOtp = null,
  trackingUrl = 'https://wynkie.in/orders',
  theme = 'light',
}) {
  const title = 'Out for Delivery';
  const preheader = `Your order #${orderNumber} is on the way with ${riderName}.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Your package for order <strong>#${orderNumber}</strong> has been picked up by delivery rider <strong>${riderName}</strong> and is heading to your doorstep.
    </p>

    <div style="background-color: #F5ECE3; border: 1px solid #EADFD4; border-radius: 14px; padding: 16px; margin: 20px 0;">
      <span style="font-size: 12px; color: #7A6D63; display: block;">Estimated Delivery Time:</span>
      <span style="font-size: 18px; font-weight: 800; color: #FF5A1F;">&#128692; ${deliveryEta}</span>
    </div>

    ${deliveryOtp ? `
    <div style="text-align: center; margin: 24px 0; background-color: #FFF7ED; border: 2px dashed #F97316; border-radius: 16px; padding: 16px;">
      <span style="font-size: 12px; font-weight: 700; color: #9A3412; text-transform: uppercase;">Doorstep Handover OTP:</span>
      <div style="font-family: monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #1C1612; margin: 6px 0;">${deliveryOtp}</div>
      <small style="font-size: 11px; color: #7A6D63;">Share this OTP with your delivery rider ONLY after physically receiving your parcel.</small>
    </div>` : ''}

    ${renderButton('Track Live Map', trackingUrl)}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'On the Way',
  });

  return {
    subject: `WYNKIE Order #${orderNumber}: Out for Delivery • ETA ${deliveryEta}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 15. Order Delivered
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderDeliveredTemplate({
  orderNumber,
  customerName = 'Valued Customer',
  feedbackUrl = 'https://wynkie.in/orders',
  theme = 'light',
}) {
  const title = 'Order Delivered';
  const preheader = `Your order #${orderNumber} has arrived. Enjoy your purchase!`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${customerName}</strong>, your order <strong>#${orderNumber}</strong> has been successfully delivered to your doorstep.
    </p>

    <div style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 16px; padding: 20px; margin: 20px 0; text-align: center;">
      <div style="font-size: 32px; margin-bottom: 8px;">&#127881;</div>
      <h3 style="margin: 0 0 6px 0; font-size: 16px; font-weight: 800; color: #15803D;">Package Delivered Successfully!</h3>
      <p style="margin: 0; font-size: 13px; color: #166534;">We hope you love your order from your neighborhood vendors.</p>
    </div>

    <p style="font-size: 14px; line-height: 1.5; color: #1C1612; text-align: center; margin: 20px 0;">
      How was your experience? Take a moment to rate the vendor and delivery:
    </p>

    ${renderButton('Leave a Review', feedbackUrl)}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Delivered',
  });

  return {
    subject: `Delivered: WYNKIE Order #${orderNumber}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 16. Order Cancelled
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderOrderCancelledTemplate({
  orderNumber,
  reason = 'Customer cancellation request',
  refundAmount = null,
  theme = 'light',
}) {
  const title = `Order Cancelled: #${orderNumber}`;
  const preheader = `Order #${orderNumber} has been cancelled.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Your order <strong>#${orderNumber}</strong> has been cancelled.
    </p>

    ${renderCalloutBox('Reason for Cancellation', reason, false)}

    ${refundAmount ? `
    <div style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 14px; padding: 16px; margin: 20px 0;">
      <strong style="color: #166534; font-size: 13px; display: block; margin-bottom: 4px;">Refund Initiated</strong>
      <p style="margin: 0; font-size: 12px; color: #15803D;">A refund of <strong>₹${Number(refundAmount).toFixed(2)}</strong> has been initiated and will credit your original payment source within 3-5 business days.</p>
    </div>` : ''}

    <p style="font-size: 12px; color: #7A6D63; margin-top: 16px;">
      If you did not request this cancellation or have any questions, please write to us at support@wynkie.in.
    </p>
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Cancelled',
  });

  return {
    subject: `WYNKIE Order #${orderNumber} Cancelled`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 17. Refund Processed
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderRefundProcessedTemplate({
  refundNumber,
  orderNumber,
  amount = 0,
  currency = 'INR',
  status = 'PROCESSED',
  bankTimeline = '3 to 5 business days',
  theme = 'light',
}) {
  const title = `Refund ${status}`;
  const preheader = `Refund of ₹${Number(amount).toFixed(2)} for Order #${orderNumber} has been processed.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      A refund for order <strong>#${orderNumber}</strong> has been processed to your original payment method.
    </p>

    <div style="background-color: #F5ECE3; border: 1px solid #EADFD4; border-radius: 16px; padding: 20px; margin: 20px 0;">
      <table border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #7A6D63;">Refund Amount:</td>
          <td align="right" style="padding: 6px 0; font-size: 16px; font-weight: 800; color: #FF5A1F;">₹${Number(amount).toFixed(2)} ${currency}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #7A6D63;">Refund Reference:</td>
          <td align="right" style="padding: 6px 0; font-size: 12px; font-family: monospace; color: #1C1612;">#${refundNumber}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 12px; color: #7A6D63;">Order Number:</td>
          <td align="right" style="padding: 6px 0; font-size: 12px; color: #1C1612;">#${orderNumber}</td>
        </tr>
      </table>
    </div>

    ${renderCalloutBox(
      'Bank Credit Notice',
      `Depending on your bank or card issuer, the funds will reflect in your account within <strong>${bankTimeline}</strong>.`
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Refund Processed',
  });

  return {
    subject: `WYNKIE Refund ${status}: ₹${Number(amount).toFixed(2)} for Order #${orderNumber}`,
    html,
    text: htmlToPlainText(html),
  };
}

module.exports = {
  renderOrderPlacedTemplate,
  renderPaymentSuccessTemplate,
  renderPaymentFailedTemplate,
  renderOrderAcceptedTemplate,
  renderOrderReadyTemplate,
  renderOrderOutForDeliveryTemplate,
  renderOrderDeliveredTemplate,
  renderOrderCancelledTemplate,
  renderRefundProcessedTemplate,
};

