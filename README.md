# Core

Servicio Node.js + Express que consume el MT5 Bridge **a través de RapidAPI**.

El Bridge manda eventos al webhook. Este Core los guarda en SQLite y deja ver el último snapshot, los trades y desconectar cualquier cuenta (demo, challenge fallido o real). El tipo de cuenta no bloquea la desconexión.

Conectar y desconectar **no llaman a `localhost:8088`**. Esa llamada se salta la suscripción. Salen por el gateway `https://<host>.p.rapidapi.com` con la key del plan al que te suscribiste, incluido el gratuito.

## Prueba desde tu máquina

1. En RapidAPI abre la API del Bridge y pulsa **Subscribe** en el plan de **$0**. Completa esa suscripción. Sin ese paso la key no autoriza y RapidAPI responde 401/403.
2. En el snippet de código de RapidAPI copia `X-RapidAPI-Key` y `X-RapidAPI-Host`. El host termina en `.p.rapidapi.com`.
3. En el Core:

```bash
npm install
cp .env.example .env
```

```env
RAPIDAPI_KEY=la-key-que-sale-despues-de-suscribirte
RAPIDAPI_HOST=tu-api.p.rapidapi.com
CORE_API_KEY=una-clave-larga-solo-tuya
```

4. En el Bridge (Windows), la misma `CORE_API_KEY` y la URL pública de este webhook, no el origen local del Manager:

```env
CORE_EVENTS_URL=http://localhost:8000/webhook
CORE_API_KEY=una-clave-larga-solo-tuya
```

Si el Bridge corre en otra máquina, cambia `localhost:8000` por una URL que ese proceso sí alcance. El webhook es del Core. El connect no.

5. Arranca el Core (Node 22+). Lee el `.env` solo; no hace falta otra librería. Si lo editas, para el proceso y vuelve a arrancar:

```bash
npm start
```

La primera línea tiene que decir `bridge=https://tu-api.p.rapidapi.com`. Si dice `bridge=RapidAPI sin configurar`, no leyó la key o el host.

6. Abre la consola del Core, **Conectar**, y manda login, contraseña investor y servidor. El Core hace:

```http
POST https://tu-api.p.rapidapi.com/api/v1/accounts/connect
X-RapidAPI-Key: la-key-de-la-suscripcion
X-RapidAPI-Host: tu-api.p.rapidapi.com
```

RapidAPI identifica al suscriptor, inyecta `X-RapidAPI-User` y descuenta la petición del plan. No pongas tú ese header para inventar un usuario.

Si el playground de RapidAPI (el botón Run) responde `Base URL is missing or is not configured properly`, el Core no puede arreglarlo: RapidAPI corta la petición antes del Bridge. En el **Provider Dashboard** de esa API, Hub Listing → General (o Definition → API Specs → Settings), configura la **Base URL** con una URL pública HTTPS del Bridge. `http://localhost:8088` no vale: los servidores de RapidAPI no llegan a tu PC. Cuando el Run del playground deje de devolver ese 400, el Core conecta igual.

7. Cuando el terminal entra, el Bridge hace `POST /webhook` con `account.snapshot`, `connection.status`, `position.*` y `trade.closed`. La consola muestra balance, equity y trades.
8. **Desconectar** reenvía `POST /api/v1/accounts/me/disconnect` por el mismo gateway. Sirve para demo, challenge fallido o real. Si RapidAPI dice que el slot ya no existe (404), la cuenta queda desconectada aquí. Si el gateway no contesta, no se borra sola: confirma otra vez y usa **Quitar de la lista de todos modos**.

## Variables

| Variable | Uso |
| --- | --- |
| `RAPIDAPI_KEY` | Key de la app suscrita al plan. Obligatoria para connect y disconnect. |
| `RAPIDAPI_HOST` | Host del snippet, `*.p.rapidapi.com`. Sin esto el Core no llama a nadie. |
| `CORE_API_KEY` | Si tiene valor, el webhook exige `X-API-Key` o `Bearer`. |
| `DATABASE_PATH` | SQLite. Default `./data/core.sqlite`. |
| `PORT` | Default `8000`. |

La contraseña de MT5 no se guarda. Solo viaja en el POST hacia RapidAPI.

## API

### `POST /webhook`

Eventos: `account.snapshot`, `trade.closed`, `position.opened`, `position.updated`, `position.closed`, `connection.status`. Acepta `account_id` o `accountId`, y el `data` en snake_case o camelCase.

`/internal/bridge/events` acepta el mismo POST.

### `GET /accounts/:accountId`

Último snapshot, estado de conexión, posiciones abiertas y trades cerrados.

### `GET /accounts`

Lista para la consola.

### `POST /accounts/connect`

Reenvía al gateway `POST /api/v1/accounts/connect`. No acepta un `X-RapidAPI-User` elegido por el cliente.

```bash
curl -X POST http://localhost:8000/accounts/connect \
  -H "Content-Type: application/json" \
  -d "{\"mt5_login\":12345678,\"mt5_password\":\"INVESTOR\",\"mt5_server\":\"Broker-Server\",\"investor\":true,\"kind\":\"demo\"}"
```

`kind` (`demo`, `challenge`, `real`) es solo una etiqueta local. El Core genera `account_id` si no lo mandas. Si faltan `RAPIDAPI_KEY` o un host `*.p.rapidapi.com`, responde 400 y no crea la cuenta.

### `POST /accounts/disconnect`

Reenvía `POST /api/v1/accounts/me/disconnect` con `{ "account_id": "..." }` por el mismo gateway.

```bash
curl -X POST http://localhost:8000/accounts/disconnect \
  -H "Content-Type: application/json" \
  -d "{\"account_id\":\"uuid\"}"
```
