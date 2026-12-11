/**
 * Work package P0 "core" (skeleton): the routes the project overview page and
 * the site header need, plus API keys as the representative write API.
 *
 * Each work package owns one file in worker/src/routes/ and registers its
 * routes there; worker/src/index.ts only lists the packages. See
 * docs/design/react-hono-migration.md §8.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as projects from '../api/projects/route';
import * as project from '../api/projects/[id]/route';
import * as stats from '../api/projects/[id]/stats/route';
import * as recent from '../api/projects/[id]/recent/route';
import * as me from '../api/me/route';
import * as userNames from '../api/users/names/route';
import * as apiKeys from '../api/api-keys/route';
import * as apiKey from '../api/api-keys/[id]/route';

export const core = new Hono<{ Bindings: Env }>();

core.get('/projects', mount(projects.GET));
core.post('/projects', mount(projects.POST));
core.get('/projects/:id', mount(project.GET));
core.get('/projects/:id/stats', mount(stats.GET));
core.get('/projects/:id/recent', mount(recent.GET));
core.get('/me', mount(me.GET));
core.get('/users/names', mount(userNames.GET));
core.get('/api-keys', mount(apiKeys.GET));
core.post('/api-keys', mount(apiKeys.POST));
core.patch('/api-keys/:id', mount(apiKey.PATCH));
core.delete('/api-keys/:id', mount(apiKey.DELETE));
