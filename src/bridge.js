const SUSCRIPCION =
  "Suscríbete al plan gratuito en RapidAPI y configura RAPIDAPI_KEY y RAPIDAPI_HOST (el host termina en .p.rapidapi.com). El Core no llama al origen del Bridge: eso se salta la suscripción.";

export function rapidGateway() {
  const key = (process.env.RAPIDAPI_KEY || "").trim();
  const host = (process.env.RAPIDAPI_HOST || "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  return { key, host, ok: Boolean(key) && host.endsWith(".p.rapidapi.com") };
}

export function bridgeBase() {
  const gate = rapidGateway();
  return gate.ok ? `https://${gate.host}` : "RapidAPI sin configurar";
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

export async function callBridge(path, body) {
  const gate = rapidGateway();
  if (!gate.ok) {
    return { ok: false, status: 400, body: null, error: SUSCRIPCION };
  }
  try {
    const response = await fetch(`https://${gate.host}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-RapidAPI-Key": gate.key,
        "X-RapidAPI-Host": gate.host,
      },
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
  if (result.error) return result.error;
  if (result.status === 0) return "No hay conexión con RapidAPI.";
  const body = result.body && typeof result.body === "object" ? result.body : {};
  const detail =
    firstText(body.detail) || firstText(body.error) || firstText(body.message) || firstText(body.messages);
  if (detail) return detail.slice(0, 240);
  return `El Bridge respondió ${result.status}.`;
}

function firstText(value) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
  }
  return "";
}
