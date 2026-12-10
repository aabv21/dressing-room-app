import { readEnv } from '../_shared/env.ts';
import { handleResaleDraft } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['supabase', 'claude']);

Deno.serve((req) => handleResaleDraft(req, { env, fetch }));
