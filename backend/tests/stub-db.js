// Preloaded with `node -r ./tests/stub-db.js server.js` so the app boots without a real
// database. Every model resolves to an empty object; only `sequelize` needs real methods.
const path = require('path');

const modelsPath = require.resolve(path.join(__dirname, '..', 'models'));
const sequelize = {
  authenticate: async () => {},
  sync: async () => {},
  close: async () => {},
};

require.cache[modelsPath] = {
  id: modelsPath,
  filename: modelsPath,
  loaded: true,
  exports: new Proxy({ sequelize }, { get: (target, key) => (key in target ? target[key] : {}) }),
};
