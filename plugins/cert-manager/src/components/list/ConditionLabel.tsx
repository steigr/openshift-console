import * as React from 'react';
import { Label } from '@patternfly/react-core';

import { Condition } from '../../types';
import { ExpiryStatus } from '../../utils/expiry';

const EXPIRY_TEXT: Record<Exclude<ExpiryStatus, 'ok'>, string> = {
  expired: 'Expired',
  expiring: 'Expiring',
  criticalDate: 'Expiring',
};

// `expiry` (Certificates only) turns a Ready bubble critical: red, with the
// expiry reason as text and the certificate's expiration in the tooltip.
const ConditionLabel: React.FC<{
  condition?: Condition;
  trueText?: string;
  falseText?: string;
  expiry?: ExpiryStatus;
  notAfter?: string;
}> = ({
  condition,
  expiry = 'ok',
  notAfter,
  trueText = 'Ready',
  falseText = 'NotReady',
}) => {
  if (expiry !== 'ok') {
    return (
      <Label status="danger" color="red" title={`Expires ${notAfter}`}>
        {EXPIRY_TEXT[expiry]}
      </Label>
    );
  }
  if (!condition) {
    return <>-</>;
  }
  const isTrue = condition.status === 'True';
  return (
    <Label color={isTrue ? 'green' : 'red'} title={condition.message}>
      {condition.reason || (isTrue ? trueText : falseText)}
    </Label>
  );
};

export default ConditionLabel;
