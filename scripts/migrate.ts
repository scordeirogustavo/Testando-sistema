import dotenv from 'dotenv';
import { createPool, runMigrations } from '../backend/persistence.ts';
dotenv.config();
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL não configurada.');
const pool = createPool(url);
const client = await pool.connect();
try { await runMigrations(client); console.log('Migrações aplicadas.'); }
finally { client.release?.(); await pool.end(); }
