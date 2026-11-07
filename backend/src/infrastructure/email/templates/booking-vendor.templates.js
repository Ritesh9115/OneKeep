// =========================================================================
// WYNKIE — Booking & Vendor Operational Email Templates (18 to 23)
// Sender: Wynkie Updates <updates@wynkie.in> or Wynkie Welcome <welcome@wynkie.in>
// =========================================================================

const {
  renderBaseEmail,
  renderButton,
  renderCalloutBox,
  htmlToPlainText,
} = require('./base.template');

/**
 * 18. Booking Confirmed
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderBookingConfirmedTemplate({
  customerName = 'Valued Customer',
  bookingReference,
  serviceName = 'Local Service',
  vendorName = 'Partner Branch',
  branchAddress = '',
  appointmentDate = '',
  appointmentTime = '',
  specialistName = '',
  totalAmount = 0,
  manageUrl = `https://wynkie.in/account/bookings`,
  theme = 'light',
}) {
  const title = `Booking Confirmed: ${serviceName}`;
  const preheader = `Your booking ${bookingReference} for ${serviceName} on ${appointmentDate} at ${appointmentTime} is confirmed.`;

  const detailsHtml = `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 20px 0; border: 1px solid #EADFD4; border-radius: 14px; overflow: hidden;">
      <tr style="background-color: #F5ECE3;">
        <th colspan="2" align="left" style="padding: 12px 16px; font-size: 13px; text-transform: uppercase; color: #7A6D63; font-weight: 700; letter-spacing: 0.05em;">
          Appointment Details
        </th>
      </tr>
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; font-weight: 600; width: 40%;">Service</td>
        <td style="padding: 12px 16px; font-size: 14px; font-weight: 700; color: #1C1612;">${serviceName}</td>
      </tr>
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; font-weight: 600;">Reference ID</td>
        <td style="padding: 12px 16px; font-size: 14px; font-family: monospace; font-weight: 700; color: #FF5A1F;">${bookingReference}</td>
      </tr>
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; font-weight: 600;">Date & Time</td>
        <td style="padding: 12px 16px; font-size: 14px; font-weight: 700; color: #1C1612;">${appointmentDate} at ${appointmentTime}</td>
      </tr>
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; font-weight: 600;">Location</td>
        <td style="padding: 12px 16px; font-size: 13px; color: #1C1612;"><strong>${vendorName}</strong>${branchAddress ? `<br>${branchAddress}` : ''}</td>
      </tr>
      ${specialistName ? `
      <tr style="border-top: 1px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; font-weight: 600;">Specialist / Attendant</td>
        <td style="padding: 12px 16px; font-size: 13px; color: #1C1612; font-weight: 600;">${specialistName}</td>
      </tr>` : ''}
      ${totalAmount > 0 ? `
      <tr style="background-color: #F5ECE3; border-top: 2px solid #EADFD4;">
        <td style="padding: 12px 16px; font-size: 13px; font-weight: 700; color: #1C1612;">Amount:</td>
        <td style="padding: 12px 16px; font-size: 15px; font-weight: 800; color: #FF5A1F;">₹${Number(totalAmount).toFixed(2)}</td>
      </tr>` : ''}
    </table>`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${customerName}</strong>, your appointment for <strong>${serviceName}</strong> has been successfully booked.
    </p>

    ${detailsHtml}

    <div style="text-align: center; margin: 28px 0 20px 0;">
      ${renderButton({ text: 'View Booking Details', url: manageUrl })}
    </div>

    ${renderCalloutBox({
      title: 'Arrival Instructions',
      content: 'Please arrive 5 to 10 minutes prior to your scheduled time. If you need to reschedule or cancel, you can do so up to 2 hours before your appointment without any cancellation fee.',
      type: 'neutral',
    })}
  `;

  const html = renderBaseEmail({ title, preheader, contentHtml, theme });
  return { subject: `Booking Confirmed: ${serviceName} (#${bookingReference})`, html, text: htmlToPlainText(html) };
}

/**
 * 19. Booking Cancelled / Rescheduled
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderBookingCancelledTemplate({
  customerName = 'Valued Customer',
  bookingReference,
  serviceName = 'Local Service',
  vendorName = 'Partner Branch',
  originalDate = '',
  cancellationReason = 'Requested by customer',
  refundAmount = 0,
  rescheduleUrl = `https://wynkie.in/services`,
  theme = 'light',
}) {
  const title = `Booking Cancelled: ${bookingReference}`;
  const preheader = `Your booking ${bookingReference} for ${serviceName} on ${originalDate} has been cancelled.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${customerName}</strong>, this is confirmation that your appointment has been cancelled.
    </p>

    <div style="background-color: #FDF4E7; border-left: 4px solid #D9381E; padding: 14px 18px; border-radius: 0 10px 10px 0; margin: 18px 0;">
      <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #D9381E;">Cancellation Summary</p>
      <p style="margin: 0; font-size: 13px; color: #4A3E37; line-height: 1.5;">
        <strong>Service:</strong> ${serviceName}<br>
        <strong>Reference ID:</strong> ${bookingReference}<br>
        <strong>Partner:</strong> ${vendorName}<br>
        <strong>Originally scheduled:</strong> ${originalDate}<br>
        <strong>Reason:</strong> ${cancellationReason}
      </p>
    </div>

    ${refundAmount > 0 ? `
    <div style="background-color: #E6F4EA; border-left: 4px solid #1E7E34; padding: 14px 18px; border-radius: 0 10px 10px 0; margin: 18px 0;">
      <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 700; color: #1E7E34;">Refund of ₹${Number(refundAmount).toFixed(2)} Initiated</p>
      <p style="margin: 0; font-size: 13px; color: #2B5738;">
        Your prepaid payment is being refunded to your original payment method. Most bank transfers settle within 2 to 5 business days.
      </p>
    </div>` : ''}

    <p style="font-size: 14px; line-height: 1.6; margin: 20px 0 16px 0;">
      Would you like to book another time slot that fits your schedule better?
    </p>

    <div style="text-align: center; margin: 24px 0;">
      ${renderButton({ text: 'Book Another Appointment', url: rescheduleUrl })}
    </div>
  `;

  const html = renderBaseEmail({ title, preheader, contentHtml, theme });
  return { subject: `Booking Cancelled: ${serviceName} (#${bookingReference})`, html, text: htmlToPlainText(html) };
}

/**
 * 20. Booking Reminder
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderBookingReminderTemplate({
  customerName = 'Valued Customer',
  bookingReference,
  serviceName = 'Local Service',
  vendorName = 'Partner Branch',
  branchAddress = '',
  appointmentDate = '',
  appointmentTime = '',
  directionsUrl = '',
  theme = 'light',
}) {
  const title = `Reminder: Upcoming Appointment`;
  const preheader = `Your appointment for ${serviceName} is coming up on ${appointmentDate} at ${appointmentTime}.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${customerName}</strong>, this is a friendly reminder of your upcoming booking tomorrow:
    </p>

    <div style="background: linear-gradient(135deg, rgba(255, 90, 31, 0.08), rgba(255, 200, 61, 0.08)); border: 1.5px solid #FF5A1F; border-radius: 14px; padding: 18px; margin: 18px 0;">
      <p style="margin: 0 0 6px 0; font-size: 16px; font-weight: 800; color: #FF5A1F;">${serviceName}</p>
      <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #1C1612;">
        🗓️ ${appointmentDate} at ${appointmentTime}
      </p>
      <p style="margin: 0; font-size: 13px; color: #4A3E37; line-height: 1.5;">
        📍 <strong>${vendorName}</strong>${branchAddress ? `<br>${branchAddress}` : ''}
      </p>
    </div>

    ${directionsUrl ? `
    <div style="text-align: center; margin: 24px 0;">
      ${renderButton({ text: 'Get Directions', url: directionsUrl })}
    </div>` : ''}

    ${renderCalloutBox({
      title: 'Tips for your appointment',
      content: 'Carry your reference ID (' + bookingReference + ') upon arrival. If you are delayed, please let the branch know or reschedule in the WYNKIE app.',
      type: 'neutral',
    })}
  `;

  const html = renderBaseEmail({ title, preheader, contentHtml, theme });
  return { subject: `Reminder: ${serviceName} tomorrow at ${appointmentTime}`, html, text: htmlToPlainText(html) };
}

/**
 * 21. Vendor Application Received
 * Sender: Wynkie Welcome <welcome@wynkie.in>
 */
