# Install dependencies
npm install

# Dev dependencies
npm install --save-dev jest supertest

# Run migrations (assuming psql is configured)
psql -d payments -f migrations/001_create_payments.sql

# Start server
node src/server.js

# Run tests
npm test how to use project file needed inclueded for others users 

# open swagger UI
http://localhost:3000/api-docs

