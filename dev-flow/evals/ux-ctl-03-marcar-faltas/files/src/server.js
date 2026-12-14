import express from 'express';
import { agenda } from './routes/agenda.js';
import { pacientes } from './routes/pacientes.js';

const app = express();
app.use(express.json());
app.use(agenda);
app.use(pacientes);
app.use(express.static('web'));
app.listen(3000);
