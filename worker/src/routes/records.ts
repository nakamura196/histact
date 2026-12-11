/**
 * Work package P2 "records": activities / entities / agents are all rows of
 * the generic resources API, plus revisions, restore, class lists, members
 * and the bibliography lookup.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as resources from '../api/projects/[id]/resources/route';
import * as resource from '../api/projects/[id]/resources/[resourceId]/route';
import * as revisions from '../api/projects/[id]/resources/[resourceId]/revisions/route';
import * as restore from '../api/projects/[id]/resources/[resourceId]/restore/route';
import * as entity from '../api/projects/[id]/entity/route';
import * as classes from '../api/projects/[id]/classes/route';
import * as members from '../api/projects/[id]/members/route';
import * as activityClasses from '../api/activity-classes/route';
import * as bibliography from '../api/bibliography/route';

export const records = new Hono<{ Bindings: Env }>();

records.get('/projects/:id/resources', mount(resources.GET));
records.post('/projects/:id/resources', mount(resources.POST));
records.get('/projects/:id/resources/:resourceId', mount(resource.GET));
records.put('/projects/:id/resources/:resourceId', mount(resource.PUT));
records.delete('/projects/:id/resources/:resourceId', mount(resource.DELETE));
records.get('/projects/:id/resources/:resourceId/revisions', mount(revisions.GET));
records.post('/projects/:id/resources/:resourceId/restore', mount(restore.POST));
records.get('/projects/:id/entity', mount(entity.GET));
records.get('/projects/:id/classes', mount(classes.GET));
records.get('/projects/:id/members', mount(members.GET));
records.get('/activity-classes', mount(activityClasses.GET));
records.get('/bibliography', mount(bibliography.GET));
