const listaEl = document.getElementById("lista");
const detalhesEl = document.getElementById("detalhes");
const detEl = document.getElementById("det");
const pidEl = document.getElementById("pid");
const badgeEl = document.getElementById("badge");
const statusLineEl = document.getElementById("statusline");

function setBadge(text, ok = true) {
  badgeEl.textContent = text;
  badgeEl.style.background = ok ? "#111827" : "#7f1d1d";
}

function setStatus(text) {
  statusLineEl.textContent = text;
}

function pill(status) {
  const s = String(status || "").toUpperCase();
  return `<span class="pill ${s}">${s.replaceAll("_", " ")}</span>`;
}

async function carregar() {
  try {
    setBadge("OK", true);
    setStatus("Carregando lista de eventos...");

    const r = await fetch("/api/pedidos");
    const data = await r.json();

    if (!Array.isArray(data) || data.length === 0) {
      listaEl.innerHTML = `<div class="empty">Nenhum evento ainda. Crie um pedido no app do cliente.</div>`;
      setStatus("Sem eventos ainda.");
      return;
    }

    listaEl.innerHTML = data.map(p => `
      <div class="item">
        <div class="row">
          <b>Pedido #${p.pedidoId}</b>
          <small>${pill(p.status)}</small>
        </div>
        <div class="row" style="margin-top:6px;">
          <small>Cliente: ${p.clienteId ?? "-"}</small>
          <button class="primary" data-open="${p.pedidoId}">Abrir</button>
        </div>
      </div>
    `).join("");

    listaEl.querySelectorAll("button[data-open]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-open"));
        pidEl.value = id;
        await consultar();
      });
    });

    setStatus(`Mostrando ${data.length} pedido(s) recebidos por evento.`);
  } catch (e) {
    setBadge("ERRO", false);
    setStatus("Falha ao carregar lista da cozinha.");
    console.error(e);
  }
}

async function consultar() {
  const id = Number(pidEl.value);
  if (!id) {
    alert("Digite um ID válido.");
    return;
  }

  try {
    setBadge("OK", true);
    setStatus(`Consultando pedido #${id}...`);

    const r = await fetch(`/api/pedidos/${id}`);
    const d = await r.json();

    if (!r.ok) {
      detalhesEl.style.display = "none";
      setBadge("ERRO", false);
      setStatus(`Erro ao buscar pedido (HTTP ${r.status}).`);
      return;
    }

    const itens = (d.itens || []).map(i => `<li>${i.nome} — <strong>${i.quantidade}</strong></li>`).join("");
    const dt = d.dataHora ? new Date(d.dataHora).toLocaleString("pt-BR") : "-";

    detalhesEl.style.display = "block";
    detEl.innerHTML = `
      <div class="row"><b>ID:</b><span>${d.id}</span></div>
      <div class="row"><b>Cliente:</b><span>${d.clienteId}</span></div>
      <div class="row"><b>Status:</b><span>${pill(d.status)}</span></div>
      <div class="row"><b>Data/Hora:</b><span>${dt}</span></div>
      <div style="margin-top:8px;"><b>Itens:</b></div>
      ${itens ? `<ul>${itens}</ul>` : "<small>-</small>"}
    `;

    setStatus("Pedido carregado.");
  } catch (e) {
    setBadge("ERRO", false);
    setStatus("Falha ao conectar no Pedido Service (porta 8080).");
    console.error(e);
  }
}

async function iniciar() {
  const id = Number(pidEl.value);
  if (!id) return;

  const r = await fetch(`/api/pedidos/${id}/iniciar`, { method: "POST" });
  if (!r.ok) {
    setBadge("ERRO", false);
    setStatus(`Erro ao iniciar (HTTP ${r.status}).`);
    return;
  }

  setBadge("OK", true);
  setStatus("Status atualizado para EM_PREPARO.");
  await consultar();
  await carregar();
}

async function pronto() {
  const id = Number(pidEl.value);
  if (!id) return;

  const r = await fetch(`/api/pedidos/${id}/pronto`, { method: "POST" });
  if (!r.ok) {
    setBadge("ERRO", false);
    setStatus(`Erro ao marcar pronto (HTTP ${r.status}).`);
    return;
  }

  setBadge("OK", true);
  setStatus("Status atualizado para PRONTO.");
  await consultar();
  await carregar();
}

// binds
document.getElementById("btnReload").addEventListener("click", carregar);
document.getElementById("btnBuscar").addEventListener("click", consultar);
document.getElementById("btnHome").addEventListener("click", () => window.location.href = "home.html");
document.getElementById("btnIniciar").addEventListener("click", iniciar);
document.getElementById("btnPronto").addEventListener("click", pronto);

// load on open
carregar();
