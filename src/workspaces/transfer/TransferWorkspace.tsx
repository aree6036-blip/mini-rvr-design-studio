/** Import, Export and Developer Handoff (DS-M7, owner spec section 19). */
import { useSearchParams } from 'react-router-dom';
import { useViewState } from '@/state/prefs';
import { Tabs } from '@/ui/components';
import ExportTab from './ExportTab';
import HistoryTab from './HistoryTab';
import ImportTab from './ImportTab';
import './transfer.css';

type Tab = 'export' | 'import' | 'history';
const TABS = [
  { id: 'export', label: 'Export' },
  { id: 'import', label: 'Import' },
  { id: 'history', label: 'History' },
] as const;

export default function TransferWorkspace() {
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useViewState<Tab>('transfer.tab', 'export');
  const q = params.get('tab');
  const tab: Tab = q === 'export' || q === 'import' || q === 'history' ? q : saved;
  const change = (t: Tab) => {
    setSaved(t);
    setParams({ tab: t }, { replace: true });
  };
  return (
    <div className="workspace">
      <h1 style={{ fontSize: '1.15em' }}>Import &amp; Export</h1>
      <Tabs<Tab> tabs={TABS} value={tab} onChange={change} />
      <div style={{ paddingTop: 8 }}>{tab === 'export' ? <ExportTab /> : tab === 'import' ? <ImportTab /> : <HistoryTab />}</div>
    </div>
  );
}
