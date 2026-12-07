// =========================================================================
// ONE KEEP — Embedding Provider Adapter
// Generates vector embeddings for catalogue and listing content.
// Supports live OpenAI (text-embedding-3-small) and Google Gemini (gemini-embedding-2)
// with explicitly enforced 1536 output dimensionality.
// Strictly isolates embedding spaces to prevent cross-provider or cross-model contamination.
// =========================================================================

const crypto = require('crypto');
const { logger } = require('../logger/logger');

const DEFAULT_PROVIDER = 'GEMINI';
const DEFAULT_OPENAI_MODEL = 'text-embedding-3-small';
const DEFAULT_GEMINI_MODEL = 'gemini-embedding-2';
const DEFAULT_DIMENSION = 1536;
const DEFAULT_VERSION = 'v1';

const RETIRED_MODELS = new Set([
  'text-embedding-004',
  'text-embedding-001',
  'text-embedding-002',
  'text-embedding-003',
  'models/text-embedding-004',
  'embedding-001',
  'models/embedding-001',
]);

class EmbeddingProvider {
  /**
   * @param {Object} [options]
   * @param {'OPENAI' | 'GEMINI' | 'MOCK'} [options.provider]
   * @param {string} [options.modelName]
   * @param {number} [options.dimension]
   * @param {string} [options.version]
   * @param {string} [options.apiKey]
   * @param {boolean} [options.mockMode]
   * @param {boolean} [options.isLiveProvider]
   */
  constructor(options = {}) {
    const isProd = process.env.NODE_ENV === 'production';

    // 1. Resolve Active Provider
    let requestedProvider = (
      options.provider ||
      (options.apiKey ? (options.apiKey.startsWith('sk-') ? 'OPENAI' : 'GEMINI') : null) ||
      process.env.EMBEDDING_PROVIDER ||
      (process.env.GEMINI_API_KEY ? 'GEMINI' : (process.env.OPENAI_API_KEY ? 'OPENAI' : DEFAULT_PROVIDER))
    ).toUpperCase();

    if (options.mockMode === true) {
      requestedProvider = 'MOCK';
    }

    // 2. Resolve Model Name & Check for Retired Models
    let requestedModel = options.modelName;
    if (!requestedModel) {
      if (requestedProvider === 'GEMINI') {
        requestedModel = process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_GEMINI_MODEL;
      } else if (requestedProvider === 'MOCK') {
        requestedModel = 'mock-deterministic-text-embedding-3-small';
      } else {
        requestedModel = process.env.OPENAI_EMBEDDING_MODEL || DEFAULT_OPENAI_MODEL;
      }
    }

    // Strip prefix for validation if present
    const bareModel = requestedModel.replace(/^models\//, '');
    if (RETIRED_MODELS.has(bareModel) || RETIRED_MODELS.has(requestedModel)) {
      throw new Error(
        `Retired model rejected: '${requestedModel}' was shut down on January 14, 2026. ` +
        `For Google Gemini, migrate to 'gemini-embedding-2' with output_dimensionality: 1536.`
      );
    }

    // 3. Resolve API Key
    let resolvedApiKey = options.apiKey || null;
    if (!resolvedApiKey) {
      if (requestedProvider === 'GEMINI') {
        resolvedApiKey = process.env.GEMINI_API_KEY || null;
      } else if (requestedProvider === 'OPENAI') {
        resolvedApiKey = process.env.OPENAI_API_KEY || null;
      }
    }

    const hasApiKey = Boolean(resolvedApiKey);

    // 4. Production Security Invariant: Zero Synthetic Vectors in Production
    if (isProd && (!hasApiKey || options.mockMode === true || requestedProvider === 'MOCK')) {
      throw new Error(
        'Production environment requires a configured live embedding provider (OPENAI_API_KEY or GEMINI_API_KEY). ' +
        'Deterministic mock embeddings are strictly prohibited in production. ' +
        'Synthetic vector writes are forbidden.'
      );
    }

    this.provider = requestedProvider;
    this.modelName = requestedModel;
    this.dimension = options.dimension || parseInt(process.env.EMBEDDING_DIMENSION, 10) || DEFAULT_DIMENSION;
    this.version = options.version || DEFAULT_VERSION;
    this.apiKey = resolvedApiKey;
    this.timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 8000;
    this.maxRetries = Number.isInteger(options.maxRetries) ? options.maxRetries : 2;
    this.isLiveProvider = options.isLiveProvider !== undefined
      ? Boolean(options.isLiveProvider)
      : Boolean(hasApiKey && options.mockMode !== true && requestedProvider !== 'MOCK');

    if (this.dimension !== 1536) {
      throw new Error(`Invalid embedding dimension: ${this.dimension}. ONE KEEP pgvector schema strictly requires 1536.`);
    }
  }

  /**
   * Token-aware estimation for multilingual (English, Hindi/Devanagari, and Hinglish) text.
   * Model input token ceiling is 8,192 tokens.
   * 
   * Devanagari Unicode (\u0900-\u097F) characters typically compress to ~1 token per 1.2 characters
   * under Byte-Pair Encoding / SentencePiece tokenizers, whereas English averages ~4 characters per token.
   * 
   * @param {string} text 
   * @returns {number} Estimated token count
   */
  static estimateTokenCount(text) {
    if (!text || typeof text !== 'string') return 0;
    let devanagariCount = 0;
    let asciiWordChars = 0;
    let otherChars = 0;

    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      // Devanagari Unicode Block: 0x0900 - 0x097F
      if (code >= 0x0900 && code <= 0x097F) {
        devanagariCount++;
      } else if (
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) ||
        (code >= 48 && code <= 57)
      ) {
        asciiWordChars++;
      } else {
        otherChars++;
      }
    }

