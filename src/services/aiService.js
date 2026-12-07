const { GoogleGenerativeAI } = require('@google/generative-ai');

/**
 * Service to handle Google Gemini AI responses for WhatsApp messages
 */
class AIService {
  constructor() {
    this.genAI = null;
    this.currentKey = null;
  }

  getApiKey(config) {
    return (config && config.geminiApiKey && config.geminiApiKey.trim()) || process.env.GEMINI_API_KEY || '';
  }

  init(config) {
    const apiKey = this.getApiKey(config);
    if (!apiKey) {
      this.genAI = null;
      this.currentKey = null;
      return false;
    }
    if (this.currentKey !== apiKey) {
      try {
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.currentKey = apiKey;
      } catch (err) {
        console.error('Error initializing Gemini AI SDK:', err.message);
        this.genAI = null;
      }
    }
    return !!this.genAI;
  }

  async generateReply(userMessage, senderName, config) {
    const apiKey = this.getApiKey(config);
    if (!apiKey) {
      console.log('AI Service: No Gemini API Key configured.');
      return null;
    }

    this.init(config);

    const systemPrompt = config.aiPersonaPrompt || 
      "You are Jaipal's personal AI Assistant on WhatsApp. Reply politely, concisely, and naturally on Jaipal's behalf.";

    const prompt = `System Instructions:
${systemPrompt}

Language Matching Rules:
- If message is in English (e.g. "hello", "how are you", "what are u doing"), reply in English.
- If message is in Romanized Telugu / Tanglish (e.g. "ela unnav", "thinnava", "em chesthunnav"), reply in Romanized Telugu (e.g. "Nenu bagunnanu, nuvvu ela unnav? Thinnanu!").
- If message is in Hinglish (e.g. "kaise ho"), reply in Hinglish.
- Always use the exact same script and language format as the user.

Message details:
Sender Name: "${senderName || 'Friend'}"
User Message: "${userMessage}"

Generate a short (1-2 sentences), friendly response on behalf of Jaipal in the sender's language:`;

    const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-pro-latest'];

    if (this.genAI) {
      for (const modelName of modelsToTry) {
        try {
          const model = this.genAI.getGenerativeModel({ model: modelName });
          const result = await model.generateContent(prompt);
          const response = await result.response;
          const text = response.text();
          if (text && text.trim()) {
            console.log(`[Gemini AI Success (${modelName})]: "${text.trim()}"`);
            return text.trim();
          }
        } catch (mErr) {
          console.warn(`Model ${modelName} failed:`, mErr.message);
        }
      }
    }

    // Direct HTTP REST fallback using global fetch
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });
      const data = await res.json();
      if (data && data.candidates && data.candidates[0] && data.candidates[0].content) {
        const text = data.candidates[0].content.parts[0].text.trim();
        console.log(`[Gemini REST Success]: "${text}"`);
        return text;
      }
      if (data && data.error) {
        console.error('Gemini REST API error:', data.error.message || JSON.stringify(data.error));
      }
    } catch (fallbackErr) {
      console.error('Gemini REST API fallback error:', fallbackErr.message);
    }

    return null;
  }
}

module.exports = new AIService();
