module.exports = {
  apps: [
    {
      name: 'hes-backend',
      script: './dist/server.js',
      cwd: '/home/syf/work/heavy-equipment-system/backend',
      instances: '1',
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        DB_HOST: 'localhost',
        DB_PORT: '3306',
        DB_NAME: 'heavy_equipment',
        DB_USER: 'root',
        DB_PASSWORD: process.env.DB_PASSWORD,
        JWT_SECRET: process.env.JWT_SECRET,
        PORT: '3000'
      }
    },
    {
      name: 'hes-frontend',
      script: 'npm',
      args: 'run dev',
      cwd: '/home/syf/work/heavy-equipment-system/frontend',
      instances: '1',
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'development',
        PORT: '8081'
      },
      watch: true
    }
  ]
};
