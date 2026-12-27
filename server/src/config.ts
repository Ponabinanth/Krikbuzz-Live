import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1).default('postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz'),
  USE_MEMORY_DB: z
    .string()
    .optional()
    .transform((v) => v !== undefined && ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  DEMO_SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === undefined || ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  BALL_INTERVAL_MS: z.coerce.number().int().min(50).max(2500).default(2500),
  WS_HEARTBEAT_MS: z.coerce.number().int().min(500).max(60000).default(25000),
  WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(1024).default(1024 * 1024),
  JWT_SECRET: z.string().min(8).default('krikbuzz-dev-secret-change-in-production'),
  TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(60 * 60 * 24 * 7),
  ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.live'),
  ADMIN_PASSWORD: z.string().min(6).default('ChangeMe-Admin-123!'),
  ADMIN_NAME: z.string().min(2).default('Match Admin'),
  AI_PROVIDER: z.enum(['auto', 'gemini', 'groq', 'openrouter', 'openai', 'none']).default('auto'),
  AI_MODEL: z.string().optional().default(''),
  AI_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GROQ_API_KEY: z.string().optional().default(''),
  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(overrides: Partial<Record<keyof AppConfig, unknown>> = {}): AppConfig {
  const merged: Record<string, unknown> = { ...process.env };
  for (const [key, val] of Object.entries(overrides)) {
    if (val !== undefined) {
      merged[key] = String(val);
    }
  }
  return envSchema.parse(merged);
}
