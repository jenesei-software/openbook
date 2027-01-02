import { createRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { FullPageLoader } from './components/full-page-loader';
import { StateView } from './components/state-view';
import { Button, Center, Stack, Text, Title } from './components/ui/core';
import { BookOpen } from './components/ui/icon/index';
import { isStaleChunkError, reloadForStaleChunk, reloadPage } from './lib/app/chunk-reload';
import { useI18n } from './lib/i18n/i18n';
import { routeTree } from './routeTree.gen';

function RoutePending() {
  return <FullPageLoader />;
}

function RouteError({ error }: { error: unknown }) {
  const { t } = useI18n();
  const staleChunk = isStaleChunkError(error);

  useEffect(() => {
    if (staleChunk) {
      reloadForStaleChunk();
    } else {
      console.error(error);
    }
  }, [error, staleChunk]);

  return (
    <Center mih='60vh' p='xl'>
      <Stack align='center' gap='sm' maw={460}>
        <Title order={2} ta='center'>
          {staleChunk ? t('errors.staleVersion') : t('errors.generic')}
        </Title>
        <Text c='dimmed' ta='center'>
          {staleChunk ? t('errors.staleVersionHint') : t('errors.genericHint')}
        </Text>
        <Button variant='light' onClick={reloadPage}>
          {t('errors.reload')}
        </Button>
      </Stack>
    </Center>
  );
}

export const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL.replace(/\/$/, '') || undefined,
  defaultPreload: 'intent',
  defaultPreloadDelay: 0,
  defaultPendingComponent: RoutePending,
  defaultPendingMs: 120,
  defaultPendingMinMs: 200,
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
  scrollRestoration: true,
});

function NotFound() {
  const { t } = useI18n();
  return (
    <div className='flex min-h-[60vh] items-center justify-center p-4'>
      <StateView icon={<BookOpen size={26} />} title={t('errors.notFound')} description={t('errors.notFoundHint')} />
    </div>
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
