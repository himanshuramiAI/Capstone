import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import type { Env } from '../config/env.ts';
import { BIND_HOST } from '../config/env.ts';
import type { DestinationStream } from 'pino';
import { createLogger } from '../config/logger.ts';
import { installErrorHandler } from './errors.ts';
import { makeAuthHook, registerDevAuth } from './auth.ts';
import type { ApiDeps } from './context.ts';
import { registerAuditRoutes } from './routes/audit.ts';
import { registerBatchRoutes } from './routes/batch.ts';
import { registerComplaintRoutes } from './routes/complaints.ts';
import { registerDemoRoutes } from './routes/demo.ts';
import { registerListRoutes } from './routes/list.ts';
import { registerReviewRoutes } from './routes/reviews.ts';

export interface ServerOptions {
  /** Tests capture structured log output here and force the `info` level. */
  logDestination?: DestinationStream;
}

/** `api` is optional so the auth surface can be exercised without a database. */
export const buildServer = async (env: Env, api?: ApiDeps, o: ServerOptions = {}): Promise<FastifyInstance> => {
  const app = Fastify({
    loggerInstance: o.logDestination
      ? createLogger('info', o.logDestination)
      : createLogger(env.NODE_ENV === 'test' ? 'silent' : 'info'),
    bodyLimit: 256 * 1024,
  });
  installErrorHandler(app);
  await app.register(helmet);
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  await app.register(swagger, {
    openapi: { info: { title: 'Clearview Complaints Swarm API', version: '0.1.0' } },
  });

  app.get('/healthz', async () => ({ status: 'ok' }));
  registerDevAuth(app, env);

  // Every other route sits behind the verifying pre-handler.
  await app.register(async (secured) => {
    secured.addHook('preHandler', makeAuthHook(env));
    secured.get('/v1/whoami', async (req) => ({ sub: req.principal!.sub, role: req.principal!.role }));
    if (api) {
      registerComplaintRoutes(secured, api);
      registerListRoutes(secured, api);
      registerAuditRoutes(secured, api);
      registerBatchRoutes(secured, api);
      registerDemoRoutes(secured, api);
      registerReviewRoutes(secured, api);
    }
  });

  return app;
};

export const listen = async (app: FastifyInstance, port: number): Promise<void> => {
  await app.listen({ host: BIND_HOST, port });
};
