import type { FastifyBaseLogger } from 'fastify';
import { pino, type DestinationStream } from 'pino';

/** `destination` is for tests that capture log output; production writes to stdout. */
export const createLogger = (level = 'info', destination?: DestinationStream): FastifyBaseLogger =>
  pino(
    {
      level,
      redact: {
        paths: [
          'authorization',
          'req.headers.authorization',
          'headers.authorization',
          'token',
          '*.token',
          'raw_text',
          '*.raw_text',
          'payload.raw_text',
        ],
        censor: '[REDACTED]',
      },
    },
    destination,
  ) as unknown as FastifyBaseLogger;
