import { Outlet } from 'react-router';
import NextProjectLayout from './projects/[id]/layout';

/** The Next project layout (access check + ProjectNav), with the router outlet as its children. */
export default function ProjectLayout() {
  return (
    <NextProjectLayout>
      <Outlet />
    </NextProjectLayout>
  );
}
