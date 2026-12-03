import { useT } from '../store/settings';
import { DownloadsList } from '../components/SidePanel';
import { PageShell } from './PageShell';

export default function DownloadsPage() {
  const t = useT();
  return (
    <PageShell title={t('Téléchargements', 'Downloads')}>
      <DownloadsList />
    </PageShell>
  );
}
