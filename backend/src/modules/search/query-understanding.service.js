// =========================================================================
// ONE KEEP — Query Understanding & Natural Language Search Service
// Parses natural language, multi-lingual (English, Hindi, Hinglish),
// extracts price ceilings, entities, and maps transliterations.
// Supports deterministic fast path and optional Gemini Generative Parsing.
// =========================================================================

const { z } = require('zod');
const { logger } = require('../../infrastructure/logger/logger');
const EmbeddingProvider = require('../../infrastructure/ai/embedding-provider');

// Zod Schema for Structured Intent Output
const QueryUnderstandingSchema = z.object({
  rawQuery: z.string(),
  normalizedKeywords: z.string(),
  detectedCategory: z.string().nullable().optional(),
  detectedBrand: z.string().nullable().optional(),
  minPrice: z.number().nonnegative().nullable().optional(),
  maxPrice: z.number().nonnegative().nullable().optional(),
  language: z.enum(['EN', 'HI', 'HINGLISH', 'UNKNOWN']).default('EN'),
  intent: z.enum(['SEARCH', 'DISCOVERY', 'RECOMMENDATION']).default('SEARCH'),
  isIdentifierQuery: z.boolean().default(false),
  extractedAttributes: z.record(z.string(), z.any()).optional().default({}),
  synonyms: z.array(z.string()).optional().default([]),
});

// Authoritative Hindi & Hinglish Transliteration / Synonym Dictionary
const HINDI_HINGLISH_SYNONYMS = {
  // Groceries & Staples
  'chawal': ['rice', 'basmati', 'chawal'],
  'chaawal': ['rice', 'basmati'],
  'doodh': ['milk', 'dairy', 'doodh'],
  'dood': ['milk', 'dairy'],
  'chini': ['sugar', 'chini'],
  'cheeni': ['sugar'],
  'chai': ['tea', 'chai', 'tea leaves'],
  'chaay': ['tea'],
  'tel': ['oil', 'cooking oil', 'mustard oil', 'sunflower oil'],
  'tail': ['oil'],
  'aata': ['flour', 'wheat flour', 'atta'],
  'atta': ['flour', 'wheat flour', 'atta'],
  'dal': ['lentils', 'pulses', 'dal'],
  'daal': ['lentils', 'pulses', 'daal'],
  'masala': ['spices', 'seasoning', 'masala'],
  'masale': ['spices', 'seasoning'],
  'namak': ['salt', 'namak'],
  'ghee': ['clarified butter', 'ghee'],
  'aalu': ['potato', 'potatoes', 'aloo'],
  'aloo': ['potato', 'potatoes'],
  'pyaaz': ['onion', 'onions', 'pyaz'],
  'pyaz': ['onion', 'onions'],
  'tamatar': ['tomato', 'tomatoes'],
  'seb': ['apple', 'apples', 'fruits'],
  'kela': ['banana', 'bananas'],

  // Apparel & Footwear
  'joota': ['shoes', 'footwear', 'sneakers'],
  'joote': ['shoes', 'footwear'],
  'chappal': ['slippers', 'sandals', 'flip flops'],
  'kapde': ['clothing', 'apparel', 'clothes'],
  'kapda': ['clothing', 'fabric'],
  'kurta': ['kurta', 'ethnic wear'],
  'saree': ['saree', 'ethnic wear'],

  // Household & Lifestyle
  'rasoi': ['kitchen', 'kitchenware', 'cookware'],
  'bartan': ['utensils', 'cookware', 'dishes'],
  'khilona': ['toy', 'toys', 'games'],
  'khilone': ['toys', 'kids toys'],
  'bacchon': ['kids', 'children'],
  'bachon': ['kids', 'children'],
  'ghar': ['home', 'home decor', 'household'],

  // Modifiers & Quality Intent
  'sasta': ['affordable', 'budget', 'low price'],
  'saste': ['affordable', 'budget'],
  'badiya': ['premium', 'quality', 'best'],
  'achha': ['good', 'quality'],
  'achhi': ['good', 'quality'],
  'mehnga': ['premium', 'luxury'],

  // Additional Hinglish & Devanagari equivalents
  'sabzi': ['vegetables', 'veggies', 'sabzi'],
  'botal': ['bottle', 'water bottle'],
  'paani': ['water', 'mineral water'],
  'pani': ['water', 'mineral water'],
  'paneer': ['paneer', 'cottage cheese', 'dairy'],
  'dahi': ['curd', 'yogurt', 'dairy'],
  'namkeen': ['snacks', 'namkeen', 'bhujia'],
  'kurti': ['kurti', 'ethnic wear', 'women'],
  'चावल': ['rice', 'basmati', 'chawal'],
  'दूध': ['milk', 'dairy', 'doodh'],
  'चीनी': ['sugar', 'chini'],
  'चाय': ['tea', 'chai'],
  'तेल': ['oil', 'cooking oil', 'tel'],
  'आटा': ['flour', 'wheat flour', 'atta'],
  'दाल': ['lentils', 'pulses', 'dal'],
  'जूते': ['shoes', 'footwear', 'sneakers'],
  'खिलौने': ['toys', 'kids toys'],
  'रसोई': ['kitchen', 'kitchenware', 'cookware'],
  'सस्ता': ['affordable', 'budget', 'low price'],
  'बच्चों': ['kids', 'children'],
};

