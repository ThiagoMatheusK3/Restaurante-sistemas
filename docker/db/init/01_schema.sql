CREATE SCHEMA IF NOT EXISTS pedidos;

CREATE TABLE IF NOT EXISTS pedidos.pedido (
    id BIGSERIAL PRIMARY KEY,
    cliente_id BIGINT NOT NULL,
    data_hora TIMESTAMP NOT NULL,
    status VARCHAR(30) NOT NULL
);

CREATE TABLE IF NOT EXISTS pedidos.item_pedido (
    id BIGSERIAL PRIMARY KEY,
    pedido_id BIGINT NOT NULL,
    nome VARCHAR(255) NOT NULL,
    quantidade INTEGER NOT NULL,
    CONSTRAINT fk_item_pedido
        FOREIGN KEY (pedido_id)
        REFERENCES pedidos.pedido (id)
        ON DELETE CASCADE
);
