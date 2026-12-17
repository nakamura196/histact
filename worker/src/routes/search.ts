/**
 * Work package P5 "search, timeline, trash": project search, global search,
 * timeline and the trash list. (SPARQL is removed by P8, not ported here.)
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as projectSearch from '../api/projects/[id]/search/route';
import * as globalSearch from '../api/search/route';
import * as crossProjectCompare from '../api/cross-project/compare/route';
import * as timeline from '../api/projects/[id]/timeline/route';
import * as structure from '../api/projects/[id]/structure/route';
import * as trash from '../api/projects/[id]/trash/route';

export const searchRoutes = new Hono<{ Bindings: Env }>();

searchRoutes.get('/projects/:id/search', mount(projectSearch.GET));
searchRoutes.get('/search', mount(globalSearch.GET));
searchRoutes.get('/cross-project/compare', mount(crossProjectCompare.GET));
searchRoutes.get('/projects/:id/timeline', mount(timeline.GET));
searchRoutes.get('/projects/:id/trash', mount(trash.GET));
searchRoutes.get('/projects/:id/structure', mount(structure.GET));
