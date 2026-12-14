import * as React from 'react';
import { ResourceLink, Timestamp } from '@openshift-console/dynamic-plugin-sdk';

import {
  BundleModel,
  ChallengeModel,
  CertificateModel,
  CertificateRequestModel,
  ClusterIssuerModel,
  IssuerModel,
  OrderModel,
} from '../../models';
import {
  BundleKind,
  CertificateKind,
  CertificateRequestKind,
  ChallengeKind,
  IssuerKind,
  OrderKind,
} from '../../types';
import { formatTimeUntil } from '../../utils/duration';
import { ExpiryConfig, getExpiryStatus, useExpiryConfig } from '../../utils/expiry';
import { getIssuerType, getLatestCondition, getReadyCondition, getSyncedCondition } from '../../utils/certStatus';
import ConditionLabel from '../list/ConditionLabel';
import GenericResourceList, { ExtraColumn } from '../list/GenericResourceList';

const issuerRefColumn = <T extends CertificateKind | CertificateRequestKind | OrderKind>(): ExtraColumn<T> => ({
  id: 'issuer',
  title: 'Issuer',
  render: (obj) => obj.spec?.issuerRef?.name || '-',
  sortValue: (obj) => obj.spec?.issuerRef?.name,
});

const EXPIRY_RANK = { ok: 0, criticalDate: 1, expiring: 2, expired: 3 };

const certificateColumns = (cfg?: ExpiryConfig): ExtraColumn<CertificateKind>[] => [
  {
    id: 'ready',
    title: 'Ready',
    render: (obj) => (
      <ConditionLabel
        condition={getReadyCondition(obj)}
        expiry={getExpiryStatus(obj.status?.notAfter, cfg)}
        notAfter={obj.status?.notAfter}
      />
    ),
    sortValue: (obj) => {
      const ready = getReadyCondition(obj)?.status === 'True' ? 1 : 0;
      return EXPIRY_RANK[getExpiryStatus(obj.status?.notAfter, cfg)] * 10 + (1 - ready);
    },
  },
  {
    id: 'secret',
    title: 'Secret',
    sortValue: (obj) => obj.spec?.secretName,
    render: (obj) =>
      obj.spec?.secretName ? (
        <ResourceLink
          groupVersionKind={{ group: '', version: 'v1', kind: 'Secret' }}
          name={obj.spec.secretName}
          namespace={obj.metadata?.namespace}
        />
      ) : (
        '-'
      ),
  },
  issuerRefColumn<CertificateKind>(),
  {
    id: 'notAfter',
    title: 'Not After',
    sortValue: (obj) => obj.status?.notAfter,
    render: (obj) => (obj.status?.notAfter ? <Timestamp timestamp={obj.status.notAfter} /> : '-'),
  },
  {
    id: 'renews',
    title: 'Renews in',
    sortValue: (obj) => obj.status?.renewalTime,
    render: (obj) => formatTimeUntil(obj.status?.renewalTime),
  },
  {
    id: 'message',
    title: 'Message',
    sortValue: (obj) => getLatestCondition(obj)?.message,
    render: (obj) => getLatestCondition(obj)?.message || '-',
  },
];

const certificateRequestColumns: ExtraColumn<CertificateRequestKind>[] = [
  {
    id: 'ready',
    title: 'Ready',
    render: (obj) => <ConditionLabel condition={getReadyCondition(obj)} />,
    sortValue: (obj) => getReadyCondition(obj)?.status,
  },
  issuerRefColumn<CertificateRequestKind>(),
];

const issuerColumns: ExtraColumn<IssuerKind>[] = [
  {
    id: 'ready',
    title: 'Ready',
    render: (obj) => <ConditionLabel condition={getReadyCondition(obj)} />,
    sortValue: (obj) => getReadyCondition(obj)?.status,
  },
  {
    id: 'type',
    title: 'Type',
    render: (obj) => getIssuerType(obj.spec),
    sortValue: (obj) => getIssuerType(obj.spec),
  },
];

const orderColumns: ExtraColumn<OrderKind>[] = [
  {
    id: 'state',
    title: 'State',
    render: (obj) => obj.status?.state || '-',
    sortValue: (obj) => obj.status?.state,
  },
  {
    id: 'reason',
    title: 'Reason',
    render: (obj) => obj.status?.reason || '-',
    sortValue: (obj) => obj.status?.reason,
  },
  issuerRefColumn<OrderKind>(),
];

const challengeColumns: ExtraColumn<ChallengeKind>[] = [
  {
    id: 'state',
    title: 'State',
    render: (obj) => obj.status?.state || '-',
    sortValue: (obj) => obj.status?.state,
  },
  {
    id: 'reason',
    title: 'Reason',
    render: (obj) => obj.status?.reason || '-',
    sortValue: (obj) => obj.status?.reason,
  },
  {
    id: 'type',
    title: 'Type',
    render: (obj) => obj.spec?.type || '-',
    sortValue: (obj) => obj.spec?.type,
  },
];

const bundleColumns: ExtraColumn<BundleKind>[] = [
  {
    id: 'synced',
    title: 'Synced',
    render: (obj) => <ConditionLabel condition={getSyncedCondition(obj)} trueText="Synced" falseText="NotSynced" />,
    sortValue: (obj) => getSyncedCondition(obj)?.status,
  },
  {
    id: 'target',
    title: 'Target',
    sortValue: (obj) => obj.spec?.target?.configMap?.key ?? obj.spec?.target?.secret?.key,
    render: (obj) => {
      const target = obj.spec?.target;
      if (!target) {
        return '-';
      }
      if (target.configMap?.key) {
        return `ConfigMap: ${target.configMap.key}`;
      }
      if (target.secret?.key) {
        return `Secret: ${target.secret.key}`;
      }
      return '-';
    },
  },
];

type ListProps = { namespace?: string };

const useCertificateColumns = (): ExtraColumn<CertificateKind>[] => {
  const cfg = useExpiryConfig();
  return React.useMemo(() => certificateColumns(cfg), [cfg]);
};

export const CertificateList: React.FC<ListProps> = ({ namespace }) => (
  <GenericResourceList<CertificateKind>
    model={CertificateModel}
    namespace={namespace}
    useExtraColumns={useCertificateColumns}
  />
);

export const CertificateRequestList: React.FC<ListProps> = ({ namespace }) => (
  <GenericResourceList<CertificateRequestKind>
    model={CertificateRequestModel}
    namespace={namespace}
    useExtraColumns={() => certificateRequestColumns}
  />
);

export const IssuerList: React.FC<ListProps> = ({ namespace }) => (
  <GenericResourceList<IssuerKind>
    model={IssuerModel}
    namespace={namespace}
    useExtraColumns={() => issuerColumns}
  />
);

export const ClusterIssuerList: React.FC<ListProps> = () => (
  <GenericResourceList<IssuerKind> model={ClusterIssuerModel} useExtraColumns={() => issuerColumns} />
);

export const OrderList: React.FC<ListProps> = ({ namespace }) => (
  <GenericResourceList<OrderKind>
    model={OrderModel}
    namespace={namespace}
    useExtraColumns={() => orderColumns}
  />
);

export const ChallengeList: React.FC<ListProps> = ({ namespace }) => (
  <GenericResourceList<ChallengeKind>
    model={ChallengeModel}
    namespace={namespace}
    useExtraColumns={() => challengeColumns}
  />
);

export const BundleList: React.FC<ListProps> = () => (
  <GenericResourceList<BundleKind> model={BundleModel} useExtraColumns={() => bundleColumns} />
);
