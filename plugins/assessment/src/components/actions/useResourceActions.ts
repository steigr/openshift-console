import {
  Action,
  K8sResourceCommon,
  useAnnotationsModal,
  useDeleteModal,
  useLabelsModal,
} from '@openshift-console/dynamic-plugin-sdk';
import { useTranslation } from 'react-i18next';

import { ClusterComplianceReportModel, TrivyModel } from '../../models';
import { useGenerateComplianceReportAction } from './complianceActions';

// Deleting a report makes trivy-operator rescan the resource, so it doubles as "rescan".
export const useResourceActions = (model: TrivyModel, resource: K8sResourceCommon): [Action[]] => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const launchLabelsModal = useLabelsModal(resource);
  const launchAnnotationsModal = useAnnotationsModal(resource);
  const launchDeleteModal = useDeleteModal(resource);
  const generate = useGenerateComplianceReportAction(resource);

  const accessReview = (verb: 'update' | 'delete') => ({
    group: model.group,
    resource: model.plural,
    name: resource?.metadata?.name,
    namespace: resource?.metadata?.namespace,
    verb,
  });

  return [
    [
      ...(model.kind === ClusterComplianceReportModel.kind && generate ? [generate] : []),
      {
        id: 'edit-labels',
        label: t('Edit labels'),
        cta: launchLabelsModal,
        accessReview: accessReview('update'),
      },
      {
        id: 'edit-annotations',
        label: t('Edit annotations'),
        cta: launchAnnotationsModal,
        accessReview: accessReview('update'),
      },
      {
        id: 'delete',
        label: t('Delete {{kind}}', { kind: model.label }),
        cta: launchDeleteModal,
        accessReview: accessReview('delete'),
      },
    ],
  ];
};
