const express = require("express");
const path = require("path");
const axios = require("axios");
const amqp = require("amqplib");
const fs = require("fs");

const app = express();
app.use(express.json());

//  CONFIG 
const PORT = 8082;
const PEDIDOS_API = "http://localhost:8080"; // serviço Java
const RABBIT_URL = "amqp://guest:guest@localhost:5672";

const EXCHANGE = "pedido.exchange";
const ENTREGA_QUEUE = "pedido.entrega";
const ENTREGA_ROUTING_KEY = "pedido.entrega";

// BANCO EM MEMÓRIA
const pedidosMem = new Map(); // {pedidoId,status,clienteId?,updatedAt}
// LOCAL 
const DIRETORIO_DADOS = path.join(__dirname, "data");
const ARQUIVO_PEDIDOS = path.join(DIRETORIO_DADOS, "pedidos.json");

function garantirDiretorioDados() {
  if (!fs.existsSync(DIRETORIO_DADOS)) {
    fs.mkdirSync(DIRETORIO_DADOS, { recursive: true });
  }
}

function carregarPedidosDoDisco() {
  try {
    garantirDiretorioDados();
    if (!fs.existsSync(ARQUIVO_PEDIDOS)) return;

    const conteudo = fs.readFileSync(ARQUIVO_PEDIDOS, "utf-8");
    if (!conteudo.trim()) return;

    const lista = JSON.parse(conteudo);
    if (!Array.isArray(lista)) return;

    pedidosMem.clear();
    for (const pedido of lista) {
      if (!pedido || pedido.pedidoId == null) continue;
      pedidosMem.set(Number(pedido.pedidoId), pedido);
    }

    console.log(`[persistência] carregado do disco: ${pedidosMem.size} pedido(s)`);
  } catch (erro) {
    console.log("[persistência] erro ao carregar pedidos:", erro.message);
  }
}

function salvarPedidosNoDiscoAgora() {
  try {
    garantirDiretorioDados();
    const lista = Array.from(pedidosMem.values());

    const tmp = ARQUIVO_PEDIDOS + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(lista, null, 2), "utf-8");
    fs.renameSync(tmp, ARQUIVO_PEDIDOS);
  } catch (erro) {
    console.log("[persistência] erro ao salvar pedidos:", erro.message);
  }
}

let temporizadorSalvar = null;
function salvarPedidosNoDiscoComDebounce() {
  clearTimeout(temporizadorSalvar);
  temporizadorSalvar = setTimeout(() => {
    salvarPedidosNoDiscoAgora();
  }, 150);
}


//FRONT 
app.use(express.static(path.join(__dirname, "public")));
app.get("/", (req, res) => res.redirect("/home.html"));

// API 
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "entrega-service", time: new Date().toISOString() });
});

// Lista STATUS PRONTO
app.get("/api/pedidos", (req, res) => {
  const wanted = String(req.query.status || "PRONTO").toUpperCase();
  const arr = Array.from(pedidosMem.values())
    .filter(p => String(p.status || "").toUpperCase() === wanted)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  res.json(arr);
});

// Lista em grupos
app.get("/api/pedidos/board", (req, res) => {
  const statuses = ["PRONTO", "AGUARDANDO_RETIRADA", "EM_ENTREGA", "FINALIZADO"];
  const all = Array.from(pedidosMem.values()).sort((a, b) => b.updatedAt - a.updatedAt);

  const grouped = {};
  for (const s of statuses) grouped[s] = [];

  for (const p of all) {
    const st = String(p.status || "").toUpperCase();
    if (grouped[st]) grouped[st].push(p);
  }

  res.json(grouped);
});


app.get("/api/pedidos/:id", async (req, res) => {
  try {
    const r = await axios.get(`${PEDIDOS_API}/pedidos/${req.params.id}`);
    res.json(r.data);
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao buscar no Pedido Service", details: e.message });
  }
});

// ====== COMANDO ======
// PRONTO -> AGUARDANDO_RETIRADA
app.post("/api/pedidos/:id/aguardar", async (req, res) => {
  try {
    const r = await axios.put(`${PEDIDOS_API}/pedidos/${req.params.id}/aguardar`);
    res.json({ ok: true, pedido: r.data });
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao mudar para AGUARDANDO_RETIRADA", details: e.message });
  }
});

// AGUARDANDO_RETIRADA -> EM_ENTREGA
app.post("/api/pedidos/:id/entregar", async (req, res) => {
  try {
    const r = await axios.put(`${PEDIDOS_API}/pedidos/${req.params.id}/entregar`);
    res.json({ ok: true, pedido: r.data });
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao mudar para EM_ENTREGA", details: e.message });
  }
});

// EM_ENTREGA -> FINALIZADO
app.post("/api/pedidos/:id/concluir", async (req, res) => {
  try {
    const r = await axios.put(`${PEDIDOS_API}/pedidos/${req.params.id}/concluir`);
    res.json({ ok: true, pedido: r.data });
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao mudar para FINALIZADO", details: e.message });
  }
});


// CLEAR LISTA
app.post("/api/pedidos/limpar", (req, res) => {
  pedidosMem.clear();
  salvarPedidosNoDiscoComDebounce();
  res.json({ ok: true, cleared: true });
});


//RabbitMQ Consumer
async function startRabbitConsumer() {
  try {
    const conn = await amqp.connect(RABBIT_URL);
    const ch = await conn.createChannel();

    await ch.assertExchange(EXCHANGE, "direct", { durable: true });
    await ch.assertQueue(ENTREGA_QUEUE, { durable: true });
    await ch.bindQueue(ENTREGA_QUEUE, EXCHANGE, ENTREGA_ROUTING_KEY);

    console.log(`Entrega ouvindo fila "${ENTREGA_QUEUE}" (exchange "${EXCHANGE}")...`);

    ch.consume(ENTREGA_QUEUE, (msg) => {
      if (!msg) return;

      try {
        const raw = msg.content.toString("utf-8");
        const event = JSON.parse(raw);

        //{ pedidoId, status, clienteId? }
        const pedidoId = Number(event.pedidoId ?? event.id);
        const status = String(event.status ?? event.estado ?? "").toUpperCase();

        pedidosMem.set(pedidoId, {
          pedidoId,
          status,
          clienteId: event.clienteId ?? null,
          updatedAt: Date.now()
        });

        salvarPedidosNoDiscoComDebounce();

        console.log("Evento recebido (ENTREGA):", event);
        ch.ack(msg);
      } catch (err) {
        console.error("Erro ao processar mensagem:", err.message);
        ch.nack(msg, false, false);
      }
    });
  } catch (e) {
    console.log("Entrega: não consegui conectar no RabbitMQ.");
    console.log("   Motivo:", e.message);
  }
}
carregarPedidosDoDisco();

app.listen(PORT, () => {
  console.log(`entrega-service rodando em http://localhost:${PORT}`);
  startRabbitConsumer();
});

process.on("SIGINT", () => {
  console.log("\n[encerrando] Salvando pedidos antes de sair...");
  salvarPedidosNoDiscoAgora();
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("\n[encerrando] Salvando pedidos antes de sair");
  salvarPedidosNoDiscoAgora();
  process.exit(0);
});