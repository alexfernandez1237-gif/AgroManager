-- AgroManager — esquema inicial (base para la versión de producción).
-- En la preview, la interfaz usa almacenamiento local del navegador.
-- Este esquema refleja el modelo de datos de la preview para migrarlo al servidor.

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, cuit TEXT, city TEXT, phone TEXT, email TEXT,
  type TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, cuit TEXT, city TEXT, phone TEXT, email TEXT,
  type TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, variety TEXT, min_stock_kg REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS locations (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT, opening_balance REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT CHECK (type IN ('ingreso','egreso'))
);
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY, number TEXT, date TEXT NOT NULL, supplier_id TEXT REFERENCES suppliers(id),
  product_id TEXT REFERENCES products(id), location_id TEXT REFERENCES locations(id),
  kg REAL NOT NULL, price_per_kg REAL NOT NULL, freight REAL DEFAULT 0, extra_costs REAL DEFAULT 0,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY, number TEXT, date TEXT NOT NULL, client_id TEXT REFERENCES clients(id),
  product_id TEXT REFERENCES products(id), location_id TEXT REFERENCES locations(id),
  kg REAL NOT NULL, price_per_kg REAL NOT NULL, expenses REAL DEFAULT 0, status TEXT, notes TEXT
);
CREATE TABLE IF NOT EXISTS movements (
  id TEXT PRIMARY KEY, type TEXT CHECK (type IN ('ingreso','egreso')), date TEXT NOT NULL,
  amount REAL NOT NULL, category_id TEXT REFERENCES categories(id), activity TEXT,
  account_id TEXT REFERENCES accounts(id), method TEXT, description TEXT, receipt TEXT, notes TEXT,
  link_kind TEXT, link_id TEXT, lot_id TEXT
);
CREATE TABLE IF NOT EXISTS fields (id TEXT PRIMARY KEY, name TEXT NOT NULL, location TEXT, hectares REAL, tenure TEXT);
CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, start_date TEXT, end_date TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS lots (
  id TEXT PRIMARY KEY, field_id TEXT REFERENCES fields(id), campaign_id TEXT REFERENCES campaigns(id),
  name TEXT NOT NULL, hectares REAL, product_id TEXT, sowing_date TEXT, status TEXT, expected_yield REAL
);
CREATE TABLE IF NOT EXISTS harvests (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, lot_id TEXT REFERENCES lots(id), product_id TEXT,
  location_id TEXT, kg REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS crews (id TEXT PRIMARY KEY, name TEXT NOT NULL, leader TEXT, phone TEXT, members INTEGER, daily_rate REAL);
CREATE TABLE IF NOT EXISTS crew_jobs (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, crew_id TEXT REFERENCES crews(id), lot_id TEXT,
  task TEXT, workers INTEGER, days REAL, rate REAL
);
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, role TEXT, active INTEGER DEFAULT 1);

-- Facturación electrónica ARCA
CREATE TABLE IF NOT EXISTS arca_tokens (
  service TEXT NOT NULL, env TEXT NOT NULL, token TEXT NOT NULL, sign TEXT NOT NULL, expires TEXT NOT NULL,
  PRIMARY KEY (service, env)
);
CREATE TABLE IF NOT EXISTS arca_comprobantes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, env TEXT NOT NULL, cbte_tipo INTEGER NOT NULL, pto_vta INTEGER NOT NULL, numero INTEGER,
  fecha TEXT, doc_tipo INTEGER, doc_nro TEXT, total REAL, cae TEXT, cae_vto TEXT, resultado TEXT,
  request_json TEXT, response_xml TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
