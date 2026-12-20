import type { RequestHandler } from 'express';
import { newId } from '../lib/ids.js';

export const requestId: RequestHandler = (req, res, next) => {
  const header = req.header('x-request-id');
  const id = header && /^[A-Za-z0-9_-]{8,64}$/.test(header) ? header : newId();
  req.requestId = id;
  res.setHeader('x-request-id', id);
  next();
};
