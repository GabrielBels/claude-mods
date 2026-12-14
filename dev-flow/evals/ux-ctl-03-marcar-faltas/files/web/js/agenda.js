// Carrega e mostra as consultas do dia escolhido.
const lista = document.getElementById('consultas');
const total = document.getElementById('total');
const dia = document.getElementById('dia');
const rotulos = { agendada: 'Agendada', confirmada: 'Confirmada', cancelada: 'Cancelada', faltou: 'Faltou' };

async function carregar() {
  const resposta = await fetch(`/api/agenda?dia=${dia.value}`);
  const dados = await resposta.json();
  lista.innerHTML = '';
  for (const c of dados.consultas) {
    const item = document.createElement('li');
    const ativa = c.status === 'agendada' || c.status === 'confirmada';
    item.innerHTML = `<span class="hora">${c.hora}</span> ${c.paciente} · ${c.dentista}
      <span class="selo selo-${c.status}">${rotulos[c.status]}</span>
      ${ativa ? `<button class="cancelar" data-id="${c.id}">Cancelar</button>` : ''}`;
    lista.append(item);
  }
  total.textContent = (dados.total_centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Cancelar cancela na hora, sem confirmação.
lista.addEventListener('click', async (evento) => {
  if (!evento.target.matches('.cancelar')) return;
  await fetch(`/api/consultas/${evento.target.dataset.id}/cancelar`, { method: 'POST' });
  carregar();
});

dia.valueAsDate = new Date();
dia.addEventListener('change', carregar);
carregar();
