# Core

Servicio Node.js + Express que consume el [MT5 Bridge](https://github.com/victor-losada/Bridge2.0).

El Bridge manda eventos. Este Core los guarda en SQLite y deja ver el último snapshot, los trades y desconectar **cualquier** cuenta (demo, challenge fallido o real). El tipo de cuenta no bloquea la desconexión.

## Arranque

Requiere Node 22+.

```bash
npm install
cp .env.example .env
npm start
```

Por defecto escucha en el puerto `8000`. El Bridge debería apuntar aquí:

```env
CORE_EVENTS_URL=http://localhost:8000/webhook
CORE_API_KEY=cambia-esta-clave
```

`/internal/bridge/events` acepta el mismo POST, por si el Bridge ya usa esa ruta.

## Variables

| Variable | Default | Uso |
| --- | --- | --- |
| `BRIDGE_URL` | `http://localhost:8088` | Base del Bridge, sin barra final |
| `CORE_API_KEY` | vacío | Si tiene valor, el webhook exige `X-API-Key` o `Bearer` |
| `DATABASE_PATH` | `./data/core.sqlite` | SQLite |
| `PORT` | `8000` | Puerto del Core |

La contraseña de MT5 no se guarda. Solo se reenvía al Bridge en el connect.

## API

### `POST /webhook`

Eventos: `account.snapshot`, `trade.closed`, `position.opened`, `position.updated`, `position.closed`, `connection.status`. Acepta `account_id` o `accountId`, y el `data` en snake_case o camelCase.

```bash
curl -X POST http://localhost:8000/webhook \
  -H "Content-Type: application/json" \
  -H "X-API-Key: cambia-esta-clave" \
  -d "{\"event\":\"account.snapshot\",\"account_id\":\"uuid\",\"mt5_login\":12345678,\"timestamp\":\"2026-12-08T18:00:00Z\",\"data\":{\"balance\":10000,\"equity\":10020,\"margin\":0,\"free_margin\":10020,\"profit\":20,\"currency\":\"USD\",\"leverage\":100}}"
```

Responde `{ "ok": true }` cuando lo guardó.

### `GET /accounts/:accountId`

Último snapshot, estado de conexión, posiciones abiertas y trades cerrados.

### `GET /accounts`

Lista para la consola.

### `POST /accounts/connect`

Reenvía al Bridge `POST {BRIDGE_URL}/api/v1/accounts/connect` con el header `X-RapidAPI-User`.

```bash
curl -X POST http://localhost:8000/accounts/connect \
  -H "Content-Type: application/json" \
  -H "X-RapidAPI-User: usuario-rapidapi" \
  -d "{\"mt5_login\":12345678,\"mt5_password\":\"INVESTOR\",\"mt5_server\":\"Broker-Server\",\"investor\":true,\"kind\":\"demo\"}"
```

`kind` (`demo`, `challenge`, `real`) es solo una etiqueta local. El Core genera `account_id` si no lo mandas.

### `POST /accounts/disconnect`

Reenvía al Bridge `POST {BRIDGE_URL}/api/v1/accounts/me/disconnect` con `{ "account_id": "..." }` y el mismo header.

```bash
curl -X POST http://localhost:8000/accounts/disconnect \
  -H "Content-Type: application/json" \
  -H "X-RapidAPI-User: usuario-rapidapi" \
  -d "{\"account_id\":\"uuid\"}"
```

Si el Bridge responde 404 (el slot ya no existe), la cuenta queda desconectada en el Core. Si el Bridge está caído, responde error. `{"account_id":"...","force":true}` la quita de la lista igual: sirve para un challenge ya muerto cuando el terminal no contesta.

## Consola

`http://localhost:8000` muestra balance, equity, trades y el botón de desconectar en cada cuenta.
