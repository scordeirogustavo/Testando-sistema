import dotenv from 'dotenv';
import { closeDb, seedDemoDatabase } from '../backend/db.ts';
dotenv.config();
if (process.env.NODE_ENV === 'production') throw new Error('Seed demo proibido em produção.');
if (process.env.DEMO_MODE !== 'true') throw new Error('Defina DEMO_MODE=true para executar o seed de demonstração.');
await seedDemoDatabase();
await closeDb();
console.log('Seed de demonstração gravado no PostgreSQL.');