class QueryUnderstandingService {
  /**
   * @param {Object} [options]
   * @param {string} [options.geminiApiKey]
   * @param {string} [options.generativeModel]
   * @param {boolean} [options.enableGenerativeParsing]
   */
  constructor(options = {}) {
    this.geminiApiKey = options.geminiApiKey || process.env.GEMINI_API_KEY || null;
    this.generativeModel = options.generativeModel || process.env.GEMINI_GENERATIVE_MODEL || 'gemini-2.5-flash-lite';
    this.fallbackModel = options.fallbackModel || process.env.GEMINI_GENERATIVE_FALLBACK_MODEL || 'gemini-2.5-flash';
    this.enableGenerativeParsing = options.enableGenerativeParsing !== undefined
      ? options.enableGenerativeParsing
      : (process.env.AI_GENERATIVE_UNDERSTANDING_ENABLED === 'true');
    this.timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 4500;
  }

  /**
   * Detect language (Hindi, Hinglish, English)
   */
  detectLanguage(text) {
    if (!text) return 'UNKNOWN';
    // Devanagari Unicode block \u0900-\u097F
    if (/[\u0900-\u097F]/.test(text)) {
      return 'HI';
    }
    // Check Hinglish markers
    const lower = text.toLowerCase();
    const hinglishMarkers = ['chahiye', 'kuch', 'andar', 'wala', 'wali', 'vale', 'hoga', 'mein', 'hai', 'mujhe', 'rupaye', 'kam', 'jyada'];
    const hasHinglish = lower.split(/\s+/).some((w) => hinglishMarkers.includes(w) || HINDI_HINGLISH_SYNONYMS[w]);
    if (hasHinglish) {
      return 'HINGLISH';
    }
    return 'EN';
  }

  /**
   * Fast, deterministic natural language intent and constraint parser.
   * Handles English, Hindi, and Hinglish vocabulary, price limits, and exact SKUs/barcodes.
   * 
   * @param {string} rawQuery 
   * @returns {z.infer<typeof QueryUnderstandingSchema>}
   */
  parseDeterministic(rawQuery) {
    if (!rawQuery || typeof rawQuery !== 'string') {
      return QueryUnderstandingSchema.parse({
        rawQuery: '',
        normalizedKeywords: '',
        language: 'UNKNOWN',
      });
    }

    const trimmed = rawQuery.trim();
    const language = this.detectLanguage(trimmed);
    let workingText = trimmed;
    let maxPrice = null;
    let minPrice = null;

    // 1. Check for exact barcode / GTIN / SKU pattern
    const isBarcodeOrSku = /^[A-Z0-9\-_]{6,20}$/i.test(trimmed) && /\d/.test(trimmed);

    // 2. Extract price ceilings & floors (skip for exact SKU/barcode identifiers)
    if (!isBarcodeOrSku) {
      const rangePatterns = [
        /(?:between|from)\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)\s*(?:and|to|-)\s*(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)/i,
        /(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)\s+(?:se|to)\s+(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d+)?)(?:\s+(?:ke beech|ke andar|tak|rupaye|rs\.?|inr))?/i,
      ];
      for (const pattern of rangePatterns) {
        const match = workingText.match(pattern);
        if (match) {
          const a = parseFloat(match[1]);
          const b = parseFloat(match[2]);
          minPrice = Math.min(a, b);
          maxPrice = Math.max(a, b);
          workingText = workingText.replace(match[0], ' ');
          break;
        }
      }

