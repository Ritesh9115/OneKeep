// =========================================================================
// ONE KEEP — Story Express Routes (Part 14)
// Public feed retrieval + authenticated story creation, view tracking, and deletion
// =========================================================================

const express = require('express');
const StoryController = require('./story.controller');
const StoryService = require('./story.service');
const StoryRepository = require('../../repositories/StoryRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { authenticate, optionalAuth } = require('../../middleware/auth/authenticate');
const { requireActiveUser } = require('../../middleware/auth/authorize');

const router = express.Router();

// Dependency Injection Factory
function createStoryRouter(customPrisma = null) {
  const prisma = customPrisma || getPrismaClient();
  const storyRepo = new StoryRepository(prisma);
  const storyService = new StoryService({ storyRepo });
  const controller = new StoryController(storyService);

  // 1. Stories Feed (public access for guests, privacy-scoped for users)
  router.get('/', optionalAuth, (req, res, next) => controller.listStories(req, res, next));

  // 2. Get Single Story Details / Media (verifies public or authorized private access)
  router.get('/:id', optionalAuth, (req, res, next) => controller.getStory(req, res, next));

  // 3. Create Story (authenticated user or vendor)
  router.post('/', authenticate, requireActiveUser, (req, res, next) => controller.createStory(req, res, next));

  // 4. Record Story View (authenticated user)
  router.post('/:id/view', authenticate, requireActiveUser, (req, res, next) => controller.recordView(req, res, next));

  // 5. Delete Story (authenticated owner or CORE_ADMIN)
  router.delete('/:id', authenticate, requireActiveUser, (req, res, next) => controller.deleteStory(req, res, next));

  return router;
}

module.exports = {
  storyRouter: createStoryRouter(),
  createStoryRouter,
};

