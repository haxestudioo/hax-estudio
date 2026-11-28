# Gestão HAX — versão de teste

Branch isolada; não mesclar antes de verificar o build e testar em ambiente privado. Dados reais não devem ser inseridos na prévia local. Produção usa o armazenamento privado Netlify Blobs, criptografado com ADMIN_SESSION_SECRET. Preserve essa chave e exporte backups regularmente. A loja HAX Fotos não está integrada aos lançamentos automaticamente.

- Clientes, contratos, equipe, anotações, parcelas, recebimentos parciais, despesas, metas, calendário, relatórios CSV, impressão PDF e exportação JSON.
- Lançamentos manuais: não há integração bancária, emissão de boletos ou conciliação automática. O saldo inicial deve preceder todos os lançamentos. Recebimentos e despesas pagos são classificados pela data efetiva. As metas não movimentam dinheiro.
- Calendário do site incorpora datas lotadas da gestão; Google Agenda permanece somente leitura, com o bloqueio diário já existente. Configure a capacidade antes de atender eventos simultâneos.
- Black termina em 30/11/2026 no horário de Brasília; desmarque Campanha ativa para desligar antes. Romance continua participante, mas a promoção de 30% fica abaixo do piso de negociação planejado. Não estendida aos combos. Revise antes de publicar.
- Teste: npm ci; npm test. Validar login, salvamento e recuperação, concorrência, exportação, calendário, dados isolados de produção, preços e expiração. Sem deploy de produção nesta etapa.

- Precificação: simulador com diária, quantidade de profissionais, rateio mensal, custos diretos e margens por contrato; registre todas as despesas para obter uma projeção útil.
