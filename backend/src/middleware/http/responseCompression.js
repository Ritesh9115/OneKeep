// =========================================================================
// ONE KEEP — HTTP Response Compression Middleware (Zero-Dependency gzip)
// Compresses JSON and text payloads >= 1024 bytes using Node's native zlib
// while bypassing SSE streams, HEAD requests, tiny responses, and
// responses that explicitly opt out via Content-Encoding / no-transform.
// =========================================================================

const zlib = require('node:zlib');

const MIN_COMPRESS_BYTES = 1024;
const COMPRESSIBLE_CT_RE = /^(application\/json|application\/[\w.+-]+\+json|application\/javascript|text\/(?!event-stream)|image\/svg\+xml)/i;

function acceptsGzip(req) {
  const header = req.headers['accept-encoding'];
  if (!header) return false;
  const raw = Array.isArray(header) ? header.join(',') : String(header);
  return /\bgzip\b/i.test(raw);
}

function appendVaryAcceptEncoding(res) {
  if (typeof res.vary === 'function') {
    res.vary('Accept-Encoding');
    return;
  }
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
  } else if (!String(existing).toLowerCase().includes('accept-encoding')) {
    res.setHeader('Vary', `${existing}, Accept-Encoding`);
  }
}

function responseCompressionMiddleware(req, res, next) {
  if (req.method === 'HEAD') {
    return next();
  }

  appendVaryAcceptEncoding(res);

  if (!acceptsGzip(req)) {
    return next();
  }

  const origSend = res.send.bind(res);
  res.send = function compressedSend(body) {
    if (res.headersSent) {
      return origSend(body);
    }

    if (res.statusCode === 204 || res.statusCode === 304) {
      return origSend(body);
    }

    // Object payloads in Express call res.json(obj) -> res.send(jsonString)
    if (typeof body !== 'string' && !Buffer.isBuffer(body)) {
      return origSend(body);
    }

    const existingEncoding = res.getHeader('Content-Encoding');
    if (existingEncoding) {
      return origSend(body);
    }

    const cacheControl = String(res.getHeader('Cache-Control') || '');
    if (/\bno-transform\b/i.test(cacheControl)) {
      return origSend(body);
    }

    const contentType = String(res.getHeader('Content-Type') || 'text/html');
    if (!COMPRESSIBLE_CT_RE.test(contentType)) {
      return origSend(body);
    }

    const rawBuf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
    if (rawBuf.length < MIN_COMPRESS_BYTES) {
      return origSend(body);
    }

    // Synchronous gzip inside Express response handler avoids race conditions with
    // custom PassThrough sockets while still delivering ~20ms/MB throughput.
    try {
      const compressed = zlib.gzipSync(rawBuf, { level: 6 });
      if (compressed.length >= rawBuf.length) {
        return origSend(body);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.removeHeader('Content-Length');
      res.setHeader('Content-Length', String(compressed.length));
      return origSend(compressed);
    } catch {
      return origSend(body);
    }
  };

  return next();
}

module.exports = {
  responseCompressionMiddleware,
  MIN_COMPRESS_BYTES,
};
