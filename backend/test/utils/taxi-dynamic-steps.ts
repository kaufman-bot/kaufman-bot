import type { Sdk } from '../generated/client/sdk.gen.js';
import type {
  TaxiDynamicOptionDto,
  TaxiDynamicStepDto,
} from '../generated/client/types.gen.js';
import { unwrap } from './api-result.js';

/**
 * One active wizard step with its active options — the engine's view of
 * the dynamic-step dictionary at this moment.
 */
export interface SequenceStep {
  step: TaxiDynamicStepDto;
  options: TaxiDynamicOptionDto[];
}

/**
 * Screen numbers the wizard derives from the dynamic sequence: `from` and
 * `to` are screens 1 and 2, the active dynamic steps follow in sortOrder,
 * then `svc` and `confirm` close the wizard. A missing step yields 2
 * (findIndex − 1), which the callers guard with `toBeGreaterThan(2)`.
 */
export const screenOfSystemKey = (
  seq: SequenceStep[],
  systemKey: 'SLOT' | 'PAX',
): number => 3 + seq.findIndex((item) => item.step.systemKey === systemKey);

/** Screen number of the color-bound step (`carAttribute: 'color'`). */
export const screenOfColorStep = (seq: SequenceStep[]): number =>
  3 + seq.findIndex((item) => item.step.carAttribute === 'color');

/** Services screen: the first screen after the dynamic sequence. */
export const screenOfServices = (seq: SequenceStep[]): number => 3 + seq.length;

/** Total wizard screens: from, to, the dynamic steps, svc, confirm. */
export const totalScreens = (seq: SequenceStep[]): number => 4 + seq.length;

/**
 * Loads the wizard's live dynamic sequence exactly as the engine computes
 * it on every render: active steps having at least one active option,
 * already ordered by (sortOrder, title) by the list endpoint — a step
 * without active options is not passable and is excluded. The e2e suites
 * use it to resolve seeded option ids for `taxi:opt:` presses and to
 * assert the «Step N/M» numbering without hardcoding the step count (any
 * admin-added step shifts the numbers).
 */
export const loadDynamicSequence = async (
  sdk: Sdk,
): Promise<SequenceStep[]> => {
  const { steps } = unwrap(
    await sdk.taxiCatalogControllerListDynamicStepsV1({}),
    'GET /taxi/dynamic-steps',
  );
  const sequence: SequenceStep[] = [];
  for (const step of steps.filter((candidate) => candidate.isActive)) {
    const { options } = unwrap(
      await sdk.taxiCatalogControllerListDynamicStepOptionsV1({
        path: { id: step.id },
      }),
      `GET /taxi/dynamic-steps/${step.id}/options`,
    );
    const live = options.filter((option) => option.isActive);
    if (live.length > 0) {
      sequence.push({ step, options: live });
    }
  }
  return sequence;
};
