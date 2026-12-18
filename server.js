'use strict';

// ECR Central V24 — compatibility entry point for the Discord bot.
// The Central bot logic lives in index.js, not the ECR HQ portal server.
// Run only one start command per Railway replica: npm start (preferred)
// or node server.js (compatibility).
require('./index.js');
