# Arquitetura

## Visão Geral

{{Um parágrafo: o que é o sistema, seu formato (monólito, serviços, serverless), onde roda e onde ficam as regras de negócio.}}

## Contexto do Sistema

{{Usuários e sistemas externos e como cada um conversa com este sistema. Um diagrama Mermaid C4Context ou flowchart é bem-vindo.}}

## Componentes

{{Cada unidade implantável ou módulo principal: responsabilidade, caminho no repositório e do que depende.}}

## Modelo de Dados

{{Entidades principais e relacionamentos, onde os dados ficam e quem pode ler ou escrever. Aponte o schema ou a pasta de migrações em vez de copiar.}}

## Integrações

{{Cada serviço externo: finalidade, protocolo, forma de autenticação, tratamento de falha e onde fica o código cliente.}}

## Implantação

{{Ambientes, como o código chega a cada um, quem pode implantar e de onde vêm configurações e segredos (só os nomes, nunca os valores).}}

## Aspectos Transversais

{{Só os que existem aqui: autenticação e autorização, tratamento de erros, logs e monitoramento, jobs em segundo plano, cache, internacionalização.}}
