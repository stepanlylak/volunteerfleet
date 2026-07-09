/* eslint-disable no-console */
import 'dotenv/config';
import { Client } from 'pg';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function getDatabaseName(databaseUrl: URL): string {
  const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\//, ''));
  if (!databaseName) {
    throw new Error('DATABASE_URL must include a database name');
  }
  return databaseName;
}

function buildMaintenanceUrl(databaseUrl: URL): string {
  const maintenanceUrl = new URL(databaseUrl);
  maintenanceUrl.pathname = '/postgres';
  return maintenanceUrl.toString();
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function assertSafeToReset(databaseName: string): void {
  const explicitlyAllowed = process.env.E2E_ALLOW_DATABASE_RESET === 'true';
  if (!explicitlyAllowed && !databaseName.toLowerCase().includes('e2e')) {
    throw new Error(
      `Refusing to reset database "${databaseName}". Use an e2e database or set E2E_ALLOW_DATABASE_RESET=true.`,
    );
  }
}

async function main(): Promise<void> {
  const databaseUrl = new URL(requireEnv('DATABASE_URL'));
  const databaseName = getDatabaseName(databaseUrl);
  assertSafeToReset(databaseName);

  const client = new Client({ connectionString: buildMaintenanceUrl(databaseUrl) });
  await client.connect();

  try {
    await client.query(
      `
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = $1
          AND pid <> pg_backend_pid()
      `,
      [databaseName],
    );
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
    await client.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    console.log(`[db:reset:e2e] database reset: ${databaseName}`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[db:reset:e2e] failed:', error);
  process.exit(1);
});
