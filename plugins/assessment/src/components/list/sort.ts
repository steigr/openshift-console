import * as React from 'react';
import type { ThProps } from '@patternfly/react-table';

export type SortValue = string | number | boolean | undefined | null;
export type SortGetter<T> = ((row: T) => SortValue) | undefined;

const isEmpty = (v: SortValue) => v === undefined || v === null || v === '' || Number.isNaN(v);

// Empty values sort last in either direction; strings compare naturally so
// "broker-10" follows "broker-9".
export const compareValues = (a: SortValue, b: SortValue, direction: 'asc' | 'desc'): number => {
  if (isEmpty(a) || isEmpty(b)) {
    return isEmpty(a) === isEmpty(b) ? 0 : isEmpty(a) ? 1 : -1;
  }
  const result =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  return direction === 'asc' ? result : -result;
};

/**
 * Client-side sorting for a PatternFly table. `getters[i]` yields the sort
 * value of column i; a column without a getter is not sortable.
 */
export const useSortableRows = <T>(
  rows: T[],
  getters: SortGetter<T>[],
  initialIndex = 0,
  initialDirection: 'asc' | 'desc' = 'asc',
) => {
  const [index, setIndex] = React.useState(initialIndex);
  const [direction, setDirection] = React.useState<'asc' | 'desc'>(initialDirection);

  const getter = getters[index];
  const sorted = React.useMemo(() => {
    if (!getter) {
      return rows;
    }
    return [...rows].sort((a, b) => compareValues(getter(a), getter(b), direction));
  }, [rows, getter, direction]);

  const sortProps = (columnIndex: number): ThProps['sort'] =>
    getters[columnIndex]
      ? {
          sortBy: { index, direction },
          onSort: (_e, i, d) => {
            setIndex(i);
            setDirection(d);
          },
          columnIndex,
        }
      : undefined;

  return { sorted, sortProps };
};
