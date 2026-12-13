// =========================================================================
// WYNKIE — Email Template Preview Routes & Developer Visual Dashboard
// Allows engineers, QA, and designers to inspect and preview all 23
// transactional email templates across light and dark themes.
// =========================================================================

const crypto = require('crypto');
const express = require('express');
const {
  TEMPLATE_REGISTRY,
  renderTemplate,
  listTemplates,
  getTemplateDefinition,
} = require('../../infrastructure/email/email-template.system');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const router = express.Router();

/**
 * Production environment guardrail:
 * Email preview routes are intended for local development, staging, or internal QA.
 */
function devOnlyGuard(req, res, next) {
  if (process.env.NODE_ENV === 'production') {
    const enabled = process.env.EMAIL_PREVIEW_PROD_ENABLED === 'true';
    const configuredSecret = String(process.env.EMAIL_PREVIEW_ADMIN_KEY || '').trim();
    const provided = String(req.headers['x-admin-dev-key'] || '').trim();
    if (!enabled || configuredSecret.length < 32 || !provided) {
      return next(new AppError('Email preview dashboard is disabled in production', 403, ErrorCodes.FORBIDDEN));
    }
    const expectedBuf = Buffer.from(configuredSecret, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      return next(new AppError('Email preview dashboard is disabled in production', 403, ErrorCodes.FORBIDDEN));
    }
  }
  next();
}

router.use(devOnlyGuard);
router.devOnlyGuard = devOnlyGuard;

/**
 * GET /api/v1/system/email-previews
 * Returns catalog of all 23 templates
 */
router.get('/', (req, res) => {
  const templates = listTemplates();
  return res.status(200).json({
    status: 'success',
    count: templates.length,
    templates: templates.map((t) => ({
      ...t,
      previewUrl: `/api/v1/system/email-previews/${t.id}/render`,
      previewDarkUrl: `/api/v1/system/email-previews/${t.id}/render?theme=dark`,
      jsonUrl: `/api/v1/system/email-previews/${t.id}`,
    })),
  });
});

/**
 * GET /api/v1/system/email-previews/dashboard
 * Interactive Visual Dashboard for Email Previews
 */
