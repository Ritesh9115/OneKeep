const fs = require('fs');
const path = require('path');
const { defineConfig } = require('@prisma/config');

const cwdEnv = path.resolve(process.cwd(), '.env');
const localEnv = path.resolve(__dirname, '.env');
const envPath = fs.existsSync(cwdEnv) ? cwdEnv : localEnv;
require('dotenv').config({ path: envPath });

module.exports = defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/onekeep_dev?schema=public',
  },
});
