import type { FastifyInstance } from 'fastify';
import { vacancyQuerySchema, vacancyUpdateSchema } from '@hh/shared';
import type { AppContext } from '../context.js';
import { getParserById, HttpError } from '../services/parsers.js';
import {
  getParserVacancy,
  listParserVacancies,
  updateParserVacancy,
} from '../services/vacancies.js';

function parseParserId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Парсер не найден');
  return id;
}

export async function vacancyRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/parsers/:id/vacancies', async (request) => {
    const parserId = parseParserId((request.params as { id: string }).id);
    if (!getParserById(ctx.db, parserId)) throw new HttpError(404, 'Парсер не найден');
    const query = vacancyQuerySchema.parse(request.query ?? {});
    return listParserVacancies(ctx.db, parserId, query);
  });

  app.get('/api/parsers/:id/vacancies/:vacancyId', async (request) => {
    const parserId = parseParserId((request.params as { id: string }).id);
    const vacancyId = (request.params as { vacancyId: string }).vacancyId;
    const item = getParserVacancy(ctx.db, parserId, vacancyId);
    if (!item) throw new HttpError(404, 'Вакансия не найдена');
    return { item };
  });

  app.patch('/api/parsers/:id/vacancies/:vacancyId', async (request) => {
    const parserId = parseParserId((request.params as { id: string }).id);
    if (!getParserById(ctx.db, parserId)) throw new HttpError(404, 'Парсер не найден');
    const vacancyId = (request.params as { vacancyId: string }).vacancyId;
    const update = vacancyUpdateSchema.parse(request.body ?? {});
    const item = updateParserVacancy(ctx.db, parserId, vacancyId, update);
    if (!item) throw new HttpError(404, 'Вакансия не найдена');
    return { item };
  });
}
