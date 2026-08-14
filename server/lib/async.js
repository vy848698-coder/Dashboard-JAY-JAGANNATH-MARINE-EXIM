/** Express 4 catches throws from sync handlers but not rejected promises.
    Wrap every async handler so its errors reach the central error handler. */
export const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
