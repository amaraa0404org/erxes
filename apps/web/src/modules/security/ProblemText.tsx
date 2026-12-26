import { useProblem } from './problems';

/** What went wrong, where the person is looking. */
export const ProblemText = ({ error }: { error: Error | null }) => {
  const problem = useProblem();

  return error ? (
    <p role="alert" className="text-sm text-destructive-text">
      {problem(error)}
    </p>
  ) : null;
};
