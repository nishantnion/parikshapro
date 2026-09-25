const { Sequelize } = require('sequelize');
require('dotenv').config();

// Managed MySQL (TiDB Cloud, Aiven, PlanetScale) only accepts TLS connections.
// Set DB_SSL=true in every hosted environment; leave it off for local MySQL.
const useSSL = String(process.env.DB_SSL).toLowerCase() === 'true';

const sequelize = new Sequelize(
  process.env.DB_NAME || 'parikshapro',
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || null,
  {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    dialect: 'mysql',
    logging: process.env.NODE_ENV === 'development' ? console.log : false,
    // Free DB tiers cap connections — keep the pool small on hosted envs
    pool: {
      max: Number(process.env.DB_POOL_MAX) || 10,
      min: 0,
      acquire: 30000,
      idle: 10000,
    },
    // underscored maps the COLUMN to created_at, but the attribute stays
    // createdAt — so JSON came back camelCase while the frontend read
    // created_at, rendering "Invalid Date" everywhere. Naming the attributes
    // makes the API match the snake_case convention the rest of the app uses.
    define: {
      timestamps: true,
      underscored: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
    dialectOptions: useSSL
      ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } }
      : {},
    // Serverless DBs cold-start; a dropped first connection shouldn't kill boot
    retry: { max: 3 },
  }
);

module.exports = sequelize;