      // Under / below / ke andar / se kam / के अंदर / से कम
      const maxPricePatterns = [
        /(?:under|below|less than|within|\<|upto|up to)\s*(?:rs\.?|inr|₹|rupya|rupaye|rupee|rupees)?\s*(\d+(?:\.\d+)?)/i,
        /(\d+(?:\.\d+)?)\s*(?:rs\.?|inr|₹|rupya|rupaye|rupee|rupees|रुपये)?\s*(?:ke andar|se kam|tak|के अंदर|से कम|तक|under|below)/i,
      ];

      if (maxPrice === null) {
        for (const pattern of maxPricePatterns) {
          const match = workingText.match(pattern);
          if (match) {
            maxPrice = parseFloat(match[1]);
            workingText = workingText.replace(match[0], ' ');
            break;
          }
        }
      }

      // Above / over / se jyada / se upar
      const minPricePatterns = [
        /(?:above|over|more than|greater than|\>)\s*(?:rs\.?|inr|₹|rupya|rupaye|rupee|rupees)?\s*(\d+(?:\.\d+)?)/i,
        /(\d+(?:\.\d+)?)\s*(?:rs\.?|inr|₹|rupya|rupaye|rupee|rupees|रुपये)?\s*(?:se jyada|se upar|से ज्यादा|से ऊपर|above|over)/i,
      ];

