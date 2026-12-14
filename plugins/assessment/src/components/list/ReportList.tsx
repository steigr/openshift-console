import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  K8sResourceCommon,
  ListPageBody,
  ListPageFilter,
  ListPageHeader,
  ResourceLink,
  RowFilter,
  RowSearchFilter,
  TableColumn,
  Timestamp,
  useActiveColumns,
  useK8sWatchResource,
  useListPageFilter,
} from '@openshift-console/dynamic-plugin-sdk';
import { EmptyState, EmptyStateBody } from '@patternfly/react-core';
import { Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';

import { gvk, TrivyModel } from '../../models';
import ActionsDropdown from '../actions/ActionsDropdown';
import { useResourceActions } from '../actions/useResourceActions';
import { SortGetter, SortValue, useSortableRows } from './sort';

export type Column<T> = {
  id: string;
  // Translation key, translated by the list.
  title: string;
  render: (obj: T) => React.ReactNode;
  // Columns without one are not sortable.
  sortValue?: (obj: T) => SortValue;
  // Hidden until the user enables it in "Manage columns".
  additional?: boolean;
};

// IDs the console's column management treats specially: "name" cannot be hidden and
// "namespace" is only shown in "All projects".
const NAME_COLUMN = 'name';
const NAMESPACE_COLUMN = 'namespace';
const CREATED_COLUMN = 'created';

/**
 * The console's "Manage columns": ListPageFilter renders the button and modal from `columnLayout`,
 * and `useActiveColumns` stores the selection in the user's console settings.
 */
const useManagedColumns = <T extends K8sResourceCommon>(model: TrivyModel, columns: Column<T>[]) => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const id = `${model.group}~${model.version}~${model.kind}`;
  const all = React.useMemo<TableColumn<T>[]>(
    () => [
      { id: NAME_COLUMN, title: t('Name') },
      ...(model.namespaced ? [{ id: NAMESPACE_COLUMN, title: t('Namespace') }] : []),
      ...columns.map((c) => ({ id: c.id, title: t(c.title), additional: c.additional })),
      { id: CREATED_COLUMN, title: t('Created'), additional: true },
    ],
    [t, model.namespaced, columns],
  );
  const [activeColumns, loaded] = useActiveColumns<T>({
    columns: all,
    showNamespaceOverride: false,
    columnManagementID: id,
  });
  const activeColumnIDs = React.useMemo(
    () => (loaded ? new Set(activeColumns.map((c) => c.id)) : undefined),
    [activeColumns, loaded],
  );
  const columnLayout = React.useMemo(
    () => ({
      id,
      type: model.label,
      columns: all.map(({ id: columnID, title, additional }) => ({ id: columnID, title, additional })),
      selectedColumns: activeColumnIDs ?? new Set(all.filter((c) => !c.additional).map((c) => c.id)),
    }),
    [id, model.label, all, activeColumnIDs],
  );
  return { activeColumnIDs: activeColumnIDs ?? columnLayout.selectedColumns, columnLayout };
};

function ResourceRow<T extends K8sResourceCommon>({
  obj,
  model,
  showNamespace,
  showCreated,
  columns,
}: {
  obj: T;
  model: TrivyModel;
  showNamespace: boolean;
  showCreated: boolean;
  columns: Column<T>[];
}) {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const [actions] = useResourceActions(model, obj);
  return (
    <Tr>
      <Td dataLabel={t('Name')}>
        <ResourceLink groupVersionKind={gvk(model)} name={obj.metadata?.name} namespace={obj.metadata?.namespace} />
      </Td>
      {showNamespace && (
        <Td dataLabel={t('Namespace')}>
          <ResourceLink kind="Namespace" name={obj.metadata?.namespace} />
        </Td>
      )}
      {columns.map((c) => (
        <Td key={c.id} dataLabel={t(c.title)}>
          {c.render(obj)}
        </Td>
      ))}
      {showCreated && (
        <Td dataLabel={t('Created')}>
          <Timestamp timestamp={obj.metadata?.creationTimestamp} />
        </Td>
      )}
      <Td isActionCell>
        <ActionsDropdown actions={actions} isKebab />
      </Td>
    </Tr>
  );
}

type ResourceTableProps<T extends K8sResourceCommon> = {
  model: TrivyModel;
  rows: T[];
  columns: Column<T>[];
  showNamespace: boolean;
  loaded: boolean;
  loadError?: unknown;
  activeColumnIDs: Set<string>;
};

