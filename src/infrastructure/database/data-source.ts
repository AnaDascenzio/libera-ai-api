import 'reflect-metadata';
import { DataSource } from 'typeorm';
import {
  CreditModalityEntity,
  CreditRequestEntity,
  ProposalEntity,
  DocumentEntity,
  CommentEntity,
  PendingEntity,
  AuditEventEntity,
  StatusHistoryEntity,
  UserEntity,
} from './entities.js';
import { InitialSchema1710000000000 } from './migrations/1710000000000-InitialSchema.js';
import { CreditWorkflow1710000000001 } from './migrations/1710000000001-CreditWorkflow.js';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [
    UserEntity,
    CreditModalityEntity,
    CreditRequestEntity,
    StatusHistoryEntity,
    ProposalEntity,
    DocumentEntity,
    CommentEntity,
    PendingEntity,
    AuditEventEntity,
  ],
  migrations: [InitialSchema1710000000000, CreditWorkflow1710000000001],
  migrationsRun: true,
  synchronize: false,
  logging: false,
});
