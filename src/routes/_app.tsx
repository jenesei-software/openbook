import { createFileRoute, Navigate, Outlet } from '@tanstack/react-router';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../lib/auth';

export const Route = createFileRoute('/_app')({
  component: AppLayout,
});

function AppLayout() {
  const { session } = useAuth();
  if (!session) return <Navigate to='/sign-in' replace />;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
