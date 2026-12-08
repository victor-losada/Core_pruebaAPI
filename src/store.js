import { db } from "./db.js";

const KINDS = new Set(["demo", "challenge", "real", "unknown"]);
const STATUSES = new Set(["connecting", "connected", "disconnected", "error", "reconnecting"]);

const nowIso = () => new Date().toISOString();

function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function field(data, ...keys) {
  for (const key of keys) {
    const value = data[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function num(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value, max = 160) {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
}

function loginOf(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === "string" && /^\d{1,20}$/.test(value.trim())) return value.trim();
  return null;
}

function kindOf(value) {
  return KINDS.has(value) ? value : "unknown";
}

function statusOf(value) {
  return STATUSES.has(value) ? value : "unknown";
}

export function normalizeEvents(payload) {
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload).events)
      ? asRecord(payload).events
      : [payload];
  if (items.length === 0) throw new Error("evento vacío");
  if (items.length > 40) throw new Error("demasiados eventos");
  return items.map((item) => {
    const raw = asRecord(item);
    const event = text(raw.event, 64);
    const accountId = text(field(raw, "account_id", "accountId"), 80);
    if (!event || !accountId) throw new Error("evento inválido: faltan event y account_id");
    return {
      event,
      accountId,
      login: loginOf(field(raw, "mt5_login", "login")),
      timestamp: text(raw.timestamp, 40) || nowIso(),
      data: asRecord(raw.data),
      raw,
    };
  });
}

function touchAccount(accountId, login) {
  db.prepare(
    `insert into accounts (account_id, mt5_login, updated_at)
     values (?, ?, ?)
     on conflict(account_id) do update set
       mt5_login = coalesce(excluded.mt5_login, accounts.mt5_login),
       updated_at = excluded.updated_at`,
  ).run(accountId, login, nowIso());
}

function applySnapshot(ev) {
  const data = ev.data;
  db.prepare(
    `update accounts set
       balance = coalesce(?, balance),
       equity = coalesce(?, equity),
       margin = coalesce(?, margin),
       free_margin = coalesce(?, free_margin),
       margin_level = coalesce(?, margin_level),
       floating_profit = coalesce(?, floating_profit),
       currency = coalesce(?, currency),
       leverage = coalesce(?, leverage),
       name = coalesce(?, name),
       server = coalesce(?, server),
       snapshot_at = ?,
       updated_at = ?
     where account_id = ?`,
  ).run(
    num(field(data, "balance")),
    num(field(data, "equity")),
    num(field(data, "margin")),
    num(field(data, "free_margin", "freeMargin")),
    num(field(data, "margin_level", "marginLevel")),
    num(field(data, "profit")),
    text(field(data, "currency"), 8),
    num(field(data, "leverage")),
    text(field(data, "name"), 120),
    text(field(data, "server"), 120),
    ev.timestamp,
    nowIso(),
    ev.accountId,
  );
}

function applyConnection(ev) {
  const data = ev.data;
  db.prepare(
    `update accounts set
       connection_status = ?,
       connection_message = ?,
       slot_id = coalesce(?, slot_id),
       updated_at = ?
     where account_id = ?`,
  ).run(
    statusOf(field(data, "status")),
    text(field(data, "message"), 240),
    text(field(data, "slot_id", "slotId"), 64),
    nowIso(),
    ev.accountId,
  );
}

function applyPosition(ev, status) {
  const data = ev.data;
  const positionId = text(field(data, "positionId", "position_id"), 64);
  if (!positionId) return;
  db.prepare(
    `insert into positions (
       account_id, position_id, symbol, side, volume, open_price, current_price,
       profit, stop_loss, take_profit, open_time, status, updated_at
     ) values (?,?,?,?,?,?,?,?,?,?,?,?,?)
     on conflict(account_id, position_id) do update set
       symbol = coalesce(excluded.symbol, positions.symbol),
       side = coalesce(excluded.side, positions.side),
       volume = coalesce(excluded.volume, positions.volume),
       open_price = coalesce(excluded.open_price, positions.open_price),
       current_price = coalesce(excluded.current_price, positions.current_price),
       profit = coalesce(excluded.profit, positions.profit),
       stop_loss = coalesce(excluded.stop_loss, positions.stop_loss),
       take_profit = coalesce(excluded.take_profit, positions.take_profit),
       open_time = coalesce(excluded.open_time, positions.open_time),
       status = excluded.status,
       updated_at = excluded.updated_at`,
  ).run(
    ev.accountId,
    positionId,
    text(field(data, "symbol"), 32),
    text(field(data, "type", "side"), 8),
    num(field(data, "volume")),
    num(field(data, "openPrice", "open_price")),
    num(field(data, "currentPrice", "current_price")),
    num(field(data, "profit")),
    num(field(data, "stopLoss", "stop_loss")),
    num(field(data, "takeProfit", "take_profit")),
    text(field(data, "openTime", "open_time"), 40),
    status,
    nowIso(),
  );
}

function applyTrade(ev) {
  const data = ev.data;
  const positionId = text(field(data, "positionId", "position_id"), 64);
  const dealId =
    text(field(data, "dealId", "deal_id"), 64) || (positionId ? `${positionId}:${ev.timestamp}` : null);
  if (!dealId) return;
  db.prepare(
    `insert into trades (
       account_id, position_id, deal_id, symbol, side, volume, open_price, close_price,
       open_time, close_time, profit, swap, commission, stop_loss, take_profit, received_at
     ) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     on conflict(account_id, deal_id) do nothing`,
  ).run(
    ev.accountId,
    positionId,
    dealId,
    text(field(data, "symbol"), 32),
    text(field(data, "type", "side"), 8),
    num(field(data, "volume")),
    num(field(data, "openPrice", "open_price")),
    num(field(data, "closePrice", "close_price")),
    text(field(data, "openTime", "open_time"), 40),
    text(field(data, "closeTime", "close_time"), 40) || ev.timestamp,
    num(field(data, "profit")),
    num(field(data, "swap")),
    num(field(data, "commission")),
    num(field(data, "stopLoss", "stop_loss")),
    num(field(data, "takeProfit", "take_profit")),
    nowIso(),
  );
  if (positionId) applyPosition(ev, "closed");
}

