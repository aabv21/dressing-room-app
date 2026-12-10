import { readEnv } from '../_shared/env.ts';
import { handleImportLink } from './handler.ts';

const env = readEnv((name) => Deno.env.get(name), ['service']);

Deno.serve((req) =>
  handleImportLink(req, { env, fetch, resolveDns: (host, type, options) => Deno.resolveDns(host, type, options) }),
);
