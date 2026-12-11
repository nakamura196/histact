/**
 * Work package P4 "form settings": profile (input form) routes.
 * Registered in worker/src/index.ts; see docs/design/react-hono-migration.md §8.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as legacyProfile from '../api/profiles/route';
import * as legacyList from '../api/profiles/list/route';
import * as profiles from '../api/projects/[id]/profiles/route';
import * as profile from '../api/projects/[id]/profiles/[profileId]/route';
import * as duplicate from '../api/projects/[id]/profiles/[profileId]/duplicate/route';
import * as forClass from '../api/projects/[id]/profiles/for-class/route';
import * as importProfiles from '../api/projects/[id]/profiles/import/route';
import * as installStandard from '../api/projects/[id]/profiles/install-standard/route';
import * as predicates from '../api/projects/[id]/profiles/predicates/route';

export const profilesApi = new Hono<{ Bindings: Env }>();

profilesApi.get('/profiles', mount(legacyProfile.GET));
profilesApi.get('/profiles/list', mount(legacyList.GET));
profilesApi.get('/projects/:id/profiles', mount(profiles.GET));
profilesApi.post('/projects/:id/profiles', mount(profiles.POST));
profilesApi.get('/projects/:id/profiles/for-class', mount(forClass.GET));
profilesApi.post('/projects/:id/profiles/import', mount(importProfiles.POST));
profilesApi.post('/projects/:id/profiles/install-standard', mount(installStandard.POST));
profilesApi.get('/projects/:id/profiles/predicates', mount(predicates.GET));
profilesApi.get('/projects/:id/profiles/:profileId', mount(profile.GET));
profilesApi.put('/projects/:id/profiles/:profileId', mount(profile.PUT));
profilesApi.delete('/projects/:id/profiles/:profileId', mount(profile.DELETE));
profilesApi.post('/projects/:id/profiles/:profileId/duplicate', mount(duplicate.POST));
