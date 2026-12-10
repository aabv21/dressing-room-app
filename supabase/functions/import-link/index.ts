import { readEnv } from '../_shared/env.ts';
import { denoResolver } from '../_shared/linkGuard.ts';
import { handleImportLink } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service']);
const resolveDns = denoResolver(
  (host, type, options) => Deno.resolveDns(host, type, options),
  (error) => error instanceof Deno.errors.NotFound,
);

Deno.serve((req) => handleImportLink(req, { env, fetch, resolveDns }));
