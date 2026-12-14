import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Action,
  k8sPatch,
  useAnnotationsModal,
  useDeleteModal,
  useK8sModel,
  useLabelsModal,
} from '@openshift-console/dynamic-plugin-sdk';

import { ClusterComplianceReportModel, gvk } from '../../models';
import { ComplianceReportKind } from '../../types';
import { regeneratePatch, regenerateState } from '../../utils/compliance';
import { lazyDateTimeFormatter } from '../../utils/date-time-preferences';

const dateTime = lazyDateTimeFormatter({ dateStyle: 'medium', timeStyle: 'short' });

/**
 * "Generate report now" for a ClusterComplianceReport (see regenerateState): patches the status
 * subresource, so it needs `patch` on clustercompliancereports/status rather than on the report.
 */
export const useGenerateComplianceReportAction = (resource: ComplianceReportKind): Action | undefined => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const [k8sModel] = useK8sModel(gvk(ClusterComplianceReportModel));
  return React.useMemo(() => {
    if (!resource?.metadata?.name) {
      return undefined;
    }
    const state = regenerateState(resource);
    return {
      id: 'assessment-generate-compliance-report',
      label: t('Generate report now'),
      description: t('Re-evaluate the controls against the current scan reports'),
      cta: () =>
        k8sModel &&
        k8sPatch({ model: k8sModel, resource, path: 'status', data: regeneratePatch(resource) }).catch((e) =>
          // eslint-disable-next-line no-console
          console.error('assessment-console-plugin: requesting a compliance report failed', e),
        ),
      disabled: !state.possible,
      disabledTooltip:
        !state.possible && state.firstRun
          ? t('The first scheduled run, at {{time}}, has to happen first.', { time: dateTime.format(state.firstRun) })
          : undefined,
      accessReview: {
        group: ClusterComplianceReportModel.group,
        resource: ClusterComplianceReportModel.plural,
        subresource: 'status',
        name: resource.metadata.name,
        verb: 'patch',
      },
    };
  }, [resource, k8sModel, t]);
};

/**
 * console.action/resource-provider for ClusterComplianceReport. A provider replaces console's
 * built-in menu on the default details page, so it repeats the common actions too.
 */
export const useComplianceReportActions = (
  resource: ComplianceReportKind,
): [Action[], boolean, undefined] => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const generate = useGenerateComplianceReportAction(resource);
  const launchLabelsModal = useLabelsModal(resource);
  const launchAnnotationsModal = useAnnotationsModal(resource);
  const launchDeleteModal = useDeleteModal(resource);
  const name = resource?.metadata?.name;

  const actions = React.useMemo(() => {
    const model = ClusterComplianceReportModel;
    const accessReview = (verb: 'update' | 'delete') => ({ group: model.group, resource: model.plural, name, verb });
    return [
      ...(generate ? [generate] : []),
      { id: 'edit-labels', label: t('Edit labels'), cta: launchLabelsModal, accessReview: accessReview('update') },
      {
        id: 'edit-annotations',
        label: t('Edit annotations'),
        cta: launchAnnotationsModal,
        accessReview: accessReview('update'),
      },
      {
        id: 'edit-yaml',
        label: t('Edit {{kind}}', { kind: model.label }),
        cta: { href: `/k8s/cluster/${model.group}~${model.version}~${model.kind}/${name}/yaml` },
        accessReview: accessReview('update'),
      },
      {
        id: 'delete',
        label: t('Delete {{kind}}', { kind: model.label }),
        cta: launchDeleteModal,
        accessReview: accessReview('delete'),
      },
    ] as Action[];
  }, [generate, t, launchLabelsModal, launchAnnotationsModal, launchDeleteModal, name]);

  return [actions, true, undefined];
};
