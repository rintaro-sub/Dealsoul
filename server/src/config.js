import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resolve = (value, fallback) => path.resolve(serverDir, value || fallback);

export const config = {
  serverDir,
  basePath: process.env.DEALSOUL_BASE_PATH || '',
  host: process.env.DEALSOUL_HOST || '127.0.0.1',
  auth: {
    accessToken: process.env.DEALSOUL_ACCESS_TOKEN || '',
    allowHttpLocal: process.env.DEALSOUL_ALLOW_HTTP_LOCAL === '1',
    trustProxy: process.env.DEALSOUL_TRUST_PROXY === '1',
    allowUnsafeNoAuth: process.env.DEALSOUL_UNSAFE_NO_AUTH === '1'
  },
  port: Number.parseInt(process.env.DEALSOUL_PORT || '3000', 10),
  dbPath: resolve(process.env.DEALSOUL_DB, './data/dealsoul.sqlite'),
  clientDist: resolve(process.env.DEALSOUL_CLIENT_DIST, '../client/dist'),
  canonDir: path.resolve(serverDir, '../canon'),
  gm: {
    baseUrl: process.env.GM_BASE_URL || 'http://127.0.0.1:8080/v1',
    apiKey: process.env.GM_API_KEY || '',
    model: process.env.GM_MODEL || 'qwen3.8-27b'
  },
  world: {
    baseUrl: process.env.WORLD_BASE_URL || 'https://api.kimi.ai/coding/v1',
    apiKey: process.env.WORLD_API_KEY || process.env.MINA_API_KEY || '',
    model: process.env.WORLD_MODEL || 'kimi-for-coding',
    reasoningEffort: process.env.WORLD_REASONING_EFFORT || 'low'
  },
  mina: {
    baseUrl: process.env.MINA_BASE_URL || 'https://api.kimi.ai/coding/v1',
    apiKey: process.env.MINA_API_KEY || '',
    model: process.env.MINA_MODEL || 'kimi-for-coding',
    reasoningEffort: process.env.MINA_REASONING_EFFORT || 'low'
  },
  disableLlm: process.env.DEALSOUL_DISABLE_LLM === '1',
  requestTimeoutMs: 120_000,
  maxBodyBytes: 32 * 1024 * 1024
};
