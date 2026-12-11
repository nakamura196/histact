/**
 * Work package P3 "hierarchies": class hierarchies and instance lists for
 * activities, agents and entities, plus the activity instance/network routes.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as activitiesHierarchy from '../api/projects/[id]/activities/hierarchy/route';
import * as activitiesByType from '../api/projects/[id]/activities/by-type/[type]/route';
import * as activitiesInstance from '../api/projects/[id]/activities/instance/route';
import * as activitiesNetwork from '../api/projects/[id]/activities/network/route';
import * as agentsHierarchy from '../api/projects/[id]/agents/hierarchy/route';
import * as agentsByType from '../api/projects/[id]/agents/by-type/[type]/route';
import * as entitiesHierarchy from '../api/projects/[id]/entities/hierarchy/route';
import * as entitiesByType from '../api/projects/[id]/entities/by-type/[type]/route';

export const hierarchies = new Hono<{ Bindings: Env }>();

hierarchies.get('/projects/:id/activities/hierarchy', mount(activitiesHierarchy.GET));
hierarchies.get('/projects/:id/activities/by-type/:type', mount(activitiesByType.GET));
hierarchies.get('/projects/:id/activities/instance', mount(activitiesInstance.GET));
hierarchies.get('/projects/:id/activities/network', mount(activitiesNetwork.GET));
hierarchies.get('/projects/:id/agents/hierarchy', mount(agentsHierarchy.GET));
hierarchies.get('/projects/:id/agents/by-type/:type', mount(agentsByType.GET));
hierarchies.get('/projects/:id/entities/hierarchy', mount(entitiesHierarchy.GET));
hierarchies.get('/projects/:id/entities/by-type/:type', mount(entitiesByType.GET));
