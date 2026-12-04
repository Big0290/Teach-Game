import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { serverEnv } from '../env';

let pool: Pool | null = null;
let poolUrl: string | null = null;

export function isDbConfigured(): boolean {
	return Boolean(serverEnv('DATABASE_URL'));
}

export function getPool(): Pool | null {
	const connectionString = serverEnv('DATABASE_URL');
	if (!connectionString) return null;
	if (pool && poolUrl === connectionString) return pool;
	pool = new Pool({
		connectionString,
		max: 10,
		idleTimeoutMillis: 30_000,
		connectionTimeoutMillis: 5_000,
		statement_timeout: 10_000
	});
	poolUrl = connectionString;
	pool.on('error', (err) => {
		console.error('[db] unexpected idle client error:', err.message);
	});
	return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
	text: string,
	params?: unknown[]
): Promise<QueryResult<T>> {
	const active = getPool();
	if (!active) throw new Error('DATABASE_URL is not configured');
	return active.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
	const active = getPool();
	if (!active) throw new Error('DATABASE_URL is not configured');
	const client = await active.connect();
	try {
		await client.query('BEGIN');
		const result = await fn(client);
		await client.query('COMMIT');
		return result;
	} catch (err) {
		await client.query('ROLLBACK');
		throw err;
	} finally {
		client.release();
	}
}

export async function checkDbHealth(): Promise<{
	configured: boolean;
	connected: boolean;
	error?: string;
}> {
	const active = getPool();
	if (!active) return { configured: false, connected: false };
	try {
		await active.query('SELECT 1');
		return { configured: true, connected: true };
	} catch (err) {
		return {
			configured: true,
			connected: false,
			error: err instanceof Error ? err.message : 'Database connection failed'
		};
	}
}

export async function closePool(): Promise<void> {
	if (!pool) return;
	const current = pool;
	pool = null;
	poolUrl = null;
	await current.end();
}
