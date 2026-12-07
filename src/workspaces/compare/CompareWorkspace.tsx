/** Compare & Coverage (DS-10, owner spec §17 and §17.1). */
import { useSearchParams } from 'react-router-dom';
import { useViewState } from '@/state/prefs';
import { Tabs } from '@/ui/components';
import ComparePanel from './ComparePanel';
import CoveragePanel from './CoveragePanel';
import './compare.css';

type Tab = 'compare' | 'coverage';

export default function CompareWorkspace() {
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useViewState<Tab>('compare.tab', 'compare');
  const q = params.get('tab');
  const tab: Tab = q === 'compare' || q === 'coverage' ? q : saved;
  const change = (t: Tab) => {
    setSaved(t);
    setParams({ tab: t }, { replace: true });
  };
  return (
    <div className="workspace">
      <h1 style={{ fontSize: '1.15em' }}>Compare &amp; Coverage</h1>
      <Tabs<Tab> tabs={[{ id: 'compare', label: 'Compare' }, { id: 'coverage', label: 'Coverage' }]} value={tab} onChange={change} />
      <div style={{ paddingTop: 8 }}>{tab === 'compare' ? <ComparePanel /> : <CoveragePanel />}</div>
    </div>
  );
}
