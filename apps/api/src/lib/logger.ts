import { pino, type DestinationStream, type Logger } from 'pino';

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options = {
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.refreshToken',
        '*.deviceToken',
        '*.token',
        '*.tokenHash',
        '*.sessionSecret',
        '*.secret',
        '*.code',
        '*.codeHash',
        '*.email',
        '*.hostToken',
      ],
      censor: '[REDACTED]',
    },
    base: { service: 'presence-api' },
  };
  return destination ? pino(options, destination) : pino(options);
}
