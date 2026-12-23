// Preloaded with `node -r ./tests/sqlite-db.js server.js` to run the REAL server against a
// throwaway SQLite file instead of MySQL. Unlike `stub-db.js` (which fakes the models so the
// app merely boots), this gives you a working database, so every route — register, login,
// schedule, generate, submit, score, pay — can be exercised end to end on a machine with no
// MySQL and no Docker.
//
//   npm run qa:server          # starts it on :5055 against tests/qa.sqlite
//   npm run qa:seed            # exam categories + admin user into the same file
//
// QA_SQLITE_FILE overrides the file. Delete it to start from a clean database.
const path = require('path');
const { Sequelize } = require('sequelize');

const storage = process.env.QA_SQLITE_FILE || path.join(__dirname, 'qa.sqlite');

// QA defaults, set before server.js loads .env. dotenv never overrides a variable that is
// already set, so anything you pass on the command line still wins. Mail goes to the local
// sink rather than the real Gmail account, and cron stays off so no reminder emails fire.
for (const [k, v] of Object.entries({
  PORT: '5055',
  NODE_ENV: 'development',
  APP_ENV: 'qa',
  DB_SYNC: 'sync',
  ENABLE_CRON: 'false',
  EMAIL_HOST: '127.0.0.1',
  EMAIL_PORT: '1025',
})) if (process.env[k] === undefined) process.env[k] = v;

// Same `define` block as config/database.js — the attribute names have to match or the API
// starts returning createdAt where the frontend reads created_at, which is the exact bug
// this project spent a day chasing.
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage,
  logging: false,
  define: {
    timestamps: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
});

const configPath = require.resolve(path.join(__dirname, '..', 'config', 'database'));
require.cache[configPath] = {
  id: configPath,
  filename: configPath,
  loaded: true,
  exports: sequelize,
};
