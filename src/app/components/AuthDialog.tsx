import { useState } from 'react';
import { native } from '../native';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  signInWithEmailAndPassword,
  updatePassword,
} from 'firebase/auth';
import { auth, rememberLinkEmail } from '../lib/cloud';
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
      setError(authMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    run(async () => {
      if (authMode === 'login') {
        await signInWithEmailAndPassword(auth, email, password);
        close();
      } else if (authMode === 'signup') {
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(user).catch(() => {});
        close();
        useUi.getState().notify(t('Compte créé', 'Account created'));
      } else if (authMode === 'forgot') {
        await sendPasswordResetEmail(auth, email);
        setInfo(t('E-mail envoyé. Suivez le lien pour choisir un nouveau mot de passe.', 'Email sent. Follow the link to choose a new password.'));
      } else {
        if (!auth.currentUser) throw new Error(t('Connectez-vous d’abord.', 'Sign in first.'));
        await updatePassword(auth.currentUser, password);
        close();
        useUi.getState().notify(t('Mot de passe modifié', 'Password changed'));
      }
    });

  const magicLink = () =>
    run(async () => {
      await sendSignInLinkToEmail(auth, email, { url: await native.authRedirect(), handleCodeInApp: true });
      rememberLinkEmail(email);
      setInfo(t('Lien de connexion envoyé. Ouvrez-le depuis cet ordinateur.', 'Sign-in link sent. Open it on this computer.'));
    });

  const google = () =>
    run(async () => {
      const back = new URL(await native.authRedirect());
      const page = new URL('/auth/google', back);
      page.searchParams.set('state', back.searchParams.get('state') ?? '');
      page.searchParams.set('key', auth.config.apiKey);
      page.searchParams.set('domain', auth.config.authDomain ?? '');
      await native.openExternal(page.toString());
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
            <button type="button" className="btn justify-center" disabled={busy} onClick={google}>
              {t('Continuer avec Google', 'Continue with Google')}
            </button>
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

/** Messages Firebase traduits pour les erreurs courantes. */
function authMessage(e: unknown, t: (fr: string, en: string) => string): string {
  const code = (e as { code?: string })?.code ?? '';
  const known: Record<string, [string, string]> = {
    'auth/invalid-credential': ['Adresse ou mot de passe incorrect.', 'Wrong email or password.'],
    'auth/invalid-email': ['Adresse e-mail invalide.', 'Invalid email address.'],
    'auth/email-already-in-use': ['Un compte existe déjà avec cette adresse.', 'An account already uses this email.'],
    'auth/weak-password': ['Mot de passe trop court (6 caractères minimum).', 'Password too short (at least 6 characters).'],
    'auth/too-many-requests': ['Trop de tentatives. Réessayez dans quelques minutes.', 'Too many attempts. Try again in a few minutes.'],
    'auth/requires-recent-login': ['Reconnectez-vous puis réessayez.', 'Sign in again, then retry.'],
    'auth/network-request-failed': ['Pas de connexion au serveur.', 'Cannot reach the server.'],
  };
  if (known[code]) return t(...known[code]);
  return e instanceof Error ? e.message : String(e);
}
