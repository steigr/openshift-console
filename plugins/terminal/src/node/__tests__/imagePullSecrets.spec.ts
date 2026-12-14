import type { PodKind } from '../types';

const k8sGet = jest.fn();
const k8sCreate = jest.fn();

jest.mock('@openshift-console/dynamic-plugin-sdk', () => ({
  k8sGet: (...args: unknown[]) => k8sGet(...args),
  k8sCreate: (...args: unknown[]) => k8sCreate(...args),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { copyDebugImagePullSecrets } = require('../imagePullSecrets');

const pod = (names: string[] = []): PodKind => ({
  apiVersion: 'v1',
  kind: 'Pod',
  metadata: { name: 'debug', namespace: 'openshift-debug-test' },
  spec: {
    containers: [{ name: 'terminal' }],
    imagePullSecrets: names.map((name) => ({ name })),
  },
});

beforeEach(() => {
  k8sGet.mockReset();
  k8sCreate.mockReset();
  k8sCreate.mockResolvedValue({});
});

it('copies only registry credentials and fresh metadata into the debug namespace', async () => {
  k8sGet.mockResolvedValue({
    metadata: { name: 'registry', uid: 'source-uid', annotations: { replication: 'all' } },
    type: 'kubernetes.io/dockerconfigjson',
    data: { '.dockerconfigjson': 'eyJhdXRocyI6e319', unrelated: 'not-copied' },
  });
  await copyDebugImagePullSecrets(pod(['registry', 'registry']), 'openshift-console');
  expect(k8sGet).toHaveBeenCalledWith({
    model: expect.objectContaining({ kind: 'Secret' }),
    name: 'registry',
    ns: 'openshift-console',
  });
  expect(k8sCreate).toHaveBeenCalledTimes(1);
  expect(k8sCreate).toHaveBeenCalledWith({
    model: expect.objectContaining({ kind: 'Secret' }),
    data: {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'registry', namespace: 'openshift-debug-test' },
      type: 'kubernetes.io/dockerconfigjson',
      data: { '.dockerconfigjson': 'eyJhdXRocyI6e319' },
    },
  });
});

it('supports legacy dockercfg Secrets', async () => {
  k8sGet.mockResolvedValue({ type: 'kubernetes.io/dockercfg', data: { '.dockercfg': 'e30=' } });
  await copyDebugImagePullSecrets(pod(['registry']), 'openshift-console');
  expect(k8sCreate.mock.calls[0][0].data.type).toBe('kubernetes.io/dockercfg');
});

it('makes no API calls without references or when the pod uses the source namespace', async () => {
  await copyDebugImagePullSecrets(pod(), 'openshift-console');
  const sameNamespace = pod(['registry']);
  sameNamespace.metadata.namespace = 'openshift-console';
  await copyDebugImagePullSecrets(sameNamespace, 'openshift-console');
  expect(k8sGet).not.toHaveBeenCalled();
  expect(k8sCreate).not.toHaveBeenCalled();
});

it.each([
  { type: 'Opaque', data: { token: 'not-a-registry-secret' } },
  { type: 'kubernetes.io/dockerconfigjson', data: {} },
])('rejects unsupported or incomplete Secrets', async (secret) => {
  k8sGet.mockResolvedValue(secret);
  await expect(copyDebugImagePullSecrets(pod(['registry']), 'openshift-console')).rejects.toThrow(
    'not a registry credential Secret',
  );
  expect(k8sCreate).not.toHaveBeenCalled();
});

it('propagates source read failures without falling back to an unauthenticated image pull', async () => {
  k8sGet.mockRejectedValue(new Error('source read forbidden'));
  await expect(copyDebugImagePullSecrets(pod(['registry']), 'openshift-console')).rejects.toThrow(
    'source read forbidden',
  );
  expect(k8sCreate).not.toHaveBeenCalled();
});

it('propagates destination creation failures', async () => {
  k8sGet.mockResolvedValue({
    type: 'kubernetes.io/dockerconfigjson',
    data: { '.dockerconfigjson': 'eyJhdXRocyI6e319' },
  });
  k8sCreate.mockRejectedValue(new Error('destination create forbidden'));
  await expect(copyDebugImagePullSecrets(pod(['registry']), 'openshift-console')).rejects.toThrow(
    'destination create forbidden',
  );
});