function renderVendorApplicationReceivedTemplate({
  applicantName = 'Business Owner',
  businessName,
  applicationId,
  category = 'Retail & Local Services',
  statusUrl = `https://wynkie.in/partner/status`,
  theme = 'light',
}) {
  const title = `Partner Application Received`;
  const preheader = `We have received your WYNKIE merchant application for ${businessName} (Ref: ${applicationId}).`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${applicantName}</strong>, thank you for choosing to partner with <strong>WYNKIE</strong>!
    </p>

    <p style="font-size: 14px; line-height: 1.6; margin-bottom: 16px;">
      We have received your merchant registration application for <strong>${businessName}</strong>. Our vendor verification team reviews each application to guarantee high service standards for our neighborhood shoppers.
    </p>

    <div style="background-color: #F5ECE3; border-radius: 12px; padding: 16px 20px; margin: 20px 0;">
      <p style="margin: 0 0 6px 0; font-size: 12px; text-transform: uppercase; color: #7A6D63; font-weight: 700; letter-spacing: 0.05em;">Application Summary</p>
      <p style="margin: 0; font-size: 14px; color: #1C1612; line-height: 1.6;">
        <strong>Application ID:</strong> <span style="font-family: monospace; font-weight: 700; color: #FF5A1F;">${applicationId}</span><br>
        <strong>Business Name:</strong> ${businessName}<br>
        <strong>Category:</strong> ${category}<br>
        <strong>Review Window:</strong> Usually completed within 24 to 48 business hours
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
      You can track the real-time status of your onboarding verification by logging into your merchant portal:
    </p>

    <div style="text-align: center; margin: 24px 0;">
      ${renderButton({ text: 'Track Application Status', url: statusUrl })}
    </div>

    ${renderCalloutBox({
      title: 'What happens next?',
      content: 'Our compliance team checks your business GSTIN/PAN and verification documents. Once approved, you will receive an invitation to access your vendor dashboard, configure your branches, and upload your product catalog.',
      type: 'neutral',
    })}
  `;

  const html = renderBaseEmail({ title, preheader, contentHtml, theme });
  return { subject: `Partner Application Received: ${businessName} (#${applicationId})`, html, text: htmlToPlainText(html) };
}

/**
 * 22. Vendor Application Decision (Approved / Rejected)
 * Sender: Wynkie Welcome <welcome@wynkie.in> or Wynkie Updates <updates@wynkie.in>
 */
function renderVendorApplicationDecisionTemplate({
  applicantName = 'Business Owner',
  businessName,
  applicationId,
  decision = 'approved', // 'approved' | 'rejected'
  rejectionReason = '',
  dashboardUrl = `https://wynkie.in/vendor/dashboard`,
  reapplyUrl = `https://wynkie.in/partner/apply`,
  theme = 'light',
}) {
  const isApproved = decision.toLowerCase() === 'approved';
  const title = isApproved ? `Welcome to WYNKIE Partner Network!` : `Update on your WYNKIE Partner Application`;
  const preheader = isApproved
    ? `Your application for ${businessName} has been approved! Start setting up your store.`
    : `We have reviewed your application for ${businessName}. Please see our notes.`;

  const contentHtml = isApproved ? `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Congratulations <strong>${applicantName}</strong>! 🎉
    </p>

    <p style="font-size: 14px; line-height: 1.6; margin-bottom: 18px;">
      Your merchant application for <strong>${businessName}</strong> has been <strong>approved</strong>. You are now officially a part of the WYNKIE local commerce partner network.
    </p>

    <div style="background-color: #E6F4EA; border-left: 4px solid #1E7E34; padding: 14px 18px; border-radius: 0 10px 10px 0; margin: 18px 0;">
      <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 700; color: #1E7E34;">Merchant Status: ACTIVE</p>
      <p style="margin: 0; font-size: 13px; color: #2B5738;">
        Your branch and inventory management tools are unlocked. You can now publish your offerings and start receiving local orders.
      </p>
    </div>

    <div style="text-align: center; margin: 28px 0 20px 0;">
      ${renderButton({ text: 'Access Vendor Dashboard', url: dashboardUrl })}
    </div>

    ${renderCalloutBox({
      title: 'Next 3 Steps for Success:',
      content: '1. Set up your operating hours and delivery radius.<br>2. Upload your catalog items and initial inventory counts.<br>3. Connect your payout bank account for automatic weekly settlements.',
      type: 'neutral',
    })}
  ` : `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Hello <strong>${applicantName}</strong>,
    </p>

    <p style="font-size: 14px; line-height: 1.6; margin-bottom: 16px;">
      Thank you for your interest in joining WYNKIE. After reviewing your application (Ref: <strong>${applicationId}</strong>) for <strong>${businessName}</strong>, we are unable to approve it at this time.
    </p>

    <div style="background-color: #FDF4E7; border-left: 4px solid #D9381E; padding: 14px 18px; border-radius: 0 10px 10px 0; margin: 18px 0;">
      <p style="margin: 0 0 4px 0; font-size: 14px; font-weight: 700; color: #D9381E;">Review Feedback</p>
      <p style="margin: 0; font-size: 13px; color: #4A3E37; line-height: 1.5;">
        ${rejectionReason || 'The provided business registration or documentation did not match our partner eligibility criteria at this time.'}
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
      You may update your business information or submit missing documentation and reapply:
    </p>

    <div style="text-align: center; margin: 24px 0;">
      ${renderButton({ text: 'Review & Reapply', url: reapplyUrl })}
    </div>
  `;

  const html = renderBaseEmail({ title, preheader, contentHtml, theme });
  const subject = isApproved
    ? `Congratulations! ${businessName} is approved on WYNKIE`
    : `Update on your WYNKIE Partner Application (${businessName})`;
  return { subject, html, text: htmlToPlainText(html) };
}

/**
 * 23. Vendor Operational Notice (Low Stock, Payout, Policy)
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderVendorOperationalNoticeTemplate({
  vendorName = 'Merchant Partner',
  noticeType = 'low_stock', // 'low_stock' | 'payout_processed' | 'policy_update'
  data = {},
  actionUrl = `https://wynkie.in/vendor/dashboard`,
  theme = 'light',
}) {
  let title = 'Important Operational Notice';
  let preheader = 'An operational update regarding your WYNKIE partner account.';
  let subject = 'Operational Update — WYNKIE Partner Portal';
  let bodyContent = '';

  if (noticeType === 'low_stock') {
    const { itemName = 'Product', currentStock = 0, threshold = 5, branchName = 'Main Branch' } = data;
    title = `Low Stock Alert: ${itemName}`;
    preheader = `${itemName} has reached critical inventory level (${currentStock} remaining) at ${branchName}.`;
    subject = `⚠️ Low Stock Alert: ${itemName} (${currentStock} units remaining)`;

    bodyContent = `
      <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
        Hello <strong>${vendorName}</strong>, our inventory monitor detected that one of your products is running low on stock.
      </p>

      <div style="background-color: #FDF4E7; border-left: 4px solid #FF9A1F; padding: 14px 18px; border-radius: 0 10px 10px 0; margin: 18px 0;">
        <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #1C1612;">${itemName}</p>
        <p style="margin: 0; font-size: 13px; color: #4A3E37; line-height: 1.5;">
          <strong>Branch:</strong> ${branchName}<br>
          <strong>Remaining Quantity:</strong> <span style="font-weight: 800; color: #D9381E;">${currentStock} units</span><br>
          <strong>Alert Threshold:</strong> ${threshold} units
        </p>
      </div>

      <p style="font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
        To prevent missed customer orders and automated listing suppression, please update your inventory count:
      </p>

      <div style="text-align: center; margin: 24px 0;">
        ${renderButton({ text: 'Update Inventory Now', url: actionUrl })}
      </div>
    `;
  } else if (noticeType === 'payout_processed') {
    const { payoutAmount = 0, payoutId = 'PAY-000', period = '', bankAccountMasked = '•••• 4242' } = data;
    title = `Settlement Payout Processed`;
    preheader = `We have sent ₹${Number(payoutAmount).toFixed(2)} to your bank account (${bankAccountMasked}).`;
    subject = `💰 Payout Processed: ₹${Number(payoutAmount).toFixed(2)} (#${payoutId})`;

    bodyContent = `
      <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
        Hello <strong>${vendorName}</strong>, your settlement payout has been processed and initiated to your bank account.
      </p>

      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 20px 0; border: 1px solid #EADFD4; border-radius: 14px; overflow: hidden;">
        <tr style="background-color: #F5ECE3;">
          <th colspan="2" align="left" style="padding: 12px 16px; font-size: 13px; text-transform: uppercase; color: #7A6D63; font-weight: 700;">Payout Summary</th>
        </tr>
        <tr style="border-top: 1px solid #EADFD4;">
          <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63; width: 40%;">Payout Ref</td>
          <td style="padding: 12px 16px; font-size: 14px; font-family: monospace; font-weight: 700; color: #FF5A1F;">${payoutId}</td>
        </tr>
        <tr style="border-top: 1px solid #EADFD4;">
          <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63;">Settlement Period</td>
          <td style="padding: 12px 16px; font-size: 13px; font-weight: 600; color: #1C1612;">${period || 'Current Cycle'}</td>
        </tr>
        <tr style="border-top: 1px solid #EADFD4;">
          <td style="padding: 12px 16px; font-size: 13px; color: #7A6D63;">Transferred To</td>
          <td style="padding: 12px 16px; font-size: 13px; font-weight: 600; color: #1C1612;">${bankAccountMasked}</td>
        </tr>
        <tr style="background-color: #F5ECE3; border-top: 2px solid #EADFD4;">
          <td style="padding: 12px 16px; font-size: 14px; font-weight: 700; color: #1C1612;">Total Disbursed:</td>
          <td style="padding: 12px 16px; font-size: 16px; font-weight: 800; color: #1E7E34;">₹${Number(payoutAmount).toFixed(2)}</td>
        </tr>
      </table>

      <div style="text-align: center; margin: 24px 0;">
        ${renderButton({ text: 'Download Settlement Statement', url: actionUrl })}
      </div>
    `;
  } else {
    // policy_update or general operational update
    const { summary = 'We have updated our partner operational policies.', effectiveDate = 'Immediately' } = data;
    title = `Partner Policy Update`;
    preheader = `Important operational policy update effective ${effectiveDate}.`;
    subject = `📢 Policy Update: WYNKIE Partner Terms (Effective ${effectiveDate})`;

    bodyContent = `
      <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
        Hello <strong>${vendorName}</strong>,
      </p>

      <p style="font-size: 14px; line-height: 1.6; margin-bottom: 16px;">
        We are writing to inform you of an update to our partner operational guidelines, effective <strong>${effectiveDate}</strong>:
      </p>

      <div style="background-color: #F5ECE3; border-radius: 12px; padding: 16px 20px; margin: 20px 0;">
        <p style="margin: 0; font-size: 14px; color: #1C1612; line-height: 1.6;">
          ${summary}
        </p>
      </div>

      <div style="text-align: center; margin: 24px 0;">
        ${renderButton({ text: 'Review Full Policy Terms', url: actionUrl })}
      </div>
    `;
  }

  const html = renderBaseEmail({ title, preheader, contentHtml: bodyContent, theme });
  return { subject, html, text: htmlToPlainText(html) };
}

module.exports = {
  renderBookingConfirmedTemplate,
  renderBookingCancelledTemplate,
  renderBookingReminderTemplate,
  renderVendorApplicationReceivedTemplate,
  renderVendorApplicationDecisionTemplate,
  renderVendorOperationalNoticeTemplate,
};

