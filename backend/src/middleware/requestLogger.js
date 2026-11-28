function createRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function requestLoggerMiddleware(req, res, next) {
  const start = Date.now();
  const requestId = req.headers["x-request-id"] || createRequestId();
  req.requestId = String(requestId);
  if (typeof res.setHeader === "function") {
    res.setHeader("X-Request-Id", req.requestId);
  }

  const logCompletion = () => {
    const entry = {
      ts: new Date().toISOString(),
      level: (res.statusCode || 200) >= 500 ? "error" : "info",
      requestId: req.requestId,
      method: req.method,
      path: req.path || req.url,
      status: res.statusCode || 200,
      durationMs: Date.now() - start,
      orgId: req.auth?.organizationId || null,
      userId: req.auth?.userId || null
    };
    console.log(JSON.stringify(entry));
  };

  if (typeof res.on === "function") {
    res.on("finish", logCompletion);
  } else {
    const origEnd = res.end?.bind(res);
    if (origEnd) {
      res.end = (...args) => {
        const ret = origEnd(...args);
        logCompletion();
        return ret;
      };
    }
  }

  next();
}
