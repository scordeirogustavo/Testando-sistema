import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createDisponzoApp } from './backend/app.ts';
import { pendingConfiguration } from './backend/config.ts';
import { initDb } from './backend/db.ts';

dotenv.config();

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const pending = pendingConfiguration();
  let forcedMissing: string[] = [];
  if (!pending.pending) {
    try {
      await initDb();
    } catch (error) {
      // Sem fallback JSON e sem liberar login/dados: sobe só a vitrine com
      // aviso de configuração pendente até o PostgreSQL responder.
      console.error('PostgreSQL indisponível; Disponzo em modo de configuração pendente:', error instanceof Error ? error.message : error);
      forcedMissing = ['DATABASE_CONNECTION'];
    }
  } else {
    console.warn(`Disponzo em modo de configuração pendente. Faltando: ${pending.missing.join(', ') || 'corrigir DEMO_MODE em produção'}. Login e dados bloqueados.`);
  }
  const app = createDisponzoApp(process.env, forcedMissing);
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  } else {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`Disponzo ERP ativo na porta ${PORT}`));
}
startServer().catch((err) => { console.error('Erro fatal ao iniciar servidor Disponzo ERP:', err); process.exit(1); });
