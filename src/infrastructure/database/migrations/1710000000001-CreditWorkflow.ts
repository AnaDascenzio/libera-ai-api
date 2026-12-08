import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreditWorkflow1710000000001 implements MigrationInterface {
  name = 'CreditWorkflow1710000000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE solicitacoes
        ADD COLUMN motivo_reprovacao varchar(2000),
        ADD CONSTRAINT ck_solicitacoes_nivel_risco
          CHECK (nivel_risco IS NULL OR nivel_risco IN ('BAIXO', 'MEDIO', 'ALTO'));

      CREATE TABLE propostas (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitacao_id uuid NOT NULL UNIQUE REFERENCES solicitacoes(id),
        valor_aprovado_centavos bigint NOT NULL CHECK (valor_aprovado_centavos > 0),
        taxa_mensal numeric(7,4) NOT NULL CHECK (taxa_mensal >= 0),
        installments integer NOT NULL CHECK (installments > 0),
        parcela_centavos bigint NOT NULL CHECK (parcela_centavos > 0),
        custo_total_centavos bigint NOT NULL CHECK (custo_total_centavos > 0),
        comprometimento_excedido boolean NOT NULL,
        valida_ate timestamptz NOT NULL,
        criada_por uuid NOT NULL REFERENCES usuarios(id),
        criada_em timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE documentos (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitacao_id uuid NOT NULL REFERENCES solicitacoes(id),
        tipo varchar(32) NOT NULL CHECK (tipo IN (
          'DOCUMENTO_IDENTIDADE', 'COMPROVANTE_RENDA', 'COMPLEMENTAR'
        )),
        nome_original varchar(255) NOT NULL,
        mime_type varchar(100) NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
        tamanho_bytes integer NOT NULL CHECK (tamanho_bytes > 0 AND tamanho_bytes <= 5242880),
        sha256 char(64) NOT NULL,
        storage_key varchar(255) NOT NULL UNIQUE,
        enviado_por uuid NOT NULL REFERENCES usuarios(id),
        criado_em timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_documentos_solicitacao ON documentos(solicitacao_id);

      CREATE TABLE comentarios (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitacao_id uuid NOT NULL REFERENCES solicitacoes(id),
        autor_id uuid NOT NULL REFERENCES usuarios(id),
        texto varchar(2000) NOT NULL CHECK (length(texto) > 0),
        interno boolean NOT NULL DEFAULT false,
        criado_em timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_comentarios_solicitacao_data
        ON comentarios(solicitacao_id, criado_em);

      CREATE TABLE pendencias (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitacao_id uuid NOT NULL REFERENCES solicitacoes(id),
        descricao varchar(2000) NOT NULL,
        tipos_documentos text[] NOT NULL DEFAULT '{}',
        criada_por uuid NOT NULL REFERENCES usuarios(id),
        criada_em timestamptz NOT NULL DEFAULT now(),
        respondida_em timestamptz
      );
      CREATE INDEX idx_pendencias_solicitacao_data
        ON pendencias(solicitacao_id, criada_em);

      CREATE TABLE auditoria_eventos (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitacao_id uuid NOT NULL REFERENCES solicitacoes(id),
        tipo varchar(32) NOT NULL CHECK (tipo IN ('RISCO_ALTERADO', 'RESPONSAVEL_ALTERADO')),
        valor_anterior varchar(255),
        valor_novo varchar(255),
        usuario_id uuid NOT NULL REFERENCES usuarios(id),
        criado_em timestamptz NOT NULL DEFAULT now()
      );

      CREATE TRIGGER propostas_immutable
        BEFORE UPDATE OR DELETE ON propostas
        FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER documentos_immutable
        BEFORE UPDATE OR DELETE ON documentos
        FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER comentarios_immutable
        BEFORE UPDATE OR DELETE ON comentarios
        FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER auditoria_immutable
        BEFORE UPDATE OR DELETE ON auditoria_eventos
        FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER propostas_no_truncate
        BEFORE TRUNCATE ON propostas
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER documentos_no_truncate
        BEFORE TRUNCATE ON documentos
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER comentarios_no_truncate
        BEFORE TRUNCATE ON comentarios
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();
      CREATE TRIGGER auditoria_no_truncate
        BEFORE TRUNCATE ON auditoria_eventos
        FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();

      INSERT INTO usuarios (nome, cpf, email, senha_hash, perfil, ativo)
      VALUES ('Sistema', '00000000000', 'sistema@libera-ai.local', '!', 'SISTEMA', false)
      ON CONFLICT DO NOTHING;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE auditoria_eventos;
      DROP TABLE pendencias;
      DROP TABLE comentarios;
      DROP TABLE documentos;
      DROP TABLE propostas;
      ALTER TABLE solicitacoes
        DROP CONSTRAINT ck_solicitacoes_nivel_risco,
        DROP COLUMN motivo_reprovacao;
      DELETE FROM usuarios
      WHERE email = 'sistema@libera-ai.local'
        AND NOT EXISTS (
          SELECT 1 FROM historico_status
          WHERE historico_status.usuario_id = usuarios.id
        );
    `);
  }
}
