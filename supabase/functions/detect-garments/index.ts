import { readEnv } from '../_shared/env.ts';
import { handleDetectGarments } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service', 'claude']);

Deno.serve((req) => handleDetectGarments(req, { env, fetch }));
