import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "core.sqlite");
fs.mkdirSync(path.dirname(file), { recursive: true });

export const db = new DatabaseSync(file);

db.exec(`
  create table if not exists accounts (
    account_id text primary key,
    mt5_login text,
    rapidapi_user text,
    kind text not null default 'unknown',
    server text,
    currency text,
    leverage integer,
    name text,
    connection_status text not null default 'unknown',
    connection_message text,
    slot_id text,
    balance real,
    equity real,
    margin real,
    free_margin real,
    margin_level real,
    floating_profit real,
    snapshot_at text,
    source text not null default 'bridge',
    updated_at text not null
  );
  create table if not exists trades (
    id integer primary key autoincrement,
    account_id text not null,
    position_id text,
    deal_id text not null,
    symbol text,
    side text,
    volume real,
    open_price real,
    close_price real,
    open_time text,
    close_time text,
    profit real,
    swap real,
    commission real,
    stop_loss real,
    take_profit real,
    received_at text not null
  );
  create unique index if not exists trades_deal_uidx on trades(account_id, deal_id);
  create table if not exists positions (
    account_id text not null,
    position_id text not null,
    symbol text,
    side text,
    volume real,
    open_price real,
    current_price real,
    profit real,
    stop_loss real,
    take_profit real,
    open_time text,
    status text not null default 'open',
    updated_at text not null,
    primary key (account_id, position_id)
  );
  create table if not exists events (
    id integer primary key autoincrement,
    account_id text,
    event text not null,
    payload text not null,
    received_at text not null
  );
`);