    const devanagariTokens = Math.ceil(devanagariCount / 1.2);
    const asciiTokens = Math.ceil(asciiWordChars / 4.0);
    const otherTokens = Math.ceil(otherChars / 3.0);

    return Math.max(1, devanagariTokens + asciiTokens + otherTokens);
  }

  /**
   * Formats text according to Google's official Gemini Embedding 2 retrieval syntax.
   * For asymmetric retrieval:
   * - Queries: "task: search result | query: {query_text}"
   * - Documents: "title: {title} | text: {document_text}"
   * 
   * @param {string} text 
   * @param {Object} [options]
   * @param {string} [options.taskType] - 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT'
   * @param {string} [options.title] - Document title (if available)
   * @param {boolean} [options.isQuery]
   * @returns {string} Formatted text
   */
  static formatRetrievalText(text, options = {}) {
    if (!text || typeof text !== 'string') return '';
    const clean = text.trim();
    if (clean.startsWith('task:') || clean.startsWith('title:')) {
      return clean;
    }

    const isQuery = options.taskType === 'RETRIEVAL_QUERY' || options.isQuery === true;
    if (isQuery) {
      return `task: search result | query: ${clean}`;
    }

    const docTitle = options.title ? String(options.title).trim() : 'none';
    return `title: ${docTitle} | text: ${clean}`;
  }

  /**
   * Normalizes catalogue and search text and cleanly bounds length according to embedding model input limits.
   * gemini-embedding-2 supports an 8,192-token ceiling (~24,000 characters for English).
   * Uses token-aware estimation with a 15% safety buffer (default maxTokens = 7,000).
   * Also supports legacy maxChars limits for backwards-compatible test calls.
   * Truncates at natural word boundaries preserving essential product metadata without silent corruption.
   * 
   * @param {string} text 
   * @param {number|Object} [optionsOrLimit=7000] - Safe token limit (defaults to 7,000) or options object
   * @returns {string} Token-bounded normalized text
   */
  static normalizeAndChunkText(text, optionsOrLimit = 7000) {
    if (!text || typeof text !== 'string') return '';
    const normalized = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!normalized) return '';

    let maxTokens = 7000;
    let maxChars = null;

    if (typeof optionsOrLimit === 'number') {
      if (optionsOrLimit > 8192) {
        maxChars = optionsOrLimit;
      } else {
        maxTokens = optionsOrLimit;
      }
    } else if (optionsOrLimit && typeof optionsOrLimit === 'object') {
      if (optionsOrLimit.maxTokens) maxTokens = optionsOrLimit.maxTokens;
      if (optionsOrLimit.maxChars) maxChars = optionsOrLimit.maxChars;
    }

    let result = normalized;

    // 1. Character limit truncation if specified
    if (maxChars && result.length > maxChars) {
      result = result.slice(0, maxChars);
      const lastSpace = result.lastIndexOf(' ');
      result = lastSpace > 0 ? result.slice(0, lastSpace) : result;
    }

    // 2. Token ceiling bounding (enforces <= maxTokens using token-aware estimation)
    if (this.estimateTokenCount(result) > maxTokens) {
      const words = result.split(' ');
      let low = 0;
      let high = words.length;
      let bestIndex = 0;

      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const candidate = words.slice(0, mid).join(' ');
        if (this.estimateTokenCount(candidate) <= maxTokens) {
          bestIndex = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      result = words.slice(0, bestIndex).join(' ');
    }

    return result;
  }

  /**
   * Computes deterministic SHA-256 hash of content text to detect updates/staleness.
   * 
   * @param {string} text 
   * @returns {string} 64-char hex SHA-256
   */
  computeContentSha256(text) {
    if (!text) return '';
    return crypto.createHash('sha256').update(String(text).trim()).digest('hex');
  }

  /**
   * Generates a 1536-dimensional vector embedding for given text.
   * If live provider API is configured, calls live endpoint.
   * Otherwise, generates a deterministic, normalized 1536-dim unit vector (strictly non-production).
   * 
   * @param {string} text - Content to embed
   * @param {Object} [options]
   * @param {string} [options.taskType] - Optional task type ('RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY')
   * @returns {Promise<{ embedding: number[], provider: string, modelName: string, modelVersion: string, dimension: number, isLiveProvider: boolean, contentSha256: string }>}
   */
  async generateEmbedding(text, options = {}) {
    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      throw new Error('Text to embed cannot be empty');
    }

    const cleanText = EmbeddingProvider.normalizeAndChunkText(text);
    const contentSha256 = this.computeContentSha256(cleanText);

    if (this.isLiveProvider) {
      try {
        const liveVec = await this._callLiveProvider(cleanText, options);
        if (!Array.isArray(liveVec) || liveVec.length !== this.dimension) {
          throw new Error(`Live provider returned vector of length ${liveVec ? liveVec.length : 'null'}, expected ${this.dimension}`);
        }
        for (let i = 0; i < liveVec.length; i++) {
          if (typeof liveVec[i] !== 'number' || !Number.isFinite(liveVec[i])) {
            throw new Error(`Live provider returned non-finite vector element at index ${i}`);
          }
        }
        return {
          embedding: liveVec,
          provider: this.provider,
          modelName: this.modelName,
          modelVersion: this.version,
          dimension: this.dimension,
          isLiveProvider: true,
          contentSha256,
          taskType: options.taskType || (options.isQuery ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT'),
        };
      } catch (err) {
        if (process.env.NODE_ENV === 'production') {
          logger.error(`Live embedding provider (${this.provider}/${this.modelName}) failed in production: ${err.message}`);
          throw new Error(`Embedding provider unavailable: ${err.message}`);
        }
        logger.warn(`Live embedding provider failed (${err.message}); falling back to local deterministic embedding`);
      }
    }

    if (process.env.NODE_ENV === 'production') {
      throw new Error('Deterministic mock embeddings are strictly prohibited in production.');
    }

    // Deterministic normalized unit vector generator (for local/testing/offline environments)
    const embedding = this._generateDeterministicVector(cleanText, this.dimension);

    return {
      embedding,
      provider: 'MOCK',
      modelName: this.modelName,
      modelVersion: this.version,
      dimension: this.dimension,
      isLiveProvider: false,
      contentSha256,
      taskType: options.taskType || (options.isQuery ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT'),
    };
  }

  /**
   * Generates a deterministic normalized unit vector from input text tokens.
   * Ensures cosine similarity between related phrases is mathematically valid and consistent.
   */
  _generateDeterministicVector(text, dimension) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Deterministic mock embeddings are strictly prohibited in production.');
    }

    const vector = new Array(dimension).fill(0);
    const tokens = text.toLowerCase().split(/\s+/).filter(Boolean);

    // Hash tokens into vector indices with pseudo-random weights
    for (let t = 0; t < tokens.length; t++) {
      const token = tokens[t];
      const hash = crypto.createHash('sha256').update(token).digest();
      for (let i = 0; i < 16; i++) {
        const idx = (hash.readUInt16BE(i * 2) + t * 31) % dimension;
        const val = ((hash[i] / 127.5) - 1.0) * (1.0 / Math.sqrt(tokens.length));
        vector[idx] += val;
      }
    }

    // Add base hash projection to avoid all-zero vectors on uncommon tokens
    const fullHash = crypto.createHash('sha512').update(text).digest();
    for (let i = 0; i < 32; i++) {
      const idx = (fullHash.readUInt16BE(i * 2)) % dimension;
      vector[idx] += (fullHash[i] / 255.0) - 0.5;
    }

    // Normalize to unit length (|v| = 1.0 for cosine similarity)
    let norm = 0;
    for (let i = 0; i < dimension; i++) {
      norm += vector[i] * vector[i];
    }
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let i = 0; i < dimension; i++) {
        vector[i] = Number((vector[i] / norm).toFixed(6));
      }
    } else {
      vector[0] = 1.0;
    }

    return vector;
  }

  /**
   * Executes fetch with timeout and bounded retry on 429 / 5xx / transient network errors.
   * Never retries 400/401/403 authentication or validation failures.
   */
  async _fetchWithRetry(url, fetchOptions) {
    let lastError = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`Embedding provider timeout after ${this.timeoutMs}ms`)), this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        const response = await fetch(url, { ...fetchOptions, signal: controller.signal });
        clearTimeout(timer);
        if ((response.status === 429 || response.status >= 500) && attempt < this.maxRetries) {
          const retryAfter = Number(response.headers?.get?.('retry-after')) || 0;
          const backoffMs = Math.min(2000, Math.max(retryAfter * 1000, 200 * Math.pow(2, attempt)));
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        return response;
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        if (attempt < this.maxRetries) {
          const backoffMs = 200 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw lastError;
      }
    }
    throw lastError || new Error('Embedding provider request failed');
  }

  /**
   * Calls the configured live HTTP API embedding provider.
   */
  async _callLiveProvider(text, options = {}) {
    // 1. Google Gemini API: gemini-embedding-2 with output_dimensionality: 1536
    if (this.provider === 'GEMINI') {
      if (!this.apiKey) {
        throw new Error('GEMINI_API_KEY is not configured');
      }
      const modelIdentifier = this.modelName.startsWith('models/') ? this.modelName : `models/${this.modelName}`;
      const url = `https://generativelanguage.googleapis.com/v1beta/${modelIdentifier}:embedContent`;

      // Apply Google's recommended query/document text formatting for gemini-embedding-2
      const formattedText = EmbeddingProvider.formatRetrievalText(text, options);

      // Do NOT send task_type or taskType in request body for gemini-embedding-2 compatibility
      const requestBody = {
        model: modelIdentifier,
        content: {
          parts: [{ text: formattedText }],
        },
        embed_content_config: {
          output_dimensionality: this.dimension,
        },
        output_dimensionality: this.dimension,
      };

      const response = await this._fetchWithRetry(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorText = await response.text();
        const sanitizedText = EmbeddingProvider.redactSecret(errorText);
        throw new Error(`Gemini embedding API returned HTTP ${response.status}: ${sanitizedText.substring(0, 200)}`);
      }

      const data = await response.json();
      if (!data.embedding || !Array.isArray(data.embedding.values)) {
        throw new Error('Invalid Gemini API response: missing embedding.values array');
      }

      return data.embedding.values;
    }

    // 2. OpenAI API: text-embedding-3-small with dimensions: 1536
    if (this.provider === 'OPENAI') {
      if (!this.apiKey) {
        throw new Error('OPENAI_API_KEY is not configured');
      }
      const response = await this._fetchWithRetry('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.modelName,
          input: text,
          dimensions: this.dimension,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        const sanitizedText = EmbeddingProvider.redactSecret(errorText);
        throw new Error(`OpenAI embedding API returned HTTP ${response.status}: ${sanitizedText.substring(0, 200)}`);
      }

      const data = await response.json();
      if (!data.data || !data.data[0] || !Array.isArray(data.data[0].embedding)) {
        throw new Error('Invalid OpenAI API response: missing data[0].embedding array');
      }

      return data.data[0].embedding;
    }

    throw new Error(`Unsupported live embedding provider: ${this.provider}`);
  }

  /**
   * Enforces that query and document embedding spaces cannot be mixed.
   * Throws an error if provider, model, or dimensionality differ.
   */
  static validateEmbeddingSpaceCompatibility(spaceA, spaceB) {
    if (!spaceA || !spaceB) {
      throw new Error('Both embedding spaces must be defined for compatibility check');
    }

    const providerA = (spaceA.provider || '').toUpperCase();
    const providerB = (spaceB.provider || '').toUpperCase();

    if (providerA !== providerB) {
      throw new Error(`Embedding space provider mismatch: cannot mix '${providerA}' with '${providerB}'`);
    }

    const modelA = (spaceA.modelName || spaceA.model_name || '').replace(/^models\//, '');
    const modelB = (spaceB.modelName || spaceB.model_name || '').replace(/^models\//, '');

    if (modelA !== modelB) {
      throw new Error(`Embedding space model mismatch: cannot mix '${modelA}' with '${modelB}'`);
    }

    const dimA = spaceA.dimension || spaceA.dimensions;
    const dimB = spaceB.dimension || spaceB.dimensions;

    if (dimA && dimB && dimA !== dimB) {
      throw new Error(`Embedding space dimension mismatch: cannot mix ${dimA} with ${dimB}`);
    }

    return true;
  }

  /**
   * Redacts sensitive API keys and tokens from strings/logs.
   * 
   * @param {string} str 
   * @returns {string} Redacted string
   */
  static redactSecret(str) {
    if (!str || typeof str !== 'string') return str;
    return str
      .replace(/sk-[a-zA-Z0-9_\-]{8,}/g, 'sk-***REDACTED***')
      .replace(/AIza[a-zA-Z0-9_\-]{10,}/g, 'AIza***REDACTED***');
  }

  /**
   * Format Javascript array of floats into PostgreSQL pgvector literal string: '[0.1,0.2,...]'
   */
  static vectorToSql(vector) {
    if (!Array.isArray(vector)) {
      throw new Error('Vector must be an array of numbers');
    }
    return `[${vector.join(',')}]`;
  }

  /**
   * Calculate cosine similarity between two JavaScript vector arrays: dot(a, b) / (|a|*|b|)
   */
  static cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return 0;
    }
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom > 0 ? dot / denom : 0;
  }
}

module.exports = EmbeddingProvider;
module.exports.EmbeddingProvider = EmbeddingProvider;
