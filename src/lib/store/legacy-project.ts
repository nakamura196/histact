/** Resolve a project id from the legacy `projectUri` / `projectId` query parameters. */
export function projectIdFromQuery(searchParams: URLSearchParams): string | null {
  const direct = searchParams.get('projectId');
  if (direct) return /^[a-z0-9]{3,20}$/i.test(direct) ? direct : null;
  const uri = searchParams.get('projectUri');
  const m = uri ? /\/nodes\/([a-z0-9]{3,20})\/?$/i.exec(uri) : null;
  return m ? m[1] : null;
}
