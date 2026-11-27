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
  if (method === "GET" || method === "HEAD") return {};
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  try {
    if (contentType.includes("application/json")) {
      const text = await request.text();
      return text ? JSON.parse(text) : {};
    }
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await request.text();
      return Object.fromEntries(new URLSearchParams(text).entries());
    }
    if (contentType.includes("text/")) {
      return await request.text();
    }
  } catch {
    return {};
  }
  return {};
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
    const requestOrigin = request.headers.get("Origin") || "*";

    const headersObj = {};
    request.headers.forEach((value, key) => {
      headersObj[key.toLowerCase()] = value;
    });

    const queryObj = {};
    url.searchParams.forEach((value, key) => {
      queryObj[key] = value;
    });

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": requestOrigin,
          "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type,Authorization,X-LeadIQ-Key,X-API-Key,X-Requested-With",
          "Access-Control-Allow-Credentials": "true",
          "Vary": "Origin"
        }
      });
    }

    const body = await parseRequestBody(request);
    const entries = flattenEntries(app);

    let statusCode = 200;
    const resHeaders = new Headers({
      "Access-Control-Allow-Origin": requestOrigin,
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-LeadIQ-Key,X-API-Key,X-Requested-With",
      "Access-Control-Allow-Credentials": "true",
      "Vary": "Origin"
    });

    let resolved = false;
    let finalResponse = null;

    const finish = (response) => {
      if (!resolved) {
        resolved = true;
        finalResponse = response;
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
      protocol: url.protocol.replace(":", ""),
      get(name) {
        return headersObj[String(name).toLowerCase()];
      }
    };

    const res = {
      status(code) {
        statusCode = code;
        return res;
      },
      setHeader(name, value) {
        resHeaders.set(name, String(value));
        return res;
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

    try {
      for (const entry of entries) {
        if (resolved) break;

        if (entry.type === "middleware") {
          if (entry.prefix && !url.pathname.startsWith(entry.prefix)) continue;
          let nextCalled = false;
          const maybePromise = entry.handler(req, res, () => {
            nextCalled = true;
          });
          if (maybePromise && typeof maybePromise.then === "function") {
            await maybePromise;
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
            const maybePromise = handler(req, res, () => {
              nextCalled = true;
            });
            if (maybePromise && typeof maybePromise.then === "function") {
              await maybePromise;
            }
            if (!resolved && !nextCalled) {
              break;
            }
          }
        }
      }
    } catch (err) {
      console.error("[WorkerExpress] Unhandled route error:", err);
      return new Response(
        JSON.stringify({ success: false, error: err?.message || "Internal server error" }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": requestOrigin
          }
        }
      );
    }

    if (finalResponse) return finalResponse;

    return new Response(
      JSON.stringify({ success: false, error: `Route not found: ${method} ${url.pathname}` }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Access-Control-Allow-Origin": requestOrigin
        }
      }
    );
  };

  return app;
}

express.Router = createRouterInstance;
express.json = () => (_req, _res, next) => next();
express.urlencoded = () => (_req, _res, next) => next();

export default express;
