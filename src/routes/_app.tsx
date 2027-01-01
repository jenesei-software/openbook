import { createFileRoute, Navigate, Outlet } from '@tanstack/react-router';
import { AppShell } from '../components/app-shell';
import { PageTransition } from '../components/page-transition';
import { useAuth } from '../lib/app/auth';

export const Route = createFileRoute('/_app')({
  component: AppLayout,
});

function AppLayout() {
  const { session, localMode } = useAuth();
  if (!session && !localMode) return <Navigate to='/sign-in' replace />;
  return (
    <AppShell>
      <PageTransition>
        <Outlet />
      </PageTransition>
    </AppShell>
  );
}
