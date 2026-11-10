/**
 * @file server.ts
 * Standalone Express backend server for VestMind monitoring suite.
 * Serves API routes on port 3001 (or custom PORT).
 */

import express from 'express';
import path from 'node:path';
import { createApiRouter } from './src/server/api.ts';

const app = express();
const PORT = process.env.API_PORT || 3001;

// CORS headers for local dev if frontend is on a different port
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json());
app.use('/api', createApiRouter());

// Serve static reports/dashboard directory if requested
app.use('/reports', express.static(path.resolve(process.cwd(), 'reports')));

app.listen(PORT, () => {
  console.log(`[API Server] VestMind Monitoring API running on http://localhost:${PORT}`);
  console.log(`[API Server] Endpoints:`);
  console.log(`  • GET  http://localhost:${PORT}/api/pages`);
  console.log(`  • GET  http://localhost:${PORT}/api/discovery/:pageId`);
  console.log(`  • POST http://localhost:${PORT}/api/discovery/:pageId/approve`);
  console.log(`  • POST http://localhost:${PORT}/api/run-command`);
  console.log(`  • GET  http://localhost:${PORT}/api/dashboard`);
});
