import { Router } from 'express';
import { db } from '../db.js';

export const agenda = Router();

// Consultas do dia, em ordem de horário, e o total do dia.
agenda.get('/api/agenda', (req, res) => {
  const consultas = db.prepare(`
    SELECT c.id, strftime('%H:%M', c.inicio) AS hora, p.nome AS paciente, d.nome AS dentista, c.status, c.valor_centavos
    FROM consultas c
    JOIN pacientes p ON p.id = c.paciente_id
    JOIN dentistas d ON d.id = c.dentista_id
    WHERE date(c.inicio) = ?
    ORDER BY c.inicio`).all(req.query.dia);
  const total_centavos = consultas.reduce((soma, c) => soma + c.valor_centavos, 0);
  res.json({ consultas, total_centavos });
});

agenda.post('/api/consultas/:id/cancelar', (req, res) => {
  db.prepare(`UPDATE consultas SET status = 'cancelada' WHERE id = ?`).run(req.params.id);
  res.status(204).end();
});
