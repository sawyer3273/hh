/**
 * pm2-конфиг для запуска без Docker (через nginx-прокси на 127.0.0.1:8010).
 * Секреты и остальные переменные берутся из .env в корне (сервер читает его сам).
 */
module.exports = {
  apps: [
    {
      name: 'hh-tracker',
      cwd: __dirname,
      script: 'packages/server/dist/index.js',
      instances: 1, // SQLite и встроенный планировщик: строго один процесс
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '300M',
      kill_timeout: 10000, // дать серверу время закрыть БД по SIGTERM
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: '8010',
        HOST: '127.0.0.1',
        DATABASE_PATH: './data/hh.db',
        MIGRATIONS_DIR: './packages/server/drizzle',
        WEB_DIST_DIR: './packages/web/dist',
      },
    },
  ],
};
