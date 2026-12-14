import { readEnv } from '../_shared/env.ts';
import { handlePollPublic } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service', 'poll']);

Deno.serve((req) => handlePollPublic(req, { env, fetch }));
