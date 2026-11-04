export interface ModelPricing {
  provider: 'openai' | 'gemini' | 'mistral';
  inputPricePerMillion: number;
  outputPricePerMillion: number;
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  // Gemini Models
  'gemini-2.0-flash': {
    provider: 'gemini',
    inputPricePerMillion: 0.1,
    outputPricePerMillion: 0.4,
  },
  'gemini-1.5-flash': {
    provider: 'gemini',
    inputPricePerMillion: 0.075,
    outputPricePerMillion: 0.3,
  },
  'gemini-1.5-pro': {
    provider: 'gemini',
    inputPricePerMillion: 1.25,
    outputPricePerMillion: 5.0,
  },

  // OpenAI Models
  'gpt-4o-mini': {
    provider: 'openai',
    inputPricePerMillion: 0.15,
    outputPricePerMillion: 0.6,
  },
  'gpt-4o': {
    provider: 'openai',
    inputPricePerMillion: 2.5,
    outputPricePerMillion: 10.0,
  },

  // Mistral Models
  'mistral-small-latest': {
    provider: 'mistral',
    inputPricePerMillion: 0.2,
    outputPricePerMillion: 0.6,
  },
  'mistral-large-latest': {
    provider: 'mistral',
    inputPricePerMillion: 2.0,
    outputPricePerMillion: 6.0,
  },
};

/**
 * Calculates estimated cost in USD for a given model and token counts.
 * Returns 0 if model pricing is not configured.
 */
export const calculateCostUsd = (
  model: string,
  promptTokens: number,
  completionTokens: number
): number => {
  const pricing = MODEL_PRICING[model];
  if (!pricing) {
    return 0;
  }
  const inputCost = (promptTokens / 1_000_000) * pricing.inputPricePerMillion;
  const outputCost = (completionTokens / 1_000_000) * pricing.outputPricePerMillion;
  return Number((inputCost + outputCost).toFixed(6));
};

export const calculateCost = calculateCostUsd;
