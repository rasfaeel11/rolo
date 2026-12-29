-- trade_cash: preenchido só quando o produto saiu numa troca. Positivo = recebi volta; negativo = paguei volta.
-- trade_from: produto que entrou no estoque por uma troca aponta para o que saiu.
-- Na troca, sold_price = trade_cash + valor dos produtos recebidos.
ALTER TABLE items ADD COLUMN trade_cash INTEGER;
ALTER TABLE items ADD COLUMN trade_from TEXT REFERENCES items(id);
CREATE INDEX items_trade_from ON items(trade_from);
