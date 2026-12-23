// Talks to the server that keeps the alerts running day and night.
export class ApiProblem extends Error {
  constructor(code, field) {
    super(code);
    Object.assign(this, { code, field });
  }
}

/** `auth` is the Authorization header: a signed Telegram visit, or this browser's own key. */
export const cloudApi = (base, auth) => async (method, path, body) => {
  let res;
  try {
    res = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(auth && { authorization: auth }), ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiProblem("offline");
  }
  const answer = await res.json().catch(() => ({ error: "broken" }));
  if (!res.ok) throw new ApiProblem(answer.error ?? "broken", answer.field);
  return answer;
};
