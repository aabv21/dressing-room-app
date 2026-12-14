import { readEnv } from '../_shared/env.ts';
import { handlePollSweep } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service', 'pollSweep']);

Deno.serve((req) => handlePollSweep(req, { env, fetch }));
