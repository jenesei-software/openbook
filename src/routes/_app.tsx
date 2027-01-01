import { createFileRoute, Navigate, Outlet } from '@tanstack/react-router';
import { AppShell } from '../components/AppShell';
import { PageTransition } from '../components/PageTransition';
import { useAuth } from '../lib/auth';

export const Route = createFileRoute('/_app')({
  component: AppLayout,
});

function AppLayout() {
  const { session } = useAuth();
  if (!session) return <Navigate to='/sign-in' replace />;
  return (
    <AppShell>
      <PageTransition>
        <Outlet />
      </PageTransition>
    </AppShell>
  );
}
