import { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import { native } from '../native';
import { useT } from '../store/settings';
import { useUi } from '../store/ui';
import { PageShell } from './PageShell';

const COUNTRIES = [
  { id: 'fr', fr: 'France', en: 'France', city: 'Paris' },
  { id: 'de', fr: 'Allemagne', en: 'Germany', city: 'Francfort' },
  { id: 'uk', fr: 'Royaume-Uni', en: 'United Kingdom', city: 'Londres' },
  { id: 'us', fr: 'États-Unis', en: 'United States', city: 'New York' },
  { id: 'ca', fr: 'Canada', en: 'Canada', city: 'Montréal' },
  { id: 'jp', fr: 'Japon', en: 'Japan', city: 'Tokyo' },
  { id: 'au', fr: 'Australie', en: 'Australia', city: 'Sydney' },
];

export default function VpnPage() {
  const t = useT();
  const notify = useUi((s) => s.notify);
  const [current, setCurrent] = useState<string | null>(() => localStorage.getItem('explore:vpn'));
  const [latency, setLatency] = useState<Record<string, number | null> | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);

  useEffect(() => {
    void native.vpn.ping().then((list) => setLatency(Object.fromEntries(list)));
  }, []);

  const choose = async (id: string | null) => {
    if (connecting) return;
    setConnecting(id);
    try {
      await native.vpn.set(id);
      setCurrent(id);
      if (id) localStorage.setItem('explore:vpn', id);
      else localStorage.removeItem('explore:vpn');
      notify(id ? t('VPN activé pour les nouvelles connexions', 'VPN on for new connections') : t('VPN désactivé', 'VPN off'));
    } catch (e) {
      notify(String(e));
    } finally {
      setConnecting(null);
    }
  };

  return (
    <PageShell title="VPN" width="max-w-2xl">
      <p className="mb-6 max-w-[62ch] text-muted">
        {t(
          'Le trafic des onglets passe par un proxy public du pays choisi, pris parmi les serveurs actifs du moment. Ce n’est pas un VPN chiffré : le proxy voit les sites visités (pas le contenu des pages HTTPS). Si le serveur tombe, Explore en cherche un autre, puis repasse en connexion directe. La recherche Google et DuckDuckGo reste en direct.',
          'Tab traffic goes through a public proxy in the chosen country, picked among the servers that are up right now. This is not an encrypted VPN: the proxy sees which sites you visit (not the content of HTTPS pages). If the server goes down, Explore looks for another one, then falls back to a direct connection. Google and DuckDuckGo search stay direct.',
        )}
      </p>
      <ul className="divide-y divide-line rounded-panel border border-line">
        <li>
          <button onClick={() => choose(null)} className="flex h-12 w-full items-center gap-3 px-4 text-left hover:bg-hover">
            <span className="flex-1">{t('Désactivé — connexion directe', 'Off — direct connection')}</span>
            {current === null && <Check size={16} className="text-accent" />}
          </button>
        </li>
        {COUNTRIES.map((c) => {
          const ms = latency?.[c.id];
          return (
            <li key={c.id}>
              <button onClick={() => choose(c.id)} className="flex h-12 w-full items-center gap-3 px-4 text-left hover:bg-hover">
                <img src={`https://flagcdn.com/w40/${c.id === 'uk' ? 'gb' : c.id}.png`} alt="" width={20} height={14} className="rounded-[2px]" />
                <span className="flex-1">
                  {t(c.fr, c.en)} <span className="text-faint">{c.city}</span>
                </span>
                <span className={`tabular-nums ${ms == null ? 'text-faint' : 'text-muted'}`}>
                  {connecting === c.id
                    ? t('connexion…', 'connecting…')
                    : latency === null
                      ? t('mesure…', 'measuring…')
                      : ms == null
                        ? t('aucun serveur', 'no server')
                        : `${ms} ms`}
                </span>
                <span className="w-4">{current === c.id && <Check size={16} className="text-accent" />}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </PageShell>
  );
}
