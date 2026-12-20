import { z } from 'zod';

export interface Env {
  DB: D1Database;
  IMAGE_BUCKET?: R2Bucket;
  JWT_SECRET: string;
  FRONTEND_URL?: string;
  ALLOWED_ORIGINS?: string;
  FALLBACK_JACKET_BASE_URL?: string;
  ADMIN_USERS?: string;
  SITE_ACCESS_PASSWORD?: string;
  CHUNISUPPORT_API_TOKEN?: string;
}

export interface Variables {
  authUser: string | null;
}

export const DifficultyEnum = z.enum(['EXPERT', 'MASTER', 'ULTIMA']);
export type Difficulty = z.infer<typeof DifficultyEnum>;

export const LevelLabelEnum = z.enum(['15', '15+', '16']);
export type LevelLabel = z.infer<typeof LevelLabelEnum>;

export const ClearLampEnum = z.enum([
  'NONE',
  'FAILED',
  'CLEAR',
  'HARD',
  'BRAVE',
  'ABSOLUTE',
  'CATASTROPHY',
]);

export const ComboLampEnum = z.enum(['NONE', 'FC', 'AJ', 'AJC']);

export const ImportedChartRecordSchema = z.object({
  idx: z.number().int().positive(),
  difficulty: DifficultyEnum,
  diffNum: z.number().int().min(2).max(4),
  levelCode: z.number().int().min(22).max(24),
  levelLabel: LevelLabelEnum,
  title: z.string().min(1).max(200),
  artist: z.string().max(200).optional().default(''),
  genre: z.string().max(100).optional().default(''),
  imageId: z.string().max(64).nullable().optional().default(null),
  highScore: z.number().int().min(0).max(1010000),
  clearLamp: ClearLampEnum.optional().default('NONE'),
  comboLamp: ComboLampEnum.optional().default('NONE'),
  rank: z.number().int().min(1).max(100).nullable(),
  isOutOfRank: z.boolean(),
  myAjcCount: z.number().int().min(0).nullable().optional().default(null),
  achievedAt: z.string().max(40).nullable().optional().default(null),
  top1Score: z.number().int().min(0).max(1010000).nullable().optional().default(null),
  border100Rank: z.number().int().min(1).max(100).nullable().optional().default(null),
  border100Score: z.number().int().min(0).max(1010000).nullable().optional().default(null),
  top100AjcCount: z.number().int().min(0).max(100).nullable().optional().default(null),
  rankingUpdatedAt: z.string().max(40).nullable().optional().default(null),
  rankingFetched: z.boolean(),
  skippedLockedTop1: z.boolean().optional().default(false),
});

export const StagingPayloadSchema = z.object({
  version: z.literal(1),
  targetLevels: z.array(LevelLabelEnum).min(1).max(3),
  isPartial: z.boolean().optional().default(false),
  player: z.object({
    playerName: z.string().min(1).max(50),
    friendCode: z.string().max(32).nullable().optional().default(null),
    rating: z.number().min(0).max(25).nullable().optional().default(null),
    overpower: z.string().max(64).nullable().optional().default(null),
    honorText: z.string().max(100).nullable().optional().default(null),
  }),
  records: z.array(ImportedChartRecordSchema).min(1).max(1000),
});

export type ImportedChartRecord = z.infer<typeof ImportedChartRecordSchema>;
export type StagingPayload = z.infer<typeof StagingPayloadSchema>;
