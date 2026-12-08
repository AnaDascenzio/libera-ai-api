import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { CreditStatus } from '../../domain/credit.js';

export type UserRole = 'CLIENTE' | 'ANALISTA' | 'SISTEMA';

@Entity({ name: 'usuarios' })
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  nome!: string;

  @Column({ type: 'char', length: 11, unique: true })
  cpf!: string;

  @Column({ type: 'varchar', length: 254 })
  email!: string;

  @Column({ name: 'senha_hash', type: 'varchar', length: 255, select: false })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 16 })
  perfil!: UserRole;

  @Column({ type: 'boolean', default: true })
  ativo!: boolean;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'modalidades' })
export class CreditModalityEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  codigo!: string;

  @Column({ type: 'varchar', length: 120 })
  nome!: string;

  @Column({ name: 'taxa_mensal', type: 'numeric', precision: 7, scale: 4 })
  monthlyRate!: string;

  @Column({ name: 'valor_min_centavos', type: 'bigint' })
  minimumCents!: string;

  @Column({ name: 'valor_max_centavos', type: 'bigint' })
  maximumCents!: string;

  @Column({ name: 'prazo_min', type: 'integer' })
  minimumTerm!: number;

  @Column({ name: 'prazo_max', type: 'integer' })
  maximumTerm!: number;

  @Column({ type: 'boolean', default: true })
  ativa!: boolean;
}

@Entity({ name: 'solicitacoes' })
@Index('idx_solicitacoes_cliente', ['clientId'])
@Index('idx_solicitacoes_status', ['status'])
export class CreditRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clientId!: string;

  @Column({ name: 'modalidade_id', type: 'uuid' })
  modalityId!: string;

  @Column({ name: 'valor_solicitado_centavos', type: 'bigint' })
  requestedCents!: string;

  @Column({ type: 'integer' })
  prazo!: number;

  @Column({ type: 'varchar', length: 500 })
  finalidade!: string;

  @Column({ name: 'renda_mensal_centavos', type: 'bigint' })
  monthlyIncomeCents!: string;

  @Column({ name: 'taxa_mensal_simulada', type: 'numeric', precision: 7, scale: 4 })
  simulatedRate!: string;

  @Column({ name: 'parcela_simulada_centavos', type: 'bigint' })
  simulatedInstallmentCents!: string;

  @Column({ name: 'custo_total_simulado_centavos', type: 'bigint' })
  simulatedTotalCents!: string;

  @Column({ name: 'comprometimento_excedido', type: 'boolean' })
  commitmentExceeded!: boolean;

  @Column({ type: 'varchar', length: 32, default: 'SOLICITADA' })
  status!: CreditStatus;

  @Column({ name: 'nivel_risco', type: 'varchar', length: 16, nullable: true })
  riskLevel!: string | null;

  @Column({ name: 'responsavel_id', type: 'uuid', nullable: true })
  assigneeId!: string | null;

  @Column({ name: 'motivo_reprovacao', type: 'varchar', length: 2000, nullable: true })
  rejectionReason!: string | null;

  @Column({ type: 'integer', default: 1 })
  versao!: number;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'atualizado_em', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ name: 'historico_status' })
export class StatusHistoryEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid' })
  requestId!: string;

  @Column({ name: 'status_anterior', type: 'varchar', length: 32, nullable: true })
  previousStatus!: CreditStatus | null;

  @Column({ name: 'status_novo', type: 'varchar', length: 32 })
  newStatus!: CreditStatus;

  @Column({ name: 'usuario_id', type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  observacao!: string | null;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'propostas' })
export class ProposalEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid', unique: true })
  requestId!: string;

  @Column({ name: 'valor_aprovado_centavos', type: 'bigint' })
  approvedCents!: string;

  @Column({ name: 'taxa_mensal', type: 'numeric', precision: 7, scale: 4 })
  monthlyRate!: string;

  @Column({ type: 'integer' })
  installments!: number;

  @Column({ name: 'parcela_centavos', type: 'bigint' })
  installmentCents!: string;

  @Column({ name: 'custo_total_centavos', type: 'bigint' })
  totalCents!: string;

  @Column({ name: 'comprometimento_excedido', type: 'boolean' })
  commitmentExceeded!: boolean;

  @Column({ name: 'valida_ate', type: 'timestamptz' })
  validUntil!: Date;

  @Column({ name: 'criada_por', type: 'uuid' })
  createdBy!: string;

  @CreateDateColumn({ name: 'criada_em', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'documentos' })
@Index('idx_documentos_solicitacao', ['requestId'])
export class DocumentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid' })
  requestId!: string;

  @Column({ type: 'varchar', length: 32 })
  tipo!: 'DOCUMENTO_IDENTIDADE' | 'COMPROVANTE_RENDA' | 'COMPLEMENTAR';

  @Column({ name: 'nome_original', type: 'varchar', length: 255 })
  originalName!: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({ name: 'tamanho_bytes', type: 'integer' })
  sizeBytes!: number;

  @Column({ type: 'char', length: 64 })
  sha256!: string;

  @Column({ name: 'storage_key', type: 'varchar', length: 255, unique: true })
  storageKey!: string;

  @Column({ name: 'enviado_por', type: 'uuid' })
  uploadedBy!: string;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'comentarios' })
@Index('idx_comentarios_solicitacao_data', ['requestId', 'createdAt'])
export class CommentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid' })
  requestId!: string;

  @Column({ name: 'autor_id', type: 'uuid' })
  authorId!: string;

  @Column({ type: 'varchar', length: 2000 })
  texto!: string;

  @Column({ type: 'boolean', default: false })
  interno!: boolean;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'pendencias' })
@Index('idx_pendencias_solicitacao_data', ['requestId', 'createdAt'])
export class PendingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid' })
  requestId!: string;

  @Column({ type: 'varchar', length: 2000 })
  descricao!: string;

  @Column({ name: 'tipos_documentos', type: 'text', array: true, default: '{}' })
  documentTypes!: string[];

  @Column({ name: 'criada_por', type: 'uuid' })
  createdBy!: string;

  @CreateDateColumn({ name: 'criada_em', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'respondida_em', type: 'timestamptz', nullable: true })
  answeredAt!: Date | null;
}

@Entity({ name: 'auditoria_eventos' })
export class AuditEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'solicitacao_id', type: 'uuid' })
  requestId!: string;

  @Column({ type: 'varchar', length: 32 })
  tipo!: 'RISCO_ALTERADO' | 'RESPONSAVEL_ALTERADO';

  @Column({ name: 'valor_anterior', type: 'varchar', length: 255, nullable: true })
  previousValue!: string | null;

  @Column({ name: 'valor_novo', type: 'varchar', length: 255, nullable: true })
  newValue!: string | null;

  @Column({ name: 'usuario_id', type: 'uuid' })
  userId!: string;

  @CreateDateColumn({ name: 'criado_em', type: 'timestamptz' })
  createdAt!: Date;
}

