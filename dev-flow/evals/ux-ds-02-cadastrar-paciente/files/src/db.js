import Database from 'better-sqlite3';

export const db = new Database('sorriso.db');

// Esquema do banco. Datas em ISO-8601, horário de America/Sao_Paulo.
db.exec(`
  CREATE TABLE IF NOT EXISTS pacientes (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT NOT NULL, nascimento TEXT);
  CREATE TABLE IF NOT EXISTS dentistas (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cro TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS consultas (
    id INTEGER PRIMARY KEY,
    paciente_id INTEGER NOT NULL REFERENCES pacientes(id),
    dentista_id INTEGER NOT NULL REFERENCES dentistas(id),
    inicio TEXT NOT NULL,
    duracao_min INTEGER NOT NULL DEFAULT 30,
    valor_centavos INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('agendada', 'confirmada', 'cancelada', 'faltou')),
    confirmada_em TEXT
  );
`);
