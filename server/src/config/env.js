import 'dotenv/config';
import { validateEnv } from './env.schema.js';

export { validateEnv };
export const env = validateEnv(process.env);