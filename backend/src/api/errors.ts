import type { FastifyError, FastifyInstance } from 'fastify';

/** Only a generic code ever reaches the client; detail is logged server-side (security policy §10). */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export const installErrorHandler = (app: FastifyInstance): void => {
  app.setNotFoundHandler((_req, reply) => {
    void reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.setErrorHandler((err: FastifyError | ApiError, req, reply) => {
    if (err instanceof ApiError) {
      void reply.code(err.statusCode).send({ error: err.code, ...err.extra });
      return;
    }
    const status = (err as FastifyError).statusCode;
    if (status === 429) {
      void reply.code(429).send({ error: 'RATE_LIMITED' });
      return;
    }
    if ((err as FastifyError).validation || (status !== undefined && status >= 400 && status < 500)) {
      req.log.warn({ err_code: (err as FastifyError).code }, 'request rejected');
      void reply.code(400).send({ error: 'INVALID_REQUEST' });
      return;
    }
    req.log.error({ err }, 'unhandled error');
    void reply.code(500).send({ error: 'INTERNAL_ERROR' });
  });
};
