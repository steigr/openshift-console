import { k8sCreate, k8sGet } from '@openshift-console/dynamic-plugin-sdk';
import type { K8sResourceCommon } from '@openshift-console/dynamic-plugin-sdk';

import { SecretModel } from './models';
import type { PodKind } from './types';

type RegistrySecret = K8sResourceCommon & {
  type?: string;
  data?: Record<string, string>;
};

export const copyDebugImagePullSecrets = async (
  pod: PodKind,
  sourceNamespace: string,
): Promise<void> => {
  if (pod.metadata.namespace === sourceNamespace) {
    return;
  }
  const names = new Set((pod.spec.imagePullSecrets ?? []).map((reference) => reference.name));
  for (const name of names) {
    if (!name) {
      throw new Error('Node terminal imagePullSecrets contains a reference without a name.');
    }
    const source = await k8sGet<RegistrySecret>({
      model: SecretModel,
      name,
      ns: sourceNamespace,
    });
    const key =
      source.type === 'kubernetes.io/dockerconfigjson'
        ? '.dockerconfigjson'
        : source.type === 'kubernetes.io/dockercfg'
        ? '.dockercfg'
        : undefined;
    if (!key || !source.data?.[key]) {
      throw new Error(`Node terminal pull secret "${name}" is not a registry credential Secret.`);
    }
    await k8sCreate<RegistrySecret>({
      model: SecretModel,
      data: {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name, namespace: pod.metadata.namespace },
        type: source.type,
        data: { [key]: source.data[key] },
      },
    });
  }
};
