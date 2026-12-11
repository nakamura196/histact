/**
 * Pages under /projects/:id (rendered inside the project layout).
 * Each work package keeps its routes in its own file in this folder and adds
 * one line here.
 */
import type { RouteObject } from 'react-router';
import { recordsRoutes } from './records';
import { hierarchyRoutes } from './hierarchies';
import { profilesRoutes } from './profiles';
import { filesRoutes } from './files';
import { searchRoutes } from './search';
import { importExportRoutes } from './import-export';

export function projectChildren(): RouteObject[] {
  return [
    ...recordsRoutes(),        // P2 records
    ...hierarchyRoutes(),      // P3 hierarchies
    ...profilesRoutes(),       // P4 profiles
    ...searchRoutes(),         // P5 search, timeline, trash
    ...filesRoutes(),          // P6 files & storage
    ...importExportRoutes(),   // P7 import / export
  ];
}
