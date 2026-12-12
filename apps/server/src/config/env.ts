import cron from 'node-cron';
import { z } from 'zod';

export const databaseEnvSchema = z.object({
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
});

const schema = databaseEnvSchema.extend({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLOUDFLARE_ACCOUNT_ID: z.string().trim().regex(/^[0-9a-f]{32}$/i),
  CLOUDFLARE_API_TOKEN: z.string().trim().min(1),
  API_SECRET: z.string().min(32),
  CORS_ORIGINS: z.string().default('http://localhost:3000').transform((value, context) => {
    const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean);
    for (const origin of origins) {
      if (!/^https?:\/\/[^/]+$/i.test(origin) || !URL.canParse(origin) || new URL(origin).origin !== origin) {
        context.addIssue({ code: 'custom', message: 'Use comma-separated HTTP(S) origins without paths or trailing slashes' });
        return z.NEVER;
      }
    }
    return origins;
  }),
  PIPELINE_CRON: z.string().refine((value) => cron.validate(value), 'Invalid cron expression').default('0 7 * * *'),
  PIPELINE_TIMEZONE: z.string().refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA time zone').default('Asia/Dhaka'),
  PIPELINE_TOP_LIMIT: z.coerce.number().int().min(1).max(50).default(4).transform((value) => Math.min(value, 4)),
  PIPELINE_MAX_SECONDS: z.coerce.number().int().min(60).max(1800).default(1200),
  PIPELINE_COOLDOWN_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  AI_REQUEST_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(7000),
  PIPELINE_LEASE_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
});

export type AppEnv = z.output<typeof schema>;

export function loadEnv(): AppEnv {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => issue.path.join('.') + ' (' + issue.message + ')');
    throw new Error('Invalid environment: ' + issues.join(', '));
  }
  return result.data;
}
