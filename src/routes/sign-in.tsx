import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Center,
  PasswordInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '../components/ui/core';
import { BookOpen } from '../components/ui/icon/index';
import { useAuth } from '../lib/app/auth';
import { useI18n } from '../lib/i18n/i18n';
import { JellyfinError } from '../lib/jellyfin/client';

export const Route = createFileRoute('/sign-in')({
  component: SignInPage,
});

function SignInPage() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const { session, enterLocalMode, signInWithPassword, quickConnectStart, quickConnectPoll } = useAuth();
  const [mode, setMode] = useState<'password' | 'quick'>('password');
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ serverUrl: string; secret: string; code: string } | null>(null);
  const [quickState, setQuickState] = useState<'idle' | 'waiting' | 'expired'>('idle');
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  if (session) return <Navigate to='/' replace />;

  const describeError = (err: unknown, context: 'password' | 'quick'): string => {
    if (err instanceof JellyfinError) {
      if (err.message.includes('plain http://')) return t('auth.mixedContent');
      if (err.status === 401 && context === 'password') return t('auth.invalidCredentials');
      if (err.status === 401) return t('auth.sessionExpired');
      if (err.message.includes("Couldn't reach")) return t('auth.networkError');
      return err.message;
    }
    return err instanceof Error ? err.message : t('errors.generic');
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!server.trim()) {
      setError(t('auth.serverRequired'));
      return;
    }
    if (!username.trim() || !password) {
      setError(t('auth.credentialsRequired'));
      return;
    }
    setBusy(true);
    try {
      await signInWithPassword(server, username, password);
    } catch (err) {
      setError(describeError(err, 'password'));
    } finally {
      setBusy(false);
    }
  };

  const startQuick = async () => {
    setError(null);
    if (!server.trim()) {
      setError(t('auth.serverRequired'));
      return;
    }
    setBusy(true);
    try {
      const started = await quickConnectStart(server);
      setQuick(started);
      setQuickState('waiting');
      if (pollRef.current) window.clearInterval(pollRef.current);
      let attempts = 0;
      pollRef.current = window.setInterval(async () => {
        attempts += 1;
        try {
          const result = await quickConnectPoll(started.serverUrl, started.secret);
          if (result === 'authenticated') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            setQuickState('idle');
          }
        } catch (err) {
          if (err instanceof JellyfinError && err.status === 404) {
            if (pollRef.current) window.clearInterval(pollRef.current);
            setQuickState('expired');
            setError(t('auth.quickConnectExpired'));
          }
        }
        if (attempts > 150) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setQuickState('expired');
        }
      }, 2000);
    } catch (err) {
      const message = describeError(err, 'quick');
      setError(err instanceof JellyfinError && err.status === 404 ? t('auth.quickConnectNotFound') : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Center mih='100vh' bg='var(--background)' p='md'>
      <div className='w-full max-w-[420px]'>
        <Stack gap='lg'>
          <Stack gap={6} align='center'>
            <span className='flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-foreground)]'>
              <BookOpen size={28} />
            </span>
            <Stack gap={2} align='center'>
              <Title order={1}>{t('auth.title')}</Title>
              <Text c='dimmed' ta='center'>
                {t('auth.subtitle')}
              </Text>
            </Stack>
          </Stack>

          <Card withBorder p='xl' radius='md'>
            <Stack gap='md'>
              <SegmentedControl
                data={[
                  { value: 'password', label: t('auth.passwordTab') },
                  { value: 'quick', label: t('auth.quickTab') },
                ]}
                value={mode}
                onChange={(next: 'password' | 'quick') => {
                  setMode(next);
                  setError(null);
                }}
              />

              {error && <Alert color='red'>{error}</Alert>}

              <TextInput
                label={t('auth.server')}
                placeholder={t('auth.serverPlaceholder')}
                value={server}
                autoCapitalize='none'
                autoCorrect='off'
                inputMode='url'
                onChange={(event: any) => setServer(event.currentTarget.value)}
              />

              {mode === 'password' ? (
                <form onSubmit={submitPassword}>
                  <Stack gap='md'>
                    <TextInput
                      label={t('auth.username')}
                      value={username}
                      autoCapitalize='none'
                      autoComplete='username'
                      onChange={(event: any) => setUsername(event.currentTarget.value)}
                    />
                    <PasswordInput
                      label={t('auth.password')}
                      value={password}
                      autoComplete='current-password'
                      onChange={(event: any) => setPassword(event.currentTarget.value)}
                    />
                    <Button type='submit' loading={busy} fullWidth>
                      {busy ? t('auth.signingIn') : t('auth.signIn')}
                    </Button>
                  </Stack>
                </form>
              ) : quickState === 'waiting' && quick ? (
                <Stack gap='sm' align='center'>
                  <Text size='sm' c='dimmed' ta='center'>
                    {t('auth.quickConnectHint')}
                  </Text>
                  <div className='rounded-2xl bg-[var(--default)] px-5 py-3 font-mono text-3xl font-bold tracking-[0.2em]'>
                    {quick.code}
                  </div>
                  <Text size='sm' c='dimmed'>
                    {t('auth.quickConnectWaiting')}
                  </Text>
                </Stack>
              ) : (
                <Stack gap='sm'>
                  {quickState === 'expired' && <Alert color='orange'>{t('auth.quickConnectExpired')}</Alert>}
                  <Button loading={busy} fullWidth onClick={startQuick}>
                    {t('auth.quickConnectStart')}
                  </Button>
                </Stack>
              )}

              <div className='flex flex-col gap-2 border-t border-[var(--separator)] pt-3'>
                <Button
                  variant='default'
                  fullWidth
                  onClick={() => {
                    enterLocalMode();
                    void navigate({ to: '/' });
                  }}
                >
                  {t('auth.local')}
                </Button>
                <span className='text-center text-xs text-[var(--muted)]'>{t('auth.localHint')}</span>
              </div>

              <div className='flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-3'>
                <span className='text-xs text-[var(--muted)]'>{t('auth.language')}</span>
                <SegmentedControl
                  className='w-auto'
                  data={[
                    { value: 'ru', label: 'Рус' },
                    { value: 'en', label: 'Eng' },
                  ]}
                  value={locale}
                  onChange={(next: 'ru' | 'en') => setLocale(next)}
                />
              </div>
            </Stack>
          </Card>
        </Stack>
      </div>
    </Center>
  );
}
