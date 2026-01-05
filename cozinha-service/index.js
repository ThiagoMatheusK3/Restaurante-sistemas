const express = require("express");
const path = require("path");
const axios = require("axios");
const amqp = require("amqplib");
const app = express();
const fs = require("fs");

app.use(express.json());

// CONFIG 
const PORT = 8081;
const PEDIDOS_API = "http://localhost:8080"; // serviço Java
const RABBIT_URL = "amqp://guest:guest@localhost:5672";

// CONTRATO
const EXCHANGE = "pedido.exchange";
const COZINHA_QUEUE = "pedido.cozinha";
const COZINHA_ROUTING_KEY = "pedido.cozinha";

// BANCO” EM MEMÓRIA
const pedidosMem = new Map(); // {pedidoId, status, clienteId?, updatedAt}

const DIRETORIO_DADOS = path.join(__dirname, "data");
const ARQUIVO_PEDIDOS = path.join(DIRETORIO_DADOS, "pedidos.json");


function garantirDiretorioDados() {
  if (!fs.existsSync(DIRETORIO_DADOS)) {
    fs.mkdirSync(DIRETORIO_DADOS, { recursive: true });
  }
}

// verifica se dois timestamps são do mesmo dia (local)
function ehMesmoDiaLocal(tsA, tsB) {
  const a = new Date(tsA);
  const b = new Date(tsB);

  return a.getFullYear() === b.getFullYear() &&
         a.getMonth() === b.getMonth() &&
         a.getDate() === b.getDate();
}

// 
function removerPedidosForaDoDia() {
  const agora = Date.now();

  for (const [pedidoId, pedido] of pedidosMem.entries()) {
    if (!pedido?.updatedAt || !ehMesmoDiaLocal(pedido.updatedAt, agora)) {
      pedidosMem.delete(pedidoId);
    }
  }
}

//
function carregarPedidosDoDisco() {
  try {
    garantirDiretorioDados();

    if (!fs.existsSync(ARQUIVO_PEDIDOS)) return;

    const conteudo = fs.readFileSync(ARQUIVO_PEDIDOS, "utf-8");
    if (!conteudo.trim()) return;

    const lista = JSON.parse(conteudo); // espera um array
    if (!Array.isArray(lista)) return;

    pedidosMem.clear();

    for (const pedido of lista) {
      if (!pedido || pedido.pedidoId == null) continue;
      pedidosMem.set(Number(pedido.pedidoId), pedido);
    }

    // 
    removerPedidosForaDoDia();

    console.log(`[persistência] ${pedidosMem.size} pedidos carregados do disco`);
  } catch (erro) {
    console.log("[persistência] erro ao carregar pedidos:", erro.message);
  }
}


let temporizadorSalvar = null;

function salvarPedidosNoDiscoComDebounce() {
  garantirDiretorioDados();
  clearTimeout(temporizadorSalvar);

  temporizadorSalvar = setTimeout(() => {
    try {
      const lista = Array.from(pedidosMem.values());

      const arquivoTemporario = ARQUIVO_PEDIDOS + ".tmp";
      fs.writeFileSync(
        arquivoTemporario,
        JSON.stringify(lista, null, 2),
        "utf-8"
      );
      fs.renameSync(arquivoTemporario, ARQUIVO_PEDIDOS);
    } catch (erro) {
      console.log("[persistência] erro ao salvar pedidos:", erro.message);
    }
  }, 150);
}

//  FRONT 
app.use(express.static(path.join(__dirname, "public")));
app.get("/", (req, res) => res.redirect("/home.html"));

//  API DA COZINHA 
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "cozinha-service", time: new Date().toISOString() });
});

// Lista pedidos via RabbitMQ
app.get("/api/pedidos", (req, res) => {
  const arr = Array.from(pedidosMem.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  res.json(arr);
});

// Consulta detalhes do pedido
app.get("/api/pedidos/:id", async (req, res) => {
  try {
    const r = await axios.get(`${PEDIDOS_API}/pedidos/${req.params.id}`);
    res.json(r.data);
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao buscar no Pedido Service", details: e.message });
  }
});

// Ação: iniciar preparo 
app.post("/api/pedidos/:id/iniciar", async (req, res) => {
  try {
    await axios.put(`${PEDIDOS_API}/pedidos/${req.params.id}/iniciar`);
    res.json({ ok: true, pedidoId: Number(req.params.id), status: "EM_PREPARO" });
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao iniciar preparo", details: e.message });
  }
});

// Ação: marcar pronto 
app.post("/api/pedidos/:id/pronto", async (req, res) => {
  try {
    await axios.put(`${PEDIDOS_API}/pedidos/${req.params.id}/finalizar`);
    res.json({ ok: true, pedidoId: Number(req.params.id), status: "PRONTO" });
  } catch (e) {
    const status = e.response?.status || 500;
    res.status(status).json({ error: "Falha ao marcar pronto", details: e.message });
  }

  
});
app.post("/api/pedidos/limpar", (req, res) => {
  pedidosMem.clear();
  salvarPedidosNoDiscoComDebounce();
  res.json({ ok: true, cleared: true });
});

// = RabbitMQ Consumer
async function startRabbitConsumer() {
  try {
    const conn = await amqp.connect(RABBIT_URL);
    const ch = await conn.createChannel();

    // garante exchange/fila/bind
    await ch.assertExchange(EXCHANGE, "direct", { durable: true });
    await ch.assertQueue(COZINHA_QUEUE, { durable: true });
    await ch.bindQueue(COZINHA_QUEUE, EXCHANGE, COZINHA_ROUTING_KEY);

    console.log(`Cozinha ouvindo fila "${COZINHA_QUEUE}" (exchange "${EXCHANGE}")...`);

    ch.consume(COZINHA_QUEUE, (msg) => {
      if (!msg) return;

      try {
        const raw = msg.content.toString("utf-8");
        const event = JSON.parse(raw);

        // { pedidoId, status, clienteId? }
        const pedidoId = Number(event.pedidoId);
        const status = String(event.status || "").toUpperCase();

        pedidosMem.set(pedidoId, {
          pedidoId,
          status,
          clienteId: event.clienteId ?? null,
          updatedAt: Date.now()
        });
        
        salvarPedidosNoDiscoComDebounce();

        console.log("Evento recebido:", event);
        ch.ack(msg);
      } catch (err) {
        console.error("Erro ao processar mensagem:", err.message);
      
        ch.nack(msg, false, false);
      }
    });
  } catch (e) {
    console.log("Não consegui conectar no RabbitMQ agora. A cozinha ainda funciona por consulta manual.");
    console.log("   Motivo:", e.message);
  }
}

carregarPedidosDoDisco();

app.listen(PORT, () => {
  console.log(`cozinha-service rodando em http://localhost:${PORT}`);
  startRabbitConsumer();
});