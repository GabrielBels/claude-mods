import { Router } from 'express';
import { db } from '../db.js';

export const pacientes = Router();

// Pacientes cujo nome contém o texto buscado, em ordem alfabética.
pacientes.get('/api/pacientes', (req, res) => {
  const busca = `%${req.query.busca ?? ''}%`;
  res.json(db.prepare('SELECT id, nome, telefone, nascimento FROM pacientes WHERE nome LIKE ? ORDER BY nome').all(busca));
});
