import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import { bridgeBase, bridgeMessage, callBridge, coreKeyOk } from "./bridge.js";
import {
  findAccount,
  getAccount,
  ingestEvent,
  kindOf,
  listAccounts,
  loginOf,
  markDisconnected,
  text,
  upsertConnecting,
} from "./store.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));

  const webhook = async (req, res) => {
    if (!coreKeyOk(req.get("x-api-key"), req.get("authorization"))) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const result = ingestEvent(req.body);
    return res.status(result.status).json(result.body);
  };

  app.post("/webhook", webhook);
  app.post("/internal/bridge/events", webhook);

  app.get("/accounts", (_req, res) => {
    res.json({ bridgeUrl: bridgeBase(), accounts: listAccounts() });
  });

  app.get("/accounts/:accountId", (req, res) => {
    if (req.params.accountId === "connect" || req.params.accountId === "disconnect") return res.status(404).end();
    const detail = getAccount(req.params.accountId);
    if (!detail) return res.status(404).json({ ok: false, error: "cuenta no encontrada" });
    return res.json(detail);
  });

  app.post("/accounts/connect", async (req, res) => {
    const rapidUser = (req.get("x-rapidapi-user") || "").trim();
    if (!rapidUser) return res.status(400).json({ ok: false, error: "Falta el header X-RapidAPI-User." });
    const login = loginOf(req.body?.mt5_login);
    const password = typeof req.body?.mt5_password === "string" ? req.body.mt5_password : "";
    const server = text(req.body?.mt5_server, 120);
    if (!login || !password || !server) {
      return res.status(400).json({ ok: false, error: "Indica login, contraseña y servidor." });
    }
    const requestedId = text(req.body?.account_id, 80);
    if (requestedId && !/^[A-Za-z0-9_.:-]{1,80}$/.test(requestedId)) {
      return res.status(400).json({ ok: false, error: "account_id inválido." });
    }
    const accountId = requestedId || crypto.randomUUID();
    const payload = {
      account_id: accountId,
      mt5_login: Number(login),
      mt5_password: password,
      mt5_server: server,
      investor: req.body?.investor !== false,
    };
    const slot = text(req.body?.slot_id, 64);
    if (slot) payload.slot_id = slot;
    const bridge = await callBridge("/api/v1/accounts/connect", payload, rapidUser, req.get("x-rapidapi-key"));
    if (!bridge.ok) {
      const status = bridge.status >= 400 ? bridge.status : 502;
      return res.status(status).json({
        ok: false,
        error: bridgeMessage(bridge),
        account_id: accountId,
        bridge: bridge.body,
      });
    }
    upsertConnecting({
      accountId,
      login,
      rapidUser,
      kind: kindOf(req.body?.kind),
      server,
    });
    return res.json({ ok: true, account_id: accountId, bridge: bridge.body });
  });

  app.post("/accounts/disconnect", async (req, res) => {
    const accountId = text(req.body?.account_id, 80);
    if (!accountId) return res.status(400).json({ ok: false, error: "Falta account_id." });
    const row = findAccount(accountId);
    if (row?.source === "sample") {
      markDisconnected(accountId, "ejemplo desconectado");
      return res.json({ ok: true, account_id: accountId, local: true });
    }
    const rapidUser = (req.get("x-rapidapi-user") || row?.rapidapi_user || "").trim();
    if (!rapidUser) return res.status(400).json({ ok: false, error: "Falta el header X-RapidAPI-User." });
    const bridge = await callBridge(
      "/api/v1/accounts/me/disconnect",
      { account_id: accountId },
      rapidUser,
      req.get("x-rapidapi-key"),
    );
    const force = req.body?.force === true;
    const clear = bridge.ok || bridge.status === 404 || force;
    if (!clear) {
      const status = bridge.status >= 400 ? bridge.status : 502;
      return res.status(status).json({
        ok: false,
        error: bridgeMessage(bridge),
        account_id: accountId,
        bridge: bridge.body,
      });
    }
    if (row) {
      const message = bridge.ok
        ? "desconectada"
        : force
          ? "quitada en local; el Bridge no confirmó"
          : "el Bridge ya no tenía esta cuenta";
      markDisconnected(accountId, message);
    }
    return res.json({
      ok: true,
      account_id: accountId,
      bridge: bridge.body,
      warning: bridge.ok ? undefined : bridgeMessage(bridge),
    });
  });

  const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
  app.use(express.static(publicDir));
  return app;
}

const entry = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entry) {
  const port = Number(process.env.PORT || 8000);
  const host = process.env.HOST || "0.0.0.0";
  createApp().listen(port, host, () => {
    console.log(`Core en http://${host}:${port}  bridge=${bridgeBase()}`);
  });
}
