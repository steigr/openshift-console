import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Timestamp } from '@openshift-console/dynamic-plugin-sdk';
import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  EmptyState,
  EmptyStateBody,
  Label,
  SearchInput,
  ToggleGroup,
  ToggleGroupItem,
} from '@patternfly/react-core';
import { ExpandableRowContent, Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';

import { SEVERITIES, SeverityID } from '../../utils/report';
import { severityOf } from '../../utils/vulnerabilities';
import { SortGetter, useSortableRows } from '../list/sort';

export const NS = 'plugin__assessment-console-plugin';

export const SeverityLabel: React.FC<{ severity?: string }> = ({ severity }) => {
  const { t } = useTranslation(NS);
  const s = SEVERITIES.find((x) => x.id === severityOf({ severity }));
  return (
    <Label color={s.color} isCompact>
      {t(s.title)}
    </Label>
  );
};

export const OptionalTimestamp: React.FC<{ timestamp?: string | null; simple?: boolean }> = ({ timestamp, simple }) =>
  timestamp ? <Timestamp timestamp={timestamp} simple={simple} /> : <>-</>;

export type DetailItem = {
  // Translation key.
  term: string;
  value: React.ReactNode;
  // Spans the full width (long text).
  wide?: boolean;
};

/** Description list groups without the list, for embedding in an existing one; empty values render as "-". */
export const DetailGroups: React.FC<{ items: DetailItem[] }> = ({ items }) => {
  const { t } = useTranslation(NS);
  return (
    <>
      {items.map((item) => (
        <DescriptionListGroup key={item.term} style={item.wide ? { gridColumn: '1 / -1' } : undefined}>
          <DescriptionListTerm>{t(item.term)}</DescriptionListTerm>
          <DescriptionListDescription>
            {item.value === undefined || item.value === null || item.value === '' ? '-' : item.value}
          </DescriptionListDescription>
        </DescriptionListGroup>
      ))}
    </>
  );
};

/** Two-column header above a tab's table. */
export const ReportDetails: React.FC<{ items: DetailItem[] }> = ({ items }) => (
  <DescriptionList isCompact isHorizontal columnModifier={{ default: '1Col', lg: '2Col' }}>
    <DetailGroups items={items} />
  </DescriptionList>
);

/** Multi-select severity toggles, each labelled with its count. */
export const SeverityToggles: React.FC<{
  selected: SeverityID[];
  onChange: (selected: SeverityID[]) => void;
  counts: Record<SeverityID, number>;
}> = ({ selected, onChange, counts }) => {
  const { t } = useTranslation(NS);
  return (
    <ToggleGroup aria-label={t('Severity')}>
      {SEVERITIES.map((s) => (
        <ToggleGroupItem
          key={s.id}
          buttonId={`assessment-severity-${s.id}`}
          text={`${t(s.title)} (${counts[s.id]})`}
          isSelected={selected.includes(s.id)}
          onChange={(_e, on) => onChange(on ? [...selected, s.id] : selected.filter((x) => x !== s.id))}
        />
      ))}
    </ToggleGroup>
  );
};

export const TextFilter: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string }> = ({
  value,
  onChange,
  placeholder,
}) => (
  <SearchInput
    value={value}
    placeholder={placeholder}
    onChange={(_e, v) => onChange(v)}
    onClear={() => onChange('')}
    style={{ minWidth: '16rem' }}
  />
);

export type TableColumn<T> = {
  id: string;
  // Translation key.
  title: string;
  render: (row: T) => React.ReactNode;
  sortValue?: SortGetter<T>;
  wrap?: boolean;
};

type FindingsTableProps<T> = {
  rows: T[];
  total: number;
  columns: TableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  // Rows with expandable details; columns are then preceded by an expand toggle.
  details?: (row: T) => React.ReactNode | undefined;
  defaultSort?: { index: number; direction: 'asc' | 'desc' };
  // Translation keys.
  ariaLabel: string;
  emptyText: string;
};

/** Client-side sortable table of a report's findings, with optional expandable rows. */
export function FindingsTable<T>({
  rows,
  total,
  columns,
  rowKey,
  details,
  defaultSort = { index: 0, direction: 'asc' },
  ariaLabel,
  emptyText,
}: FindingsTableProps<T>) {
  const { t } = useTranslation(NS);
  // The expand toggle occupies the first column when rows have details.
  const offset = details ? 1 : 0;
  const { sorted, sortProps } = useSortableRows(
    rows,
    [...(details ? [undefined] : []), ...columns.map((c) => c.sortValue)],
    defaultSort.index + offset,
    defaultSort.direction,
  );
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });

  if (!sorted.length) {
    return (
      <EmptyState>
        <EmptyStateBody>{total ? t('No entries match the selected filters') : t(emptyText)}</EmptyStateBody>
      </EmptyState>
    );
  }
  return (
    <Table aria-label={t(ariaLabel)} variant="compact" isExpandable={!!details}>
      <Thead>
        <Tr>
          {details && <Th screenReaderText={t('Details')} />}
          {columns.map((c, i) => (
            <Th key={c.id} sort={sortProps(i + offset)}>
              {t(c.title)}
            </Th>
          ))}
        </Tr>
      </Thead>
      {sorted.map((row, index) => {
        const key = rowKey(row, index);
        const content = details?.(row);
        const isExpanded = expanded.has(key);
        return (
          <Tbody key={key} isExpanded={isExpanded}>
            <Tr>
              {details && (
                <Td
                  expand={
                    content ? { rowIndex: index, isExpanded, onToggle: () => toggle(key) } : undefined
                  }
                />
              )}
              {columns.map((c) => (
                <Td key={c.id} dataLabel={t(c.title)} modifier={c.wrap ? 'breakWord' : 'nowrap'}>
                  {c.render(row)}
                </Td>
              ))}
            </Tr>
            {content && (
              <Tr isExpanded={isExpanded}>
                <Td colSpan={columns.length + offset}>
                  {isExpanded && <ExpandableRowContent>{content}</ExpandableRowContent>}
                </Td>
              </Tr>
            )}
          </Tbody>
        );
      })}
    </Table>
  );
}

/** Ordered list of non-empty strings, or nothing. */
export const Lines: React.FC<{ items?: (string | undefined)[] | null }> = ({ items }) => {
  const shown = (items ?? []).filter(Boolean);
  return shown.length ? (
    <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
      {shown.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  ) : null;
};
