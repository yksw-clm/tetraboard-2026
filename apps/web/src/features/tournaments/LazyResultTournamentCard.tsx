import { lazy, Suspense, type ComponentProps } from "react";

const ResultTournamentCard = lazy(() =>
  import("./ResultTournamentCard").catch(() => ({ default: () => null })),
);

export function LazyResultTournamentCard(props: ComponentProps<typeof ResultTournamentCard>) {
  return (
    <Suspense fallback={null}>
      <ResultTournamentCard {...props} />
    </Suspense>
  );
}