function ResourceTable<T extends K8sResourceCommon>({
  model,
  rows,
  columns,
  showNamespace,
  loaded,
  loadError,
  activeColumnIDs,
}: ResourceTableProps<T>) {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const namespaceShown = showNamespace && activeColumnIDs.has(NAMESPACE_COLUMN);
  const createdShown = activeColumnIDs.has(CREATED_COLUMN);
  const shown = columns.filter((c) => activeColumnIDs.has(c.id));
  const getters: SortGetter<T>[] = [
    (o) => o.metadata?.name,
    ...(namespaceShown ? [(o: T) => o.metadata?.namespace] : []),
    ...shown.map((c) => c.sortValue),
    ...(createdShown ? [(o: T) => o.metadata?.creationTimestamp] : []),
    undefined,
  ];
  const { sorted, sortProps } = useSortableRows(rows, getters);
  let col = 0;

  if (loadError) {
    return (
      <EmptyState>
        <EmptyStateBody>{String((loadError as Error)?.message || loadError)}</EmptyStateBody>
      </EmptyState>
    );
  }
  if (!loaded) {
    return (
      <EmptyState>
        <EmptyStateBody>{t('Loading...')}</EmptyStateBody>
      </EmptyState>
    );
  }
  if (!sorted.length) {
    return (
      <EmptyState>
        <EmptyStateBody>{t('No {{kind}} found', { kind: t(model.labelPlural) })}</EmptyStateBody>
      </EmptyState>
    );
  }
  return (
    <Table aria-label={t(model.labelPlural)} variant="compact">
      <Thead>
        <Tr>
          <Th sort={sortProps(col++)}>{t('Name')}</Th>
          {namespaceShown && <Th sort={sortProps(col++)}>{t('Namespace')}</Th>}
          {shown.map((c) => (
            <Th key={c.id} sort={sortProps(col++)}>
              {t(c.title)}
            </Th>
          ))}
          {createdShown && <Th sort={sortProps(col++)}>{t('Created')}</Th>}
          <Th screenReaderText={t('Actions')} />
        </Tr>
      </Thead>
      <Tbody>
        {sorted.map((obj) => (
          <ResourceRow
            key={obj.metadata?.uid || `${obj.metadata?.namespace}/${obj.metadata?.name}`}
            obj={obj}
            model={model}
            showNamespace={namespaceShown}
            showCreated={createdShown}
            columns={shown}
          />
        ))}
      </Tbody>
    </Table>
  );
}

export type ReportListProps<T extends K8sResourceCommon> = {
  model: TrivyModel;
  namespace?: string;
  columns: Column<T>[];
  // Built from the loaded objects, so items may reflect what is present (e.g. resource kinds).
  rowFilters?: (data: T[]) => RowFilter<T>[];
  searchFilters?: RowSearchFilter<T>[];
};

/** Sortable, filterable list of one Trivy report kind with "Manage columns" support. */
function ReportList<T extends K8sResourceCommon>({
  model,
  namespace,
  columns,
  rowFilters,
  searchFilters = [],
}: ReportListProps<T>) {
  const { t } = useTranslation('plugin__assessment-console-plugin');

  const [data, loaded, loadError] = useK8sWatchResource<T[]>({
    groupVersionKind: gvk(model),
    isList: true,
    namespaced: model.namespaced,
    namespace: model.namespaced ? namespace : undefined,
  });
  const filters = React.useMemo(() => rowFilters?.(data ?? []) ?? [], [rowFilters, data]);
  const allFilters = React.useMemo(() => [...filters, ...searchFilters], [filters, searchFilters]);
  const [allData, filtered, onFilterChange] = useListPageFilter(data, allFilters);
  const { activeColumnIDs, columnLayout } = useManagedColumns(model, columns);

  return (
    <>
      <ListPageHeader title={t(model.labelPlural)} />
      <ListPageBody>
        <ListPageFilter
          data={allData}
          loaded={loaded}
          rowFilters={filters}
          rowSearchFilters={searchFilters}
          onFilterChange={onFilterChange}
          columnLayout={columnLayout}
        />
        <ResourceTable<T>
          // Remount when the columns change, so the sort index keeps pointing at the same column.
          key={[...activeColumnIDs].join('|')}
          model={model}
          rows={filtered}
          columns={columns}
          showNamespace={model.namespaced && !namespace}
          loaded={loaded}
          loadError={loadError}
          activeColumnIDs={activeColumnIDs}
        />
      </ListPageBody>
    </>
  );
}

export default ReportList;
