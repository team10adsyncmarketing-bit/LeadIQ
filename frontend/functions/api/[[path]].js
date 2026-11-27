const BACKEND_ORIGIN = "https://leadflow-crm-api.team10-adsyncmarketing.workers.dev";

export async function onRequest(context) {
  const { request } = context;
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, BACKEND_ORIGIN);

  const init = {
    method: request.method,
    headers: request.headers,
    redirect: "manual"
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  return fetch(targetUrl.toString(), init);
}
