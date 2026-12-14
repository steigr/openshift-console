import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  HorizontalNav,
  NavPage,
  ResourceEventStream,
  ResourceIcon,
  ResourceLink,
  ResourceYAMLEditor,
  Timestamp,
  useK8sWatchResource,
} from '@openshift-console/dynamic-plugin-sdk';
import {
  DescriptionList,
  EmptyState,
  EmptyStateBody,
  Flex,
  Label,
  LabelGroup,
  PageSection,
  Title,
} from '@patternfly/react-core';

import { ClusterComplianceReportModel, gvk } from '../../models';
import { ComplianceReportKind } from '../../types';
import ActionsDropdown from '../actions/ActionsDropdown';
import { useComplianceReportActions } from '../actions/complianceActions';
import { complianceDetailItems, ControlsSection, useComplianceControls } from '../compliance/ComplianceOverview';
import { FailedControlsTab } from '../compliance/FailedControlsTab';
import { DetailGroups, NS } from '../report/common';

type TabProps = { obj?: ComplianceReportKind };

/** Metadata, then the report's overview (benchmark, status, schedule), then all its controls. */
const DetailsTab: React.FC<TabProps> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const controls = useComplianceControls(obj);
  if (!obj) {
    return null;
  }
  const labels = obj.metadata?.labels ?? {};
  const owner = obj.metadata?.ownerReferences?.find((o) => o.controller) ?? obj.metadata?.ownerReferences?.[0];
  const [ownerGroup, ownerVersion] = owner?.apiVersion?.includes('/')
    ? owner.apiVersion.split('/')
    : ['core', owner?.apiVersion];

  return (
    <PageSection>
      <Title headingLevel="h2" className="pf-v6-u-mb-md">
        {t('{{kind}} details', { kind: ClusterComplianceReportModel.label })}
      </Title>
      <DescriptionList columnModifier={{ default: '1Col', lg: '2Col' }}>
        <DetailGroups
          items={[
            { term: 'Name', value: obj.metadata?.name },
            {
              term: 'Labels',
              value: Object.keys(labels).length ? (
                <LabelGroup numLabels={6}>
                  {Object.entries(labels).map(([key, value]) => (
                    <Label key={key} isCompact>
                      {key}={value}
                    </Label>
                  ))}
                </LabelGroup>
              ) : (
                t('No labels')
              ),
            },
            {
              term: 'Annotations',
              value: t('{{count}} annotations', { count: Object.keys(obj.metadata?.annotations ?? {}).length }),
            },
            { term: 'Created', value: <Timestamp timestamp={obj.metadata?.creationTimestamp} /> },
            {
              term: 'Owner',
              value: owner ? (
                <ResourceLink
                  groupVersionKind={{ group: ownerGroup, version: ownerVersion, kind: owner.kind }}
                  name={owner.name}
                />
              ) : (
                t('No owner')
              ),
            },
            ...complianceDetailItems(obj, controls),
          ]}
        />
      </DescriptionList>
      <ControlsSection rows={controls} />
    </PageSection>
  );
};

const YAMLTab: React.FC<TabProps> = ({ obj }) => <ResourceYAMLEditor initialResource={obj} />;

const EventsTab: React.FC<TabProps> = ({ obj }) => <ResourceEventStream resource={obj} />;

const Header: React.FC<{ obj: ComplianceReportKind }> = ({ obj }) => {
  const [actions] = useComplianceReportActions(obj);
  return (
    <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }} className="pf-v6-u-p-md">
      <Title headingLevel="h1">
        <ResourceIcon groupVersionKind={gvk(ClusterComplianceReportModel)} />
        {obj.metadata?.name}
      </Title>
      <ActionsDropdown actions={actions} />
    </Flex>
  );
};

/** Details page of a ClusterComplianceReport: Details (overview and all controls), YAML, Report (failed controls), Events. */
export const ComplianceReportDetailsPage: React.FC<{ name: string }> = ({ name }) => {
  const { t } = useTranslation(NS);
  const [obj, loaded, loadError] = useK8sWatchResource<ComplianceReportKind>({
    groupVersionKind: gvk(ClusterComplianceReportModel),
    name,
  });
  // Tab components keep their identity: HorizontalNav remounts a tab whose component changes.
  const pages = React.useMemo<NavPage[]>(
    () => [
      { href: '', name: t('Details'), component: DetailsTab },
      { href: 'yaml', name: t('YAML'), component: YAMLTab },
      { href: 'report', name: t('Report'), component: FailedControlsTab },
      { href: 'events', name: t('Events'), component: EventsTab },
    ],
    [t],
  );

  if (loadError) {
    return (
      <EmptyState>
        <EmptyStateBody>{String((loadError as Error)?.message || loadError)}</EmptyStateBody>
      </EmptyState>
    );
  }
  if (!loaded || !obj) {
    return null;
  }
  return (
    <>
      <Header obj={obj} />
      <HorizontalNav pages={pages} resource={obj} />
    </>
  );
};
