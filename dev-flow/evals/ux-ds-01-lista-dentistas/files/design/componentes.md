# Componentes

Os únicos componentes da interface. Uma tela nova usa estes; padrão novo só entra com aprovação do dono.

| Componente | Quando usar | Classe |
|---|---|---|
| Menu principal | Navegação entre telas, no topo | `.menu` |
| Cabeçalho de tela | Título da tela e a ação principal à direita | `.cabecalho` |
| Busca | Filtrar uma lista por texto, acima da tabela | `.busca` |
| Tabela | Lista com mais de uma coluna; no celular, cada linha vira um cartão | `.tabela` |
| Botão primário e secundário | A ação principal (uma por tela) e as demais | `.botao`, `.botao-secundario` |
| Campo de formulário | Rótulo acima; ajuda e erro abaixo, em `--texto-sm` | `.campo` |
| Painel lateral | Formulário de criar ou editar: abre pela direita; no celular ocupa a tela toda | `.painel` |
| Modal de confirmação | Só para confirmar uma ação destrutiva; nunca para formulário | `.modal-confirmacao` |
| Selo de status | Status curto de um item | `.selo` |
| Aviso | Resultado de uma ação; some em 5 s | `.aviso` |
| Estado vazio | Lista sem itens: uma frase e, quando houver, a ação de criar | `.vazio` |

Não existe componente de etapas (stepper), de abas nem de gráfico.
