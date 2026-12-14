import { readEnv } from '../_shared/env.ts';
import { handlePollCreate } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service']);

Deno.serve((req) => handlePollCreate(req, { env, fetch }));
