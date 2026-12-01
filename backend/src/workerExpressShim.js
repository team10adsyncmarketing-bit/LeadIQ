import { isAllowedOrigin, WORKER_SECURITY_HEADERS } from "./utils/securityHeaders.js";

function compilePath(pattern) {
  if (!pattern || pattern === "/") {
    return { regex: /^\/?$/, keys: [] };
  }
  const normalized = pattern.startsWith("/") ? pattern : `/${pattern}`;
  const keys = [];
  const parts = normalized.split("/").filter(Boolean).map((segment) => {
    if (segment.startsWith(":")) {
      keys.push(segment.slice(1));
      return "([^/]+)";
    }
    return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const regex = new RegExp(`^/${parts.join("/")}/?$`);
  return { regex, keys };
}

function matchRoutePath(pattern, pathname) {
  const { regex, keys } = compilePath(pattern);
  const match = regex.exec(pathname);
  if (!match) return null;
  const params = {};
  keys.forEach((key, index) => {
    params[key] = decodeURIComponent(match[index + 1]);
  });
  return params;
}

function createRouterInstance() {
  const stack = [];

  const router = {
    _isRouter: true,
    _stack: stack,

    use(pathOrFn, ...fns) {
      if (typeof pathOrFn === "string") {
        for (const fn of fns) {
          stack.push({ type: "use", prefix: pathOrFn.replace(/\/$/, ""), handler: fn });
        }
      } else {
        for (const fn of [pathOrFn, ...fns]) {
          if (fn) stack.push({ type: "use", prefix: "", handler: fn });
        }
      }
      return router;
    }
  };

  for (const method of ["get", "post", "put", "patch", "delete", "all"]) {
    router[method] = (path, ...handlers) => {
      stack.push({
        type: "route",
        method: method.toUpperCase(),
        path,
        handlers: handlers.flat()
      });
      return router;
    };
  }

  return router;
}

async function parseRequestBody(request) {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return { body: {}, rawBody: "" };
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const rawBody = await request.text().catch(() => "");
  try {
    if (contentType.includes("application/json")) {
      return { body: rawBody ? JSON.parse(rawBody) : {}, rawBody };
    }
    if (contentType.includes("application/x-www-form-urlencoded")) {
      return { body: Object.fromEntries(new URLSearchParams(rawBody).entries()), rawBody };
    }
    if (contentType.includes("text/")) {
      return { body: rawBody, rawBody };
    }
  } catch {
    return { body: {}, rawBody };
  }
  return { body: {}, rawBody };
}

function flattenEntries(router, prefix = "") {
  const entries = [];
  for (const item of router._stack) {
    if (item.type === "use") {
      const nextPrefix = `${prefix}${item.prefix}`.replace(/\/+/g, "/") || "";
      if (item.handler && item.handler._isRouter) {
        entries.push(...flattenEntries(item.handler, nextPrefix));
      } else if (typeof item.handler === "function") {
        entries.push({ type: "middleware", prefix: nextPrefix, handler: item.handler });
      }
    } else if (item.type === "route") {
      const fullPath = `${prefix}${item.path === "/" ? "" : item.path}`.replace(/\/+/g, "/") || "/";
      entries.push({
        type: "route",
        method: item.method,
        path: fullPath,
        handlers: item.handlers
      });
    }
  }
  return entries;
}

function express() {
  const app = createRouterInstance();

  app.listen = () => app;

  app.handleRequest = async (request) => {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const requestOrigin = request.headers.get("Origin");
    const allowedOrigin = requestOrigin && isAllowedOrigin(requestOrigin) ? requestOrigin : "";

    const headersObj = {};
    request.headers.forEach((value, key) => {
      headersObj[key.toLowerCase()] = value;
    });

    const queryObj = {};
    url.searchParams.forEach((value, key) => {
      queryObj[key] = value;
    });

    const corsHeaders = {
      ...WORKER_SECURITY_HEADERS,
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-LeadIQ-Key,X-API-Key,X-Requested-With,X-Webhook-Signature",
      "Vary": "Origin"
    };
    if (allowedOrigin) {
      corsHeaders["Access-Control-Allow-Origin"] = allowedOrigin;
      corsHeaders["Access-Control-Allow-Credentials"] = "true";
    }

    if (method === "OPTIONS") {
      if (requestOrigin && !allowedOrigin) {
        return new Response(JSON.stringify({ success: false, error: "Origin not allowed" }), {
          status: 403,
          headers: { ...WORKER_SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8" }
        });
      }
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    const { body, rawBody } = await parseRequestBody(request);
    const entries = flattenEntries(app);

    let statusCode = 200;
    const resHeaders = new Headers(corsHeaders);
    resHeaders.set("Access-Control-Expose-Headers", "X-Request-Id");
    const listeners = { finish: [] };

    let resolved = false;
    let finalResponse = null;

    const finish = (response) => {
      if (!resolved) {
        resolved = true;
        finalResponse = response;
        for (const fn of listeners.finish) {
          try {
            fn();
          } catch {
            // ignore logging listener errors
          }
        }
      }
    };

    const req = {
      method,
      url: url.pathname + url.search,
      originalUrl: url.pathname + url.search,
      path: url.pathname,
      headers: headersObj,
      query: queryObj,
      params: {},
      body,
      rawBody,
      protocol: url.protocol.replace(":", ""),
      ip: headersObj["cf-connecting-ip"] || headersObj["x-forwarded-for"] || "worker",
      get(name) {
        return headersObj[String(name).toLowerCase()];
      }
    };

    const res = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(code) {
        statusCode = code;
      },
      on(event, fn) {
        if (event === "finish" && typeof fn === "function") {
          listeners.finish.push(fn);
        }
        return res;
      },
      status(code) {
        statusCode = code;
        return res;
      },
      setHeader(name, value) {
        resHeaders.set(name, String(value));
        return res;
      },
      getHeader(name) {
        return resHeaders.get(name);
      },
      set(name, value) {
        resHeaders.set(name, String(value));
        return res;
      },
      type(mime) {
        const mapped = mime.includes("/") ? mime : (
          mime === "text/xml" ? "text/xml" :
          mime === "application/javascript" ? "application/javascript" :
          mime
        );
        resHeaders.set("Content-Type", mapped);
        return res;
      },
      json(data) {
        if (!resHeaders.has("Content-Type")) {
          resHeaders.set("Content-Type", "application/json; charset=utf-8");
        }
        finish(new Response(JSON.stringify(data), { status: statusCode, headers: resHeaders }));
        return res;
      },
      send(data) {
        if (data !== null && typeof data === "object" && !(data instanceof Uint8Array)) {
          return res.json(data);
        }
        if (!resHeaders.has("Content-Type")) {
          resHeaders.set("Content-Type", "text/plain; charset=utf-8");
        }
        finish(new Response(data === undefined ? "" : String(data), { status: statusCode, headers: resHeaders }));
        return res;
      },
      redirect(statusOrUrl, maybeUrl) {
        let code = 302;
        let target = statusOrUrl;
        if (typeof statusOrUrl === "number") {
          code = statusOrUrl;
          target = maybeUrl;
        }
        resHeaders.set("Location", target);
        finish(new Response(null, { status: code, headers: resHeaders }));
        return res;
      },
      end(data = "") {
        finish(new Response(data, { status: statusCode, headers: resHeaders }));
        return res;
      }
    };

    const errorHandlers = entries.filter(
      (entry) => entry.type === "middleware" && typeof entry.handler === "function" && entry.handler.length === 4
    );

    const dispatchError = async (err) => {
      for (const errEntry of errorHandlers) {
        if (resolved) break;
        let nextCalled = false;
        try {
          const maybePromise = errEntry.handler(err, req, res, () => {
            nextCalled = true;
          });
          if (maybePromise && typeof maybePromise.then === "function") {
            await maybePromise;
          }
          if (!resolved && !nextCalled) break;
        } catch (nestedErr) {
          err = nestedErr;
        }
      }
      if (!resolved) {
        statusCode = err?.status || err?.statusCode || 500;
        if (!resHeaders.has("Content-Type")) {
          resHeaders.set("Content-Type", "application/json; charset=utf-8");
        }
        finish(new Response(
          JSON.stringify({
            success: false,
            error: statusCode >= 500 ? "Internal server error" : (err?.message || "Request failed"),
            requestId: req.requestId || null
          }),
          { status: statusCode, headers: resHeaders }
        ));
      }
    };

    try {
      for (const entry of entries) {
        if (resolved) break;

        if (entry.type === "middleware") {
          if (entry.handler.length === 4) continue;
          if (entry.prefix && !url.pathname.startsWith(entry.prefix)) continue;
          let nextCalled = false;
          let nextErr = null;
          const maybePromise = entry.handler(req, res, (err) => {
            if (err) nextErr = err;
            nextCalled = true;
          });
          if (maybePromise && typeof maybePromise.then === "function") {
            await maybePromise;
          }
          if (nextErr) {
            await dispatchError(nextErr);
            break;
          }
          if (!resolved && !nextCalled) {
            break;
          }
          continue;
        }

        if (entry.type === "route") {
          if (entry.method !== "ALL" && entry.method !== method) continue;
          const params = matchRoutePath(entry.path, url.pathname);
          if (!params) continue;
          req.params = params;

          for (const handler of entry.handlers) {
            if (resolved) break;
            let nextCalled = false;
            let nextErr = null;
            const maybePromise = handler(req, res, (err) => {
              if (err) nextErr = err;
              nextCalled = true;
            });
            if (maybePromise && typeof maybePromise.then === "function") {
              await maybePromise;
            }
            if (nextErr) {
              await dispatchError(nextErr);
              break;
            }
            if (!resolved && !nextCalled) {
              break;
            }
          }
        }
      }
    } catch (err) {
      console.error("[WorkerExpress] Unhandled route error:", err?.message || err);
      await dispatchError(err);
    }

    if (finalResponse) return finalResponse;

    statusCode = 404;
    if (!resHeaders.has("Content-Type")) {
      resHeaders.set("Content-Type", "application/json; charset=utf-8");
    }
    return new Response(
      JSON.stringify({ success: false, error: `Route not found: ${method} ${url.pathname}`, requestId: req.requestId || null }),
      {
        status: 404,
        headers: resHeaders
      }
    );
  };

  return app;
}

express.Router = createRouterInstance;
express.json = () => (_req, _res, next) => next();
express.urlencoded = () => (_req, _res, next) => next();

export default express;