      if (minPrice === null) {
        for (const pattern of minPricePatterns) {
          const match = workingText.match(pattern);
          if (match) {
            minPrice = parseFloat(match[1]);
            workingText = workingText.replace(match[0], ' ');
            break;
          }
        }
      }
    }

    // 3. Remove conversational filler phrases (English & Hinglish)
    const stopWords = [
      'show me', 'find me', 'i want', 'i need', 'looking for', 'something for',
      'mujhe', 'chahiye', 'kuch', 'hoga', 'wali', 'wala', 'batao', 'dikhaye', 'dikhao',
      'please', 'best', 'good', 'affordable'
    ];
    let cleanedKeywords = workingText;
    for (const phrase of stopWords) {
      const regex = new RegExp(`\\b${phrase}\\b`, 'gi');
      cleanedKeywords = cleanedKeywords.replace(regex, ' ');
    }

    cleanedKeywords = cleanedKeywords.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

    // 4. Extract transliterated synonyms for Hindi / Hinglish tokens
    const tokens = cleanedKeywords.toLowerCase().split(/\s+/).filter(Boolean);
    const synonyms = [];
    for (const token of tokens) {
      if (HINDI_HINGLISH_SYNONYMS[token]) {
        synonyms.push(...HINDI_HINGLISH_SYNONYMS[token]);
      }
    }

    const intent = (trimmed.toLowerCase().includes('recommend') || trimmed.toLowerCase().includes('suggest') || trimmed.toLowerCase().includes('kuch badiya'))
      ? 'RECOMMENDATION'
      : (trimmed.length > 25 ? 'DISCOVERY' : 'SEARCH');

    return QueryUnderstandingSchema.parse({
      rawQuery: trimmed,
      normalizedKeywords: cleanedKeywords || trimmed,
      minPrice,
      maxPrice,
      language,
      intent,
      isIdentifierQuery: isBarcodeOrSku,
      synonyms: Array.from(new Set(synonyms)),
    });
  }

  /**
   * Generative AI Query Understanding using Google Gemini (e.g. gemini-2.5-flash-lite).
   * Validates structured response with Zod. Never crashes on timeout or failure.
   * 
   * @param {string} rawQuery 
   * @returns {Promise<z.infer<typeof QueryUnderstandingSchema>>}
   */
  async parseWithGemini(rawQuery, { forceGenerative = false } = {}) {
    const deterministicBaseline = this.parseDeterministic(rawQuery);

    if (!this.geminiApiKey || (!this.enableGenerativeParsing && !forceGenerative)) {
      return deterministicBaseline;
    }

    // Short queries with exact identifiers don't need expensive LLM calls
    const tokenCount = rawQuery.trim().split(/\s+/).filter(Boolean).length;
    if (deterministicBaseline.isIdentifierQuery || (!forceGenerative && tokenCount <= 2) || tokenCount < 1) {
      return deterministicBaseline;
    }

    try {
      const prompt = `You are a search query parser for ONE KEEP local marketplace in India.
Analyze the user's natural language search query (which may be in English, Hindi, or Hinglish) and return a JSON object with:
- "normalizedKeywords": clean core search keywords in English (transliterating/translating Hindi/Hinglish terms e.g. "chawal" -> "rice", "chini" -> "sugar", "doodh" -> "milk", "joote" -> "shoes")
- "detectedCategory": high-level product category name if inferred (e.g. "Groceries", "Beverages", "Footwear", "Kitchenware", "Apparel") or null
- "detectedBrand": brand name if mentioned, or null
- "minPrice": minimum price numeric ceiling, or null
- "maxPrice": maximum price numeric ceiling, or null
- "language": "EN" | "HI" | "HINGLISH" | "UNKNOWN"
- "intent": "SEARCH" | "DISCOVERY" | "RECOMMENDATION"
- "extractedAttributes": key-value map of attributes (e.g. {"weight": "1kg", "color": "blue"})
- "synonyms": list of alternative search tokens (English & Hindi)

Return strictly valid JSON matching this structure. Do not invent non-existent products.

User Query: "${rawQuery.replace(/"/g, '\\"')}"`;

      let rawText = null;

      // 1. Try primary generative model (gemini-2.5-flash-lite)
      try {
        rawText = await this._callGeminiGenerate(this.generativeModel, prompt);
      } catch (primaryErr) {
        logger.warn(`Primary Gemini model (${this.generativeModel}) query understanding failed: ${primaryErr.message}`);
        // 2. Try fallback generative model (gemini-2.5-flash)
        if (this.fallbackModel && this.fallbackModel !== this.generativeModel) {
          try {
            logger.info(`Attempting fallback Gemini model (${this.fallbackModel}) for query understanding`);
            rawText = await this._callGeminiGenerate(this.fallbackModel, prompt);
          } catch (fallbackErr) {
            logger.warn(`Fallback Gemini model (${this.fallbackModel}) also failed: ${fallbackErr.message}`);
          }
        }
      }

      if (!rawText) {
        return deterministicBaseline;
      }

      const parsed = JSON.parse(rawText);

      // Validate structured LLM output with Zod
      const validated = QueryUnderstandingSchema.parse({
        rawQuery,
        normalizedKeywords: parsed.normalizedKeywords || deterministicBaseline.normalizedKeywords,
        detectedCategory: parsed.detectedCategory || deterministicBaseline.detectedCategory || null,
        detectedBrand: parsed.detectedBrand || deterministicBaseline.detectedBrand || null,
        minPrice: typeof parsed.minPrice === 'number' ? parsed.minPrice : deterministicBaseline.minPrice,
        maxPrice: typeof parsed.maxPrice === 'number' ? parsed.maxPrice : deterministicBaseline.maxPrice,
        language: parsed.language || deterministicBaseline.language,
        intent: parsed.intent || deterministicBaseline.intent,
        isIdentifierQuery: deterministicBaseline.isIdentifierQuery,
        extractedAttributes: parsed.extractedAttributes || {},
        synonyms: Array.isArray(parsed.synonyms) ? parsed.synonyms : deterministicBaseline.synonyms,
      });

      return validated;
    } catch (err) {
      logger.warn(`Gemini query understanding failed (${err.message}); cleanly falling back to deterministic baseline`);
      return deterministicBaseline;
    }
  }

  /**
   * Internal helper executing generateContent call with structured JSON response
   */
  async _callGeminiGenerate(modelName, prompt) {
    const model = modelName.startsWith('models/') ? modelName : `models/${modelName}`;
    const url = `https://generativelanguage.googleapis.com/v1beta/${model}:generateContent`;

    let response;
    for (let attempt = 0; attempt <= 1; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`Gemini generative timeout after ${this.timeoutMs}ms`)), this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.geminiApiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 300,
              responseMimeType: 'application/json',
            },
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if ((response.status === 429 || response.status >= 500) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        break;
      } catch (err) {
        clearTimeout(timer);
        if (attempt === 1) throw err;
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    if (!response.ok) {
      const errorText = await response.text();
      const sanitized = EmbeddingProvider.redactSecret(errorText);
      throw new Error(`HTTP ${response.status}: ${sanitized.substring(0, 150)}`);
    }

    const json = await response.json();
    return json?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  }

  /**
   * Primary entrypoint: Parses query with deterministic fast-path, optionally invoking Gemini.
   */
  async parseQuery(rawQuery, { useGenerative = false } = {}) {
    if (useGenerative || this.enableGenerativeParsing) {
      return this.parseWithGemini(rawQuery, { forceGenerative: Boolean(useGenerative) });
    }
    return this.parseDeterministic(rawQuery);
  }
}

module.exports = {
  QueryUnderstandingService,
  QueryUnderstandingSchema,
  HINDI_HINGLISH_SYNONYMS,
};

