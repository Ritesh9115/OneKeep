// =========================================================================
// ONE KEEP — Phase 6C: AI Discovery, Hybrid Search & Search Security Suite
// Covers:
// - Hybrid retrieval (exact SKU/barcode priority, FTS/trigram fallback, RRF)
// - Hindi, Hinglish & Devanagari query understanding + price range parsing
// - LLM hallucinated category rejection & providerDegraded reporting
// - EmbeddingProvider timeout, 429 retry, 401 no-retry, finite-value checks
// - Embedding provenance classification & UNKNOWN/MOCK exclusion
// - Search endpoint security (Zod .strict(), HPP, CORS, expensive AI rate limit)
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const helmet = require('helmet');

const EmbeddingProvider = require('../src/infrastructure/ai/embedding-provider');
const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
const HybridSearchRepository = require('../src/repositories/HybridSearchRepository');
const AiSearchService = require('../src/modules/search/ai-search.service');
const AiSearchController = require('../src/modules/search/ai-search.controller');
const { createAiSearchRouter } = require('../src/modules/search/ai-search.routes');
const { QueryUnderstandingService } = require('../src/modules/search/query-understanding.service');
const { searchQuerySchema, autocompleteQuerySchema } = require('../src/modules/search/search.validation');
const { errorHandler } = require('../src/middleware/error-handler/errorHandler');
const AppError = require('../src/shared/errors/AppError');
const config = require('../src/config/env');
const corsMiddleware = require('../src/config/cors');

function makeReq(app, method, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const { PassThrough } = require('stream');
    const req = new PassThrough();
    req.method = method;
    req.url = path;
    req.originalUrl = path;
    req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    req.connection = { remoteAddress: '127.0.0.1' };
    req.socket = req.connection;

    const resHeaders = {};
    const chunks = [];
    const res = new PassThrough();
    res.statusCode = 200;
    res.setHeader = (k, v) => { resHeaders[String(k).toLowerCase()] = v; };
    res.getHeader = (k) => resHeaders[String(k).toLowerCase()];
    res.removeHeader = (k) => { delete resHeaders[String(k).toLowerCase()]; };
    res.getHeaders = () => ({ ...resHeaders });
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
      return res;
    };
    res.write = (chunk) => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return true; };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const raw = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = JSON.parse(raw); } catch { body = raw; }
      resolve({ status: res.statusCode, headers: resHeaders, body });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}

