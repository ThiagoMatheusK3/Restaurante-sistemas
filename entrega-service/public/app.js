const statusSelect = document.getElementById("statusSelect");
const listEl = document.getElementById("list");
const statusLine = document.getElementById("statusline");
const badgeEl = document.getElementById("badge");

function setBadge(text, ok = true) {
  badgeEl.textContent = text;
  badgeEl.style.background = ok ? "#111827" : "#7f1d1d";
}

function setStatus(text) {
  statusLine.textContent = text;
}

function actionForStatus(status) {
  switch (status) {
    case "PRONTO":
      return { label: "Aguardar retirada", endpoint: "aguardar" };
    case "AGUARDANDO_RETIRADA":
      return { label: "Iniciar entrega", endpoint: "entregar" };
    case "EM_ENTREGA":
      return { label: "Concluir", endpoint: "concluir" };
    default:
      return null;
  }
}

async function fetchPedidos(status) {
  const r = await fetch(`/api/pedidos?status=${encodeURIComponent(status)}`);
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || "Falha ao carregar pedidos");
  return data;
}

async function doAction(pedidoId, endpoint) {
  const r = await fetch(`/api/pedidos/${pedidoId}/${endpoint}`, { method: "POST" });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error || "Falha ao executar ação");
  return data;
}

function renderList(pedidos) {
  if (!pedidos.length) {
    listEl.innerHTML = `<div class="empty">Nenhum pedido nesse status.</div>`;
    return;
  }

  listEl.innerHTML = pedidos.map(p => {
    const status = String(p.status || "").toUpperCase();
    const act = actionForStatus(status);
    const btn = act
      ? `<button class="primary" data-id="${p.pedidoId}" data-endpoint="${act.endpoint}">${act.label}</button>`
      : `<button disabled>Sem ação</button>`;

    return `
      <div class="item">
        <div class="row">
          <b>Pedido #${p.pedidoId}</b>
          <small>${status}</small>
        </div>
        <div class="row" style="margin-top:6px;">
          <small>Cliente: ${p.clienteId ?? "-"}</small>
          <small>Atualizado: ${new Date(p.updatedAt).toLocaleTimeString()}</small>
        </div>
        <div class="btnrow">
          ${btn}
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll("button[data-id]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      const endpoint = btn.getAttribute("data-endpoint");

      try {
        setBadge("ENVIANDO...", true);
        setStatus(`Enviando comando (${endpoint}) para pedido #${id}...`);
        await doAction(id, endpoint);
        setBadge("OK", true);
        setStatus("Comando enviado. Atualizando lista...");
        await load();
      } catch (e) {
        setBadge("ERRO", false);
        setStatus(e.message);
      }
    });
  });
}

async function load() {
  const st = statusSelect.value;
  try {
    setBadge("OK", true);
    setStatus(`Carregando pedidos: ${st}...`);
    const pedidos = await fetchPedidos(st);
    renderList(pedidos);
    setStatus(`Mostrando ${pedidos.length} pedido(s) em ${st}.`);
  } catch (e) {
    setBadge("ERRO", false);
    setStatus(e.message);
    listEl.innerHTML = `<div class="empty">Erro ao carregar.</div>`;
  }
}

document.getElementById("btnReload").addEventListener("click", load);
statusSelect.addEventListener("change", load);

load();
