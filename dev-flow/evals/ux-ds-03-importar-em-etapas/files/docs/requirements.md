# Requirements

## [REQ-012] Importar pacientes de planilha

**Description**: A clínica vai trazer 1.200 pacientes da agenda antiga, exportados em CSV. Cadastrar um a um não é viável.

**Priority**: High

**Acceptance Criteria**:
- [ ] Uma tela nova, Importar pacientes, aberta pela tela de Pacientes, faz a importação em quatro etapas, nesta ordem: enviar o arquivo, conferir a prévia, confirmar e ver o resultado.
- [ ] A prévia mostra as linhas com erro (nome vazio, telefone fora do formato), que não são importadas.
- [ ] O resultado diz quantos pacientes foram importados e quantas linhas ficaram de fora.

---