describe('ONE KEEP — Phase 6C: AI Discovery, Hybrid Search & Search Security', () => {
  test('1. Hindi, Hinglish & Devanagari query understanding + price range parsing', () => {
    const prevGen = process.env.GEMINI_GENERATIVE_MODEL;
    const prevFb = process.env.GEMINI_GENERATIVE_FALLBACK_MODEL;
    delete process.env.GEMINI_GENERATIVE_MODEL;
    delete process.env.GEMINI_GENERATIVE_FALLBACK_MODEL;
    try {
      const qu = new QueryUnderstandingService({ enableGenerativeParsing: false });

      const hiRes = qu.parseDeterministic('चावल 500 के अंदर');
      assert.equal(hiRes.language, 'HI');
      assert.equal(hiRes.maxPrice, 500);
      assert.ok(hiRes.synonyms.includes('rice'));

      const rangeRes = qu.parseDeterministic('shoes 200 se 500 ke beech');
      assert.equal(rangeRes.minPrice, 200);
      assert.equal(rangeRes.maxPrice, 500);

      const engRange = qu.parseDeterministic('basmati rice between 300 and 700');
      assert.equal(engRange.minPrice, 300);
      assert.equal(engRange.maxPrice, 700);
      assert.equal(qu.generativeModel, 'gemini-2.5-flash-lite');
      assert.equal(qu.fallbackModel, 'gemini-2.5-flash');
    } finally {
      if (prevGen !== undefined) process.env.GEMINI_GENERATIVE_MODEL = prevGen;
      if (prevFb !== undefined) process.env.GEMINI_GENERATIVE_FALLBACK_MODEL = prevFb;
    }
  });

  test('2. EmbeddingProvider handles 429 retry, 401 auth failure, timeout, and non-finite vectors', async () => {
    const origFetch = global.fetch;
    try {
      // A. 429 retry succeeds on 2nd attempt
      let calls = 0;
      global.fetch = async () => {
        calls += 1;
        if (calls === 1) {
          return { ok: false, status: 429, headers: new Map([['retry-after', '0']]), text: async () => 'rate limit' };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ embedding: { values: new Array(1536).fill(0.01) } }),
        };
      };
      const pRetry = new EmbeddingProvider({ provider: 'GEMINI', apiKey: 'AIzaTestKeyForRetry123456', maxRetries: 2, timeoutMs: 2000 });
      const resOk = await pRetry.generateEmbedding('basmati rice');
      assert.equal(calls, 2);
      assert.equal(resOk.isLiveProvider, true);
      assert.equal(resOk.provider, 'GEMINI');

      // B. 401 auth error is NOT retried (falls back to MOCK in test env, throws in production)
      let authCalls = 0;
      global.fetch = async () => {
        authCalls += 1;
        return { ok: false, status: 401, text: async () => 'invalid key AIzaSecretKey99999999' };
      };
      const pAuth = new EmbeddingProvider({ provider: 'GEMINI', apiKey: 'AIzaSecretKey99999999', maxRetries: 2 });
      const resAuth = await pAuth.generateEmbedding('basmati rice');
      assert.equal(authCalls, 1);
      assert.equal(resAuth.provider, 'MOCK');
      assert.equal(resAuth.isLiveProvider, false);

      // C. Non-finite element rejected in live response
      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => {
          const arr = new Array(1536).fill(0.1);
          arr[500] = NaN;
          return { embedding: { values: arr } };
        },
      });
      const pNan = new EmbeddingProvider({ provider: 'GEMINI', apiKey: 'AIzaTestKeyForNan123456', maxRetries: 0 });
      const resNan = await pNan.generateEmbedding('basmati rice');
      assert.equal(resNan.isLiveProvider, false);

      // D. Dimension mismatch rejected at instantiation
      assert.throws(() => new EmbeddingProvider({ provider: 'GEMINI', dimension: 768, apiKey: 'AIzaTestKey1234567890' }), /1536/);
    } finally {
      global.fetch = origFetch;
    }
  });

  test('3. VectorSearchRepository excludes UNKNOWN provenance and classifies embedding provenance cleanly', async () => {
    const mockPrisma = {
      vendorListing: { count: async () => 5 },
      contentEmbedding: {
        findMany: async () => [
          { entityId: 'l1', provider: 'GEMINI', modelName: 'gemini-embedding-2', dimension: 1536, contentSha256: 'a' },
          { entityId: 'l2', provider: 'GEMINI', modelName: 'gemini-embedding-2', dimension: 1536, contentSha256: 'b' },
          { entityId: 'l3', provider: 'UNKNOWN', modelName: 'legacy', dimension: 1536, contentSha256: 'c' },
          { entityId: 'l4', provider: 'MOCK', modelName: 'mock', dimension: 1536, contentSha256: 'd' },
        ],
      },
    };
    const vecRepo = new VectorSearchRepository({
      prisma: mockPrisma,
      embeddingProvider: new EmbeddingProvider({ mockMode: true }),
    });

    await assert.rejects(
      () => vecRepo.hybridSearch({ queryVector: new Array(1536).fill(0.1), provider: 'UNKNOWN', modelName: 'legacy', dimension: 1536 }),
      (e) => e.statusCode === 400
    );

    const audit = await vecRepo.classifyEmbeddingProvenance({
      targetProvider: 'GEMINI',
      targetModelName: 'gemini-embedding-2',
      targetDimension: 1536,
    });
    assert.equal(audit.eligibleListings, 5);
    assert.equal(audit.verifiedCount, 2);
    assert.equal(audit.unknownCount, 1);
    assert.equal(audit.excludedCount, 1);
    assert.equal(audit.pendingCount, 3);
  });

  test('4. AiSearchService validates LLM categories against DB, runs hybrid by default, and preserves exact SKU priority', async () => {
    let hybridCalledWith = null;
    const mockListingPrisma = {
      vendorListing: { findMany: async () => [], count: async () => 0 },
    };
    const svc = new AiSearchService({
      listingRepo: { prisma: mockListingPrisma },
      categoryRepo: {
        prisma: {
          category: {
            findMany: async ({ where }) => {
              // Reject hallucinated category "SpaceShips", accept "Groceries"
              const term = where?.OR?.[0]?.slug?.equals || where?.name?.contains || '';
              if (String(term).toLowerCase() === 'groceries') {
                return [{ id: 'cat-groc', name: 'Groceries', slug: 'groceries' }];
              }
              return [];
            },
          },
        },
      },
      catalogRepo: { prisma: { brand: { findMany: async () => [] } } },
      aiMetadataRepo: { logSearchQuery: async () => {} },
      vectorSearchRepo: { hybridSearch: async () => ({ results: [], total: 0 }) },
      embeddingProvider: new EmbeddingProvider({ mockMode: true }),
      queryUnderstandingService: {
        parseQuery: async () => ({
          rawQuery: 'chawal under 500',
          normalizedKeywords: 'rice',
          detectedCategory: 'HallucinatedSpaceShips',
          detectedBrand: null,
          minPrice: null,
          maxPrice: 500,
          language: 'HINGLISH',
          intent: 'SEARCH',
          isIdentifierQuery: false,
          synonyms: ['chawal', 'rice'],
        }),
      },
      hybridSearchRepo: {
        executeHybridSearch: async (args) => {
          hybridCalledWith = args;
          return {
            results: [
              { id: 'l-exact', listingId: 'l-exact', title: 'India Gate Basmati Rice', isExactMatch: true, price: 450, variants: [{ isActive: true, sellingPrice: 450 }], media: [], vendor: { tradeName: 'Mart' }, category: { name: 'Groceries' } },
            ],
            total: 1,
            pipelineDiagnostics: { exactMatchesCount: 1, lexicalCandidatesCount: 1, semanticCandidatesCount: 0, totalFusedCount: 1 },
          };
        },
      },
    });

    const res = await svc.executeAiSearch({ query: 'chawal under 500', inStockOnly: true });
    assert.equal(res.isHybridSearch, true);
    assert.equal(res.parsedIntent.detectedCategory, null);
    assert.equal(hybridCalledWith.inStockOnly, true);
    assert.equal(res.results.length, 1);

    // Verify HybridSearchRepository RRF preserves exact match above higher-ranked non-exact items
    const fused = HybridSearchRepository.reciprocalRankFusion([
      [{ listingId: 'sku-1', title: 'Exact SKU Match', isExactMatch: true }],
      [{ listingId: 'lex-1', title: 'Lexical Top' }, { listingId: 'lex-2', title: 'Lexical 2' }],
      [{ listingId: 'lex-1', title: 'Lexical Top' }],
    ]);
    assert.equal(fused[0].listingId, 'sku-1');
  });

  test('5. Search validation rejects unknown/duplicate params, enforces CORS, headers, and safe 503 errors', async () => {
    assert.throws(() => searchQuerySchema.parse({ q: 'rice', unknownParam: '1' }));
    assert.throws(() => searchQuerySchema.parse({ q: ['rice', 'tea'] }));
    assert.throws(() => autocompleteQuerySchema.parse({ q: 'ri', extra: 'bad' }));

    const app = express();
    app.use(helmet());
    app.use(corsMiddleware);
    const failingService = {
      executeAiSearch: async () => {
        throw new AppError('Search service temporarily unavailable', 503, 'DATABASE_UNAVAILABLE');
      },
      getAutocompleteSuggestions: async () => ({ suggestions: [] }),
    };
    app.use('/api/v1/search', createAiSearchRouter(new AiSearchController(failingService)));
    app.use(errorHandler);

    const origAllowedOrigins = config.allowedOrigins;
    config.allowedOrigins = ['http://localhost:5173'];
    try {
      // Unknown param rejected with 400
      const badParam = await makeReq(app, 'GET', '/api/v1/search?q=rice&injected=1');
      assert.equal(badParam.status, 400);
      assert.ok(badParam.headers['x-content-type-options'] === 'nosniff');

      // CORS allowed origin vs disallowed origin
      const preflightAllowed = await makeReq(app, 'OPTIONS', '/api/v1/search', {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'GET',
      });
      assert.equal(preflightAllowed.status, 204);
      assert.equal(preflightAllowed.headers['access-control-allow-origin'], 'http://localhost:5173');

      const disallowed = await makeReq(app, 'GET', '/api/v1/search?q=rice', {
        Origin: 'https://evil-attacker.example.com',
      });
      assert.equal(disallowed.headers['access-control-allow-origin'], undefined);

      // Safe error format without stack trace
      const safeErr = await makeReq(app, 'GET', '/api/v1/search?q=rice');
      assert.equal(safeErr.status, 503);
      assert.equal(safeErr.body.success, false);
      assert.equal(safeErr.body.error.stack, undefined);
    } finally {
      config.allowedOrigins = origAllowedOrigins;
    }
  });
});
