/** Global Combat Rules, scenario profiles, balance targets and class override overview (DS-08, spec §15-16). */
import { useSearchParams } from 'react-router-dom';
import { useRules } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Empty, Tabs } from '@/ui/components';
import { ClassesTab } from './ClassesTab';
import { RulesTab } from './RulesTab';
import { ScenariosTab } from './ScenariosTab';
import { TargetsTab } from './TargetsTab';
import './rules.css';

const TABS = [
  { id: 'rules', label: 'Global rules' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'targets', label: 'Balance targets' },
  { id: 'classes', label: 'Class overrides' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function RulesWorkspace() {
  const rules = useRules();
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useViewState<TabId>('rules.tab', 'rules');
  const q = params.get('tab');
  const tab = TABS.some((t) => t.id === q) ? (q as TabId) : saved;
  const change = (t: TabId) => {
    setSaved(t);
    setParams({ tab: t }, { replace: true });
  };
  return (
    <div className="workspace rules-ws">
      <h1 style={{ fontSize: '1.15em' }}>Combat Rules</h1>
      <Tabs tabs={TABS} value={tab} onChange={change} />
      {tab === 'rules' && (rules ? <RulesTab rules={rules} /> : <Empty title="Loading rules" />)}
      {tab === 'scenarios' && <ScenariosTab />}
      {tab === 'targets' && <TargetsTab />}
      {tab === 'classes' && <ClassesTab />}
    </div>
  );
}
