import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  getGroupVersionKindForModel,
  K8sResourceCommon,
  ListPageBody,
  ListPageFilter,
  ListPageHeader,
  ResourceLink,
  Timestamp,
  useK8sWatchResource,
  useListPageFilter,
} from '@openshift-console/dynamic-plugin-sdk';
import { EmptyState, EmptyStateBody } from '@patternfly/react-core';
import { ThProps, Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';

import { CertManagerModel } from '../../models';
import ActionsDropdown from '../actions/ActionsDropdown';
import { useResourceActions } from '../actions/useResourceActions';

export type ExtraColumn<T> = {
  id: string;
  title: string;
  render: (obj: T) => React.ReactNode;
  // Makes the column sortable by this value (undefined sorts last).
  sortValue?: (obj: T) => string | number | undefined;
};

const compareValues = (a?: string | number, b?: string | number): number => {
  if (a === undefined || a === '') {
    return b === undefined || b === '' ? 0 : 1;
  }
  if (b === undefined || b === '') {
    return -1;
  }
  return typeof a === 'number' && typeof b === 'number'
    ? a - b
    : String(a).localeCompare(String(b), undefined, { numeric: true });
};

type GenericResourceListProps<T extends K8sResourceCommon> = {
  model: CertManagerModel;
  namespace?: string;
  // Called with the full watched+filtered dataset once per render, so
  // columns that need a single batched lookup across all rows (e.g. TLS
  // certificate checks) can compute it up front instead of per row.
  useExtraColumns?: (data: T[]) => ExtraColumn<T>[];
};

function ResourceRow<T extends K8sResourceCommon>({
  obj,
  model,
  showNamespace,
  extraColumns,
}: {
  obj: T;
  model: CertManagerModel;
  showNamespace: boolean;
  extraColumns: ExtraColumn<T>[];
}) {
  const [actions] = useResourceActions(model, obj);
  return (
    <Tr>
      <Td dataLabel="Name">
        <ResourceLink
          groupVersionKind={{ group: model.group, version: model.version, kind: model.kind }}
          name={obj.metadata?.name}
          namespace={obj.metadata?.namespace}
        />
      </Td>
      {showNamespace && (
        <Td dataLabel="Namespace">
          <ResourceLink kind="Namespace" name={obj.metadata?.namespace} />
        </Td>
      )}
      {extraColumns.map((c) => (
        <Td key={c.id} dataLabel={c.title}>
          {c.render(obj)}
        </Td>
      ))}
      <Td dataLabel="Created">
        <Timestamp timestamp={obj.metadata?.creationTimestamp} />
      </Td>
      <Td isActionCell>
        <ActionsDropdown actions={actions} isKebab />
      </Td>
    </Tr>
  );
}

function GenericResourceList<T extends K8sResourceCommon>({
  model,
  namespace,
  useExtraColumns = () => [],
}: GenericResourceListProps<T>) {
  const { t } = useTranslation('plugin__cert-manager-console-plugin');

  const watchResult = useK8sWatchResource<T[]>({
    groupVersionKind: getGroupVersionKindForModel({
      apiGroup: model.group,
      apiVersion: model.version,
      kind: model.kind,
    } as any),
    isList: true,
    namespaced: model.namespaced,
    namespace: model.namespaced ? namespace : undefined,
  });
  const [, loaded, loadError] = watchResult;

  const [allData, filtered, onFilterChange] = useListPageFilter(watchResult[0]);
  const extraColumns = useExtraColumns(allData);

  const showNamespace = model.namespaced && !namespace;

  // Sortable columns in display order; Name and Created are always sortable.
  const sortColumns: { id: string; sortValue: (obj: T) => string | number | undefined }[] = [
    { id: 'name', sortValue: (o) => o.metadata?.name },
    ...(showNamespace ? [{ id: 'namespace', sortValue: (o: T) => o.metadata?.namespace }] : []),
    ...extraColumns.map((c) => ({ id: c.id, sortValue: c.sortValue })).filter((c): c is typeof sortColumns[number] => !!c.sortValue),
    { id: 'created', sortValue: (o) => o.metadata?.creationTimestamp },
  ];
  const [sortId, setSortId] = React.useState<string>();
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc');
  const active = sortColumns.find((c) => c.id === sortId);
  const sorted = React.useMemo(() => {
    if (!active) {
      return filtered;
    }
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = active.sortValue(a);
      const bv = active.sortValue(b);
      // Missing values stay last in both directions.
      const missing = (v?: string | number) => v === undefined || v === '';
      if (missing(av) || missing(bv)) {
        return compareValues(av, bv);
      }
      return dir * compareValues(av, bv);
    });
  }, [filtered, active, sortDir]);
  const sortFor = (id: string): ThProps['sort'] | undefined => {
    const idx = sortColumns.findIndex((c) => c.id === id);
    if (idx < 0) {
      return undefined;
    }
    return {
      sortBy: { index: sortId === id ? idx : undefined, direction: sortDir },
      onSort: (_e, _i, direction) => {
        setSortId(id);
        setSortDir(direction);
      },
      columnIndex: idx,
    };
  };

  return (
    <>
      <ListPageHeader title={model.labelPlural} />
      <ListPageBody>
        <ListPageFilter data={allData} loaded={loaded} onFilterChange={onFilterChange} />
        {loadError ? (
          <EmptyState>
            <EmptyStateBody>{String(loadError)}</EmptyStateBody>
          </EmptyState>
        ) : !loaded ? (
          <EmptyState>
            <EmptyStateBody>{t('Loading...')}</EmptyStateBody>
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState>
            <EmptyStateBody>{t('No {{kind}} found', { kind: model.labelPlural })}</EmptyStateBody>
          </EmptyState>
        ) : (
          <Table aria-label={`${model.labelPlural} table`}>
            <Thead>
              <Tr>
                <Th sort={sortFor('name')}>{t('Name')}</Th>
                {showNamespace && <Th sort={sortFor('namespace')}>{t('Namespace')}</Th>}
                {extraColumns.map((c) => (
                  <Th key={c.id} sort={sortFor(c.id)}>
                    {c.title}
                  </Th>
                ))}
                <Th sort={sortFor('created')}>{t('Created')}</Th>
                <Th screenReaderText={t('Actions')} />
              </Tr>
            </Thead>
            <Tbody>
              {sorted.map((obj) => (
                <ResourceRow
                  key={obj.metadata?.uid || obj.metadata?.name}
                  obj={obj}
                  model={model}
                  showNamespace={showNamespace}
                  extraColumns={extraColumns}
                />
              ))}
            </Tbody>
          </Table>
        )}
      </ListPageBody>
    </>
  );
}

export default GenericResourceList;
