/**
 * Work package P6 "files & storage": attachments, RDM file proxies, storage browsing and upload.
 *
 * Upload streams the request body to RDM (see the route handler); it is never buffered.
 */
import { Hono } from 'hono';
import type { Env } from '../env';
import { mount } from '../mount';
import * as file from '../api/projects/[id]/files/[fileId]/route';
import * as fileContent from '../api/projects/[id]/files/[fileId]/content/route';
import * as attachments from '../api/projects/[id]/attachments/route';
import * as storages from '../api/projects/[id]/storage/route';
import * as storageUpload from '../api/projects/[id]/storage/[storageId]/upload/route';
import * as storageBrowse from '../api/projects/[id]/storage/[storageId]/[[...path]]/route';

export const files = new Hono<{ Bindings: Env }>();

files.get('/projects/:id/files/:fileId', mount(file.GET));
files.delete('/projects/:id/files/:fileId', mount(file.DELETE));
files.get('/projects/:id/files/:fileId/content', mount(fileContent.GET));
files.get('/projects/:id/attachments', mount(attachments.GET));
files.post('/projects/:id/attachments', mount(attachments.POST));
files.get('/projects/:id/storage', mount(storages.GET));
files.post('/projects/:id/storage/:storageId/upload', mount(storageUpload.POST));
files.get('/projects/:id/storage/:storageId/*', mount(storageBrowse.GET, { catchAll: 'path' }));
