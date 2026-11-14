// Creates the target database if it is missing (e.g. a volume created with another POSTGRES_DB).
// Runs before the API starts in Docker; safe to run repeatedly.
const { Client } = require('pg');

const host = process.env.DB_HOST || 'localhost';
const port = Number(process.env.DB_PORT) || 5432;
const user = process.env.DB_USER || 'postgres';
const password = process.env.DB_PASSWORD;
const name = process.env.DB_NAME || 'spylingo';

async function main() {
  for (let attempt = 1; attempt <= 20; attempt++) {
    const client = new Client({ host, port, user, password, database: 'postgres' });
    try {
      await client.connect();
      const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
      if (!rowCount) {
        await client.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
        console.log(`[ensure-db] created database "${name}"`);
      } else {
        console.log(`[ensure-db] database "${name}" exists`);
      }
      await client.end();
      return;
    } catch (e) {
      await client.end().catch(() => {});
      console.log(`[ensure-db] attempt ${attempt}/20 failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  console.error('[ensure-db] could not reach postgres');
  process.exit(1);
}
main();
