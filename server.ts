import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './backend/routes.ts';
import { initDb } from './backend/db.ts';
import { assertProductionConfig } from './backend/config.ts';

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  assertProductionConfig();
  await initDb();

  // Rotas REST da API Disponzo ERP
  app.use('/api', createApiRouter());

  // Tratamento de erros JSON para /api/*
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint da API não encontrado.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Disponzo ERP ativo na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro fatal ao iniciar servidor Disponzo ERP:', err);
  process.exit(1);
});