router.get('/dashboard', (req, res) => {
  const templates = listTemplates();
  const selectedId = req.query.template || templates[0]?.id || 'welcome';
  const theme = req.query.theme === 'dark' ? 'dark' : 'light';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WYNKIE Email Template System — Live Preview</title>
  <style>
    :root {
      --bg: #121214;
      --card: #18181B;
      --border: #2A2A2F;
      --text: #F3F3F5;
      --muted: #9B9BA3;
      --primary: #FF5A1F;
      --primary-hover: #FF753F;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      display: flex;
      height: 100vh;
      overflow: hidden;
    }
    aside {
      width: 320px;
      border-right: 1px solid var(--border);
      background-color: var(--card);
      display: flex;
      flex-direction: column;
      overflow-y: auto;
    }
    .brand {
      padding: 20px;
      border-bottom: 1px solid var(--border);
    }
    .brand h1 {
      font-size: 18px;
      font-weight: 800;
      background: linear-gradient(135deg, #FF5A1F, #FF9A1F, #FFC83D);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      letter-spacing: -0.02em;
    }
    .brand p {
      font-size: 11px;
      color: var(--muted);
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .section-title {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--muted);
      padding: 16px 20px 8px 20px;
    }
    .template-link {
      display: block;
      padding: 10px 20px;
      color: var(--text);
      text-decoration: none;
      font-size: 13px;
      border-left: 3px solid transparent;
      transition: background 0.15s;
    }
    .template-link:hover {
      background-color: rgba(255, 90, 31, 0.08);
      color: var(--primary);
    }
    .template-link.active {
      background-color: rgba(255, 90, 31, 0.15);
      border-left-color: var(--primary);
      color: var(--primary);
      font-weight: 600;
    }
    main {
      flex: 1;
      display: flex;
      flex-direction: column;
      height: 100vh;
      background-color: #0D0D0E;
    }
    .toolbar {
      padding: 12px 24px;
      background-color: var(--card);
      border-bottom: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .toolbar .meta {
      font-size: 13px;
      color: var(--text);
    }
    .toolbar .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      background-color: rgba(255, 90, 31, 0.15);
      color: var(--primary);
      margin-left: 8px;
    }
    .theme-toggle {
      display: flex;
      gap: 8px;
    }
    .theme-btn {
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      border: 1px solid var(--border);
      color: var(--text);
      background-color: var(--bg);
    }
    .theme-btn.active {
      background-color: var(--primary);
      border-color: var(--primary);
      color: #fff;
    }
    .preview-container {
      flex: 1;
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 24px;
      overflow: auto;
    }
    iframe {
      width: 100%;
      max-width: 680px;
      height: 100%;
      border: 1px solid var(--border);
      border-radius: 12px;
      background-color: ${theme === 'dark' ? '#121214' : '#FCF6F0'};
      box-shadow: 0 10px 30px rgba(0,0,0,0.4);
    }
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <h1>WYNKIE</h1>
      <p>Email Design System (23 Templates)</p>
    </div>

    <div class="section-title">Auth & Account (1–8)</div>
    ${templates.filter(t => t.category === 'AUTH').map(t => `
      <a class="template-link ${t.id === selectedId ? 'active' : ''}" href="?template=${t.id}&theme=${theme}">${t.title}</a>
    `).join('')}

    <div class="section-title">Commerce & Orders (9–17)</div>
    ${templates.filter(t => t.category === 'COMMERCE').map(t => `
      <a class="template-link ${t.id === selectedId ? 'active' : ''}" href="?template=${t.id}&theme=${theme}">${t.title}</a>
    `).join('')}

    <div class="section-title">Booking & Vendor (18–23)</div>
    ${templates.filter(t => t.category === 'BOOKING_VENDOR').map(t => `
      <a class="template-link ${t.id === selectedId ? 'active' : ''}" href="?template=${t.id}&theme=${theme}">${t.title}</a>
    `).join('')}
  </aside>

  <main>
    <div class="toolbar">
      <div class="meta">
        <strong>Template:</strong> ${selectedId}
        <span class="badge">${theme.toUpperCase()} MODE</span>
      </div>
      <div class="theme-toggle">
        <a class="theme-btn ${theme === 'light' ? 'active' : ''}" href="?template=${selectedId}&theme=light">Light Theme</a>
        <a class="theme-btn ${theme === 'dark' ? 'active' : ''}" href="?template=${selectedId}&theme=dark">Dark Theme</a>
        <a class="theme-btn" target="_blank" href="/api/v1/system/email-previews/${selectedId}/render?theme=${theme}">Pop-out ↗</a>
      </div>
    </div>
    <div class="preview-container">
      <iframe src="/api/v1/system/email-previews/${selectedId}/render?theme=${theme}"></iframe>
    </div>
  </main>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(html);
});

/**
 * GET /api/v1/system/email-previews/:templateId/render
 * Renders raw HTML directly for browser view or iframe
 */
router.get('/:templateId/render', (req, res, next) => {
  try {
    const { templateId } = req.params;
    const theme = req.query.theme === 'dark' ? 'dark' : 'light';
    const rendered = renderTemplate(templateId, {}, { theme });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(rendered.html);
  } catch (err) {
    return next(new AppError(err.message, 404, ErrorCodes.NOT_FOUND));
  }
});

/**
 * GET /api/v1/system/email-previews/:templateId
 * Returns JSON metadata, subject, HTML and plain text
 */
router.get('/:templateId', (req, res, next) => {
  try {
    const { templateId } = req.params;
    const theme = req.query.theme === 'dark' ? 'dark' : 'light';
    const rendered = renderTemplate(templateId, {}, { theme });

    return res.status(200).json({
      status: 'success',
      data: rendered,
    });
  } catch (err) {
    return next(new AppError(err.message, 404, ErrorCodes.NOT_FOUND));
  }
});

module.exports = router;

