export function bridgeBase() {
  return (process.env.BRIDGE_URL || "http://localhost:8088").replace(/\/$/, "");
}

export function coreKeyOk(headerKey, authorization) {
  const expected = (process.env.CORE_API_KEY || "").trim();
  if (!expected) return true;
  const bearer = (authorization || "").toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  return safeEqual(headerKey || "", expected) || safeEqual(bearer, expected);
}

function safeEqual(a, b) {
  if (!a || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

export async function callBridge(path, body, rapidUser, rapidKey) {
  try {
    const headers = {
      "content-type": "application/json",
      "X-RapidAPI-User": rapidUser,
    };
    if (rapidKey) headers["X-RapidAPI-Key"] = rapidKey;
    const response = await fetch(`${bridgeBase()}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });
    const raw = await response.text();
    let parsed = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = { raw: raw.slice(0, 400) };
      }
    }
    return { ok: response.ok, status: response.status, body: scrub(parsed) };
  } catch (error) {
    return { ok: false, status: 0, body: null, error: error instanceof Error ? error.message : "sin respuesta" };
  }
}

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (/password/i.test(key)) continue;
      out[key] = scrub(item);
    }
    return out;
  }
  return value;
}

export function bridgeMessage(result) {
  if (result.error || result.status === 0) return "No hay conexión con el Bridge.";
  const body = result.body && typeof result.body === "object" ? result.body : {};
  const detail = body.detail ?? body.error ?? body.message;
  if (typeof detail === "string" && detail.trim()) return detail.slice(0, 240);
  return `El Bridge respondió ${result.status}.`;
}
