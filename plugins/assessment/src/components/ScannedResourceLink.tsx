import * as React from 'react';
import { ResourceLink } from '@openshift-console/dynamic-plugin-sdk';

import { ScannedResource } from '../utils/report';

/** The object a report describes, linked when its API version is known (see scannedResource). */
const ScannedResourceLink: React.FC<{ resource?: ScannedResource }> = ({ resource: r }) => {
  if (!r) {
    return <>-</>;
  }
  if (r.version === undefined) {
    return (
      <>
        {r.kind}/{r.name}
      </>
    );
  }
  return (
    <ResourceLink
      groupVersionKind={{ group: r.group || 'core', version: r.version, kind: r.kind }}
      name={r.name}
      namespace={r.namespace}
    />
  );
};

export default ScannedResourceLink;
