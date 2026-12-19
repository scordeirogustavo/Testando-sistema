import express from 'express';
import { pendingConfiguration } from './config.ts';
import { createApiRouter } from './routes.ts';

export function createDisponzoApp(env: NodeJS.ProcessEnv = process.env, forcedMissing: string[] = []): express.Express {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));
  const basePending = pendingConfiguration(env);
  const pending = forcedMissing.length ? { pending: true, missing: forcedMissing, demoModeForbidden: basePending.demoModeForbidden } : basePending;
  app.get('/healthz', (_req, res) => {
    res.status(pending.pending ? 503 : 200).json({
      ok: !pending.pending,
      configurationPending: pending.pending,
      missing: pending.missing,
    });
  });
  if (pending.pending) {
    app.use('/api', (_req, res) => {
      res.status(503).json({
        error: 'Configuração pendente: conecte o banco PostgreSQL e defina o segredo de sessão para ativar login e dados.',
        code: 'CONFIGURATION_PENDING',
        configurationPending: true,
        missing: pending.missing,
        demoModeForbidden: pending.demoModeForbidden,
      });
    });
  } else {
    app.use('/api', createApiRouter());
    app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint da API não encontrado.' }));
  }
  return app;
}
