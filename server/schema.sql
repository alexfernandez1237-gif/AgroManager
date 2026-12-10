-- AgroManager — base de datos del servidor.
-- Los datos de la empresa se guardan en el navegador; el servidor sólo guarda lo de ARCA
-- (tickets de acceso y registro de comprobantes pedidos).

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
