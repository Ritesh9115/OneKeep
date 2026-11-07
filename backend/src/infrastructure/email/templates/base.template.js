// =========================================================================
// WYNKIE — Branded Email Design System Base Template
// Responsive table layout, inline CSS, dark mode support, exact brand palette:
// Gradient: #FF5A1F, #FF9A1F, #FFC83D
// Light: #FCF6F0 (bg), #F5ECE3 (sec), #FFFDFA (card), #1C1612 (text), #7A6D63 (muted), #EADFD4 (border)
// Dark: #121214 (bg), #18181B (sec), #1D1D21 (card), #E9E9EC (text), #9B9BA3 (muted), #2A2A2F (border)
// =========================================================================

const BRAND = {
  name: 'WYNKIE',
  tagline: 'Your whole neighbourhood. One search.',
  gradient: 'linear-gradient(135deg, #FF5A1F 0%, #FF9A1F 50%, #FFC83D 100%)',
  primaryColor: '#FF5A1F',
  secondaryColor: '#FF9A1F',
  accentColor: '#FFC83D',
  websiteUrl: 'https://wynkie.in',
  supportEmail: 'support@wynkie.in',
  light: {
    bg: '#FCF6F0',
    secBg: '#F5ECE3',
    card: '#FFFDFA',
    text: '#1C1612',
    muted: '#7A6D63',
    border: '#EADFD4',
  },
  dark: {
    bg: '#121214',
    secBg: '#18181B',
    card: '#1D1D21',
    text: '#E9E9EC',
    muted: '#9B9BA3',
    border: '#2A2A2F',
  },
};

/**
 * Strips HTML tags and formats clean plain text output
 * 
 * @param {string} html
 * @returns {string}
 */
