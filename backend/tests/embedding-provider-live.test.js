// =========================================================================
// ONE KEEP — Live AI Embedding Provider & Space Isolation Verification Suite
// Clearly distinguishes real provider testing from mocked unit testing.
// Marks tests as NOT RUN when external credentials or API keys are unavailable.
// Validates gemini-embedding-2 (1536-dim), space isolation, and retired model rejection.
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('dotenv').config();

const { EmbeddingProvider } = require('../src/infrastructure/ai/embedding-provider');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';

const hasRealGemini = Boolean(
  GEMINI_API_KEY &&
  !GEMINI_API_KEY.includes('dummy') &&
  !GEMINI_API_KEY.includes('fake') &&
  GEMINI_API_KEY.length > 20
);

const hasRealOpenAI = Boolean(
  OPENAI_API_KEY &&
  !OPENAI_API_KEY.includes('dummy') &&
  !OPENAI_API_KEY.includes('fake') &&
  OPENAI_API_KEY.startsWith('sk-') &&
  OPENAI_API_KEY.length > 20
);

describe('ONE KEEP — Live Embedding Provider & Space Consistency Suite', () => {

  // 1. Google Gemini Live Embedding Verification
  test('1. Google Gemini Live: gemini-embedding-2 generates 1536-dim vectors', async (t) => {
    if (!hasRealGemini) {
      t.skip('SKIPPED: CREDENTIALS_UNAVAILABLE — Real GEMINI_API_KEY not configured in environment.');
      return;
    }

    const provider = new EmbeddingProvider({
      provider: 'GEMINI',
      modelName: 'gemini-embedding-2',
      apiKey: GEMINI_API_KEY,
      dimension: 1536,
    });

    assert.equal(provider.isLiveProvider, true, 'Provider must be marked as live');
    assert.equal(provider.provider, 'GEMINI');
    assert.equal(provider.modelName, 'gemini-embedding-2');
    assert.equal(provider.dimension, 1536);

    const result = await provider.generateEmbedding('Fresh Organic Alphonso Mangoes Ratnagiri 1kg premium export quality');

    assert.ok(result, 'Result must be returned');
    assert.equal(result.provider, 'GEMINI');
    assert.equal(result.modelName, 'gemini-embedding-2');
    assert.equal(result.dimension, 1536);
    assert.equal(result.isLiveProvider, true);
    assert.ok(Array.isArray(result.embedding), 'Embedding must be an array');
    assert.equal(result.embedding.length, 1536, 'Vector length must be exactly 1536');

    // Validate that values are finite numbers
    for (let i = 0; i < result.embedding.length; i++) {
      assert.equal(typeof result.embedding[i], 'number');
      assert.ok(Number.isFinite(result.embedding[i]));
    }
  });

  // 2. OpenAI Live Embedding Verification
  test('2. OpenAI Live: text-embedding-3-small generates 1536-dim vectors', async (t) => {
    if (!hasRealOpenAI) {
      t.skip('SKIPPED: CREDENTIALS_UNAVAILABLE — Real OPENAI_API_KEY not configured in environment.');
      return;
    }

    const provider = new EmbeddingProvider({
      provider: 'OPENAI',
      modelName: 'text-embedding-3-small',
      apiKey: OPENAI_API_KEY,
      dimension: 1536,
    });

    assert.equal(provider.isLiveProvider, true, 'Provider must be marked as live');
    assert.equal(provider.provider, 'OPENAI');
    assert.equal(provider.modelName, 'text-embedding-3-small');
    assert.equal(provider.dimension, 1536);

    const result = await provider.generateEmbedding('Fresh Organic Alphonso Mangoes Ratnagiri 1kg premium export quality');

    if (!result.isLiveProvider && result.provider === 'MOCK') {
      t.skip('SKIPPED: CREDENTIALS_UNAVAILABLE — Optional OPENAI_API_KEY rejected or unreachable; fallback never counted as live pass.');
      return;
    }

    assert.ok(result, 'Result must be returned');
    assert.equal(result.provider, 'OPENAI');
    assert.equal(result.modelName, 'text-embedding-3-small');
    assert.equal(result.dimension, 1536);
    assert.equal(result.isLiveProvider, true);
    assert.ok(Array.isArray(result.embedding), 'Embedding must be an array');
    assert.equal(result.embedding.length, 1536, 'Vector length must be exactly 1536');

    for (let i = 0; i < 10; i++) {
      assert.equal(typeof result.embedding[i], 'number');
      assert.ok(Number.isFinite(result.embedding[i]));
    }
  });

  // 3. Retired Gemini Models Rejection Invariant
  test('3. Retired Gemini models are strictly rejected at instantiation', () => {
    const retiredList = [
      'text-embedding-004',
      'models/text-embedding-004',
      'embedding-001',
      'models/embedding-001',
    ];

    for (const retiredModel of retiredList) {
      assert.throws(() => {
        new EmbeddingProvider({
          provider: 'GEMINI',
          modelName: retiredModel,
          apiKey: 'test-key-000',
        });
      }, /shut down on January 14, 2026/i, `Must reject retired model: ${retiredModel}`);
    }
  });

  // 4. Embedding Space Isolation & Incompatibility Invariant
  test('4. Embedding space isolation strictly prevents cross-provider and cross-model contamination', () => {
    const spaceOpenAI = {
      provider: 'OPENAI',
      modelName: 'text-embedding-3-small',
      dimension: 1536,
    };

    const spaceGemini = {
      provider: 'GEMINI',
      modelName: 'gemini-embedding-2',
      dimension: 1536,
    };

    // Provider mismatch
    assert.throws(() => {
      EmbeddingProvider.validateEmbeddingSpaceCompatibility(spaceOpenAI, spaceGemini);
    }, /Embedding space provider mismatch: cannot mix 'OPENAI' with 'GEMINI'/i);

    // Model mismatch within same provider
    const spaceOpenAILarge = {
      provider: 'OPENAI',
      modelName: 'text-embedding-3-large',
      dimension: 1536,
    };
    assert.throws(() => {
      EmbeddingProvider.validateEmbeddingSpaceCompatibility(spaceOpenAI, spaceOpenAILarge);
    }, /Embedding space model mismatch: cannot mix 'text-embedding-3-small' with 'text-embedding-3-large'/i);

    // Dimension mismatch
    const spaceDimMismatch = {
      provider: 'OPENAI',
      modelName: 'text-embedding-3-small',
      dimension: 768,
    };
    assert.throws(() => {
      EmbeddingProvider.validateEmbeddingSpaceCompatibility(spaceOpenAI, spaceDimMismatch);
    }, /Embedding space dimension mismatch: cannot mix 1536 with 768/i);

    // Matching spaces pass
    assert.equal(EmbeddingProvider.validateEmbeddingSpaceCompatibility(spaceOpenAI, { ...spaceOpenAI }), true);
    assert.equal(EmbeddingProvider.validateEmbeddingSpaceCompatibility(spaceGemini, { ...spaceGemini }), true);
  });

  // 5. Zero Synthetic Vector Writes in Production Invariant
  test('5. Zero synthetic or mock vectors permitted in NODE_ENV=production', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.OPENAI_API_KEY;
      delete process.env.GEMINI_API_KEY;

      assert.throws(() => {
        new EmbeddingProvider({ mockMode: true });
      }, /Deterministic mock embeddings are strictly prohibited in production/i);

      assert.throws(() => {
        new EmbeddingProvider();
      }, /Production environment requires a configured live embedding provider/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevOpenAi) process.env.OPENAI_API_KEY = prevOpenAi;
      if (prevGemini) process.env.GEMINI_API_KEY = prevGemini;
    }
  });

  // 6. Zero Secret Leakage Invariant
  test('6. API credentials and bearer tokens are strictly redacted in diagnostics and errors', () => {
    const rawApiKeyOpenAI = 'sk-proj-abc1234567890abcdefghijklmnopqrstuvwxyz';
    const rawApiKeyGemini = 'AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz';

    const redactedOpenAI = EmbeddingProvider.redactSecret(`Request failed for ${rawApiKeyOpenAI}`);
    const redactedGemini = EmbeddingProvider.redactSecret(`Request failed for ${rawApiKeyGemini}`);

    assert.ok(!redactedOpenAI.includes(rawApiKeyOpenAI));
    assert.ok(redactedOpenAI.includes('sk-***REDACTED***'));

    assert.ok(!redactedGemini.includes(rawApiKeyGemini));
    assert.ok(redactedGemini.includes('AIza***REDACTED***'));
  });

  // 7. Long Catalogue Content Normalization & Token Bounding
  test('7. Normalizes and cleanly bounds long catalogue text according to model input limits', () => {
    const shortText = 'Organic Green Tea 250g';
    const normalizedShort = EmbeddingProvider.normalizeAndChunkText(shortText);
    assert.equal(normalizedShort, 'Organic Green Tea 250g');

    // Generate extremely long catalogue description (> 30,000 chars)
    const longWords = new Array(6000).fill('DarjeelingTeaLeavesOrganicPremiumGradeQuality');
    const longText = longWords.join(' ');
    assert.ok(longText.length > 30000);

    const chunked = EmbeddingProvider.normalizeAndChunkText(longText, 24000);
    assert.ok(chunked.length <= 24000, 'Chunked text must not exceed 24000 characters');
    assert.ok(chunked.startsWith('DarjeelingTeaLeavesOrganicPremiumGradeQuality'));
    assert.ok(!chunked.endsWith(' '));
  });

  // 8. Re-embedding Job Idempotency & Tracking Invariant
  test('8. Re-embedding tracks indexed, pending, failed, and excluded counts idempotently', async () => {
    const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
    
    // Mock prisma client for unit-level verification
    const mockListings = [
      { id: 'l-1', title: 'Product 1', description: 'Desc 1' },
      { id: 'l-2', title: 'Product 2', description: 'Desc 2' },
      { id: 'l-3', title: '', description: '' }, // empty -> excluded
    ];
    const mockEmbeddings = new Map();

    const mockPrisma = {
      vendorListing: {
        findMany: async () => mockListings,
      },
      contentEmbedding: {
        findFirst: async ({ where }) => mockEmbeddings.get(`${where.entityId}:${where.provider}:${where.modelName}`) || null,
        count: async () => mockEmbeddings.size,
        deleteMany: async () => ({ count: mockEmbeddings.size }),
      },
      $executeRaw: async () => 1,
    };

    const repo = new VectorSearchRepository({ prisma: mockPrisma });

    // First run
    const result1 = await repo.reembedEntities({
      entityType: 'VENDOR_LISTING',
      toProvider: 'OPENAI',
      toModelName: 'text-embedding-3-small',
      batchSize: 10,
    });

    assert.equal(result1.totalCandidates, 3);
    assert.equal(result1.processedCount, 2);
    assert.equal(result1.excludedCount, 1);
    assert.equal(result1.failedCount, 0);

    // Mock that embeddings were saved for l-1 and l-2
    const p1Sha = repo.embeddingProvider.computeContentSha256('Product 1 Desc 1');
    const p2Sha = repo.embeddingProvider.computeContentSha256('Product 2 Desc 2');
    mockEmbeddings.set('l-1:OPENAI:text-embedding-3-small', { contentSha256: p1Sha });
    mockEmbeddings.set('l-2:OPENAI:text-embedding-3-small', { contentSha256: p2Sha });

    // Second run (idempotent retry): must detect already indexed items and not re-embed
    const result2 = await repo.reembedEntities({
      entityType: 'VENDOR_LISTING',
      toProvider: 'OPENAI',
      toModelName: 'text-embedding-3-small',
      batchSize: 10,
    });

    assert.equal(result2.totalCandidates, 3);
    assert.equal(result2.alreadyIndexedCount, 2);
    assert.equal(result2.processedCount, 0); // 0 newly processed because already up-to-date
    assert.equal(result2.indexedCount, 2);
    assert.equal(result2.excludedCount, 1);
  });

  // 9. Safe Purge Target Space Verification Invariant
  test('9. Purging deprecated embedding space blocks deletion if target space has zero embeddings', async () => {
    const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
    const mockPrisma = {
      contentEmbedding: {
        count: async () => 0, // Target space has 0 embeddings
        deleteMany: async () => ({ count: 50 }),
      },
      vendorListing: {
        count: async () => 100,
      },
    };

    const repo = new VectorSearchRepository({ prisma: mockPrisma });

    await assert.rejects(async () => {
      await repo.purgeOldEmbeddingSpace({
        deprecatedProvider: 'LEGACY_MOCK',
        deprecatedModelName: 'mock-old',
        requireTargetSpaceVerification: true,
        activeTargetProvider: 'OPENAI',
        activeTargetModel: 'text-embedding-3-small',
      });
    }, /Cannot purge old embedding space: target space.*has 0 embeddings/i);
  });

  // 10. Hindi & Hinglish Token-Aware Bounding & 8,192 Token Ceiling
  test('10. Enforces 8,192-token input limit using token-aware estimation and safety margin for Hindi/Hinglish', () => {
    // Multilingual Devanagari test string
    const hindiRepeated = 'ताज़ा शुद्ध चक्की आटा और बासमती चावल '.repeat(600); // ~21,600 chars
    const estimatedTokens = EmbeddingProvider.estimateTokenCount(hindiRepeated);
    assert.ok(estimatedTokens > 10000, `Expected > 10,000 estimated tokens, got ${estimatedTokens}`);

    // Bounded text must enforce safe 7,000 token limit (< 8,192 token model ceiling)
    const bounded = EmbeddingProvider.normalizeAndChunkText(hindiRepeated, 7000);
    const boundedTokens = EmbeddingProvider.estimateTokenCount(bounded);

    assert.ok(boundedTokens <= 7000, `Bounded tokens (${boundedTokens}) must be <= 7,000`);
    assert.ok(bounded.length < hindiRepeated.length);
    assert.ok(!bounded.endsWith(' '));
  });

  // 11. Google Recommended Query/Document Formatting for Gemini Embedding 2
  test('11. Formats asymmetric query/document strings according to Google gemini-embedding-2 specification', () => {
    const query = 'organic green tea under 300';
    const formattedQuery = EmbeddingProvider.formatRetrievalText(query, { taskType: 'RETRIEVAL_QUERY' });
    assert.equal(formattedQuery, 'task: search result | query: organic green tea under 300');

    const document = 'Tata Tea Gold Premium Black Tea 500g rich aroma';
    const formattedDoc = EmbeddingProvider.formatRetrievalText(document, { taskType: 'RETRIEVAL_DOCUMENT', title: 'Tata Tea Gold' });
    assert.equal(formattedDoc, 'title: Tata Tea Gold | text: Tata Tea Gold Premium Black Tea 500g rich aroma');

    const docNoTitle = EmbeddingProvider.formatRetrievalText(document, { taskType: 'RETRIEVAL_DOCUMENT' });
    assert.equal(docNoTitle, 'title: none | text: Tata Tea Gold Premium Black Tea 500g rich aroma');

    // Idempotent: already prefixed text is preserved
    assert.equal(EmbeddingProvider.formatRetrievalText(formattedQuery), formattedQuery);
    assert.equal(EmbeddingProvider.formatRetrievalText(formattedDoc), formattedDoc);
  });

  // 12. Complete Coverage Verification on Safe Purge
  test('12. Safe purge blocks deletion when target space has incomplete eligible-record coverage or failed records', async () => {
    const VectorSearchRepository = require('../src/repositories/VectorSearchRepository');
    const mockPrisma = {
      contentEmbedding: {
        count: async () => 80, // Target has 80, but eligible is 100
        deleteMany: async () => ({ count: 50 }),
      },
      vendorListing: {
        count: async () => 100, // 100 eligible published listings
      },
    };

    const repo = new VectorSearchRepository({ prisma: mockPrisma });

    // Incomplete coverage (80/100, 20 pending) must reject purge
    await assert.rejects(async () => {
      await repo.purgeOldEmbeddingSpace({
        deprecatedProvider: 'LEGACY_MOCK',
        deprecatedModelName: 'mock-old',
        requireTargetSpaceVerification: true,
        activeTargetProvider: 'OPENAI',
        activeTargetModel: 'text-embedding-3-small',
        migrationAudit: {
          eligibleCount: 100,
          pendingCount: 20,
          failedCount: 0,
        },
      });
    }, /Cannot purge old embedding space: migration incomplete.*covers 80\/100 eligible records/i);

    // Failed records (failedCount > 0) must reject purge
    await assert.rejects(async () => {
      await repo.purgeOldEmbeddingSpace({
        deprecatedProvider: 'LEGACY_MOCK',
        deprecatedModelName: 'mock-old',
        requireTargetSpaceVerification: true,
        activeTargetProvider: 'OPENAI',
        activeTargetModel: 'text-embedding-3-small',
        migrationAudit: {
          eligibleCount: 100,
          pendingCount: 0,
          failedCount: 5,
        },
      });
    }, /5 failed/i);
  });
});

