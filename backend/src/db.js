import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));

// Hosted databases require an encrypted connection.
// If a CA certificate file exists we use it to verify the server.
function sslOptions() {
  if (process.env.DB_SSL !== 'true') return undefined;
  const options = { minVersion: 'TLSv1.2' };
  const caPath = path.resolve(here, '..', process.env.DB_SSL_CA_FILE || 'certs/ca.pem');
  if (fs.existsSync(caPath)) options.ca = fs.readFileSync(caPath, 'utf8');
  // Fallback only: encrypts the connection but does not verify the server's identity
  if (process.env.DB_SSL_INSECURE === 'true') options.rejectUnauthorized = false;
  return options;
}

export const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl: sslOptions(),
};

export const pool = mysql.createPool({
  ...dbConfig,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 5), // the free plan allows 20 connections in total
  decimalNumbers: true, // prices come back as numbers, not text
});