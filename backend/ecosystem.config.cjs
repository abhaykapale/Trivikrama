// PM2 is installed in the production runtime, as specified in deployment.md.
// Run only one intake instance per shared collector handoff directory.
const common = {
  cwd: __dirname,
  exec_mode: "fork",
  instances: 1,
  autorestart: true,
  exp_backoff_restart_delay: 1000,
  kill_timeout: 60000,
  time: true,
  env: { NODE_ENV: "production" },
};
module.exports = {
  apps: [
    { ...common, name: "trivikrama-api", script: "dist/src/main.js" },
    { ...common, name: "trivikrama-intake", script: "dist/src/scripts/watch-collector-intake.js" },
    { ...common, name: "trivikrama-worker", script: "dist/src/scripts/run-collector-processing-worker.js" },
    { ...common, name: "trivikrama-heartbeat", script: "dist/src/scripts/run-collector-heartbeat-monitor.js" },
  ],
};
