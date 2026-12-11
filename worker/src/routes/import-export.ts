/**
 * Work package P7 "import / export".
 *
 * Owner decision (2026-12-09): Excel ⇄ JSON and RDF parsing run in the browser
 * and the CLI; the API only moves JSON, in requests small enough for the
 * Workers CPU limit:
 *   - rdf/import receives parsed subjects in batches (src/lib/import/batches.ts)
 *   - rdf/subjects pages through the project for client-side export
 *   - convert/existing and convert/participants feed the in-browser Excel conversion
 *   - rdf/export (whole project in one request) stays for API users and small projects;
 *     it writes RDF without n3 (src/lib/rdf/serialize.ts)
 * The old POST convert and GET convert/template (server-side exceljs) are gone.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as rdfImport from '../api/projects/[id]/rdf/import/route';
import * as rdfExport from '../api/projects/[id]/rdf/export/route';
import * as rdfSubjects from '../api/projects/[id]/rdf/subjects/route';
import * as convertExisting from '../api/projects/[id]/convert/existing/route';
import * as convertParticipants from '../api/projects/[id]/convert/participants/route';

export const importExport = new Hono<{ Bindings: Env }>();

importExport.post('/projects/:id/rdf/import', mount(rdfImport.POST));
importExport.get('/projects/:id/rdf/export', mount(rdfExport.GET));
importExport.get('/projects/:id/rdf/subjects', mount(rdfSubjects.GET));
importExport.get('/projects/:id/convert/existing', mount(convertExisting.GET));
importExport.get('/projects/:id/convert/participants', mount(convertParticipants.GET));
