import { useState } from 'react';
import { native } from '../native';
import { supabase } from '../lib/supabase';
import { useT } from '../store/settings';
import { useUi } from '../store/ui';
import { Dialog } from './Overlays';

export function AuthDialog() {
  const t = useT();
  const { dialog, authMode, openDialog } = useUi();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  if (dialog !== 'auth') return null;

  const close = () => {
    openDialog(null);
    setError('');
    setInfo('');
  };
  const setMode = (m: typeof authMode) => {
    openDialog('auth', m);
    setError('');
    setInfo('');
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    run(async () => {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        close();
      } else if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: await native.authRedirect() } });
        if (error) throw error;
        setInfo(t('Compte créé. Ouvrez le lien reçu par e-mail pour le confirmer.', 'Account created. Open the link we emailed you to confirm it.'));
      } else if (authMode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: await native.authRedirect() });
        if (error) throw error;
        setInfo(t('E-mail envoyé. Le lien ouvre Explore pour choisir un nouveau mot de passe.', 'Email sent. The link opens Explore so you can choose a new password.'));
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        close();
        useUi.getState().notify(t('Mot de passe modifié', 'Password changed'));
      }
    });

  const magicLink = () =>
    run(async () => {
      const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: await native.authRedirect() } });
      if (error) throw error;
      setInfo(t('Lien de connexion envoyé. Ouvrez-le depuis cet ordinateur.', 'Sign-in link sent. Open it on this computer.'));
    });

  const oauth = (provider: 'discord' | 'google') =>
    run(async () => {
      const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { skipBrowserRedirect: true, redirectTo: await native.authRedirect() } });
      if (error) throw error;
      if (data.url) await native.openExternal(data.url);
      setInfo(t('Terminez la connexion dans votre navigateur.', 'Finish signing in in your browser.'));
    });

  const titles = {
    login: t('Se connecter', 'Sign in'),
    signup: t('Créer un compte', 'Create account'),
    forgot: t('Mot de passe oublié', 'Forgot password'),
    reset: t('Nouveau mot de passe', 'New password'),
  };

  return (
    <Dialog onClose={close} label={titles[authMode]} width="w-[380px]">
      <form
        className="flex flex-col gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <h2 className="text-[15px] font-medium">{titles[authMode]}</h2>
          <p className="text-muted">{t('Votre compte synchronise l’historique et les favoris.', 'Your account syncs history and bookmarks.')}</p>
        </div>
        {authMode !== 'reset' && (
          <input className="field" type="email" required autoFocus placeholder={t('Adresse e-mail', 'Email address')} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
        {authMode !== 'forgot' && (
          <input
            className="field"
            type="password"
            required
            minLength={6}
            placeholder={authMode === 'reset' ? t('Nouveau mot de passe', 'New password') : t('Mot de passe', 'Password')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        {error && <p className="text-danger">{error}</p>}
        {info && <p className="text-ok">{info}</p>}
        <button className="btn-primary justify-center" disabled={busy}>
          {authMode === 'login' ? t('Se connecter', 'Sign in') : authMode === 'signup' ? t('Créer le compte', 'Create account') : authMode === 'forgot' ? t('Envoyer le lien', 'Send link') : t('Enregistrer', 'Save')}
        </button>
        {authMode === 'login' && (
          <>
            <button type="button" className="btn justify-center" disabled={busy || !email} onClick={magicLink}>
              {t('Recevoir un lien de connexion', 'Email me a sign-in link')}
            </button>
            <div className="flex gap-2">
              <button type="button" className="btn flex-1 justify-center" disabled={busy} onClick={() => oauth('google')}>
                Google
              </button>
              <button type="button" className="btn flex-1 justify-center" disabled={busy} onClick={() => oauth('discord')}>
                Discord
              </button>
            </div>
          </>
        )}
        <div className="flex justify-between pt-1 text-muted">
          {authMode === 'login' ? (
            <>
              <button type="button" className="hover:text-fg" onClick={() => setMode('signup')}>
                {t('Créer un compte', 'Create an account')}
              </button>
              <button type="button" className="hover:text-fg" onClick={() => setMode('forgot')}>
                {t('Mot de passe oublié ?', 'Forgot password?')}
              </button>
            </>
          ) : authMode !== 'reset' ? (
            <button type="button" className="hover:text-fg" onClick={() => setMode('login')}>
              {t('J’ai déjà un compte', 'I already have an account')}
            </button>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
