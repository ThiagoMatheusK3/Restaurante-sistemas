const badge = document.getElementById("badge");
const statusline = document.getElementById("statusline");
const resultado = document.getElementById("resultado");
const pedidoIdEl = document.getElementById("pedidoId");

function setBadge(text, ok = true) {
  badge.textContent = text;
  badge.style.background = ok ? "#111827" : "#7f1d1d";
}

function setStatus(text) {
  statusline.textContent = text || "";
}

function pill(status) {
  const s = String(status || "").toUpperCase();
  return `<span class="pill">${s.replaceAll("_", " ")}</span>`;
}

document.getElementById("btnHome").addEventListener("click", () => {
  window.location.href = "home.html";
});

document.getElementById("btnConsultar").addEventListener("click", consultar);

async function consultar() {
  const id = Number(pedidoIdEl.value);
  if (!id) return;

  try {
    setBadge("OK", true);
    setStatus(`Consultando pedido #${id}...`);

    const r = await fetch(`/pedidos/${id}`);
    const d = await r.json();

    if (!r.ok) {
      setBadge("ERRO", false);
      setStatus(`Erro ao buscar (HTTP ${r.status}).`);
      resultado.style.display = "none";
      return;
    }

    resultado.style.display = "block";
    resultado.innerHTML = `
      <p><strong>Pedido:</strong> ${d.id}</p>
      <p><strong>Cliente:</strong> ${d.clienteId}</p>
      <p><strong>Status:</strong> ${pill(d.status)}</p>
      <p><strong>Itens:</strong></p>
      <ul>
        ${(d.itens || []).map(i => `<li>${i.nome} (${i.quantidade})</li>`).join("")}
      </ul>
    `;

    setStatus("Consulta realizada com sucesso.");
  } catch (e) {
    setBadge("ERRO", false);
    setStatus("Falha ao conectar no servidor.");
  }
}

// auto-consulta se veio do feedback
const params = new URLSearchParams(window.location.search);
if (params.get("id")) {
  pedidoIdEl.value = params.get("id");
  consultar();
}
