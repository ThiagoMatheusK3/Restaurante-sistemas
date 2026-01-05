const badge = document.getElementById("badge");
const statusline = document.getElementById("statusline");

function setBadge(text, ok = true) {
  badge.textContent = text;
  badge.style.background = ok ? "#111827" : "#7f1d1d";
}

function setStatus(text) {
  statusline.textContent = text || "";
}

document.getElementById("btnHome").addEventListener("click", () => {
  window.location.href = "home.html";
});

document.getElementById("btnEnviar").addEventListener("click", async () => {
  setBadge("ENVIANDO...", true);
  setStatus("");

  const clienteId = Number(document.getElementById("clienteId").value);
  const itens = [];

  const qtdX = Number(document.getElementById("qtdX").value);
  const qtdRefri = Number(document.getElementById("qtdRefri").value);

  if (qtdX > 0) itens.push({ nome: "X-burguer", quantidade: qtdX });
  if (qtdRefri > 0) itens.push({ nome: "Refrigerante", quantidade: qtdRefri });

  if (itens.length === 0) {
    setBadge("ERRO", false);
    setStatus("Selecione ao menos um item.");
    return;
  }

  try {
    const resp = await fetch("/pedidos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clienteId, itens })
    });

    const data = await resp.json();

    if (!resp.ok) {
      setBadge("ERRO", false);
      setStatus(`Erro ao enviar (HTTP ${resp.status}).`);
      return;
    }

    // redireciona para feedback
    window.location.href = `feedback.html?id=${data.id}`;
  } catch (e) {
    setBadge("ERRO", false);
    setStatus("Erro ao enviar pedido. Verifique o servidor.");
  }
});
