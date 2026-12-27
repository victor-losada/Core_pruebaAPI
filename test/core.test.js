import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "core-"));
process.env.DATABASE_PATH = path.join(dir, "core.sqlite");
delete process.env.RAPIDAPI_KEY;
delete process.env.RAPIDAPI_HOST;
process.env.CORE_API_KEY = "";

const { createApp } = await import("../src/index.js");
const { bridgeMessage } = await import("../src/bridge.js");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, base: `http://127.0.0.1:${address.port}` });
    });
  });
}

const { server, base } = await listen(createApp());

test.after(() => server.close());

async function post(urlPath, body, headers = {}) {
  const response = await fetch(base + urlPath, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("guarda snapshot, trade y posición en camelCase y snake_case", async () => {
  const snapshot = await post("/webhook", {
    event: "account.snapshot",
    accountId: "acc-real",
    login: 220014,
    timestamp: "2026-12-08T18:00:00.000Z",
    data: {
      balance: 2500,
      equity: 2520,
      margin: 40,
      freeMargin: 2480,
      marginLevel: 6300,
      profit: 20,
      currency: "USD",
      leverage: 500,
      name: "Real",
      server: "ICMarketsSC-Live",
    },
  });
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.body.ok, true);

  await post("/internal/bridge/events", {
    event: "connection.status",
    account_id: "acc-real",
    mt5_login: 220014,
    timestamp: "2026-12-08T18:00:01.000Z",
    data: { status: "connected", slot_id: "Slot-03", message: null },
  });
  await post("/webhook", {
    event: "position.opened",
    account_id: "acc-real",
    mt5_login: 220014,
    timestamp: "2026-12-08T18:00:02.000Z",
    data: { positionId: "p1", symbol: "EURUSD", type: "buy", volume: 0.1, openPrice: 1.1, currentPrice: 1.11, profit: 8, openTime: "2026-12-08T18:00:02.000Z" },
  });
  await post("/webhook", {
    event: "trade.closed",
    account_id: "acc-real",
    mt5_login: 220014,
    timestamp: "2026-12-08T18:05:00.000Z",
    data: {
      positionId: "p1",
      dealId: "d1",
      symbol: "EURUSD",
      type: "buy",
      volume: 0.1,
      openPrice: 1.1,
      closePrice: 1.12,
      openTime: "2026-12-08T18:00:02.000Z",
      closeTime: "2026-12-08T18:05:00.000Z",
      profit: 18,
    },
  });

  const detail = await fetch(`${base}/accounts/acc-real`).then((response) => response.json());
  assert.equal(detail.snapshot.equity, 2520);
  assert.equal(detail.snapshot.freeMargin, 2480);
  assert.equal(detail.connection.status, "connected");
  assert.equal(detail.trades.length, 1);
  assert.equal(detail.trades[0].profit, 18);
  assert.equal(detail.positions.length, 0);

  const again = await post("/webhook", {
    event: "trade.closed",
    account_id: "acc-real",
    mt5_login: 220014,
    timestamp: "2026-12-08T18:05:00.000Z",
    data: { positionId: "p1", dealId: "d1", symbol: "EURUSD", type: "buy", volume: 0.1, openPrice: 1.1, closePrice: 1.12, profit: 18 },
  });
  assert.equal(again.body.ok, true);
  const after = await fetch(`${base}/accounts/acc-real`).then((response) => response.json());
  assert.equal(after.trades.length, 1);
});

test("desconecta demo, challenge fallido y real sin filtrar el tipo", async () => {
  for (const [id, kind] of [
    ["acc-demo", "demo"],
    ["acc-challenge", "challenge"],
    ["acc-live", "real"],
  ]) {
    await post("/webhook", {
      event: "connection.status",
      account_id: id,
      mt5_login: 100,
      timestamp: "2026-12-08T18:10:00.000Z",
      data: { status: kind === "challenge" ? "error" : "connected", message: kind === "challenge" ? "challenge fallido" : null },
    });
    const forced = await post(
      "/accounts/disconnect",
      { account_id: id, force: true },
      { "x-rapidapi-user": "user-1" },
    );
    assert.equal(forced.status, 200, kind);
    assert.equal(forced.body.ok, true);
    const detail = await fetch(`${base}/accounts/${id}`).then((response) => response.json());
    assert.equal(detail.connection.status, "disconnected");
  }
});

test("connect exige la suscripción gratuita de RapidAPI y no llama al origen", async () => {
  const missing = await post("/accounts/connect", {
    mt5_login: 1,
    mt5_password: "secret",
    mt5_server: "Broker-Server",
  });
  assert.equal(missing.status, 400);

  const direct = await post("/accounts/connect", {
    mt5_login: 12345678,
    mt5_password: "secret",
    mt5_server: "Broker-Server",
    kind: "demo",
  });
  assert.equal(direct.status, 400);
  assert.match(direct.body.error, /RapidAPI/);
  const list = await fetch(`${base}/accounts`).then((response) => response.json());
  assert.equal(list.accounts.some((account) => account.login === "12345678"), false);
  assert.equal(list.bridgeUrl, "RapidAPI sin configurar");
});

test("webhook rechaza la clave cuando CORE_API_KEY está definido", async () => {
  process.env.CORE_API_KEY = "clave-core";
  const denied = await post("/webhook", { event: "account.snapshot", account_id: "x", data: { balance: 1 } });
  assert.equal(denied.status, 401);
  const allowed = await post(
    "/webhook",
    {
      event: "account.snapshot",
      account_id: "keyed",
      mt5_login: 9,
      timestamp: "2026-12-08T18:20:00.000Z",
      data: { balance: 10, equity: 10, margin: 0, free_margin: 10, profit: 0, currency: "USD", leverage: 100 },
    },
    { "x-api-key": "clave-core" },
  );
  assert.equal(allowed.status, 200);
  process.env.CORE_API_KEY = "";
});

test("muestra el messages de RapidAPI cuando falta la Base URL", () => {
  const text = bridgeMessage({
    ok: false,
    status: 400,
    body: { messages: "Base URL is missing or is not configured properly" },
  });
  assert.match(text, /Base URL is missing/);
});
