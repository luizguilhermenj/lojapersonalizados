# Artize Loja Modular

## Rodar localmente

```bash
npm ci
cp .env.example .env
node server.js
```

## Acesso administrativo

Use uma conta de administrador configurada no ambiente. Credenciais devem permanecer no gerenciador de segredos, fora da documentação e do frontend.

## Checkout e pedidos

- Para teste externo, configure um serviço de homologação separado, com credenciais de teste do Mercado Pago, `MP_SANDBOX=true` e `BASE_URL` apontando para o próprio serviço HTTPS. Use um comprador de teste do provedor.
- Configure `MP_WEBHOOK_SECRET` no ambiente do servidor com a assinatura da aplicação do Mercado Pago e selecione eventos de pagamento para `/api/payments/webhook`. Confira uma compra de teste, o retorno e a chegada do webhook antes de habilitar cobranças reais.
- Para Render Free, prepare o Neon e configure `STORE_DATA_BACKEND=neon`. A alternativa em disco exige um volume privado e persistente em `STORE_DATA_DIR` e um único processo gravador. Consulte [Migração dos dados da loja](#migração-dos-dados-da-loja-para-o-neon).
- Para criar ou atualizar o administrador, configure `STORE_ADMIN_EMAIL` e `STORE_ADMIN_PASSWORD` com uma senha forte de pelo menos 12 caracteres. A antiga credencial padrão está desabilitada. Os arquivos com dados da loja ficam fora do Git.
- O envio usa a [cotação oficial de PAC e SEDEX](docs/frete-correios.md) com as medidas dos volumes. Confirme os estados de pagamentos legados no Mercado Pago antes de processar pedidos antigos.

A suíte local usa `npm test`. Para incluir o fluxo no Chromium, execute `ARTIZE_BROWSER_TEST=true node --test test/checkout.test.js`. O cenário simula o Mercado Pago e não envia cobranças.

A galeria oferece prévia e compra por arte. A confirmação de quantidade ocorre no diálogo da própria página. O carrinho flutuante aparece quando há itens, e o armazenamento do navegador separa os carrinhos por conta. Ao entrar, os itens de visitante são incorporados ao carrinho da conta dentro dos limites por pedido.

## Aparência e Temas

O painel administrativo permite pré-visualizar, ativar e restaurar Artize Padrão, Natal, Páscoa e Dia das Mães manualmente. Natal e Páscoa incluem efeitos leves que respeitam movimento reduzido. A ativação no Render usa a conexão `DATABASE_URL` já existente; a prévia temporária do Color Studio não exige nova configuração. Arquivos locais continuam exclusivos de desenvolvimento. Consulte [configuração, persistência e testes](docs/gerenciador-temas.md).

## Artize Visual 2.0

Design system Mobile First, home, galeria progressiva com derivados WebP, painel responsivo e Motion dos quatro temas. Consulte o [registro de implementação e testes](docs/visual-2.0.md) para os seis pacotes, comandos de validação, métricas locais e limitações. O [gerenciador de temas e Neon](docs/gerenciador-temas.md) mantém a configuração existente.

Homologação autorizada: `feature/gerenciador-temas`, serviço `artize-homologacao`. Pushes nessa branch podem acionar Auto-Deploy; esta fase não publica em `main`. Os problemas críticos de segurança e integridade da auditoria permanecem pendentes antes da abertura comercial.

Refinamento da home: [carrossel mobile integrado aos temas](docs/banner-mobile.md), com comparação440→220px, swipe e controles acessíveis. Para atualizar a marcação inicial das categorias a partir do catálogo existente, execute `node scripts/sync-shell.mjs`.

## Artize Color Studio

O gerenciador em **Aparência e Temas** oferece 12 paletas, cores e glow por tema e prévia isolada. O botão **Salvar e aplicar paleta** grava as cores por tema e aplica à loja quando a estrutura JSONB está disponível. Sem essa estrutura, a ação fica desabilitada com uma explicação; nenhuma migração é executada automaticamente. [Documentação, persistência, testes e validação na homologação](docs/color-studio.md).

```bash
npm ci
npm test
# Chromium instalado; ajuste CHROMIUM_PATH se necessário para a suíte do Studio.
npm run test:studio:browser
npm run test:studio:apply
npm run test:studio:preview
npm run test:browser
npm run measure:studio
```

Não criar projetos/bancos Neon. A inspeção real, somente leitura, aguarda uma conexão identificada de homologação; qualquer migração exige autorização específica. Não alterar configurações do Render. [Fluxo de salvar/aplicar, SQL proposto, riscos, rollback e pendências](docs/color-studio-save-apply.md).

O novo fluxo parte de feature/gerenciador-temas e tem PR exclusivamente para essa branch. Após os testes, o responsável autorizou seu merge; isso pode acionar o Auto-Deploy existente da homologação. A migração Neon continua pendente de inspeção e autorização específica. O [roteiro anterior de prévia temporária](docs/color-studio-homologacao.md) registra a fase do PR #2 já integrado pelo responsável.

## Artes de Natal — persistência autorizada no Neon

Atualização: categorias e subcategorias agora são descobertas automaticamente em
`Artize/Canecas ceramicas`, incluindo Desenhos, Filmes e novas coleções. Após os
uploads, use **Sincronizar artes**. Leia [organização e nomes das pastas](docs/descoberta-automatica-artes.md).

O catálogo agora usa a tabela exclusiva `public.artize_cloudinary_arts` quando
`DATABASE_URL` está configurada. O proprietário autorizou criar essa tabela na
homologação. Nenhuma tabela existente é migrada. As credenciais Cloudinary ficam
somente no backend. A primeira importação ocorre no deploy, quando o catálogo
está vazio e as credenciais estão configuradas; depois use **Sincronizar artes**.
Detalhes, validação e limites: [sincronização durável](docs/artes-neon.md).

### Histórico: implementação inicial por JSON (substituída no Render)

Requer Node.js 20.9+ e as variáveis de ambiente `CLOUDINARY_CLOUD_NAME=etoqnuvw`,
`CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET`, com acesso de leitura à Admin API.
Configure-as no ambiente do backend; nunca envie segredos ao frontend ou ao Git.
O `.env.example` contém somente os nomes e valores públicos de referência.

No painel administrativo, **Sincronizar artes** consulta a pasta exata
`Artize/Canecas ceramicas/natal` por `resources/by_asset_folder`, sem assumir
prefixo no Public ID. A listagem percorre `next_cursor`, aceita somente imagens
e usa `secure_url` retornada pelo Cloudinary. O total de 59 imagens é referência,
não limite. Não há upload, exclusão ou edição no Cloudinary.

`GET /api/caneca-ceramica-arts` combina as 195 artes originais de
`public/data/caneca-ceramica-artes.json` com `data/cloudinary-arts.json`, criado
na primeira sincronização bem-sucedida. O JSON antigo em
`data/caneca-ceramica-arts.json` não participa dessa leitura. Não altere os IDs
existentes, inclusive `paes`. A sincronização usa `asset_id`, preserva registros
ausentes da resposta e IDs anteriores, bloqueia chamadas concorrentes no processo
e grava por arquivo temporário + rename somente após consultar todas as páginas.
Em falha, conserva o catálogo anterior. Metadados externos são escapados na galeria.

**Somente teste local:** é necessário um diretório `data/` gravável. Render Free
não garante persistência de arquivos escritos em runtime; os dados podem desaparecer
após reinício ou deploy. O bloqueio de concorrência pressupõe um único processo.
Não considerar produção pronta até definir armazenamento durável e concorrência
adequada a múltiplas instâncias. Não há acesso ou alteração no Neon nesta etapa.
A autorização posterior do proprietário permite merge e deploy de homologação, com as restrições descritas abaixo.

Consulta real de leitura durante a implementação: 59 imagens, 59 `asset_id` únicos,
incluindo `3_MOCKUPS`. Nenhum metadado real foi persistido ou versionado.

Validação: `node test/arts-sync.test.js` (fixtures isoladas, sem usar credenciais
reais ou alterar usuários/pedidos locais). Cobre paginação, duplicação, repetição,
preservação das 195 artes, falha entre páginas, concorrência e permissões HTTP.
Para conferir a conta real, sincronize com um usuário administrador e verifique a
contagem retornada e a categoria Natal; erros da API não expõem suas respostas.

### Pendência de segurança preexistente

A inspeção sem divulgação de valores encontrou `MP_ACCESS_TOKEN` não vazio no
`.env` já versionado. Trate-o como potencial segredo real. O arquivo foi retirado do versionamento atual na revisão, sem reescrever histórico. O proprietário deve avaliar revogação/rotação e remoção do histórico;
adicionar `.gitignore` não remove um arquivo já rastreado. Não copie esse valor
para issues, logs, commits ou PRs.

## Homologação após revisão do PR #5

A interface Natal está disponível para avaliação. A sincronização fica bloqueada
no Render (`RENDER=true`) e em `NODE_ENV=production`, inclusive por chamada direta
à API. O painel informa a indisponibilidade e mantém o botão desabilitado.
Nesses ambientes somente as 195 artes originais são servidas: não há promessa de
sincronização persistente. Esta entrega NÃO resolve armazenamento durável.
Render Free não permite disco persistente: https://render.com/docs/free.
A próxima etapa exige escolher armazenamento externo e validar sync → reinício →
catálogo preservado. Nenhuma alteração no Neon foi realizada ou autorizada.

Em desenvolvimento local, a sincronização por JSON permanece disponível para
testes em processo único. Arquivo corrompido ou IDs colidentes não removem as
artes originais da vitrine; a sincronização recusa sobrescrever o arquivo inválido.
Miniaturas Cloudinary usam tamanho reduzido e carregamento sob demanda; o preview
selecionado mantém a URL original.

O `.env` foi retirado do versionamento atual, sem reescrita de histórico. Isso
NÃO revoga a credencial potencialmente exposta. O proprietário deve coordenar
rotação/revogação no Mercado Pago, atualizar `MP_ACCESS_TOKEN` nas variáveis do
Render e avaliar limpeza do histórico separadamente. Checkout depende dessa
variável no ambiente; não restaurar o segredo no Git. Demais variáveis devem ser
configuradas conforme `.env.example`. Merge/deploy de homologação autorizado pelo
proprietário; produção continua dependente dessas pendências.

### Produção, rastreio e e-mail

- Em **Admin → Prazos de confecção**, informe de 1 a 90 dias úteis por produto, contados após a confirmação do pagamento. Campo vazio herda `STORE_PRODUCTION_DAYS`. Para um pedido com vários produtos, vale o maior prazo entre eles. Se algum item estiver sem prazo, a confecção fica a confirmar. O prazo confirmado fica salvo no pedido e o transporte é informado separadamente, a partir da postagem.
- No painel de pedidos, informe o código de rastreio ao atualizar o envio. O cliente vê a etapa do pedido e o link dos Correios na conta. Para retirada, a etapa de envio aparece como pronta para retirada.
- A confirmação de pagamento por e-mail usa `RESEND_API_KEY` e `STORE_EMAIL_FROM` com remetente verificado. A fila fica no diretório persistente da loja e usa o ID do pedido para evitar reenvio durante tentativas de recuperação. Ela envia apenas para compras em produção com pagamento confirmado pelo Mercado Pago. Teste com as credenciais e o remetente da operação antes da abertura.

As artes de relógios e squeezes usam o índice público incluído no deploy. Ao alterar as coleções no Cloudinary, atualize as URLs com `node --env-file=.env scripts/snapshot-product-arts.mjs` em um ambiente com acesso à API administrativa e publique o arquivo gerado.

### Preços e cupons

Em **Admin → Preços e cupons**, salve o preço de cada produto e crie ou edite cupons ativos. O cupom pode ser percentual (1 a 99%) ou um valor fixo em reais. Cada pedido aceita um cupom sobre os produtos. O frete continua com o valor cotado e o checkout exige um saldo positivo em cada unidade. Preços e cupons são salvos em `commerce.json` no diretório privado da loja. Inclua esse arquivo e `production-days.json` nos backups quando existirem. Alterações valem para novas compras. Os pedidos preservam o preço e o desconto confirmados.

### Personalização de canecas com imagem enviada

Caneca de Cerâmica e Caneca Chopp oferecem **Personalizar com minha arte**, além de **Adicionar um rosto à arte** no pop-up de compra de uma estampa. A prévia centraliza a imagem enviada automaticamente. É uma simulação visual, e a produção recebe a imagem tratada, a referência da estampa (quando houver) e os ajustes registrados no pedido.

O cliente pode montar a prévia como visitante e precisa entrar para enviar o arquivo e adicionar ao carrinho. São aceitos JPG, PNG e WebP estáticos, de até 6 MB e 25 megapixels. O servidor reprocessa a imagem para PNG sem metadados, com até 2400 px por lado. Os arquivos ficam privados em `customer-art/` dentro de `STORE_DATA_DIR`. Após o pedido, somente o comprador e a administração podem baixar o arquivo. Inclua esse diretório no backup da loja. No Render, habilite armazenamento persistente para receber arquivos em produção. Em sandbox, o upload pode ser testado em armazenamento temporário.


## Migração dos dados da loja para o Neon

1. Mantenha as cobranças reais desativadas. Em uma janela sem escritas, faça um backup privado da pasta operacional do serviço que contém `users.json`, `orders.json`, `sessions.json`, `production-days.json`, `commerce.json` e `customer-art/`, quando existentes. Use a pasta indicada por `STORE_DATA_DIR` ou a pasta `data/` da instância que recebeu os dados. Confirme a origem do backup antes de redeployar uma instância com disco efêmero. Preserve os arquivos e as variáveis do Render fora do Git.
2. Separe uma branch ou banco Neon para ensaiar o procedimento. Disponibilize a URL do banco de destino como `DATABASE_URL` no ambiente do processo e execute `node scripts/migrate-store-to-neon.mjs /caminho/do/backup`. Em uma loja nova, o argumento `--empty` permite iniciar coleções ausentes, inclusive usuários, pedidos e sessões. A importação cria duas tabelas específicas da operação da loja, em uma transação. Se executada novamente, preserva chaves já existentes no Neon. Leve um backup final antes da primeira importação no banco definitivo. Se o destino já contém dados diferentes, reconcilie-os antes da troca.
3. Configure a mesma `DATABASE_URL` e `STORE_DATA_BACKEND=neon` no Render. Mantenha as outras variáveis de catálogo, frete, admin e produção no ambiente. Temas e catálogo continuam usando as tabelas próprias que já existiam.
4. Confira `storeData.backend` em `/api/health`, valide sessões, pedidos antigos, preço, cupom, prazo e download de arte. Reinicie o serviço e repita a conferência antes de ativar a cobrança real. Use o banco como fonte oficial após a troca. Reverter ao backend local requer antes exportar as escritas feitas depois da migração.

A primeira versão guarda as artes privadas sanitizadas em uma tabela separada no Neon para preservar os arquivos entre deploys sem exigir outro serviço. Monitore a cota conforme o volume de imagens cresce. As coleções de dados operacionais usam JSONB com controle de revisão para impedir que gravações simultâneas sobrescrevam umas às outras. As variáveis de ambiente e os segredos continuam gerenciados no Render.

## Aviso interno de venda

Para receber um aviso separado da confirmação do cliente, configure `STORE_SALES_EMAIL_TO` no Render com a caixa da loja. Os dois envios usam `RESEND_API_KEY`, `STORE_EMAIL_FROM` com domínio verificado no Resend e `BASE_URL` HTTPS. O aviso interno entra na fila durável ao aprovar um novo pagamento real e inclui os dados do pedido e da entrega. Artes privadas são consultadas no painel autenticado.