function htmlToPlainText(html) {
  if (!html) return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<div class="preheader"[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<br\s*[\/]?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Renders the full responsive HTML document for any WYNKIE email
 * 
 * @param {Object} params
 * @param {string} params.title - Page title and header
 * @param {string} [params.preheader] - Preview text displayed in inbox previews
 * @param {string} params.contentHtml - Inner body content HTML
 * @param {string} [params.footerNote] - Optional extra note above the standard footer
 * @param {'light'|'dark'} [params.theme='light'] - Base rendering theme
 * @param {string} [params.badgeText] - Category pill badge (e.g. 'Security Notice', 'Order Confirmed')
 * @returns {string} Fully self-contained HTML email string
 */
function renderBaseEmail({
  title,
  preheader = '',
  contentHtml,
  footerNote = '',
  theme = 'light',
  badgeText = '',
}) {
  const currentYear = new Date().getFullYear();
  const c = theme === 'dark' ? BRAND.dark : BRAND.light;

  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${title}</title>
  <style>
    /* Google Fonts with safe fallbacks */
    @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Instrument+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap');

    /* Client reset styles */
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0; padding: 0; width: 100% !important; min-width: 100%; }

    /* Core typography and responsive sizing */
    body {
      font-family: 'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: ${c.bg};
      color: ${c.text};
    }

    .display-font {
      font-family: 'Bricolage Grotesque', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    }

    /* Dark Mode Media Query */
    @media (prefers-color-scheme: dark) {
      body { background-color: #121214 !important; color: #E9E9EC !important; }
      .email-bg { background-color: #121214 !important; }
      .email-card { background-color: #1D1D21 !important; border-color: #2A2A2F !important; }
      .email-text-main { color: #E9E9EC !important; }
      .email-text-muted { color: #9B9BA3 !important; }
      .email-sec-box { background-color: #18181B !important; border-color: #2A2A2F !important; }
      .email-border { border-color: #2A2A2F !important; }
      .email-footer { color: #9B9BA3 !important; }
      .email-footer a { color: #FF9A1F !important; }
    }

    /* Mobile Responsive */
    @media only screen and (max-width: 620px) {
      .container-table { width: 100% !important; max-width: 100% !important; }
      .card-cell { padding: 24px 18px !important; }
      .otp-display { font-size: 28px !important; letter-spacing: 6px !important; padding: 14px 18px !important; }
      .header-pad { padding: 24px 16px 12px 16px !important; }
      .footer-pad { padding: 20px 16px !important; }
    }
  </style>
  <!--[if mso]>
  <xml>
    <o:OfficeDocumentSettings>
      <o:AllowPNG/>
      <o:PixelsPerInch>96</o:PixelsPerInch>
    </o:OfficeDocumentSettings>
  </xml>
  <![endif]-->
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: ${c.bg};">
  ${preheader ? `
  <!-- Preheader text (inbox preview text, hidden from rendered body) -->
  <div class="preheader" style="display: none; max-height: 0px; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: ${c.bg}; opacity: 0;">
    ${preheader}
    &nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>` : ''}

  <!-- Outer Centering Wrapper Table -->
  <table border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color: ${c.bg};">
    <tr>
      <td align="center" style="padding: 24px 12px 40px 12px;">
        <!-- Content Container (Maximum 600px Width) -->
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px;" class="container-table">
          
          <!-- BRAND HEADER -->
          <tr>
            <td align="center" class="header-pad" style="padding: 24px 20px 18px 20px;">
              <table border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${BRAND.websiteUrl}" target="_blank" style="text-decoration: none; display: inline-block;">
                      <table border="0" cellpadding="0" cellspacing="0">
                        <tr>
                          <!-- Bubbly W Logo Icon Indicator -->
                          <td style="padding-right: 10px; vertical-align: middle;">
                            <div style="width: 34px; height: 34px; border-radius: 10px; background: ${BRAND.gradient}; text-align: center; line-height: 34px; color: #FFFFFF; font-family: 'Bricolage Grotesque', sans-serif; font-size: 20px; font-weight: 800; display: inline-block; box-shadow: 0 4px 12px rgba(255, 90, 31, 0.25);">
                              W
                            </div>
                          </td>
                          <!-- WYNKIE Wordmark -->
                          <td style="vertical-align: middle;">
                            <span class="display-font email-text-main" style="font-family: 'Bricolage Grotesque', -apple-system, sans-serif; font-size: 24px; font-weight: 800; letter-spacing: -0.5px; color: ${c.text}; text-transform: lowercase;">
                              wynkie
                            </span>
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-top: 4px;">
                    <span class="email-text-muted" style="font-size: 11px; color: ${c.muted}; font-weight: 500; letter-spacing: 0.5px;">
                      ${BRAND.tagline}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- MAIN CARD CONTAINER -->
          <tr>
            <td>
              <table border="0" cellpadding="0" cellspacing="0" width="100%" class="email-card" style="background-color: ${c.card}; border: 1px solid ${c.border}; border-radius: 24px; overflow: hidden; box-shadow: 0 8px 24px rgba(28, 22, 18, 0.04);">
                <!-- Card Top Accent Gradient Line -->
                <tr>
                  <td height="4" style="height: 4px; background: ${BRAND.gradient}; line-height: 4px; font-size: 1px;">&nbsp;</td>
                </tr>

                <!-- Card Body -->
                <tr>
                  <td class="card-cell" style="padding: 36px 32px 32px 32px;">
                    ${badgeText ? `
                    <div style="margin-bottom: 16px;">
                      <span style="display: inline-block; padding: 4px 12px; border-radius: 20px; background-color: ${c.secBg}; border: 1px solid ${c.border}; font-size: 11px; font-weight: 700; color: ${BRAND.primaryColor}; text-transform: uppercase; letter-spacing: 0.5px;">
                        ${badgeText}
                      </span>
                    </div>` : ''}

                    <!-- Title -->
                    <h1 class="display-font email-text-main" style="margin: 0 0 16px 0; font-family: 'Bricolage Grotesque', -apple-system, sans-serif; font-size: 22px; font-weight: 800; line-height: 1.25; color: ${c.text}; letter-spacing: -0.3px;">
                      ${title}
                    </h1>

                    <!-- Dynamic Body Content -->
                    <div class="email-text-main" style="font-size: 14px; line-height: 1.6; color: ${c.text};">
                      ${contentHtml}
                    </div>

                    ${footerNote ? `
                    <div class="email-border" style="margin-top: 28px; padding-top: 20px; border-top: 1px solid ${c.border}; font-size: 12px; line-height: 1.5; color: ${c.muted};">
                      ${footerNote}
                    </div>` : ''}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- EMAIL FOOTER -->
          <tr>
            <td align="center" class="footer-pad" style="padding: 24px 20px; text-align: center;">
              <table border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" class="email-footer" style="font-size: 12px; line-height: 1.6; color: ${c.muted};">
                    <p style="margin: 0 0 8px 0;">
                      Need assistance or have questions? Email us at
                      <a href="mailto:${BRAND.supportEmail}" style="color: ${BRAND.primaryColor}; text-decoration: none; font-weight: 600;">${BRAND.supportEmail}</a>
                    </p>
                    <p style="margin: 0 0 12px 0; font-size: 11px;">
                      WYNKIE Technologies Pvt. Ltd. · Hyperlocal Commerce Platform · Delhi NCR, India
                    </p>
                    <div style="margin: 8px 0; font-size: 11px;">
                      <a href="${BRAND.websiteUrl}/terms" target="_blank" style="color: ${c.muted}; text-decoration: underline; margin: 0 6px;">Terms of Service</a> ·
                      <a href="${BRAND.websiteUrl}/privacy" target="_blank" style="color: ${c.muted}; text-decoration: underline; margin: 0 6px;">Privacy Policy</a> ·
                      <a href="${BRAND.websiteUrl}" target="_blank" style="color: ${c.muted}; text-decoration: underline; margin: 0 6px;">Visit WYNKIE</a>
                    </div>
                    <p style="margin: 12px 0 0 0; font-size: 11px; opacity: 0.75;">
                      &copy; ${currentYear} ${BRAND.name}. All rights reserved.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Common styled button component for emails
 */
function renderButton(text, url) {
  return `
  <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px auto;">
    <tr>
      <td align="center" style="border-radius: 9999px; background: ${BRAND.gradient}; box-shadow: 0 4px 14px rgba(255, 90, 31, 0.25);">
        <a href="${url}" target="_blank" style="font-family: 'Instrument Sans', -apple-system, sans-serif; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; padding: 14px 32px; display: inline-block; border-radius: 9999px; text-transform: none; letter-spacing: 0.2px;">
          ${text} &rarr;
        </a>
      </td>
    </tr>
  </table>`;
}

/**
 * Common 6-digit OTP Display Box
 */
function renderOtpBox(otp, expiryMinutes = 5) {
  return `
  <div style="text-align: center; margin: 24px 0;">
    <div class="otp-display email-sec-box" style="display: inline-block; background-color: #F5ECE3; border: 2px dashed #FF9A1F; border-radius: 16px; padding: 16px 28px; font-family: 'Courier New', Courier, monospace, sans-serif; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1C1612;">
      ${otp}
    </div>
    <p style="margin: 10px 0 0 0; font-size: 12px; font-weight: 600; color: #dc2626;">
      &#9200; Valid for ${expiryMinutes} minutes. Never share this code with anyone.
    </p>
  </div>`;
}

/**
 * Common Callout Warning / Security Notice Box
 */
function renderCalloutBox(title, message, isAlert = false) {
  const bg = isAlert ? '#FEF2F2' : '#F5ECE3';
  const border = isAlert ? '#FECACA' : '#EADFD4';
  const textColor = isAlert ? '#991B1B' : '#7A6D63';
  const titleColor = isAlert ? '#7F1D1D' : '#1C1612';

  return `
  <div class="email-sec-box" style="margin: 20px 0; padding: 16px; background-color: ${bg}; border: 1px solid ${border}; border-radius: 14px;">
    ${title ? `<strong style="display: block; font-size: 13px; color: ${titleColor}; margin-bottom: 4px;">${title}</strong>` : ''}
    <p style="margin: 0; font-size: 12px; line-height: 1.5; color: ${textColor};">
      ${message}
    </p>
  </div>`;
}

module.exports = {
  BRAND,
  renderBaseEmail,
  renderButton,
  renderOtpBox,
  renderCalloutBox,
  htmlToPlainText,
};

