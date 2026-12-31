export class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

export function notFound(req, res, next) {
  next(new HttpError(404, `No route for ${req.method} ${req.path}`))
}

// Postgres error code -> HTTP response
const PG_ERRORS = {
  23505: [409, 'That record already exists'],
  23503: [409, 'Related record is missing or still in use'],
  23502: [400, 'A required field is missing'],
  23514: [400, 'A value is not allowed'],
  '22P02': [400, 'A value has the wrong format'],
}

// Express recognises error handlers by their four arguments.
export function errorHandler(err, req, res, _next) {
  const [status, message] = PG_ERRORS[err.code] ?? [
    err.status ?? 500,
    err.status && err.status < 500 ? err.message : 'Something went wrong on the server',
  ]
  if (status >= 500) console.error(err)
  res.status(status).json({ error: message, details: err.details })
}
