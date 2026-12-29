-- Dinheiro sempre em centavos (inteiro). Datas sempre 'AAAA-MM-DD' no horário local do usuário.
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('prep', 'ready', 'sold')),
  purchase_price INTEGER NOT NULL CHECK (purchase_price >= 0),
  purchase_date TEXT NOT NULL,
  target_price INTEGER CHECK (target_price >= 0),
  sold_price INTEGER CHECK (sold_price >= 0),
  sold_date TEXT,
  created_at INTEGER NOT NULL,
  CHECK ((status = 'sold') = (sold_price IS NOT NULL AND sold_date IS NOT NULL))
);
CREATE TABLE costs (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX costs_item ON costs(item_id);
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);
CREATE INDEX photos_item ON photos(item_id);
-- deposit = dinheiro que você colocou; withdraw = que você tirou; expense = despesa geral (reduz o lucro)
CREATE TABLE cash (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw', 'expense')),
  description TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE auth (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, key_hash TEXT NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE login_attempts (ip TEXT PRIMARY KEY, fails INTEGER NOT NULL, last_at INTEGER NOT NULL);
