const USER_KEY = "core.rapidUser";
const userInput = document.querySelector("#user");
const listEl = document.querySelector("#list");
const detailEl = document.querySelector("#detail");
const noticeEl = document.querySelector("#notice");
const form = document.querySelector("#form");
const kindsEl = document.querySelector("#kinds");

let kind = "demo";
let selected = null;
let armed = null;
let accounts = [];
let bridgeUrl = "";

userInput.value = localStorage.getItem(USER_KEY) || "";
userInput.addEventListener("change", () => localStorage.setItem(USER_KEY, userInput.value.trim()));

for (const value of ["demo", "challenge", "real"]) {
  const label = document.createElement("label");
  label.textContent = value === "demo" ? "Demo" : value === "challenge" ? "Challenge" : "Real";
  label.className = value === kind ? "on" : "";
  label.addEventListener("click", () => {
    kind = value;
    for (const node of kindsEl.children) node.classList.toggle("on", node.textContent.toLowerCase().startsWith(value.slice(0, 4)));
    if (value === "real") label.classList.add("on");
  });
  kindsEl.append(label);
}

document.querySelector("#toggle").addEventListener("click", () => {
  form.hidden = !form.hidden;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const user = userInput.value.trim();
  if (!user) return notify("Escribe el usuario RapidAPI.", true);
  const response = await fetch("/accounts/connect", {
    method: "POST",
    headers: { "content-type": "application/json", "x-rapidapi-user": user },
    body: JSON.stringify({
      mt5_login: document.querySelector("#login").value.trim(),
      mt5_password: document.querySelector("#password").value,
      mt5_server: document.querySelector("#server").value.trim(),
      investor: document.querySelector("#investor").checked,
      kind,
    }),
  });
  const body = await response.json();
  if (!response.ok || !body.ok) return notify(body.error || "No se pudo conectar.", true);
  document.querySelector("#password").value = "";
  form.hidden = true;
  notify("Cuenta enviada al Bridge.");
  await refresh(body.account_id);
});

function notify(text, bad = false) {
  noticeEl.innerHTML = `<p class="alert ${bad ? "bad" : "note"}">${escapeHtml(text)}</p>`;
}

function money(value, currency) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  try {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD",
      maximumFractionDigits: 2,
    }).format(Number(value));
  } catch {
    return Number(value).toFixed(2);
  }
}

