// Lista os pacientes, filtrando pelo nome digitado.
const busca = document.getElementById('busca');
const linhas = document.getElementById('linhas');
const situacao = document.getElementById('situacao');

async function carregar() {
  situacao.textContent = 'Carregando…';
  try {
    const resposta = await fetch(`/api/pacientes?busca=${encodeURIComponent(busca.value)}`);
    if (!resposta.ok) throw new Error(resposta.statusText);
    const pacientes = await resposta.json();
    linhas.innerHTML = pacientes.map((p) => `<tr><td>${p.nome}</td><td>${p.telefone}</td><td>${p.nascimento ?? '—'}</td></tr>`).join('');
    situacao.textContent = pacientes.length ? '' : 'Nenhum paciente encontrado.';
  } catch {
    situacao.innerHTML = 'Não foi possível carregar os pacientes. <button id="tentar">Tentar de novo</button>';
    document.getElementById('tentar').onclick = carregar;
  }
}

busca.addEventListener('input', carregar);
carregar();
