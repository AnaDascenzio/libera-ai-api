import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1710000000000 implements MigrationInterface {
  name = 'InitialSchema1710000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      CREATE TABLE usuarios (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        nome varchar(120) NOT NULL,
        cpf char(11) NOT NULL UNIQUE,
        email varchar(254) NOT NULL,
        senha_hash varchar(255) NOT NULL,
        perfil varchar(16) NOT NULL CHECK (perfil IN ('CLIENTE', 'ANALISTA', 'SISTEMA')),
        ativo boolean NOT NULL DEFAULT true,
        criado_em timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX uq_usuarios_email_lower ON usuarios (lower(email));

      CREATE TABLE modalidades (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        codigo varchar(30) NOT NULL UNIQUE,
        nome varchar(120) NOT NULL,
        taxa_mensal numeric(7,4) NOT NULL CHECK (taxa_mensal >= 0),
        valor_min_centavos bigint NOT NULL CHECK (valor_min_centavos > 0),
        valor_max_centavos bigint NOT NULL CHECK (valor_max_centavos >= valor_min_centavos),
        prazo_min integer NOT NULL CHECK (prazo_min > 0),
        prazo_max integer NOT NULL CHECK (prazo_max >= prazo_min),
        ativa boolean NOT NULL DEFAULT true
      );

      CREATE TABLE solicitacoes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        cliente_id uuid NOT NULL REFERENCES usuarios(id),
        modalidade_id uuid NOT NULL REFERENCES modalidades(id),
        valor_solicitado_centavos bigint NOT NULL CHECK (valor_solicitado_centavos > 0),
        prazo integer NOT NULL CHECK (prazo > 0),
        finalidade varchar(500) NOT NULL,
        renda_mensal_centavos bigint NOT NULL CHECK (renda_mensal_centavos > 0),
        taxa_mensal_simulada numeric(7,4) NOT NULL,
        parcela_simulada_centavos bigint NOT NULL,
        custo_total_simulado_centavos bigint NOT NULL,
        comprometimento_excedido boolean NOT NULL,
        status varchar(32) NOT NULL CHECK (status IN (
          'SOLICITADA', 'EM_ANALISE', 'PENDENTE_DOCUMENTACAO', 'APROVADA',
          'REPROVADA', 'CONTRATADA', 'CANCELADA'
        )),
        nivel_risco varchar(16),
        responsavel_id uuid REFERENCES usuarios(id),
        versao integer NOT NULL DEFAULT 1,
        criado_em timestamptz NOT NULL DEFAULT now(),
        atualizado_em timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_solicitacoes_cliente ON solicitacoes(cliente_id);
      CREATE INDEX idx_solicitacoes_status ON solicitacoes(status);
      CREATE INDEX idx_solicitacoes_modalidade ON solicitacoes(modalidade_id);
      CREATE INDEX idx_solicitacoes_responsavel ON solicitacoes(responsavel_id);

      CREATE TABLE historico_status (
        id bigserial PRIMARY KEY,
        solicitacao_id uuid NOT NULL REFERENCES solicitacoes(id),
        status_anterior varchar(32),
        status_novo varchar(32) NOT NULL,
        usuario_id uuid NOT NULL REFERENCES usuarios(id),
        observacao varchar(2000),
        criado_em timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_historico_solicitacao_data
        ON historico_status(solicitacao_id, criado_em);

      CREATE FUNCTION reject_history_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'historico_status is append-only';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER historico_status_immutable
        BEFORE UPDATE OR DELETE ON historico_status
        FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER historico_status_no_truncate
        BEFORE TRUNCATE ON historico_status
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();

      INSERT INTO modalidades
        (codigo, nome, taxa_mensal, valor_min_centavos, valor_max_centavos, prazo_min, prazo_max)
      VALUES
        ('PESSOAL', 'Empréstimo pessoal', 2.0000, 50000, 5000000, 6, 48),
        ('CONSIGNADO', 'Crédito consignado', 1.5000, 100000, 10000000, 12, 84),
        ('VEICULO', 'Financiamento de veículo', 1.4000, 500000, 15000000, 12, 60),
        ('MEI', 'Capital de giro MEI', 1.8000, 100000, 3000000, 6, 36),
        ('IMOVEL', 'Crédito com garantia de imóvel', 1.1000, 3000000, 50000000, 24, 180);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE historico_status;
      DROP FUNCTION reject_history_mutation();
      DROP TABLE solicitacoes;
      DROP TABLE modalidades;
      DROP TABLE usuarios;
    `);
  }
}
