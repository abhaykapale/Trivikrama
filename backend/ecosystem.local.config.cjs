const base = require("./ecosystem.config.cjs");

module.exports = {
  apps: base.apps.map(app => ({
    ...app,
    env: { ...app.env, NODE_ENV: "development" }
  }))
};
