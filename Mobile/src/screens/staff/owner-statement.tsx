import { FINANCIAL_EPOCH } from '@pms/financialEpoch';
import { unitSelectLabel } from '@pms/formatters';
import { buildOwnerStatementHtml as buildDoc } from '@pms/ownerStatementDoc';
import { useQuery } from '@tanstack/react-query';
import * as Print from 'expo-print';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { PageHead, PillTabs, PmsButton, PmsCard } from '@/components/pms/kit';
import { AppText, Icon, Modal, SearchInput } from '@/components/ui';
import { pmsColors, pmsFonts } from '@/theme/pms';
import { FormNotice } from '../auth/form';
import { PageGate, StackScreen } from './shared';

interface UnitOption {
  id: string;
  title?: string | null;
  unit_number?: string | null;
  project?: string | null;
  compound?: string | null;
}

/** The website's statement builder (its JS signature takes from/to too, which TypeScript can't infer). */
const buildOwnerStatementHtml = buildDoc as (data: unknown, opts: { from: string; to: string; internal?: boolean; actions?: boolean }) => string;

const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** The website's period presets (OwnerStatement.jsx), never before the books start. */
function presetRange(key: string): { from: string; to: string } {
  const today = cairoToday();
  const [y, m] = today.split('-').map(Number) as [number, number];
  const iso = (yy: number, mm: number, dd: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const clamp = (d: string) => (d < FINANCIAL_EPOCH ? FINANCIAL_EPOCH : d);
  if (key === 'this_month') return { from: clamp(iso(y, m, 1)), to: today };
  if (key === 'last_month') {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return { from: clamp(iso(py, pm, 1)), to: iso(py, pm, lastDay(py, pm)) };
  }
  if (key === 'this_year') return { from: clamp(iso(y, 1, 1)), to: today };
  return { from: FINANCIAL_EPOCH, to: today };
}

type Preset = 'this_month' | 'last_month' | 'this_year' | 'all';
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_year', label: 'This year' },
  { key: 'all', label: 'Since the start' },
];

/**
 * Owner statement (website /admin/owner-statement): pick a unit and a period, see the exact document the owner
 * receives (the website's own builder), and print it or save it as a PDF.
 */
export function StaffOwnerStatement() {
  return (
    <StackScreen title="Owner Statement">
      <PageGate pages={['owner_statement']} what="Owner statements">
        <StatementBody />
      </PageGate>
    </StackScreen>
  );
}

function StatementBody() {
  const [unitId, setUnitId] = useState('');
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [preset, setPreset] = useState<Preset>('this_month');
  const [internal, setInternal] = useState(false);
  const [requested, setRequested] = useState<{ unitId: string; from: string; to: string } | null>(null);
  const units = useQuery({ queryKey: ['pms', 'units', 'statement'], queryFn: async () => (await api.get<UnitOption[]>('/pms/units')).data ?? [] });
  const statement = useQuery({
    queryKey: ['pms', 'owner-statement', requested],
    queryFn: async () => (await api.get('/pms/reports/owner-statement', { params: { unit_id: requested!.unitId, from_date: requested!.from, to_date: requested!.to } })).data,
    enabled: !!requested,
  });
  const html = useMemo(
    () => (statement.data && requested ? (buildOwnerStatementHtml(statement.data, { from: requested.from, to: requested.to, internal, actions: false })) : ''),
    [statement.data, requested, internal]
  );
  const unit = (units.data ?? []).find((u) => String(u.id) === unitId);
  const term = search.trim().toLowerCase();
  const list = (units.data ?? []).filter((u) => !term || [u.unit_number, u.title, u.project, u.compound].join(' ').toLowerCase().includes(term));

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
        <PageHead eyebrow="Inventory" title="Owner statement" subtitle="The statement each owner receives: stays, commission, expenses and the amount due." />
        <PmsCard style={styles.gap}>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose the unit" onPress={() => setPicking(true)} style={styles.picker}>
            <Icon name="business-outline" size={18} color={pmsColors.ink} />
            <AppText style={styles.pickerText} numberOfLines={1}>
              {unit ? unitSelectLabel(unit) : 'Choose the unit'}
            </AppText>
            <Icon name="chevron-down" size={18} color={pmsColors.muted} />
          </Pressable>
          <PillTabs items={PRESETS} value={preset} onChange={setPreset} />
          <AppText variant="secondary">{`${presetRange(preset).from} → ${presetRange(preset).to}`}</AppText>
          <View style={styles.row}>
            <AppText variant="label" style={styles.flex}>
              Internal view (commission and costs)
            </AppText>
            <Switch value={internal} onValueChange={setInternal} />
          </View>
          <View style={styles.row}>
            <PmsButton title="Show statement" icon="document-text-outline" disabled={!unitId} loading={statement.isFetching} onPress={() => setRequested({ unitId, ...presetRange(preset) })} />
            {html ? <PmsButton title="Print / PDF" icon="print-outline" variant="secondary" onPress={() => void Print.printAsync({ html }).catch(() => {})} /> : null}
          </View>
          {statement.error ? <FormNotice tone="danger" text={toApiError(statement.error).message} /> : null}
        </PmsCard>
      </ScrollView>
      {html ? (
        <View style={styles.doc}>
          <WebView originWhitelist={['*']} source={{ html }} style={styles.flex} />
        </View>
      ) : null}

      <Modal visible={picking} title="Choose the unit" onClose={() => setPicking(false)}>
        <SearchInput value={search} onChangeText={setSearch} placeholder="Unit number, project…" />
        <FlatList
          style={styles.unitList}
          data={list}
          keyExtractor={(u) => String(u.id)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" onPress={() => (setUnitId(String(item.id)), setPicking(false))} style={styles.unitRow}>
              <AppText variant="bodyStrong" style={styles.flex}>
                {unitSelectLabel(item)}
              </AppText>
              {String(item.id) === unitId ? <Icon name="checkmark" size={18} color={pmsColors.ink} /> : null}
            </Pressable>
          )}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  controls: { padding: 16, gap: 12 },
  gap: { gap: 12 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: pmsColors.line, backgroundColor: pmsColors.white },
  pickerText: { flex: 1, fontFamily: pmsFonts.medium, fontSize: 15, color: pmsColors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  doc: { flex: 2, margin: 12, marginTop: 0, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: pmsColors.line },
  unitList: { maxHeight: 460, marginTop: 8 },
  unitRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: pmsColors.line },
});