function escapeHtml(value) {
  const names = { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" };
  return String(value ?? "").replace(/[&<>"']/g, (char) => "&" + names[char] + ";");
}

function statusName(status) {
  return { connected: "Conectada", connecting: "Conectando", reconnecting: "Reconectando", disconnected: "Desconectada", error: "Error" }[status] || "Sin estado";
}

async function refresh(prefer) {
  const response = await fetch("/accounts");
  if (!response.ok) return;
  const body = await response.json();
  accounts = body.accounts;
  bridgeUrl = body.bridgeUrl;
  if (prefer && accounts.some((account) => account.accountId === prefer)) selected = prefer;
  else if (!accounts.some((account) => account.accountId === selected)) selected = accounts[0]?.accountId ?? null;
  renderList();
  await renderDetail();
}

function renderList() {
  if (!accounts.length) {
    listEl.innerHTML = `<p class="note">Ninguna cuenta todavía.</p>`;
    return;
  }
  listEl.innerHTML = accounts
    .map((account) => {
      const active = account.accountId === selected ? "active" : "";
      const disconnect =
        account.status === "disconnected"
          ? ""
          : `<button class="danger" data-disconnect="${escapeHtml(account.accountId)}" type="button">${armed === account.accountId ? "Confirmar desconexión" : "Desconectar"}</button>`;
      return `<article class="card ${active}">
        <button class="link" type="button" data-select="${escapeHtml(account.accountId)}">
          <div class="row"><span class="muted">${escapeHtml(account.kind)}</span><span><i class="dot ${escapeHtml(account.status)}"></i>${statusName(account.status)}</span></div>
          <p class="login">${escapeHtml(account.login || account.accountId)}</p>
          <p class="equity">${money(account.equity, account.currency)}</p>
          <p class="muted">Balance ${money(account.balance, account.currency)}</p>
        </button>
        ${disconnect}
      </article>`;
    })
    .join("");
}

async function renderDetail() {
  const account = accounts.find((item) => item.accountId === selected);
  if (!account) {
    detailEl.innerHTML = `<p class="muted">Elige una cuenta.</p>`;
    return;
  }
  const response = await fetch(`/accounts/${encodeURIComponent(account.accountId)}`);
  const detail = response.ok ? await response.json() : null;
  const trades = detail?.trades || [];
  const rows = trades
    .map(
      (trade) => `<tr>
        <td>${escapeHtml(trade.symbol)}</td>
        <td class="${trade.side === "sell" ? "down" : "up"}">${trade.side === "sell" ? "VENTA" : "COMPRA"}</td>
        <td>${trade.volume ?? "—"}</td>
        <td class="${(trade.profit || 0) < 0 ? "down" : "up"}">${money(trade.profit, account.currency)}</td>
      </tr>`,
    )
    .join("");
  detailEl.innerHTML = `
    <p class="kicker">${escapeHtml(account.kind)} · ${escapeHtml(account.server || "sin servidor")}</p>
    <h2 class="big">${escapeHtml(account.login || account.accountId)}</h2>
    <p class="big">${money(account.equity, account.currency)}</p>
    <p class="${(account.profit || 0) < 0 ? "down" : "up"}">Flotante ${money(account.profit, account.currency)}</p>
    <div class="stats">
      <div><span>BALANCE</span><strong>${money(account.balance, account.currency)}</strong></div>
      <div><span>MARGEN</span><strong>${money(account.margin, account.currency)}</strong></div>
      <div><span>LIBRE</span><strong>${money(account.freeMargin, account.currency)}</strong></div>
      <div><span>NIVEL</span><strong>${account.marginLevel == null ? "—" : `${Number(account.marginLevel).toFixed(0)}%`}</strong></div>
    </div>
    <p class="muted">${statusName(account.status)}${account.message ? ` · ${escapeHtml(account.message)}` : ""}</p>
    <p class="muted">Bridge ${escapeHtml(bridgeUrl)}</p>
    <h3>ÚLTIMOS TRADES</h3>
    ${rows ? `<div class="scroll"><table><thead><tr><th>Símbolo</th><th>Lado</th><th>Vol</th><th>Resultado</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">Todavía no llega ningún trade.closed.</p>`}
  `;
}

listEl.addEventListener("click", async (event) => {
  const select = event.target.closest("[data-select]");
  if (select) {
    selected = select.dataset.select;
    renderList();
    await renderDetail();
    return;
  }
  const button = event.target.closest("[data-disconnect]");
  if (!button) return;
  const accountId = button.dataset.disconnect;
  if (armed !== accountId) {
    armed = accountId;
    renderList();
    return;
  }
  armed = null;
  const headers = { "content-type": "application/json" };
  if (userInput.value.trim()) headers["x-rapidapi-user"] = userInput.value.trim();
  const response = await fetch("/accounts/disconnect", {
    method: "POST",
    headers,
    body: JSON.stringify({ account_id: accountId }),
  });
  const body = await response.json();
  if (!response.ok || !body.ok) {
    armed = accountId;
    notify(`${body.error || "No se pudo desconectar."} Puedes reintentar o quitarla en local.`, true);
    const force = document.createElement("button");
    force.className = "ghost";
    force.type = "button";
    force.textContent = "Quitar de la lista de todos modos";
    force.addEventListener("click", async () => {
      await fetch("/accounts/disconnect", {
        method: "POST",
        headers,
        body: JSON.stringify({ account_id: accountId, force: true }),
      });
      notify("Cuenta quitada de la lista.");
      await refresh(accountId);
    });
    noticeEl.append(force);
    renderList();
    return;
  }
  notify(body.warning ? `Desconectada en el Core. ${body.warning}` : "Cuenta desconectada.");
  await refresh(accountId);
});

await refresh(null);
setInterval(() => void refresh(selected), 5000);
