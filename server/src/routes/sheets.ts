import { Router } from 'express';
import { z } from 'zod';
import { currentUser, parse } from '../http.js';
import { previewSheet } from '../services/campaigns.js';

export const sheetsRouter = Router();

sheetsRouter.get('/preview', async (req, res) => {
  const user = currentUser(req);
  const query = parse(z.object({ sheet: z.string().min(1), tab: z.string().optional() }), req.query);
  res.json(await previewSheet(user, query.sheet, query.tab));
});
