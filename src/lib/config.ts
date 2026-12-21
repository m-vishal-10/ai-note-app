// Central, server-side configuration. Values come from env with safe defaults.
const int = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export const config = {
  chatModel: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
  embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
  embeddingDimensions: 1536,

  // Chunking
  chunkSize: 1000,
  chunkOverlap: 150,
  maxChunksPerDocument: 400,

  // Retrieval
  topK: 6,
  minSimilarity: 0.3,

  // Uploads
  maxUploadBytes: 10 * 1024 * 1024,
  maxExtractedChars: 600_000,

  // Input limits
  maxMessageChars: 4000,
  maxNoteChars: 50_000,
  historyMessages: 10,

  // Usage limits (per user)
  chatPerMinute: int(process.env.RATE_LIMIT_CHAT_PER_MIN, 15),
  aiPerMinute: int(process.env.RATE_LIMIT_AI_PER_MIN, 20),
  uploadsPerHour: int(process.env.RATE_LIMIT_UPLOADS_PER_HOUR, 20),
  searchPerMinute: int(process.env.RATE_LIMIT_SEARCH_PER_MIN, 30),
  dailyTokenLimit: int(process.env.DAILY_TOKEN_LIMIT, 300_000),
  maxOutputTokens: 1200,
} as const;

export const ALLOWED_UPLOAD_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
} as const;