function applyEvent(ev) {
  touchAccount(ev.accountId, ev.login);
  if (ev.event === "account.snapshot") applySnapshot(ev);
  else if (ev.event === "connection.status") applyConnection(ev);
  else if (ev.event === "position.opened" || ev.event === "position.updated") applyPosition(ev, "open");
  else if (ev.event === "position.closed") applyPosition(ev, "closed");
  else if (ev.event === "trade.closed") applyTrade(ev);
  db.prepare(`insert into events (account_id, event, payload, received_at) values (?, ?, ?, ?)`).run(
    ev.accountId,
    ev.event,
    JSON.stringify(ev.raw),
    nowIso(),
  );
}

export function ingestEvent(payload) {
  let events;
  try {
    events = normalizeEvents(payload);
  } catch (error) {
    return { status: 400, body: { ok: false, error: error instanceof Error ? error.message : "evento inválido" } };
  }
  const detalle = [];
  for (const ev of events) {
    try {
      applyEvent(ev);
      detalle.push({ ok: true, event: ev.event });
    } catch (error) {
      console.error("[ingest]", ev.event, error);
      detalle.push({ ok: false, event: ev.event, error: "no se pudo guardar" });
    }
  }
  const procesados = detalle.filter((item) => item.ok).length;
  const ok = procesados === events.length;
  return { status: ok ? 200 : 500, body: { ok, recibidos: events.length, procesados, detalle } };
}

function toSummary(row) {
  return {
    accountId: row.account_id,
    login: row.mt5_login,
    kind: row.kind,
    server: row.server,
    name: row.name,
    currency: row.currency,
    leverage: row.leverage,
    status: row.connection_status,
    message: row.connection_message,
    slotId: row.slot_id,
    balance: row.balance,
    equity: row.equity,
    margin: row.margin,
    freeMargin: row.free_margin,
    marginLevel: row.margin_level,
    profit: row.floating_profit,
    snapshotAt: row.snapshot_at,
    source: row.source,
    rapidapiUser: row.rapidapi_user,
  };
}

const ORDER = `order by case connection_status
  when 'connected' then 0 when 'connecting' then 1 when 'reconnecting' then 2
  when 'error' then 3 else 4 end, updated_at desc`;

export function listAccounts() {
  const rows = db.prepare(`select * from accounts ${ORDER}`).all();
  return rows.map(toSummary);
}

export function getAccount(accountId) {
  const row = db.prepare(`select * from accounts where account_id = ?`).get(accountId);
  if (!row) return null;
  const account = toSummary(row);
  const trades = db
    .prepare(`select * from trades where account_id = ? order by id desc limit 40`)
    .all(accountId)
    .map((trade) => ({
      positionId: trade.position_id,
      dealId: trade.deal_id,
      symbol: trade.symbol,
      side: trade.side,
      volume: trade.volume,
      openPrice: trade.open_price,
      closePrice: trade.close_price,
      openTime: trade.open_time,
      closeTime: trade.close_time,
      profit: trade.profit,
      swap: trade.swap,
      commission: trade.commission,
    }));
  const positions = db
    .prepare(`select * from positions where account_id = ? and status = 'open' order by updated_at desc`)
    .all(accountId)
    .map((position) => ({
      positionId: position.position_id,
      symbol: position.symbol,
      side: position.side,
      volume: position.volume,
      openPrice: position.open_price,
      currentPrice: position.current_price,
      profit: position.profit,
      stopLoss: position.stop_loss,
      takeProfit: position.take_profit,
      openTime: position.open_time,
    }));
  return {
    account,
    snapshot: {
      balance: account.balance,
      equity: account.equity,
      margin: account.margin,
      freeMargin: account.freeMargin,
      marginLevel: account.marginLevel,
      profit: account.profit,
      currency: account.currency,
      leverage: account.leverage,
      name: account.name,
      server: account.server,
      login: account.login,
      timestamp: account.snapshotAt,
    },
    connection: { status: account.status, slotId: account.slotId, message: account.message },
    trades,
    positions,
  };
}

export function upsertConnecting({ accountId, login, rapidUser, kind, server }) {
  db.prepare(
    `insert into accounts (
       account_id, mt5_login, rapidapi_user, kind, server, connection_status, source, updated_at
     ) values (?, ?, ?, ?, ?, 'connecting', 'bridge', ?)
     on conflict(account_id) do update set
       mt5_login = excluded.mt5_login,
       rapidapi_user = excluded.rapidapi_user,
       kind = excluded.kind,
       server = excluded.server,
       connection_status = 'connecting',
       connection_message = null,
       source = 'bridge',
       updated_at = excluded.updated_at`,
  ).run(accountId, login, rapidUser, kindOf(kind), server, nowIso());
}

export function findAccount(accountId) {
  return db.prepare(`select * from accounts where account_id = ?`).get(accountId) || null;
}

export function markDisconnected(accountId, message) {
  db.prepare(
    `update accounts set connection_status = 'disconnected', connection_message = ?, updated_at = ? where account_id = ?`,
  ).run(message, nowIso(), accountId);
}

export { kindOf, loginOf, text };
