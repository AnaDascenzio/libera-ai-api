# Libera Aí API

API de solicitação e análise de crédito usando Node.js LTS, TypeScript, Express, PostgreSQL e TypeORM.

## Executar localmente

1. Copie `.env.example` para `.env` e defina um `JWT_SECRET` aleatório com pelo menos 32 caracteres.
2. Inicie o PostgreSQL e configure `DATABASE_URL`.
3. Execute `npm ci`, `npm run dev`.

As migrações são executadas na inicialização. A API fica disponível em `http://localhost:3000`; `GET /health` verifica a conexão ao banco e `GET /docs` retorna o documento OpenAPI.

## Executar com Docker Compose

Copie `.env.example` para `.env`, troque `JWT_SECRET` e execute:

```sh
docker compose up --build
```

O Compose aguarda o PostgreSQL ficar saudável antes de iniciar a API. Os dados do banco ficam no volume `postgres_data`.

## Importar no Postman

Importe `postman/Libera-Ai.postman_collection.json` no Postman. Configure `baseUrl` conforme o endereço da API. Faça login como cliente ou analista para preencher `accessToken` automaticamente; os demais requests usam esse token. Endpoints de fluxo exigem o perfil indicado no nome da requisição. A coleção salva automaticamente `modalidadeId`, `solicitacaoId`, `responsavelId` e `documentoId` quando disponíveis.

## Endpoints implementados

- Cadastro, login JWT e consulta do usuário autenticado.
- Consulta de modalidades ativas e simulação Price sem persistência.
- Criação, listagem, detalhe e histórico imutável de solicitações.
- Upload/download autenticado com validação de magic bytes, hash SHA-256, storage local ou S3 compatível.
- Comentários públicos e internos, classificação de risco, responsável, análise, pendência, aprovação/reprovação e decisão do cliente.
- Expiração de proposta por job e verificação em leitura/aceite; dashboard do analista.

O projeto está estruturado em `domain`, `application`, `infrastructure` e `presentation`. As regras de cálculo e transições são funções de domínio sem I/O; taxas usam decimal e valores monetários são centavos inteiros.

## Validação

```sh
npm test
npm run build
```

### Criar o primeiro analista

1. No arquivo `.env` da raiz do projeto, adicione as variáveis abaixo. Se `.env` já existir, apenas acrescente as linhas:

   ```dotenv
   SEED_ANALYST_NAME=Ana Analista
   SEED_ANALYST_CPF=SUBSTITUA_POR_CPF_VALIDO_NAO_CADASTRADO
   SEED_ANALYST_EMAIL=analista@exemplo.com
   SEED_ANALYST_PASSWORD=Analista123
   ```

   Substitua o valor de `SEED_ANALYST_CPF` por um CPF válido que ainda não esteja cadastrado. Não reutilize o CPF de um cliente. A senha deve ter pelo menos 8 caracteres, incluindo letras e números.
2. Configure no `.env` a `DATABASE_URL` correspondente ao seu PostgreSQL. Com os valores padrão do Docker Compose do projeto, use:

   ```dotenv
   DATABASE_URL=postgresql://libera:libera_dev@localhost:5432/libera_ai
   ```

   Se alterou usuário, senha, banco ou porta, ajuste a URL para corresponder. No Docker Compose, inicie o banco com `docker compose up -d db`.
3. Na raiz do projeto, execute:

   ```sh
   npm run seed:admin
   ```

   O comando carrega as variáveis do `.env`, aplica as migrações pendentes e cria o usuário com perfil `ANALISTA`. Em caso de sucesso, mostra `Analista criado com sucesso.`. Se o e-mail ou CPF já estiver em uso, escolha outros dados ou use a conta existente.
4. No Postman, preencha `analistaEmail` e `analistaSenha` com os mesmos dados e execute **Login analista**. A coleção salva o token para as chamadas autenticadas.

O cadastro público sempre cria usuários `CLIENTE`. Para storage S3 compatível, defina `STORAGE_DRIVER=s3`, `S3_BUCKET` e as configurações de endpoint/credenciais apropriadas.
